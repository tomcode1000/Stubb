/**
 * Proof 9: a buyer pays with USDT, the organizer is paid over Fiber, and nobody has to trust the hub.
 *
 * USDT leg: real BSC testnet. Boltz's ERC20Swap (unmodified) and a "Test USDT" token (there is no official
 * testnet USDT). Fiber leg: the local devnet (hub -> organizer), Fiber 0.10.1 hold invoices, in CKB
 * because testnet RUSD is blocked (docs/runs/2026-12-08-rusd-testnet-blocked.json).
 *
 * Winner: the buyer locks 25 USDT under H = sha256(R) -> the hub checks the lock, then pays the
 *   organizer's hold for H -> R is revealed (in Stubb, by claiming the ticket on CKB: proofs 6, 7, 10)
 *   -> the organizer settles -> the hub's Fiber payment returns R -> the hub claims the USDT with R.
 * Loser: the buyer locks -> the hub pays the hold -> the draw says no -> the organizer cancels
 *   -> the hub signs a refund -> the buyer takes the USDT back at once.
 * Refused (simulated, so they cost no gas): claiming with a wrong secret, the buyer refunding before
 * the timelock, a refund signed by anyone but the hub, and claiming the same lock twice.
 */
import { formatEther, formatUnits, parseEther, parseSignature } from "viem";
import { bscTestnet } from "viem/chains";
import { ckb } from "../../src/fiber/hex.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { erc20SwapAbi, minTimelock, refundTypedData, type LockPolicy, type UsdtLock } from "../../src/hub/usdt-leg.js";
import { balanceOf, blockTimeSec, buyerAccount, buyerLocks, chain, contracts, fundBuyer, hubAccount, hubClaims, isLocked, refundNow, refused, tx, USDT } from "./bsc.js";
import { invoiceStatus, nodes, paymentStatus, runProof, saveRun, today } from "./lib.js";

const PRICE_USDT = 25n * USDT;
const PRICE_FIBER = ckb(10); // devnet stand-in for the RUSD the hub would pay on mainnet
const FIBER_HOLD_MS = 9_600_000; // the shortest hold Fiber 0.10.1 accepts (proof 4)
const INVOICE_EXPIRY_SEC = 600;
const MARGIN_SEC = 1_800;

async function main() {
  const { token, swap, deployTxs } = await contracts();
  const hub = hubAccount.address;
  const buyer = buyerAccount.address;
  const txs = await fundBuyer(token, swap, 2n * PRICE_USDT, parseEther("0.00005"));
  const buyerStart = await balanceOf(token, buyer);
  const hubStart = await balanceOf(token, hub);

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
    const lockTx = await buyerLocks(swap, lock, await policy());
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
  const claimTx = await hubClaims(swap, w.lock, learned);
  const doubleClaim = await refused(() => chain.simulateContract({ account: hub, address: swap, abi: erc20SwapAbi, functionName: "claim", args: [learned, PRICE_USDT, token, buyer, w.lock.timelock] }));

  // Loser.
  const l = await enter("stubb proof 9 loser");
  await nodes.organizer.cancelInvoice(l.lock.preimageHash);
  await paymentStatus(nodes.hub, l.lock.preimageHash, ["Failed"]);
  const fake = parseSignature(await buyerAccount.signTypedData(refundTypedData(l.lock, bscTestnet.id, swap)));
  const forgedRefund = await refused(() => chain.simulateContract({ account: buyer, address: swap, abi: erc20SwapAbi, functionName: "refundCooperative", args: [l.lock.preimageHash, PRICE_USDT, token, hub, l.lock.timelock, Number(fake.v), fake.r, fake.s] }));
  const refundTx = await refundNow(swap, l.lock);

  const buyerEnd = await balanceOf(token, buyer);
  const hubEnd = await balanceOf(token, hub);
  const checks = {
    buyerPaidExactlyOnePrice: buyerStart - buyerEnd === PRICE_USDT,
    hubReceivedExactlyOnePrice: hubEnd - hubStart === PRICE_USDT,
    loserGotUsdtBack: (await isLocked(swap, l.lock)) === false,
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
    checks,
    result: pass ? "pass" : "fail",
  });
  console.log(JSON.stringify({ checks, refused: { wrongSecret, earlyRefund, doubleClaim, forgedRefund }, claim: tx(claimTx), refund: tx(refundTx) }, null, 2));
  console.log(`saved ${path}`);
  if (!pass) process.exit(1);
}

runProof(main);
