/**
 * Proof 15: the agent CFO pays for a poster over Fiber, on the public Fiber testnet, through the same
 * code the server runs (src/agent/tool-pay.ts for the payment, src/agent/cfo.ts for the rules).
 *
 * Stubb's node (the hub) makes a hold invoice for a poster; the organizer's node pays it.
 *   - Kept: Stubb settles with the invoice's secret. The organizer's channel goes down by the price.
 *   - Discarded: Stubb cancels the hold. The organizer's channel is back where it started.
 *   - Refused: the CFO says no (over the budget) before any invoice exists. Nothing moves.
 * Usage: npm run proof:15 (on the machine running the testnet Fiber nodes; about a minute)
 */
import { createHash, randomBytes } from "node:crypto";
import { DEFAULT_SETTINGS, mayPay, SHANNONS_PER_CKB, type Charge } from "../../src/agent/cfo.js";
import { fiberToolPay } from "../../src/agent/tool-pay.js";
import type { Hex } from "../../src/fiber/hex.js";
import { FiberClient, waitFor } from "../../src/fiber/rpc.js";
import { balances, balancesWhen, saveRun, today } from "./lib.js";

const PRICE_CKB = 1;
const PRICE = BigInt(PRICE_CKB) * SHANNONS_PER_CKB;
const stubb = new FiberClient(process.env.STUBB_TESTNET_HUB_RPC ?? "http://127.0.0.1:8401");
const organizer = new FiberClient(process.env.STUBB_TESTNET_ORGANIZER_RPC ?? "http://127.0.0.1:8402");
const pay = fiberToolPay(stubb, organizer, { priceCkb: PRICE_CKB, currency: "Fibt" });

/** One poster payment: hold it, then keep (settle) or discard (cancel). Times each step. */
async function posterPayment(keep: boolean) {
  const preimage = `0x${randomBytes(32).toString("hex")}` as Hex;
  const paymentHash = `0x${createHash("sha256").update(Buffer.from(preimage.slice(2), "hex")).digest("hex")}` as Hex;
  const t0 = Date.now();
  const invoice = await pay.hold(paymentHash, PRICE, `Stubb poster (proof 15, ${keep ? "kept" : "discarded"})`);
  await pay.pay(invoice);
  const held = await waitFor(async () => ((await pay.status(paymentHash)) === "Received" ? "Received" : undefined), 30_000, 200);
  const heldMs = Date.now() - t0;
  const t1 = Date.now();
  if (keep) await pay.settle(paymentHash, preimage);
  else await pay.cancel(paymentHash);
  const want = keep ? "Paid" : "Cancelled";
  const final = await waitFor(async () => ((await pay.status(paymentHash)) === want ? want : undefined), 30_000, 200);
  const payerSide = await waitFor(async () => {
    const p = await organizer.getPayment(paymentHash);
    return p.status === "Success" || p.status === "Failed" ? p.status : undefined;
  }, 30_000, 200);
  return { paymentHash, invoice, statusWhileHeld: held, finalInvoiceStatus: final, organizerPaymentStatus: payerSide, msToHeld: heldMs, msToFinish: Date.now() - t1 };
}

async function main() {
  const version = (await organizer.nodeInfo()).version;
  const start = await balances(organizer);
  if (start.local < 3n * PRICE) throw new Error(`the organizer's channel has ${start.local} shannons; it needs at least ${3n * PRICE} to pay for posters`);

  // 1. Kept: the payment settles, the organizer pays one poster.
  const kept = await posterPayment(true);
  const afterKeep = await balancesWhen(organizer, (b) => b.local <= start.local - PRICE && b.offeredTlc === 0n, 15_000);

  // 2. Discarded: the hold is cancelled, the CKB goes back.
  const discarded = await posterPayment(false);
  const afterDiscard = await balancesWhen(organizer, (b) => b.local === afterKeep.local && b.offeredTlc === 0n, 15_000);

  // 3. Refused: over the budget, the CFO says no before any invoice is made.
  const log: Charge[] = [{ id: "kept", at: Date.now(), kind: "poster", ckb: 49, by: "agent", why: "earlier posters", state: "settled" }];
  const verdict = mayPay({ ...DEFAULT_SETTINGS, auto: true }, log, "poster", PRICE_CKB * 5, "agent", Date.now());
  const afterRefusal = await balances(organizer);

  const checks = {
    keptPaymentWasHeldFirst: kept.statusWhileHeld === "Received",
    keptPaymentSettled: kept.finalInvoiceStatus === "Paid" && kept.organizerPaymentStatus === "Success",
    organizerPaidExactlyOnePoster: start.local - afterKeep.local === PRICE,
    discardedPaymentWasHeldFirst: discarded.statusWhileHeld === "Received",
    discardedPaymentCancelled: discarded.finalInvoiceStatus === "Cancelled" && discarded.organizerPaymentStatus === "Failed",
    discardedCkbCameBack: afterDiscard.local === afterKeep.local,
    cfoRefusedOverBudget: !verdict.ok,
    refusalMovedNothing: afterRefusal.local === afterDiscard.local,
    nothingLeftHeld: afterRefusal.offeredTlc === 0n,
  };
  const pass = Object.values(checks).every(Boolean);
  const record = {
    proof: "15",
    question: "Can the agent CFO pay for a poster over Fiber so that a kept poster is paid exactly once, a discarded one costs nothing, and a refused one never moves money?",
    date: today(),
    network: { fiber: `${version}, public Fiber testnet (Stubb organizer node -> Stubb hub node)`, topology: "Fiber: public testnet. The hub node stands for Stubb's tools; the organizer node is the payer. No devnet." },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    code: { payment: "src/agent/tool-pay.ts", rules: "src/agent/cfo.ts" },
    price: { ckb: PRICE_CKB, shannons: PRICE.toString() },
    kept,
    discarded,
    refused: { verdict, note: "budget 50 CKB, 49 already spent, asked for 5" },
    organizer_channel_shannons: { start: start.local.toString(), after_keep: afterKeep.local.toString(), after_discard: afterDiscard.local.toString(), after_refusal: afterRefusal.local.toString() },
    checks,
  };
  console.log(JSON.stringify({ checks }, null, 2));
  console.log(`\nsaved ${saveRun("p15-tool-pay-testnet", record)}`);
  process.exit(pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
