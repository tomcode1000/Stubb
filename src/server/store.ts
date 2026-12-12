/**
 * Everything the server must not lose on a restart, in one SQLite file (Node's built-in node:sqlite):
 * each drop as the engine holds it, its secret seed and organizer key hash, and each entry's hub state.
 * Records are JSON with bigints kept exact as {"$big": "..."}.
 */
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Drop } from "../drop/engine.js";
import type { HubEntry } from "../hub/hub.js";
import type { StoredPasskey } from "./passkeys.js";
import type { CfoSettings, Charge } from "../agent/cfo.js";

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
  /** AI background art for the ticket's main panel, checked by src/studio/svg.ts. Absent: the theme's own art. */
  art?: string;
  /** Printed on the ticket. */
  date?: string;
  venue?: string;
  /** How long a winner has to claim; the ticket lock's timeout is set from it. */
  claimWindowMs: number;
  /** The Bitcoin block whose hash the draw uses: the first mined after entries closed (tip at close + 1). */
  drawHeight?: number;
  createdAt: number;
  /** The organizer account that published it (signed in with a passkey). Drops made with only a key have none. */
  ownerId?: string;
}

/** A poster the organizer made for a drop. The drawn photo is kept beside it; kept posters also keep their exact PNGs. */
export interface PosterRecord {
  id: string;
  dropId: string;
  /** Who made it: the signed-in account, or "key:<drop>" for an organizer using the drop's key. */
  maker: string;
  prompt: string;
  promptBy: "agent" | "template";
  framing: string;
  /** The look the organizer asked for, if any. */
  look?: string;
  quality: "draft" | "final";
  seed: number;
  model: string;
  mime: "image/jpeg" | "image/png";
  createdAt: number;
  /** Set once the organizer keeps it: the SHA-256 of each finished PNG. */
  kept?: { at: number; story: string; square: string };
  /** The CFO charge that paid for it (finals, when payments are connected). */
  chargeId?: string;
  /** Who asked for it: the organizer, or the agent on its own. */
  by?: "agent" | "organizer";
  /** Set when the organizer discarded it (its held payment is cancelled). */
  discardedAt?: number;
}

/** A drop's CFO: the organizer's spending rules, every charge, and each held charge's secret (never shown). */
export interface CfoRecord { settings: CfoSettings; log: Charge[]; secrets: Record<string, string> }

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
      CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS posters (id TEXT PRIMARY KEY, drop_id TEXT NOT NULL, maker TEXT NOT NULL, created_at INTEGER NOT NULL, json TEXT NOT NULL, image BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS poster_files (fingerprint TEXT PRIMARY KEY, poster_id TEXT NOT NULL, size TEXT NOT NULL, png BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS cfo (drop_id TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS vaults (account_id TEXT PRIMARY KEY, box TEXT NOT NULL, updated_at INTEGER NOT NULL);
    `);
  }

  saveDrop(d: Drop, meta?: DropMeta): void {
    if (meta) this.db.prepare("INSERT INTO drops (id, drop_json, meta_json) VALUES (?, ?, ?)").run(d.id, encode(d), encode(meta));
    else this.db.prepare("UPDATE drops SET drop_json = ? WHERE id = ?").run(encode(d), d.id);
  }

  /** Records what is decided after publishing (the draw's Bitcoin block). */
  updateMeta(id: string, meta: DropMeta): void {
    this.db.prepare("UPDATE drops SET meta_json = ? WHERE id = ?").run(encode(meta), id);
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

  // ---------- organizer accounts ----------

  createAccount(id: string, name: string, at: number): void {
    this.db.prepare("INSERT INTO accounts (id, name, created_at) VALUES (?, ?, ?)").run(id, name, at);
  }

  account(id: string): { id: string; name: string } | undefined {
    return this.db.prepare("SELECT id, name FROM accounts WHERE id = ?").get(id) as { id: string; name: string } | undefined;
  }

  savePasskey(p: StoredPasskey): void {
    this.db.prepare("INSERT INTO passkeys (id, account_id, json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json").run(p.id, p.accountId, JSON.stringify(p));
  }

  passkey(id: string): StoredPasskey | undefined {
    const r = this.db.prepare("SELECT json FROM passkeys WHERE id = ?").get(id) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as StoredPasskey) : undefined;
  }

  saveSession(tokenHash: string, accountId: string, expiresAt: number): void {
    this.db.prepare("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)").run(tokenHash, accountId, expiresAt);
  }

  /** The account a session belongs to, if it has not expired. */
  session(tokenHash: string, now: number): string | undefined {
    const r = this.db.prepare("SELECT account_id, expires_at FROM sessions WHERE token_hash = ?").get(tokenHash) as { account_id: string; expires_at: number } | undefined;
    return r && r.expires_at > now ? r.account_id : undefined;
  }

  endSession(tokenHash: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }

  /** A buyer's tickets, encrypted in their browser with a key only their passkey makes. Stubb can't read it. */
  saveVault(accountId: string, box: string, at: number): void {
    this.db.prepare("INSERT INTO vaults (account_id, box, updated_at) VALUES (?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET box = excluded.box, updated_at = excluded.updated_at").run(accountId, box, at);
  }

  vault(accountId: string): { box: string; updatedAt: number } | undefined {
    const r = this.db.prepare("SELECT box, updated_at FROM vaults WHERE account_id = ?").get(accountId) as { box: string; updated_at: number } | undefined;
    return r ? { box: r.box, updatedAt: r.updated_at } : undefined;
  }

  /** Drops an account published. */
  savePoster(r: PosterRecord, image: Buffer): void {
    this.db.prepare("INSERT INTO posters (id, drop_id, maker, created_at, json, image) VALUES (?, ?, ?, ?, ?, ?)").run(r.id, r.dropId, r.maker, r.createdAt, JSON.stringify(r), image);
  }

  updatePoster(r: PosterRecord): void {
    this.db.prepare("UPDATE posters SET json = ? WHERE id = ?").run(JSON.stringify(r), r.id);
  }

  poster(id: string): { record: PosterRecord; image: Buffer } | undefined {
    const r = this.db.prepare("SELECT json, image FROM posters WHERE id = ?").get(id) as { json: string; image: Uint8Array } | undefined;
    return r ? { record: JSON.parse(r.json) as PosterRecord, image: Buffer.from(r.image) } : undefined;
  }

  /** A drop's posters, newest first. */
  postersOf(dropId: string): PosterRecord[] {
    return (this.db.prepare("SELECT json FROM posters WHERE drop_id = ? ORDER BY created_at DESC").all(dropId) as { json: string }[]).map((r) => JSON.parse(r.json) as PosterRecord);
  }

  /** How many posters of this quality a maker has drawn since a moment (for the daily limit). */
  postersMadeSince(maker: string, since: number, quality: PosterRecord["quality"]): number {
    return (this.db.prepare("SELECT json FROM posters WHERE maker = ? AND created_at >= ?").all(maker, since) as { json: string }[]).filter((r) => (JSON.parse(r.json) as PosterRecord).quality === quality).length;
  }

  savePosterFile(fingerprint: string, posterId: string, size: string, png: Buffer): void {
    this.db.prepare("INSERT OR IGNORE INTO poster_files (fingerprint, poster_id, size, png) VALUES (?, ?, ?, ?)").run(fingerprint, posterId, size, png);
  }

  posterFile(fingerprint: string): { posterId: string; size: string; png: Buffer } | undefined {
    const r = this.db.prepare("SELECT poster_id, size, png FROM poster_files WHERE fingerprint = ?").get(fingerprint) as { poster_id: string; size: string; png: Uint8Array } | undefined;
    return r ? { posterId: r.poster_id, size: r.size, png: Buffer.from(r.png) } : undefined;
  }

  cfo(dropId: string): CfoRecord | undefined {
    const r = this.db.prepare("SELECT json FROM cfo WHERE drop_id = ?").get(dropId) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as CfoRecord) : undefined;
  }

  saveCfo(dropId: string, c: CfoRecord): void {
    this.db.prepare("INSERT INTO cfo (drop_id, json) VALUES (?, ?) ON CONFLICT(drop_id) DO UPDATE SET json = excluded.json").run(dropId, JSON.stringify(c));
  }

  /** Drops that have CFO settings. */
  cfoDrops(): string[] {
    return (this.db.prepare("SELECT drop_id FROM cfo").all() as { drop_id: string }[]).map((r) => r.drop_id);
  }

  dropsOwnedBy(accountId: string): string[] {
    return (this.db.prepare("SELECT id, meta_json FROM drops").all() as { id: string; meta_json: string }[]).filter((r) => decode<DropMeta>(r.meta_json).ownerId === accountId).map((r) => r.id);
  }

  /** A random server secret, made once and kept (gate keys are derived from it). */
  secret(): Buffer {
    const r = this.db.prepare("SELECT v FROM settings WHERE k = 'secret'").get() as { v: string } | undefined;
    if (r) return Buffer.from(r.v, "hex");
    const v = randomBytes(32);
    this.db.prepare("INSERT INTO settings (k, v) VALUES ('secret', ?)").run(v.toString("hex"));
    return v;
  }

  close(): void {
    this.db.close();
  }
}
