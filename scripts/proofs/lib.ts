/** Shared helpers for the proof scripts: devnet clients, timing, and saving run records. */
import { mkdirSync, writeFileSync } from "node:fs";
import { FiberClient, waitFor, type InvoiceStatus, type PaymentStatus } from "../../src/fiber/rpc.js";
import type { Hex } from "../../src/fiber/hex.js";

export const nodes = {
  buyer: new FiberClient(process.env.FAIRLOCK_BUYER_RPC ?? "http://127.0.0.1:8300"),
  hub: new FiberClient(process.env.FAIRLOCK_HUB_RPC ?? "http://127.0.0.1:8301"),
  organizer: new FiberClient(process.env.FAIRLOCK_ORGANIZER_RPC ?? "http://127.0.0.1:8302"),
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
