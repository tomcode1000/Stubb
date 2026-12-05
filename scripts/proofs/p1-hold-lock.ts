/**
 * Proof 1: a buyer-held-secret hold invoice can be locked, then either cancelled or settled.
 *
 * Path A (a losing entry): buyer pays -> organizer sees "Received" (money is held, not taken)
 *   -> organizer cancels -> buyer's payment fails -> buyer's balance is back to where it was.
 * Path B (a winning entry): buyer pays -> "Received" -> the buyer's secret is revealed
 *   -> organizer settles -> buyer's payment succeeds and returns the same preimage.
 * Plus: settling with the wrong preimage is refused while the money is held.
 *
 * The open question this answers: the 0.10.1 RPC docs say cancel_invoice only works while
 * an invoice is "Open". Fairlock needs to cancel a HELD ("Received") invoice.
 */
import { ckb } from "../../src/fiber/hex.js";
import { FiberRpcError } from "../../src/fiber/rpc.js";
import { newBuyerSecret, verifyPreimage } from "../../src/fiber/secret.js";
import { balances, balancesWhen, invoiceStatus, ms, nodes, now, paymentStatus, saveRun, today, runProof } from "./lib.js";

const PRICE = ckb(10);
const { buyer, organizer } = nodes;

async function lock(label: string) {
  const secret = newBuyerSecret();
  const t0 = now();
  const inv = await organizer.newHoldInvoice({ amount: PRICE, paymentHash: secret.paymentHash, description: label, expirySeconds: 3600 });
  const issuedMs = ms(t0);
  const t1 = now();
  await buyer.sendPayment(inv.invoice_address);
  await invoiceStatus(organizer, secret.paymentHash, "Received");
  const lockMs = ms(t1);
  const pay = await buyer.getPayment(secret.paymentHash);
  return { secret, invoice: inv.invoice_address, issuedMs, lockMs, buyerStatusWhileHeld: pay.status };
}

async function main() {
  const version = (await organizer.nodeInfo()).version;
  const start = await balances(buyer);

  // Path A: lock, then cancel while held.
  const a = await lock("fairlock proof 1A (losing entry)");
  const held = await balancesWhen(buyer, (x) => x.offeredTlc > start.offeredTlc);
  const tc = now();
  let cancelError: string | undefined;
  let cancelStatus: string | undefined;
  try {
    const r = await organizer.cancelInvoice(a.secret.paymentHash);
    cancelStatus = r.status;
  } catch (e) {
    cancelError = e instanceof FiberRpcError ? e.message : String(e);
  }
  const aPay = cancelError ? undefined : await paymentStatus(buyer, a.secret.paymentHash, ["Failed"]);
  const refundMs = ms(tc);
  const afterCancel = await balancesWhen(buyer, (x) => x.offeredTlc === start.offeredTlc);

  // Path B: lock, try a wrong preimage, then settle with the buyer's secret.
  const b = await lock("fairlock proof 1B (winning entry)");
  const wrong = newBuyerSecret().preimage;
  let wrongError: string | undefined;
  try {
    await organizer.settleInvoice(b.secret.paymentHash, wrong);
  } catch (e) {
    wrongError = e instanceof FiberRpcError ? e.message : String(e);
  }
  const ts = now();
  await organizer.settleInvoice(b.secret.paymentHash, b.secret.preimage);
  const bPay = await paymentStatus(buyer, b.secret.paymentHash, ["Success", "Failed"]);
  const settleMs = ms(ts);
  const bInvoice = await organizer.getInvoice(b.secret.paymentHash);
  const end = await balancesWhen(buyer, (x) => x.offeredTlc === start.offeredTlc && x.local < afterCancel.local);
  const fee = BigInt(bPay.fee);

  const cancelWorked = !cancelError && aPay?.status === "Failed" && afterCancel.local === start.local;
  const settleWorked =
    bPay.status === "Success" &&
    bInvoice.status === "Paid" &&
    bPay.payment_preimage === b.secret.preimage &&
    verifyPreimage(bPay.payment_preimage ?? "", b.secret.paymentHash) &&
    wrongError !== undefined &&
    afterCancel.local - end.local === PRICE + fee;

  const record = {
    proof: "p1-hold-lock",
    question: "Can a buyer-held-secret hold invoice be locked, then cancelled while held, or settled?",
    date: today(),
    network: { fiber: version, topology: "buyer -> hub -> organizer (devnet/fairlock.yml)" },
    result: (cancelWorked && settleWorked ? "pass" : "fail") as "pass" | "fail",
    price_shannons: PRICE,
    pathA_cancel_while_held: {
      payment_hash: a.secret.paymentHash,
      invoice_issue_ms: a.issuedMs,
      pay_to_held_ms: a.lockMs,
      organizer_status_while_held: "Received",
      buyer_payment_status_while_held: a.buyerStatusWhileHeld,
      buyer_local_balance_before: start.local,
      buyer_local_balance_while_held: held.local,
      buyer_amount_held_in_tlc: held.offeredTlc - start.offeredTlc,
      cancel_returned_status: cancelStatus ?? null,
      cancel_error: cancelError ?? null,
      buyer_payment_final: aPay?.status ?? null,
      cancel_to_refund_ms: refundMs,
      buyer_local_balance_after_cancel: afterCancel.local,
      refunded_in_full: afterCancel.local === start.local,
    },
    pathB_settle: {
      payment_hash: b.secret.paymentHash,
      pay_to_held_ms: b.lockMs,
      wrong_preimage_refused: wrongError !== undefined,
      wrong_preimage_error: wrongError ?? null,
      settle_to_success_ms: settleMs,
      buyer_payment_final: bPay.status,
      organizer_invoice_final: bInvoice.status,
      preimage_returned_matches_buyer_secret: bPay.payment_preimage === b.secret.preimage,
      routing_fee_shannons: fee,
      buyer_local_balance_after_settle: end.local,
      buyer_paid_total_shannons: afterCancel.local - end.local,
      buyer_paid_equals_price_plus_fee: afterCancel.local - end.local === PRICE + fee,
    },
  };
  const path = saveRun("p1-hold-lock", record);
  console.log(JSON.stringify(record, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log(`\nsaved ${path}`);
  if (record.result !== "pass") process.exit(1);
}

runProof(main);
