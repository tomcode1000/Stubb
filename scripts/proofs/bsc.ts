/**
 * Shared helpers for the proofs that use the public BSC testnet (proofs 9 and 10): the hub's and the
 * test buyer's wallets, the deployed Test USDT and ERC20Swap, and the USDT leg's three moves
 * (buyer locks, hub claims with the secret, hub-signed instant refund).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  parseSignature,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import {
  erc20SwapAbi,
  erc20SwapBytecode,
  lockProblems,
  refundTypedData,
  swapKey,
  testTokenAbi,
  testTokenBytecode,
  type LockPolicy,
  type UsdtLock,
} from "../../src/hub/usdt-leg.js";

export const USDT = 10n ** 18n; // BEP-20 USDT has 18 decimals
export const tx = (hash: Hex) => `https://testnet.bscscan.com/tx/${hash}`;

const CONTRACTS = "docs/runs/bsc-testnet-contracts.json";
const key = (who: string) => readFileSync(`keys/bsc-testnet-${who}.key`, "utf8").trim() as Hex;

export const hubAccount = privateKeyToAccount(key("hub"));
export const buyerAccount = privateKeyToAccount(key("buyer"));
// publicnode answers log queries; BNB Chain's own public node refuses them ("limit exceeded"). Each falls back to the other.
const transport = () => fallback([http(process.env.STUBB_BSC_RPC ?? "https://bsc-testnet-rpc.publicnode.com"), http()]);
export const chain = createPublicClient({ chain: bscTestnet, transport: transport() });
export const hubWallet = createWalletClient({ account: hubAccount, chain: bscTestnet, transport: transport() });
export const buyerWallet = createWalletClient({ account: buyerAccount, chain: bscTestnet, transport: transport() });

export async function mined(hash: Hex) {
  const r = await chain.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`transaction reverted: ${tx(hash)}`);
  return r;
}

/** Runs a call that must be refused, as a simulation (no gas), and returns the contract's reason. */
export async function refused(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
  } catch (e) {
    const revert = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : undefined;
    // A require(..., "message") revert comes back as Error(string): return the message itself.
    if (revert instanceof ContractFunctionRevertedError) return revert.reason ?? revert.data?.errorName ?? revert.shortMessage;
    return e instanceof BaseError ? e.shortMessage : String(e);
  }
  throw new Error("expected the contract to refuse, but it accepted");
}

/** The Test USDT and ERC20Swap on BSC testnet, deployed by the hub once and then reused. */
export async function contracts(): Promise<{ token: Address; swap: Address; deployTxs: Hex[] }> {
  if (existsSync(CONTRACTS)) return JSON.parse(readFileSync(CONTRACTS, "utf8"));
  const t = await hubWallet.deployContract({ abi: testTokenAbi, bytecode: testTokenBytecode, args: ["Test USDT", "USDT", 18, 1_000_000n * USDT] });
  const s = await hubWallet.deployContract({ abi: erc20SwapAbi, bytecode: erc20SwapBytecode });
  const token = (await mined(t)).contractAddress!;
  const swap = (await mined(s)).contractAddress!;
  const record = { chain: "BSC testnet (97)", token, tokenName: "Test USDT (Boltz TestERC20)", swap, swapSource: "boltz-core 5.0.0 ERC20Swap, unmodified", deployTxs: [t, s] };
  writeFileSync(CONTRACTS, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

/** Seconds per block, measured over the last 200 blocks. */
export async function blockTimeSec(): Promise<number> {
  const latest = await chain.getBlock();
  const earlier = await chain.getBlock({ blockNumber: latest.number - 200n });
  return Number(latest.timestamp - earlier.timestamp) / 200;
}

export const balanceOf = (token: Address, who: Address) =>
  chain.readContract({ address: token, abi: testTokenAbi, functionName: "balanceOf", args: [who] }) as Promise<bigint>;

export const isLocked = (swap: Address, lock: UsdtLock) =>
  chain.readContract({ address: swap, abi: erc20SwapAbi, functionName: "swaps", args: [swapKey(lock)] }) as Promise<boolean>;

/** Gives the test buyer enough USDT, tBNB for gas, and an allowance for the swap contract. */
export async function fundBuyer(token: Address, swap: Address, usdt: bigint, gasWei: bigint): Promise<Record<string, string>> {
  const buyer = buyerAccount.address;
  const txs: Record<string, string> = {};
  if ((await balanceOf(token, buyer)) < usdt)
    txs.fundUsdt = tx((await mined(await hubWallet.writeContract({ address: token, abi: testTokenAbi, functionName: "transfer", args: [buyer, usdt] }))).transactionHash);
  const gas = await chain.getBalance({ address: buyer });
  if (gas < gasWei) txs.fundGas = tx((await mined(await hubWallet.sendTransaction({ to: buyer, value: gasWei - gas }))).transactionHash);
  const allowance = (await chain.readContract({ address: token, abi: testTokenAbi, functionName: "allowance", args: [buyer, swap] })) as bigint;
  if (allowance < usdt)
    txs.approve = tx((await mined(await buyerWallet.writeContract({ address: token, abi: testTokenAbi, functionName: "approve", args: [swap, 10n * usdt] }))).transactionHash);
  return txs;
}

/** The buyer locks USDT for the hub under `preimageHash`; the hub then checks the lock on chain. */
export async function buyerLocks(swap: Address, lock: UsdtLock, policy: LockPolicy): Promise<Hex> {
  const hash = (await mined(await buyerWallet.writeContract({ address: swap, abi: erc20SwapAbi, functionName: "lock", args: [lock.preimageHash, lock.amount, lock.token, lock.claimAddress, lock.timelock] }))).transactionHash;
  const contractKey = (await chain.readContract({ address: swap, abi: erc20SwapAbi, functionName: "hashValues", args: [lock.preimageHash, lock.amount, lock.token, lock.claimAddress, lock.refundAddress, lock.timelock] })) as Hex;
  const problems = lockProblems(lock, policy);
  if (!(await isLocked(swap, lock)) || contractKey !== swapKey(lock) || problems.length) throw new Error(`hub refuses the lock: ${problems.join("; ") || "lock not found"}`);
  return hash;
}

/** The hub claims the USDT with the secret Fiber handed it. */
export async function hubClaims(swap: Address, lock: UsdtLock, preimage: Hex): Promise<Hex> {
  return (await mined(await hubWallet.writeContract({ address: swap, abi: erc20SwapAbi, functionName: "claim", args: [preimage, lock.amount, lock.token, lock.refundAddress, lock.timelock] }))).transactionHash;
}

/** The hub signs a refund and the buyer takes the USDT back at once. */
export async function refundNow(swap: Address, lock: UsdtLock): Promise<Hex> {
  const sig = parseSignature(await hubAccount.signTypedData(refundTypedData(lock, bscTestnet.id, swap)));
  return (await mined(await buyerWallet.writeContract({ address: swap, abi: erc20SwapAbi, functionName: "refundCooperative", args: [lock.preimageHash, lock.amount, lock.token, lock.claimAddress, lock.timelock, Number(sig.v), sig.r, sig.s] }))).transactionHash;
}
