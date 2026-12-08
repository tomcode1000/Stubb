/**
 * Proof 13: paying by address, on the PUBLIC BSC testnet. The buyer connects no wallet: they send USDT
 * to the entry's deposit address with a plain transfer, as an exchange withdrawal would. Refunds go to
 * an address that never signs anything (it stands in for the buyer's exchange deposit address).
 *
 * A. Paid exactly: the hub creates the deposit, which locks the USDT in ERC20Swap for this entry.
 *    The hub checks the lock exactly as for a connected wallet, then claims it with the secret.
 * B. Paid too much: the lock takes the price and the extra goes straight back. The entry loses: the hub
 *    refunds it to the buyer's refund address, and the buyer signs nothing.
 * C. Paid too little: the deposit refuses to lock. After the pay window, everything goes back.
 * D. Paid twice: a second payment to a used deposit address is swept back to the buyer.
 *
 * The Fiber leg after a lock is the same as in proofs 9–11, so this proof covers only the USDT side.
 * Usage: npm run proof:13 (about 2 minutes)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseSignature, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { depositAbi, depositAddress, depositFactoryAbi, depositFactoryBytecode, depositTerms, refundAddressProblems, type DepositTerms } from "../../src/hub/deposit.js";
import { erc20SwapAbi, lockProblems, refundTypedData, testTokenAbi } from "../../src/hub/usdt-leg.js";
import { balanceOf, blockTimeSec, buyerAccount, buyerWallet, chain, contracts, hubAccount, hubClaims, hubWallet, isLocked, mined, refused, tx, USDT } from "./bsc.js";
import { saveRun, today } from "./lib.js";

const CONTRACTS = "docs/runs/bsc-testnet-contracts.json";
const PRICE = 25n * USDT;
const FIBER_HOLD_SEC = 9_600;
const MARGIN_SEC = 1_800;

async function factory(swap: Address): Promise<{ address: Address; deployTx?: Hex }> {
  const record = JSON.parse(readFileSync(CONTRACTS, "utf8"));
  if (record.depositFactory) return { address: record.depositFactory };
  const hash = await hubWallet.deployContract({ abi: depositFactoryAbi, bytecode: depositFactoryBytecode, args: [swap] });
  const address = (await mined(hash)).contractAddress!;
  writeFileSync(CONTRACTS, `${JSON.stringify({ ...record, depositFactory: address, depositFactorySource: "contracts/evm/Deposit.sol (solc 0.8.33)", depositFactoryTx: hash }, null, 2)}\n`);
  return { address, deployTx: hash };
}

async function main() {
  const { token, swap } = await contracts();
  const fac = await factory(swap);
  const bt = await blockTimeSec();
  const hub = hubAccount.address;
  // Stands in for the buyer's exchange deposit address: a fresh address whose key is thrown away, so it can never sign.
  const refundTo = privateKeyToAccount(generatePrivateKey()).address;
  const refundProblems = refundAddressProblems(refundTo, { hub, token, swap, factory: fac.address });
  if (refundProblems.length) throw new Error(refundProblems.join("; "));

  if ((await chain.getBalance({ address: buyerAccount.address })) < 40_000_000_000_000n)
    await mined(await hubWallet.sendTransaction({ to: buyerAccount.address, value: 40_000_000_000_000n }));

  const terms = async (payWindowSec: number) => {
    const secret = newBuyerSecret();
    const t = depositTerms({ preimageHash: secret.paymentHash, amount: PRICE, token, hub, refundAddress: refundTo, currentBlock: await chain.getBlockNumber(), blockTimeSec: bt, payWindowSec, fiberHoldSec: FIBER_HOLD_SEC, marginSec: MARGIN_SEC });
    return { secret, t, address: depositAddress(fac.address, swap, t) };
  };
  const pay = async (to: Address, amount: bigint) => (await mined(await buyerWallet.writeContract({ address: token, abi: testTokenAbi, functionName: "transfer", args: [to, amount] }))).transactionHash;
  const createArgs = (t: DepositTerms) => [t.token, t.preimageHash, t.amount, t.claimAddress, t.refundAddress, t.timelock, t.lockDeadline] as const;
  const create = async (t: DepositTerms) => (await mined(await hubWallet.writeContract({ address: fac.address, abi: depositFactoryAbi, functionName: "create", args: createArgs(t) }))).transactionHash;
  const policyAt = async () => ({ token, hub, amount: PRICE, currentBlock: await chain.getBlockNumber(), blockTimeSec: bt, fiberHoldSec: FIBER_HOLD_SEC, marginSec: MARGIN_SEC });
  const refundBal = () => balanceOf(token, refundTo);

  // A. Paid exactly, then won: the hub claims with the secret.
  const A = await terms(1_800);
  const aPay = await pay(A.address, PRICE);
  const aCreate = await create(A.t);
  const aLocked = await isLocked(swap, A.t);
  const aProblems = lockProblems(A.t, await policyAt());
  const hubBefore = await balanceOf(token, hub);
  const aClaim = await hubClaims(swap, A.t, A.secret.preimage);
  const hubGained = (await balanceOf(token, hub)) - hubBefore;
  console.log(`A paid exactly: deposit ${A.address} locked the USDT (${tx(aCreate)}); hub claimed with the secret (${tx(aClaim)})`);

  // B. Paid 1 USDT too much, then lost: the extra comes back at once, the price after the draw.
  const B = await terms(1_800);
  const r0 = await refundBal();
  const bPay = await pay(B.address, PRICE + USDT);
  const bCreate = await create(B.t);
  const bLocked = await isLocked(swap, B.t);
  const excessBack = (await refundBal()) - r0;
  const sig = parseSignature(await hubAccount.signTypedData(refundTypedData(B.t, bscTestnet.id, swap)));
  const bRefund = (await mined(await hubWallet.writeContract({ address: swap, abi: erc20SwapAbi, functionName: "refundCooperative", args: [B.t.preimageHash, B.t.amount, B.t.token, B.t.claimAddress, B.t.refundAddress, B.t.timelock, Number(sig.v), sig.r, sig.s] }))).transactionHash;
  const loserBack = (await refundBal()) - r0 - excessBack;
  console.log(`B paid too much: 1 USDT back at once; lost, so 25 USDT refunded to the refund address (${tx(bRefund)})`);

  // C. Paid 1 USDT too little: no lock; after the pay window, all of it comes back.
  const C = await terms(20); // about 45 blocks
  const r1 = await refundBal();
  const cPay = await pay(C.address, PRICE - USDT);
  const cRefusal = await refused(() => chain.simulateContract({ account: hubAccount, address: fac.address, abi: depositFactoryAbi, functionName: "create", args: createArgs(C.t) }));
  while ((await chain.getBlockNumber()) < C.t.lockDeadline) await new Promise((r) => setTimeout(r, 3_000));
  const cCreate = await create(C.t);
  const underpaidBack = (await refundBal()) - r1;
  const cLocked = await isLocked(swap, C.t);
  console.log(`C paid too little: refused (${cRefusal}); after the pay window, ${Number(underpaidBack / USDT)} USDT back (${tx(cCreate)})`);

  // D. A second payment to A's used deposit address is swept back.
  const r2 = await refundBal();
  const dPay = await pay(A.address, USDT);
  const dSweep = (await mined(await hubWallet.writeContract({ address: A.address, abi: depositAbi, functionName: "sweep" }))).transactionHash;
  const sweptBack = (await refundBal()) - r2;
  console.log(`D paid twice: 1 USDT swept back (${tx(dSweep)})`);

  const checks = {
    exactPaymentLocked: aLocked && aProblems.length === 0,
    hubClaimedWithSecret: hubGained === PRICE,
    excessReturnedAtOnce: bLocked && excessBack === USDT,
    loserRefundedWithoutSigning: loserBack === PRICE,
    underpaymentRefusedToLock: /not paid in full/.test(cRefusal),
    underpaymentReturnedAfterWindow: underpaidBack === PRICE - USDT && !cLocked,
    secondPaymentSweptBack: sweptBack === USDT,
    nothingLeftAtDeposits: (await balanceOf(token, A.address)) + (await balanceOf(token, B.address)) + (await balanceOf(token, C.address)) === 0n,
  };
  const record = {
    proof: "13",
    question: "Can a buyer pay by sending USDT to an address (no wallet connection) and keep every guarantee: lock for their entry only, refunds to their own address, mistakes returned?",
    date: today(),
    network: { fiber: "not used in this proof (the Fiber leg after a lock is proofs 9–11)", topology: "Public BSC testnet: Test USDT, Boltz ERC20Swap, Stubb DepositFactory" },
    result: Object.values(checks).every(Boolean) ? ("pass" as const) : ("fail" as const),
    contracts: { token, swap, depositFactory: fac.address, ...(fac.deployTx ? { depositFactoryTx: tx(fac.deployTx) } : {}) },
    refundAddress: { address: refundTo, note: "fresh address whose key was discarded: it never signs anything" },
    blockTimeSec: bt,
    A_paidExactly: { depositAddress: A.address, pay: tx(aPay), create: tx(aCreate), hubClaim: tx(aClaim), hubLockProblems: aProblems },
    B_paidTooMuch: { depositAddress: B.address, pay: tx(bPay), create: tx(bCreate), refund: tx(bRefund), excessBack: excessBack.toString(), refunded: loserBack.toString() },
    C_paidTooLittle: { depositAddress: C.address, pay: tx(cPay), refusal: cRefusal, lockDeadline: C.t.lockDeadline.toString(), createAfterWindow: tx(cCreate), returned: underpaidBack.toString() },
    D_paidTwice: { pay: tx(dPay), sweep: tx(dSweep), returned: sweptBack.toString() },
    checks,
  };
  console.log(JSON.stringify(checks, null, 2));
  console.log(`\nsaved ${saveRun("p13-pay-by-address", record)}`);
  process.exit(record.result === "pass" ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
