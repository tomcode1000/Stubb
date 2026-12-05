/**
 * Proof 2: a buyer bids for 10 tickets as 10 hold payments; they win 4.
 * The organizer settles 4 and cancels 6, all at once. The buyer must pay for exactly 4.
 */
import { ckb } from "../../src/fiber/hex.js";
import { planTranches, splitTranches, trancheCost } from "../../src/drop/tranche.js";
import { balances, balancesWhen, invoiceStatus, ms, nodes, now, paymentStatus, saveRun, today, runProof } from "./lib.js";

const UNIT = ckb(10);
const QUANTITY = 10;
const WON = 4;
const { buyer, organizer } = nodes;

async function main() {
  const version = (await organizer.nodeInfo()).version;
  const start = await balances(buyer);
  const tranches = planTranches(QUANTITY, UNIT);

  const t0 = now();
  const invoices = await Promise.all(
    tranches.map((t) => organizer.newHoldInvoice({ amount: t.amount, paymentHash: t.paymentHash, description: `p2 tranche ${t.index}`, expirySeconds: 3600 })),
  );
  const issueMs = ms(t0);

  const t1 = now();
  await Promise.all(invoices.map((inv) => buyer.sendPayment(inv.invoice_address)));
  await Promise.all(tranches.map((t) => invoiceStatus(organizer, t.paymentHash, "Received", 60_000)));
  const allHeldMs = ms(t1);
  const held = await balancesWhen(buyer, (b) => b.offeredTlc > start.offeredTlc);

  const { settle, cancel } = splitTranches(tranches, WON);
  const t2 = now();
  await Promise.all([
    ...settle.map((t) => organizer.settleInvoice(t.paymentHash, t.preimage)),
    ...cancel.map((t) => organizer.cancelInvoice(t.paymentHash)),
  ]);
  const settled = await Promise.all(settle.map((t) => paymentStatus(buyer, t.paymentHash, ["Success", "Failed"], 60_000)));
  const cancelled = await Promise.all(cancel.map((t) => paymentStatus(buyer, t.paymentHash, ["Success", "Failed"], 60_000)));
  const resolveMs = ms(t2);
  const end = await balancesWhen(buyer, (b) => b.offeredTlc === start.offeredTlc && b.local < start.local);

  const fees = settled.reduce((s, p) => s + BigInt(p.fee), 0n);
  const paid = start.local - end.local;
  const expected = trancheCost(UNIT, WON) + fees;
  const pass =
    settled.every((p) => p.status === "Success") &&
    cancelled.every((p) => p.status === "Failed") &&
    paid === expected &&
    held.offeredTlc - start.offeredTlc >= UNIT * BigInt(QUANTITY);

  const record = {
    proof: "p2-tranches",
    question: "Can one buyer's 10 tranche payments be held, then exactly 4 settled and 6 cancelled?",
    date: today(),
    network: { fiber: version, topology: "buyer -> hub -> organizer (devnet/fairlock.yml)" },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    unit_price_shannons: UNIT,
    tranches_bid: QUANTITY,
    tranches_won: WON,
    issue_10_invoices_ms: issueMs,
    pay_to_all_10_held_ms: allHeldMs,
    buyer_held_in_tlcs_shannons: held.offeredTlc - start.offeredTlc,
    resolve_settle_4_cancel_6_ms: resolveMs,
    settled: settle.map((t, i) => ({ index: t.index, payment_hash: t.paymentHash, status: settled[i]!.status })),
    cancelled: cancel.map((t, i) => ({ index: t.index, payment_hash: t.paymentHash, status: cancelled[i]!.status })),
    routing_fees_shannons: fees,
    buyer_paid_shannons: paid,
    expected_4_x_price_plus_fees_shannons: expected,
    buyer_paid_exactly_for_4: paid === expected,
  };
  console.log(JSON.stringify(record, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log(`\nsaved ${saveRun("p2-tranches", record)}`);
  if (!pass) process.exit(1);
}

runProof(main);
