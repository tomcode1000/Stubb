/**
 * Proof 3: many entries held at once, then refunded together.
 *
 * Usage: tsx scripts/proofs/p3-mass-refund.ts <entries> <label>
 * Every entry is its own buyer secret and hold invoice. All are paid in parallel, then every
 * entry that reached "Received" is cancelled in parallel (a sold-out drop's losers). We record
 * how many could be held at once, how long the refund took, and that every coin came back.
 */
import { ckb, toHex } from "../../src/fiber/hex.js";
import { FiberRpcError } from "../../src/fiber/rpc.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { balances, balancesWhen, ms, nodes, now, saveRun, today } from "./lib.js";

const ENTRIES = Number(process.argv[2] ?? 500);
const LABEL = process.argv[3] ?? "default-channels";
const PRICE = ckb(2);
const { buyer, organizer } = nodes;

function percentile(values: number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
}

async function main() {
  const version = (await organizer.nodeInfo()).version;
  const channels = (await organizer.listChannels()).channels.length;
  const start = await balances(buyer);
  const secrets = Array.from({ length: ENTRIES }, () => newBuyerSecret());

  const t0 = now();
  const invoices = await Promise.all(
    secrets.map((s, i) => organizer.newHoldInvoice({ amount: PRICE, paymentHash: s.paymentHash, description: `p3 entry ${i}`, expirySeconds: 3600 })),
  );
  const issueMs = ms(t0);

  const sendErrors: Record<string, number> = {};
  const t1 = now();
  const failed = new Set<number>();
  await Promise.all(
    invoices.map((inv, i) =>
      buyer.sendPayment(inv.invoice_address, { timeout: toHex(120) }).catch((e) => {
        const key = e instanceof FiberRpcError ? e.message.replace(/0x[0-9a-f]+/g, "0x..") : String(e);
        sendErrors[key] = (sendErrors[key] ?? 0) + 1;
        failed.add(i);
      }),
    ),
  );

  // Wait until every entry is either held at the organizer or failed at the buyer.
  const lockedAt = new Map<number, number>();
  const deadline = Date.now() + 120_000;
  while (lockedAt.size + failed.size < ENTRIES && Date.now() < deadline) {
    await Promise.all(
      secrets.map(async (s, i) => {
        if (lockedAt.has(i) || failed.has(i)) return;
        const inv = await organizer.getInvoice(s.paymentHash);
        if (inv.status === "Received") return void lockedAt.set(i, ms(t1));
        const pay = await buyer.getPayment(s.paymentHash).catch(() => undefined);
        if (pay?.status === "Failed") failed.add(i);
      }),
    );
    await new Promise((r) => setTimeout(r, 100));
  }
  const allSettledMs = ms(t1);
  const held = [...lockedAt.keys()];
  const heldBalances = await balances(buyer);
  const failReasons: Record<string, number> = {};
  for (const i of failed) {
    const pay = await buyer.getPayment(secrets[i]!.paymentHash).catch(() => undefined);
    if (!pay) continue;
    const key = (pay.failed_error ?? "unknown").replace(/0x[0-9a-f]+/g, "0x..");
    failReasons[key] = (failReasons[key] ?? 0) + 1;
  }

  // Mass refund: cancel every held entry at once.
  const t2 = now();
  const cancelErrors = (await Promise.all(held.map((i) => organizer.cancelInvoice(secrets[i]!.paymentHash).then(() => 0, () => 1)))).reduce<number>((a, b) => a + b, 0);
  const refundedAt: number[] = [];
  const pending = new Set(held);
  const refundDeadline = Date.now() + 120_000;
  while (pending.size > 0 && Date.now() < refundDeadline) {
    await Promise.all(
      [...pending].map(async (i) => {
        const pay = await buyer.getPayment(secrets[i]!.paymentHash);
        if (pay.status === "Failed") {
          pending.delete(i);
          refundedAt.push(ms(t2));
        }
      }),
    );
    if (pending.size) await new Promise((r) => setTimeout(r, 50));
  }
  const refundAllMs = ms(t2);
  const end = await balancesWhen(buyer, (b) => b.offeredTlc === 0n, 60_000).catch(() => balances(buyer));
  const restored = end.local === start.local;
  const pass = held.length > 0 && pending.size === 0 && cancelErrors === 0 && restored;

  const record = {
    proof: "p3-mass-refund",
    run: LABEL,
    question: `How many entries can be held at once on this topology, and can they all be refunded together?`,
    date: today(),
    network: { fiber: version, topology: "buyer -> hub -> organizer (devnet/fairlock.yml)", organizer_channels: channels },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    entries_attempted: ENTRIES,
    price_shannons: PRICE,
    issue_all_invoices_ms: issueMs,
    held_at_once: held.length,
    failed_before_hold: failed.size,
    unresolved_at_deadline: ENTRIES - held.length - failed.size,
    send_errors: sendErrors,
    failure_reasons: failReasons,
    time_to_hold_ms: held.length ? { p50: percentile([...lockedAt.values()], 50), p95: percentile([...lockedAt.values()], 95), max: Math.max(...lockedAt.values()) } : null,
    pay_phase_total_ms: allSettledMs,
    buyer_held_in_tlcs_shannons: heldBalances.offeredTlc,
    cancel_rpc_errors: cancelErrors,
    refund_ms: refundedAt.length ? { p50: percentile(refundedAt, 50), p95: percentile(refundedAt, 95), all_refunded: refundAllMs } : null,
    still_pending_after_refund: pending.size,
    buyer_balance_restored_exactly: restored,
  };
  console.log(JSON.stringify(record, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log(`\nsaved ${saveRun(`p3-mass-refund-${LABEL}`, record)}`);
  if (!pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
