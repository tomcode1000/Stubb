/** Shared helpers for the proof scripts: devnet clients, timing, and saving run records. */
import { mkdirSync, writeFileSync } from "node:fs";
import { FiberClient, waitFor, type InvoiceStatus, type PaymentStatus } from "../../src/fiber/rpc.js";
import type { Hex } from "../../src/fiber/hex.js";

export const nodes = {
  buyer: new FiberClient(process.env.STUBB_BUYER_RPC ?? "http://127.0.0.1:8300"),
  hub: new FiberClient(process.env.STUBB_HUB_RPC ?? "http://127.0.0.1:8301"),
  organizer: new FiberClient(process.env.STUBB_ORGANIZER_RPC ?? "http://127.0.0.1:8302"),
};

export const now = (): number => performance.now();
export const ms = (start: number): number => Math.round((performance.now() - start) * 10) / 10;

export function invoiceStatus(client: FiberClient, hash: Hex, want: InvoiceStatus, timeoutMs = 20_000): Promise<InvoiceStatus> {
  return waitFor(async () => {
    const r = await client.getInvoice(hash);
    return r.status === want ? r.status : undefined;
  }, timeoutMs, 20);
}

export function paymentStatus(client: FiberClient, hash: Hex, want: PaymentStatus[], timeoutMs = 20_000) {
  return waitFor(async () => {
    const r = await client.getPayment(hash).catch(() => undefined);
    return r && want.includes(r.status) ? r : undefined;
  }, timeoutMs, 20);
}

export interface Balances {
  /** Spendable balance on our side of every channel, in shannons. */
  local: bigint;
  /** Money we have sent but that is still held in a TLC (not yet ours, not yet theirs). */
  offeredTlc: bigint;
}

/** Sums a node's channel balances (shannons). */
export async function balances(client: FiberClient): Promise<Balances> {
  const { channels } = await client.listChannels();
  return channels.reduce<Balances>(
    (sum, c) => ({
      local: sum.local + BigInt(c.local_balance as string),
      offeredTlc: sum.offeredTlc + BigInt(c.offered_tlc_balance as string),
    }),
    { local: 0n, offeredTlc: 0n },
  );
}

/** The channel commitment updates a moment after a payment reports its final status: wait for it. */
export function balancesWhen(client: FiberClient, ok: (b: Balances) => boolean, timeoutMs = 10_000): Promise<Balances> {
  return waitFor(async () => {
    const b = await balances(client);
    return ok(b) ? b : undefined;
  }, timeoutMs, 20);
}

export interface RunRecord {
  proof: string;
  question: string;
  date: string;
  network: { fiber: string; topology: string };
  result: "pass" | "fail";
  [key: string]: unknown;
}

/** Writes docs/runs/<date>-<slug>.json and returns the path. Never put keys or passwords in a record. */
export function saveRun(slug: string, record: RunRecord): string {
  mkdirSync("docs/runs", { recursive: true });
  const path = `docs/runs/${record.date}-${slug}.json`;
  writeFileSync(path, `${JSON.stringify(record, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`);
  return path;
}

export const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * Cancels every invoice whose payment is still held at the organizer, so the buyer's money goes back.
 * A proof that crashes mid-way can leave a hold behind, and Fiber keeps it until it expires (up to
 * ~14 days), which skews the next run. Returns how many holds were released.
 */
export async function releaseHeld(): Promise<number> {
  const { channels } = await nodes.organizer.listChannels();
  const held = new Set<Hex>();
  for (const c of channels) {
    for (const t of (c.pending_tlcs as Array<{ payment_hash: Hex; status: Record<string, string> }>) ?? []) {
      if (t.status.Inbound === "Committed") held.add(t.payment_hash);
    }
  }
  let released = 0;
  for (const hash of held) {
    const ok = await nodes.organizer.cancelInvoice(hash).then(() => true, () => false);
    if (ok) released++;
  }
  if (released) await balancesWhen(nodes.buyer, (b) => b.offeredTlc === 0n, 30_000).catch(() => undefined);
  return released;
}

/** Runs a proof: releases leftovers first, and again if the proof throws, then exits non-zero. */
export function runProof(main: () => Promise<void>): void {
  releaseHeld()
    .then((n) => n && console.log(`released ${n} leftover hold(s) from earlier runs`))
    .then(main)
    .catch(async (e: unknown) => {
      console.error(e);
      await releaseHeld().catch(() => 0);
      process.exit(1);
    });
}

/**
 * The newest Bitcoin block (height + hash), for the draw. Tries mempool.space, then blockstream.info,
 * a few times each: one dropped connection must not abort a drop that already holds payments.
 */
export async function bitcoinTip(attempts = 3): Promise<{ height: number; hash: Hex; source: string }> {
  const sources = ["https://mempool.space/api", "https://blockstream.info/api"];
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    for (const base of sources) {
      try {
        const hash = (await (await fetch(`${base}/blocks/tip/hash`)).text()).trim();
        const height = Number(await (await fetch(`${base}/blocks/tip/height`)).text());
        if (!/^[0-9a-f]{64}$/.test(hash) || !Number.isInteger(height)) throw new Error(`unexpected tip from ${base}: ${hash.slice(0, 80)}`);
        return { height, hash: `0x${hash}`, source: new URL(base).host };
      } catch (e) {
        last = e;
      }
    }
    await new Promise((r) => setTimeout(r, 1_000 * (i + 1)));
  }
  throw last;
}
