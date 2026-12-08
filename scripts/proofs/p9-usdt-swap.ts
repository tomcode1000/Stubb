/**
 * Proof 9: a buyer pays with USDT, the organizer is paid over Fiber, and nobody has to trust the hub.
 *
 * USDT leg: real BSC testnet. Boltz's ERC20Swap (unmodified) and a "Test USDT" token (there is no official
 * testnet USDT). Fiber leg: the local devnet (hub -> organizer), Fiber 0.10.1 hold invoices, in CKB
 * because testnet RUSD is blocked (docs/runs/2026-12-08-rusd-testnet-blocked.json).
 *
 * Winner: the buyer locks 25 USDT under H = sha256(R) -> the hub checks the lock, then pays the
 *   organizer's hold for H -> R is revealed (in Stubb, by claiming the ticket on CKB: proofs 6 and 7)
 *   -> the organizer settles -> the hub's Fiber payment returns R -> the hub claims the USDT with R.
 * Loser: the buyer locks -> the hub pays the hold -> the draw says no -> the organizer cancels
 *   -> the hub signs a refund -> the buyer takes the USDT back at once.
 * Refused (simulated, so they cost no gas): claiming with a wrong secret, the buyer refunding before
 * the timelock, a refund signed by anyone but the hub, and claiming the same lock twice.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  parseEther,
  parseSignature,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { ckb } from "../../src/fiber/hex.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import {
  erc20SwapAbi,
  erc20SwapBytecode,
  lockProblems,
  minTimelock,
  refundTypedData,
  swapKey,
  testTokenAbi,
  testTokenBytecode,
  type LockPolicy,
  type UsdtLock,
} from "../../src/hub/usdt-leg.js";
import { invoiceStatus, nodes, paymentStatus, runProof, saveRun, today } from "./lib.js";

const CONTRACTS = "docs/runs/bsc-testnet-contracts.json";
const USDT = 10n ** 18n; // BEP-20 USDT has 18 decimals
const PRICE_USDT = 25n * USDT;
const PRICE_FIBER = ckb(10); // devnet stand-in for the RUSD the hub would pay on mainnet
const FIBER_HOLD_MS = 9_600_000; // the shortest hold Fiber 0.10.1 accepts (proof 4)
const INVOICE_EXPIRY_SEC = 600;
const MARGIN_SEC = 1_800;
const tx = (hash: Hex) => `https://testnet.bscscan.com/tx/${hash}`;

const key = (who: string) => readFileSync(`keys/bsc-testnet-${who}.key`, "utf8").trim() as Hex;
const hubAccount = privateKeyToAccount(key("hub"));
const buyerAccount = privateKeyToAccount(key("buyer"));
const chain = createPublicClient({ chain: bscTestnet, transport: http() });
const hubWallet = createWalletClient({ account: hubAccount, chain: bscTestnet, transport: http() });
const buyerWallet = createWalletClient({ account: buyerAccount, chain: bscTestnet, transport: http() });

async function mined(hash: Hex) {
  const r = await chain.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`transaction reverted: ${tx(hash)}`);
  return r;
}

/** Runs a call that must be refused, as a simulation (no gas), and returns the contract's reason. */
async function refused(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
  } catch (e) {
    const revert = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : undefined;
    if (revert instanceof ContractFunctionRevertedError) return revert.data?.errorName ?? revert.shortMessage;
    return e instanceof BaseError ? e.shortMessage : String(e);
  }
  throw new Error("expected the contract to refuse, but it accepted");
}

async function contracts(): Promise<{ token: Address; swap: Address; deployTxs: Hex[] }> {
  if (existsSync(CONTRACTS)) return JSON.parse(readFileSync(CONTRACTS, "utf8"));
  const t = await hubWallet.deployContract({ abi: testTokenAbi, bytecode: testTokenBytecode, args: ["Test USDT", "USDT", 18, 1_000_000n * USDT] });
  const s = await hubWallet.deployContract({ abi: erc20SwapAbi, bytecode: erc20SwapBytecode });
  const token = (await mined(t)).contractAddress!;
  const swap = (await mined(s)).contractAddress!;
  const record = { chain: "BSC testnet (97)", token, tokenName: "Test USDT (Boltz TestERC20)", swap, swapSource: "boltz-core 5.0.0 ERC20Swap, unmodified", deployTxs: [t, s] };
  writeFileSync(CONTRACTS, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

async function blockTimeSec(): Promise<number> {
  const latest = await chain.getBlock();
  const earlier = await chain.getBlock({ blockNumber: latest.number - 200n });
  return Number(latest.timestamp - earlier.timestamp) / 200;
}

const balanceOf = (token: Address, who: Address) =>
  chain.readContract({ address: token, abi: testTokenAbi, functionName: "balanceOf", args: [who] }) as Promise<bigint>;

async function main() {
  const { token, swap, deployTxs } = await contracts();
  const hub = hubAccount.address;
  const buyer = buyerAccount.address;
  const txs: Record<string, string> = {};

  // Fund the test buyer once: USDT to spend and a little tBNB for gas.
  if ((await balanceOf(token, buyer)) < 2n * PRICE_USDT) txs.fundUsdt = tx(await mined(await hubWallet.writeContract({ address: token, abi: testTokenAbi, functionName: "transfer", args: [buyer, 1_000n * USDT] })).then((r) => r.transactionHash));
  if ((await chain.getBalance({ address: buyer })) < parseEther("0.00003")) txs.fundGas = tx((await mined(await hubWallet.sendTransaction({ to: buyer, value: parseEther("0.00005") }))).transactionHash);
  const buyerStart = await balanceOf(token, buyer);
  const hubStart = await balanceOf(token, hub);
  const fiberHubStart = await nodes.hub.listChannels();

  const allowance = (await chain.readContract({ address: token, abi: testTokenAbi, functionName: "allowance", args: [buyer, swap] })) as bigint;
  if (allowance < 2n * PRICE_USDT) txs.approve = tx((await mined(await buyerWallet.writeContract({ address: token, abi: testTokenAbi, functionName: "approve", args: [swap, 1_000n * USDT] }))).transactionHash);

  const bt = await blockTimeSec();
  const policy = async (): Promise<LockPolicy> => ({
    token, hub, amount: PRICE_USDT, currentBlock: await chain.getBlockNumber(), blockTimeSec: bt,
    fiberHoldSec: FIBER_HOLD_MS / 1000 + INVOICE_EXPIRY_SEC, marginSec: MARGIN_SEC,
  });

  /** The buyer locks USDT; the hub checks it, then pays the organizer's Fiber hold for the same hash. */
  async function enter(label: string) {
    const secret = newBuyerSecret();
    const p = await policy();
    const lock: UsdtLock = { preimageHash: secret.paymentHash, amount: PRICE_USDT, token, claimAddress: hub, refundAddress: buyer, timelock: minTimelock(p) + 20n };
    const lockTx = (await mined(await buyerWallet.writeContract({ address: swap, abi: erc20SwapAbi, functionName: "lock", args: [lock.preimageHash, lock.amount, token, hub, lock.timelock] }))).transactionHash;
    // The hub's checks before it risks its own Fiber money.
    const onChain = (await chain.readContract({ address: swap, abi: erc20SwapAbi, functionName: "swaps", args: [swapKey(lock)] })) as boolean;
    const contractKey = (await chain.readContract({ address: swap, abi: erc20SwapAbi, functionName: "hashValues", args: [lock.preimageHash, lock.amount, token, hub, buyer, lock.timelock] })) as Hex;
    const problems = lockProblems(lock, await policy());
    if (!onChain || contractKey !== swapKey(lock) || problems.length) throw new Error(`hub refuses ${label}: ${problems.join("; ") || "lock not found"}`);
    const inv = await nodes.organizer.newHoldInvoice({ amount: PRICE_FIBER, paymentHash: lock.preimageHash, description: label, expirySeconds: INVOICE_EXPIRY_SEC, finalExpiryDeltaMs: FIBER_HOLD_MS });
    await nodes.hub.sendPayment(inv.invoice_address);
    const held = await invoiceStatus(nodes.organizer, lock.preimageHash, "Received");
    return { secret, lock, lockTx, held, blocksLocked: Number(lock.timelock - p.currentBlock) };
  }

  // Winner.
  const w = await enter("stubb proof 9 winner");
  const wrongSecret = await refused(() => chain.simulateContract({ account: hub, address: swap, abi: erc20SwapAbi, functionName: "claim", args: [newBuyerSecret().preimage, PRICE_USDT, token, buyer, w.lock.timelock] }));
  const earlyRefund = await refused(() => chain.simulateContract({ account: buyer, address: swap, abi: erc20SwapAbi, functionName: "refund", args: [w.lock.preimageHash, PRICE_USDT, token, hub, w.lock.timelock] }));
  await nodes.organizer.settleInvoice(w.lock.preimageHash, w.secret.preimage); // stands in for the ticket claim revealing R
  const hubPayment = await paymentStatus(nodes.hub, w.lock.preimageHash, ["Success"]);
  const learned = hubPayment.payment_preimage;
  if (learned !== w.secret.preimage) throw new Error("the hub's Fiber payment did not return the buyer's secret");
  const claimTx = (await mined(await hubWallet.writeContract({ address: swap, abi: erc20SwapAbi, functionName: "claim", args: [learned, PRICE_USDT, token, buyer, w.lock.timelock] }))).transactionHash;
  const doubleClaim = await refused(() => chain.simulateContract({ account: hub, address: swap, abi: erc20SwapAbi, functionName: "claim", args: [learned, PRICE_USDT, token, buyer, w.lock.timelock] }));

  // Loser.
  const l = await enter("stubb proof 9 loser");
  await nodes.organizer.cancelInvoice(l.lock.preimageHash);
  await paymentStatus(nodes.hub, l.lock.preimageHash, ["Failed"]);
  const fake = parseSignature(await buyerAccount.signTypedData(refundTypedData(l.lock, bscTestnet.id, swap)));
  const forgedRefund = await refused(() => chain.simulateContract({ account: buyer, address: swap, abi: erc20SwapAbi, functionName: "refundCooperative", args: [l.lock.preimageHash, PRICE_USDT, token, hub, l.lock.timelock, Number(fake.v), fake.r, fake.s] }));
  const sig = parseSignature(await hubAccount.signTypedData(refundTypedData(l.lock, bscTestnet.id, swap)));
  const refundTx = (await mined(await buyerWallet.writeContract({ address: swap, abi: erc20SwapAbi, functionName: "refundCooperative", args: [l.lock.preimageHash, PRICE_USDT, token, hub, l.lock.timelock, Number(sig.v), sig.r, sig.s] }))).transactionHash;

  const buyerEnd = await balanceOf(token, buyer);
  const hubEnd = await balanceOf(token, hub);
  const checks = {
    buyerPaidExactlyOnePrice: buyerStart - buyerEnd === PRICE_USDT,
    hubReceivedExactlyOnePrice: hubEnd - hubStart === PRICE_USDT,
    loserGotUsdtBack: (await chain.readContract({ address: swap, abi: erc20SwapAbi, functionName: "swaps", args: [swapKey(l.lock)] })) === false,
    hubLearnedSecretFromFiber: learned === w.secret.preimage,
    refusals: [wrongSecret, earlyRefund, doubleClaim, forgedRefund].every((r) => r.length > 0),
  };
  const pass = Object.values(checks).every(Boolean);

  const path = saveRun("p9-usdt-swap", {
    proof: "9",
    question: "Can a buyer pay with USDT into a Fiber hold, with no one able to take money without delivering?",
    date: today(),
    network: { fiber: `${(await nodes.organizer.nodeInfo()).version} devnet (hub -> organizer, CKB)`, topology: "USDT on BSC testnet; Fiber on the local devnet" },
    contracts: { testUsdt: token, erc20Swap: swap, deployTxs: deployTxs.map(tx), explorer: `https://testnet.bscscan.com/address/${swap}` },
    hub,
    buyer,
    measuredBlockTimeSec: bt,
    price: { usdt: formatUnits(PRICE_USDT, 18), fiberCkb: Number(PRICE_FIBER / 100_000_000n) },
    setupTxs: txs,
    winner: { paymentHash: w.lock.preimageHash, lockTx: tx(w.lockTx), blocksLocked: w.blocksLocked, fiberHoldWhileLocked: w.held, hubFiberPayment: hubPayment.status, claimTx: tx(claimTx) },
    loser: { paymentHash: l.lock.preimageHash, lockTx: tx(l.lockTx), fiberHold: "cancelled", refundTx: tx(refundTx) },
    refusedOnChain: { claimWithWrongSecret: wrongSecret, buyerRefundBeforeTimelock: earlyRefund, claimSameLockTwice: doubleClaim, refundSignedByBuyerNotHub: forgedRefund },
    usdt: { buyerStart: formatUnits(buyerStart, 18), buyerEnd: formatUnits(buyerEnd, 18), hubGained: formatUnits(hubEnd - hubStart, 18) },
    hubGasLeftTbnb: formatEther(await chain.getBalance({ address: hub })),
    fiberChannelsBefore: fiberHubStart.channels.length,
    checks,
    result: pass ? "pass" : "fail",
  });
  console.log(JSON.stringify({ checks, refused: { wrongSecret, earlyRefund, doubleClaim, forgedRefund }, claim: tx(claimTx), refund: tx(refundTx) }, null, 2));
  console.log(`saved ${path}`);
  if (!pass) process.exit(1);
}

runProof(main);
