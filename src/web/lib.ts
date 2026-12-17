/**
 * The web app's plumbing: the API, what this device keeps (the buyer's secrets and key, organizer keys),
 * signing with the device key, and money and time formatting. No framework: pages are HTML strings.
 */
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { CURRENCIES, currencyFor, type Currency } from "../money/rates.js";

export type Hex = `0x${string}`;

// ---------- API ----------

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; key?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(opts.key ? { authorization: `Bearer ${opts.key}` } : {}) },
      ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
    });
  } catch {
    throw new ApiError(0, "You're offline, or Stubb can't be reached. Check your connection and try again.");
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (out as { error?: string }).error ?? `request failed (${res.status})`);
  return out as T;
}

/** A drop as GET /api/drops/:id returns it. */
export interface PublicDrop {
  id: string;
  name: string;
  kind: string;
  phase: "open" | "closed" | "drawn" | "done" | "cancelled";
  /** "instant": first come, first served; "draw": a fair draw. */
  mode: "instant" | "draw";
  /** Instant sales only: tickets sold, and tickets still on sale. */
  sold?: number;
  left?: number;
  /** The Bitcoin block the draw uses: the first mined after entries closed. */
  drawBlock?: number;
  tickets: number;
  waitlist: number;
  date?: string;
  venue?: string;
  claimWindowHours: number;
  maxEntries: number;
  priceUsdt: string;
  checkout: { ticket: string; guarantee: string; total: string; guaranteePaidBy: "buyer" | "organizer" };
  entries: number;
  odds: string;
  opensAt: number;
  closesAt: number;
  seedCommitment: Hex;
  promoters: string[];
  /** The organizer's latest kept poster, when there is one. */
  poster?: { story: string; square: string };
  draw?: { seed: Hex; blockHash: Hex; entryListHash: Hex; drawSeed: Hex; winners: Hex[]; waitlist: Hex[]; entries?: Hex[] };
}

export interface EntryStatus {
  dropId: string;
  method: "wallet" | "address" | "ckb";
  payment: "awaiting" | "fiber-paid" | "claimed" | "refunded" | "lapsed";
  entry?: "invoiced" | "held" | "unpaid" | "lost" | "won" | "waitlist" | "ticket" | "paid" | "expired" | "refunded";
  ticketNo?: number;
  ticketRef?: string;
  depositAddress?: string;
  payTo?: string;
  amountCkb?: string;
  claimBy?: number;
  /** The agent's reminder: the claim window is nearly over. */
  remind?: boolean;
  waitlistPosition?: number;
  usedAt?: number;
  note?: string;
  txs: Partial<Record<"deposit" | "claim" | "refund", Hex>>;
}

// ---------- what this device keeps ----------

const read = <T>(k: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "") as T;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

/** One entry this device made. The preimage is the buyer's secret: it claims the ticket, so it never leaves the device except to claim. */
export interface MyEntry {
  paymentHash: Hex;
  preimage: Hex;
  dropId: string;
  dropName: string;
  method: "wallet" | "address" | "ckb";
  amount: string;
  at: number;
  /** The private key this entry's ticket is sent to (each entry has its own). Older entries used the device key. */
  key?: Hex;
}
export const myEntries = (): MyEntry[] => read<MyEntry[]>("stubb.entries", []);
export const saveEntry = (e: MyEntry) => {
  write("stubb.entries", [e, ...myEntries().filter((x) => x.paymentHash !== e.paymentHash)]);
  void syncVault();
};
export const findEntry = (hash: string) => myEntries().find((e) => e.paymentHash === hash);

/** A drop this device can manage: its organizer key, shown once at publish. */
export interface OrganizerKey {
  dropId: string;
  name: string;
  key: string;
  at: number;
}
export const organizerKeys = (): OrganizerKey[] => read<OrganizerKey[]>("stubb.organizer", []);
export const saveOrganizerKey = (k: OrganizerKey) => write("stubb.organizer", [k, ...organizerKeys().filter((x) => x.dropId !== k.dropId)]);
export const removeOrganizerKey = (dropId: string) => write("stubb.organizer", organizerKeys().filter((x) => x.dropId !== dropId));
export const keyFor = (dropId: string) => organizerKeys().find((k) => k.dropId === dropId)?.key;
export const importOrganizerKeys = (list: unknown): number => {
  if (!Array.isArray(list)) throw new Error("not a Stubb key file");
  const ok = list.filter((k): k is OrganizerKey => typeof k?.dropId === "string" && typeof k?.key === "string");
  for (const k of ok) saveOrganizerKey({ dropId: k.dropId, key: k.key, name: String(k.name ?? k.dropId), at: Number(k.at) || Date.now() });
  return ok.length;
};

/** Backs up and restores this device's entries (their secrets claim the tickets). */
export const importEntries = (list: unknown): number => {
  if (!Array.isArray(list)) throw new Error("not a Stubb backup file");
  const ok = list.filter((e): e is MyEntry => /^0x[0-9a-f]{64}$/.test(e?.paymentHash) && /^0x[0-9a-f]{64}$/.test(e?.preimage) && typeof e?.dropId === "string");
  mergeEntries(ok);
  void syncVault();
  return ok.length;
};
export function download(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- the organizer's account (passkey sign-in; the session is an HttpOnly cookie) ----------

export interface Me { account: { id: string; name: string }; drops: string[] }
let current: Me | undefined;
/** The signed-in account, asked of the server (the session cookie can't be read by scripts). */
export const me = async (): Promise<Me | undefined> => (current = await api<Me>("/me").catch(() => undefined));
/** The account as last seen, for drawing the header without waiting. */
export const knownMe = () => current;
export async function signOut() {
  await api("/auth/logout", { body: {} }).catch(() => undefined);
  current = undefined;
  sessionStorage.removeItem("stubb.vk");
}

// ---------- the ticket vault: entries kept in the account, encrypted with a key only the passkey makes ----------

/** The salt the passkey's PRF turns into this account's vault key. */
export const VAULT_SALT = new TextEncoder().encode("stubb ticket vault v1");
const b64u = (b: Uint8Array) => btoa(Array.from(b, (c) => String.fromCharCode(c)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Keeps the vault key for this tab, made from the passkey's PRF output (never sent anywhere). */
export async function setVaultKey(prfOutput: ArrayBuffer) {
  sessionStorage.setItem("stubb.vk", b64u(sha256(new Uint8Array(prfOutput))));
}
export const hasVaultKey = () => !!sessionStorage.getItem("stubb.vk");
const vaultKey = async () => {
  const k = sessionStorage.getItem("stubb.vk");
  return k ? crypto.subtle.importKey("raw", unb64u(k), "AES-GCM", false, ["encrypt", "decrypt"]) : undefined;
};

function mergeEntries(list: MyEntry[]): boolean {
  const have = new Map(myEntries().map((e) => [e.paymentHash, e]));
  let added = false;
  for (const e of list) if (!have.has(e.paymentHash)) { have.set(e.paymentHash, e); added = true; }
  write("stubb.entries", [...have.values()].sort((a, b) => b.at - a.at));
  return added;
}

let syncing: Promise<void> | undefined;
/** Brings the account's entries to this browser and this browser's up to the account. Does nothing without the key. */
export function syncVault(): Promise<void> {
  syncing ??= (async () => {
    const key = await vaultKey();
    if (!key) return;
    const remote = await api<{ box: string | null }>("/me/vault").catch(() => undefined);
    if (!remote) return;
    let theirs: MyEntry[] = [];
    if (remote.box) {
      const raw = unb64u(remote.box);
      theirs = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, key, raw.slice(12)))) as MyEntry[];
    }
    mergeEntries(theirs);
    const mine = myEntries();
    if (remote.box && mine.length === theirs.length) return;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(mine))));
    const box = new Uint8Array(12 + ct.length);
    box.set(iv);
    box.set(ct, 12);
    await api("/me/vault", { body: { box: b64u(box) } });
  })().catch(() => undefined).finally(() => (syncing = undefined));
  return syncing;
}
/** Every drop this organizer can manage: their account's, and any drop keys kept on this device. */
export async function myDropIds(): Promise<{ me?: Me; ids: string[] }> {
  const m = await me();
  return { ...(m ? { me: m } : {}), ids: [...new Set([...(m?.drops ?? []), ...organizerKeys().map((k) => k.dropId)])] };
}

// ---------- the buyer's secret and device key ----------

const hex = (b: Uint8Array): Hex => `0x${bytesToHex(b)}`;
const bytes = (h: string) => hexToBytes(h.replace(/^0x/, ""));

/** A fresh 32-byte secret and its hash (the hash is the entry; the secret claims the ticket), and the key the ticket goes to. */
export function newSecret(): { preimage: Hex; paymentHash: Hex; key: Hex } {
  const preimage = randomBytes(32);
  return { preimage: hex(preimage), paymentHash: hex(sha256(preimage)), key: hex(secp256k1.utils.randomSecretKey()) };
}

/** This device's key: the ticket is sent to its lock, and it signs the check-in at the door. */
function devicePrivateKey(): Uint8Array {
  let k = localStorage.getItem("stubb.deviceKey");
  if (!k) {
    k = hex(secp256k1.utils.randomSecretKey());
    localStorage.setItem("stubb.deviceKey", k);
  }
  return bytes(k);
}
const keyOf = (e?: { key?: Hex }) => (e?.key ? bytes(e.key) : devicePrivateKey());
/** The public key an entry's ticket is locked to. */
export const ticketPublicKey = (e?: { key?: Hex }): Hex => hex(secp256k1.getPublicKey(keyOf(e), true));

/** A CKB secp256k1 signature of a 32-byte message: r, s, then the recovery byte. */
export function signForTicket(message: Hex, e?: { key?: Hex }): Hex {
  const sig = secp256k1.sign(bytes(message), keyOf(e), { format: "recovered", prehash: false });
  const out = new Uint8Array(65);
  out.set(sig.subarray(1), 0);
  out.set(sig.subarray(0, 1), 64);
  return hex(out);
}

/** The door code the phone shows; it changes every few seconds and the server refuses old ones. */
export function doorCode(paymentHash: string, e?: { key?: Hex }, ts = Date.now()): string {
  const message = hex(sha256(utf8ToBytes(`stubb-door:${paymentHash}:${ts}`)));
  return `stubb1:${paymentHash}:${ts}:${signForTicket(message, e)}`;
}

// ---------- money and time ----------

export { CURRENCIES, type Currency };
export function currency(): Currency {
  const saved = localStorage.getItem("stubb.currency");
  if (saved && (CURRENCIES as readonly string[]).includes(saved)) return saved as Currency;
  return currencyFor(Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language);
}
export const setCurrency = (c: Currency) => localStorage.setItem("stubb.currency", c);

const rateCache = new Map<string, Promise<{ perUsdt: number; asOf: number }>>();
export function rate(cur: Currency = currency()): Promise<{ perUsdt: number; asOf: number }> {
  if (cur === "USD") return Promise.resolve({ perUsdt: 1, asOf: Date.now() });
  if (!rateCache.has(cur)) rateCache.set(cur, api(`/rates/${cur}`).catch((e) => (rateCache.delete(cur), Promise.reject(e))));
  return rateCache.get(cur)!;
}

/** A dollar price (kept in USDT units on the server, paid in CKB at the live rate). */
export const usdt = (v: string | number) => `$${Number(v).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** What a buyer has held, in dollars; a CKB payment shows its CKB beside them ("$2.06 (1,616 CKB)"). */
/** The agent's latest payments for the activity rail. The server sends the log newest first; tries that never paid stay in the full spending log only. */
export const recentCharges = <T extends { state: string }>(log: T[], n = 4): T[] => log.filter((x) => x.state !== "failed").slice(0, n);

export const heldAmount = (usd: string | number, ckb?: string) => (ckb ? `${usdt(usd)} (${Number(ckb).toLocaleString("en")} CKB)` : usdt(usd));
export const money = (amount: number, cur: Currency = currency()) =>
  new Intl.NumberFormat("en", { style: "currency", currency: cur, currencyDisplay: "narrowSymbol", maximumFractionDigits: cur === "USD" || cur === "GBP" || cur === "EUR" ? 2 : 0 }).format(amount);
/** "≈ ₦20,000", or "" when the rate can't be had (USDT stays the real amount). */
export async function local(usdtAmount: string | number): Promise<string> {
  const cur = currency();
  if (cur === "USD") return "";
  try {
    return `≈ ${money(Number(usdtAmount) * (await rate(cur)).perUsdt, cur)}`;
  } catch {
    return "";
  }
}
/** CKB per dollar at the live rate (cached for the page). */
export const ckbRate = () => rate("CKB" as Currency);
export const ckb = (v: number) => `${v.toLocaleString("en", { maximumFractionDigits: 2 })} CKB`;
/** "≈ 2,480 CKB · ≈ ₦20,000": a dollar amount in CKB, and in the visitor's own currency unless that is dollars. */
export async function equiv(usdAmount: string | number): Promise<string> {
  const n = Number(usdAmount), parts: string[] = [];
  try {
    parts.push(`≈ ${Math.round(n * (await ckbRate()).perUsdt).toLocaleString("en")} CKB`);
  } catch { /* dollars only */ }
  const l = await local(n);
  if (l) parts.push(l);
  return parts.join(" · ");
}
export const clock = (ms: number) => new Date(ms).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", hour12: false });
export const when = (ms: number) => new Date(ms).toLocaleString("en", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** "14 h 22 min", "3 min 10 s". */
export function left(ms: number): string {
  if (ms <= 0) return "now";
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min ${s % 60} s` : `${s} s`;
}

/** Escapes text for HTML. Everything from the API or the user goes through this. */
export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const shortId = (hash: string) => `#${hash.slice(2, 6).toUpperCase()}`;
export const explorer = {
  ckbTx: (h: string) => `https://testnet.explorer.nervos.org/transaction/${h}`,
  bscTx: (h: string) => `https://testnet.bscscan.com/tx/${h}`,
  btcBlock: (h: string) => `https://mempool.space/block/${h.replace(/^0x/, "")}`,
};
