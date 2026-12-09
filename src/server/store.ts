/**
 * Everything the server must not lose on a restart, in one SQLite file (Node's built-in node:sqlite):
 * each drop as the engine holds it, its secret seed and organizer key hash, and each entry's hub state.
 * Records are JSON with bigints kept exact as {"$big": "..."}.
 */
import { DatabaseSync } from "node:sqlite";
import type { Drop } from "../drop/engine.js";
import type { HubEntry } from "../hub/hub.js";

const encode = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? { $big: x.toString() } : x));
const decode = <T>(s: string): T => JSON.parse(s, (_k, x) => (x && typeof x === "object" && typeof x.$big === "string" && Object.keys(x).length === 1 ? BigInt(x.$big) : x));

/** What the server keeps about a drop besides the engine's own record. */
export interface DropMeta {
  seed: `0x${string}`;
  organizerKeyHash: string;
  /** The ticket price the organizer set. */
  priceUsdt: bigint;
  /** The 3% ticket guarantee on that price, and who pays it. Absent on drops made before it existed. */
  guaranteeUsdt?: bigint;
  guaranteePaidBy?: "buyer" | "organizer";
  ticketKind: string;
  /** Printed on the ticket. */
  date?: string;
  venue?: string;
  /** How long a winner has to claim; the ticket lock's timeout is set from it. */
  claimWindowMs: number;
  createdAt: number;
}

export interface DoorCheckin {
  pubkey: `0x${string}`;
  position: number;
  tx: unknown;
  message: `0x${string}`;
  signed?: unknown;
}

export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS drops (id TEXT PRIMARY KEY, drop_json TEXT NOT NULL, meta_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS hub_entries (payment_hash TEXT PRIMARY KEY, drop_id TEXT NOT NULL, json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS hub_entries_drop ON hub_entries (drop_id);
      CREATE TABLE IF NOT EXISTS door (payment_hash TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS checkins (ticket_ref TEXT PRIMARY KEY, drop_id TEXT NOT NULL, tx_hash TEXT NOT NULL, at INTEGER NOT NULL);
    `);
  }

  saveDrop(d: Drop, meta?: DropMeta): void {
    if (meta) this.db.prepare("INSERT INTO drops (id, drop_json, meta_json) VALUES (?, ?, ?)").run(d.id, encode(d), encode(meta));
    else this.db.prepare("UPDATE drops SET drop_json = ? WHERE id = ?").run(encode(d), d.id);
  }

  drops(): Drop[] {
    return (this.db.prepare("SELECT drop_json FROM drops").all() as { drop_json: string }[]).map((r) => decode<Drop>(r.drop_json));
  }

  meta(id: string): DropMeta | undefined {
    const r = this.db.prepare("SELECT meta_json FROM drops WHERE id = ?").get(id) as { meta_json: string } | undefined;
    return r ? decode<DropMeta>(r.meta_json) : undefined;
  }

  saveEntry(e: HubEntry): void {
    this.db.prepare("INSERT INTO hub_entries (payment_hash, drop_id, json) VALUES (?, ?, ?) ON CONFLICT(payment_hash) DO UPDATE SET json = excluded.json").run(e.paymentHash, e.dropId, encode(e));
  }

  entry(paymentHash: string): HubEntry | undefined {
    const r = this.db.prepare("SELECT json FROM hub_entries WHERE payment_hash = ?").get(paymentHash) as { json: string } | undefined;
    return r ? decode<HubEntry>(r.json) : undefined;
  }

  /** Entries the hub still has work on. */
  openEntries(): HubEntry[] {
    return (this.db.prepare("SELECT json FROM hub_entries").all() as { json: string }[]).map((r) => decode<HubEntry>(r.json)).filter((e) => e.stage === "awaiting" || e.stage === "fiber-paid");
  }

  /** A holder's check-in, prepared for them to sign and then signed (kept until the gate scans their code). */
  saveDoor(paymentHash: string, d: DoorCheckin): void {
    this.db.prepare("INSERT INTO door (payment_hash, json) VALUES (?, ?) ON CONFLICT(payment_hash) DO UPDATE SET json = excluded.json").run(paymentHash, encode(d));
  }

  door(paymentHash: string): DoorCheckin | undefined {
    const r = this.db.prepare("SELECT json FROM door WHERE payment_hash = ?").get(paymentHash) as { json: string } | undefined;
    return r ? decode<DoorCheckin>(r.json) : undefined;
  }

  /** Records a ticket used at the gate. Returns false if it was already used. */
  checkIn(dropId: string, ticketRef: string, txHash: string, at: number): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO checkins (ticket_ref, drop_id, tx_hash, at) VALUES (?, ?, ?, ?)").run(ticketRef, dropId, txHash, at).changes === 1;
  }

  /** When a ticket was used at the gate, if it was. */
  checkinAt(ticketRef: string): number | undefined {
    const r = this.db.prepare("SELECT at FROM checkins WHERE ticket_ref = ?").get(ticketRef) as { at: number } | undefined;
    return r?.at;
  }

  checkedIn(dropId: string): Set<string> {
    return new Set((this.db.prepare("SELECT ticket_ref FROM checkins WHERE drop_id = ?").all(dropId) as { ticket_ref: string }[]).map((r) => r.ticket_ref));
  }

  close(): void {
    this.db.close();
  }
}
