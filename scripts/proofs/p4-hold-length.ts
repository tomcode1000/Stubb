/**
 * Proof 4: how long can a Fairlock entry stay held?
 *
 * A drop's entry window must fit inside the hold. Fiber 0.10.1 documents an invoice's
 * final_expiry_delta as "minimal 16 hours, maximal 14 days". But a payment's TOTAL expiry across
 * every hop (tlc_expiry_limit) is also capped, and each hop adds its own delta. So the longest
 * hold a buyer can actually PAY through a hub is shorter than the longest invoice one can ISSUE.
 *
 * This script:
 *   1. checks which final_expiry_delta values an invoice accepts, and which short ones are payable;
 *   2. binary-searches the longest final_expiry_delta that is payable buyer -> hub -> organizer,
 *      once with the payer's default limit and once with the largest limit Fiber allows;
 *   3. pays that longest hold, reads the held TLC's expiry off the organizer's channel, then refunds.
 */
import { ckb, fromHex, toHex } from "../../src/fiber/hex.js";
import { FiberRpcError } from "../../src/fiber/rpc.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { invoiceStatus, nodes, paymentStatus, saveRun, today } from "./lib.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Fiber refuses tlc_expiry_limit >= 14 days ("expect it to less than 1209600000"). */
const MAX_PAYER_LIMIT = 14 * DAY - 1;
const { buyer, hub, organizer } = nodes;

const errText = (e: unknown) => (e instanceof FiberRpcError ? e.message : String(e)).replace(/Hash256\(0x[0-9a-f]+\)/g, "Hash256(..)");

async function issue(deltaMs: number) {
  const secret = newBuyerSecret();
  const inv = await organizer.newHoldInvoice({ amount: ckb(1), paymentHash: secret.paymentHash, finalExpiryDeltaMs: deltaMs, expirySeconds: 3600 });
  return { secret, invoice: inv.invoice_address };
}

/** Pays a hold invoice with this delta; if it gets held, returns the held state (caller must cancel). */
async function payable(deltaMs: number, payerLimit?: number) {
  let issued: Awaited<ReturnType<typeof issue>>;
  try {
    issued = await issue(deltaMs);
  } catch (e) {
    return { ok: false as const, stage: "issue" as const, error: errText(e) };
  }
  const { secret, invoice } = issued;
  try {
    await buyer.sendPayment(invoice, payerLimit ? { tlc_expiry_limit: toHex(payerLimit) } : {});
    await invoiceStatus(organizer, secret.paymentHash, "Received", 15_000);
    return { ok: true as const, secret };
  } catch (e) {
    return { ok: false as const, stage: "pay" as const, error: errText(e) };
  }
}

async function cancel(hash: `0x${string}`) {
  await organizer.cancelInvoice(hash);
  await paymentStatus(buyer, hash, ["Failed"]);
}

/** Longest payable delta to the nearest hour, between 16 h and 14 d. */
async function longestPayable(payerLimit?: number) {
  let lo = 16; // hours, known payable (checked below)
  let hi = 14 * 24 + 1; // hours, an upper bound that is not payable
  const first = await payable(lo * HOUR, payerLimit);
  if (!first.ok) return { longest_hours: null, error_at_16h: first.error, tries: 1 };
  await cancel(first.secret.paymentHash);
  let tries = 1;
  let lastError = "";
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const r = await payable(mid * HOUR, payerLimit);
    tries++;
    if (r.ok) {
      await cancel(r.secret.paymentHash);
      lo = mid;
    } else {
      lastError = r.error;
      hi = mid;
    }
  }
  return { longest_hours: lo, longest_days: Math.round((lo / 24) * 100) / 100, first_refused_hours: hi, refusal: lastError, tries };
}

async function main() {
  const version = (await organizer.nodeInfo()).version;
  const hubDeltas = [...new Set((await hub.listChannels()).channels.map((c) => Number(fromHex(c.tlc_expiry_delta as string)) / HOUR))];

  // 1. Which invoices can be issued at all.
  const edges = [];
  for (const deltaMs of [15 * HOUR, 16 * HOUR, 7 * DAY, 14 * DAY, 15 * DAY]) {
    try {
      await issue(deltaMs);
      edges.push({ final_expiry_delta_hours: deltaMs / HOUR, issued: true, error: null });
    } catch (e) {
      edges.push({ final_expiry_delta_hours: deltaMs / HOUR, issued: false, error: errText(e) });
    }
  }
  const expectedIssue: Record<number, boolean> = { 15: false, 16: true, 168: true, 336: true, 360: false };
  const differsFromDocs = edges.filter((e) => expectedIssue[e.final_expiry_delta_hours] !== e.issued).map((e) => `${e.final_expiry_delta_hours} h`);

  // Short holds: a drop that closes in 2 hours should not lock buyers' money for 16.
  const shortHolds = [];
  for (const minutes of [60, 159, 160, 240, 900, 960]) {
    const r = await payable(minutes * 60_000);
    if (r.ok) await cancel(r.secret.paymentHash);
    shortHolds.push({ final_expiry_delta_minutes: minutes, payable: r.ok, refused_at: r.ok ? null : r.stage, error: r.ok ? null : r.error });
  }

  // Can a limit of 14 days be passed at all?
  let limitAt14d: string | null = null;
  try {
    const { invoice } = await issue(16 * HOUR);
    await buyer.sendPayment(invoice, { tlc_expiry_limit: toHex(14 * DAY) });
  } catch (e) {
    limitAt14d = errText(e);
  }

  // 2. Longest payable hold through one hub.
  const withDefault = await longestPayable();
  const withMax = await longestPayable(MAX_PAYER_LIMIT);

  // 3. Pay the longest hold and read its TLC expiry at the organizer.
  let observed: Record<string, unknown> | null = null;
  if (withMax.longest_hours) {
    const sentAt = Date.now();
    const r = await payable(withMax.longest_hours * HOUR, MAX_PAYER_LIMIT);
    if (r.ok) {
      const tlcs = (await organizer.listChannels()).channels.flatMap((c) => (c.pending_tlcs as Array<Record<string, unknown>>) ?? []);
      const tlc = tlcs.find((t) => JSON.stringify(t).includes(r.secret.paymentHash.slice(2))) ?? tlcs[0] ?? null;
      const expiry = tlc && typeof tlc.expiry === "string" ? Number(fromHex(tlc.expiry)) : null;
      observed = {
        held_tlc: tlc,
        expiry_unix_ms: expiry,
        hold_lasts_hours_from_payment: expiry ? Math.round(((expiry - sentAt) / HOUR) * 10) / 10 : null,
      };
      await cancel(r.secret.paymentHash);
      observed.refunded_after_reading = true;
    }
  }

  const pass = edges.some((e) => e.issued) && withDefault.longest_hours !== null && withMax.longest_hours !== null && observed !== null;
  const record = {
    proof: "p4-hold-length",
    question: "What is the longest hold a buyer can actually pay through a hub, and how long does it really lock?",
    date: today(),
    network: { fiber: version, topology: "buyer -> hub -> organizer", hub_tlc_expiry_delta_hours: hubDeltas },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    invoice_issue_edges: edges,
    documented_range: "16 h to 14 days (Fiber 0.10.1 RPC docs, new_invoice.final_expiry_delta)",
    issue_results_that_differ_from_docs: differsFromDocs,
    short_holds_payable: shortHolds,
    payer_limit_of_exactly_14d: limitAt14d ?? "accepted",
    longest_payable_with_default_payer_limit: withDefault,
    longest_payable_with_max_payer_limit: { payer_limit_ms: MAX_PAYER_LIMIT, ...withMax },
    longest_hold_observed: observed,
  };
  console.log(JSON.stringify(record, null, 2));
  console.log(`\nsaved ${saveRun("p4-hold-length", record)}`);
  if (!pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
