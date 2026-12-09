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
}
export const myEntries = (): MyEntry[] => read<MyEntry[]>("stubb.entries", []);
export const saveEntry = (e: MyEntry) => write("stubb.entries", [e, ...myEntries().filter((x) => x.paymentHash !== e.paymentHash)]);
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
  for (const e of ok.reverse()) saveEntry({ ...e, dropName: String(e.dropName ?? e.dropId), amount: String(e.amount ?? ""), at: Number(e.at) || Date.now() });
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
export const me = (): Promise<Me | undefined> => api<Me>("/me").catch(() => undefined);
/** Every drop this organizer can manage: their account's, and any drop keys kept on this device. */
export async function myDropIds(): Promise<{ me?: Me; ids: string[] }> {
  const m = await me();
  return { ...(m ? { me: m } : {}), ids: [...new Set([...(m?.drops ?? []), ...organizerKeys().map((k) => k.dropId)])] };
}

// ---------- the buyer's secret and device key ----------

const hex = (b: Uint8Array): Hex => `0x${bytesToHex(b)}`;
const bytes = (h: string) => hexToBytes(h.replace(/^0x/, ""));

/** A fresh 32-byte secret and its hash. The hash is the entry; the secret claims the ticket. */
export function newSecret(): { preimage: Hex; paymentHash: Hex } {
  const preimage = randomBytes(32);
  return { preimage: hex(preimage), paymentHash: hex(sha256(preimage)) };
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
export const devicePublicKey = (): Hex => hex(secp256k1.getPublicKey(devicePrivateKey(), true));

/** A CKB secp256k1 signature of a 32-byte message: r, s, then the recovery byte. */
export function signWithDevice(message: Hex): Hex {
  const sig = secp256k1.sign(bytes(message), devicePrivateKey(), { format: "recovered", prehash: false });
  const out = new Uint8Array(65);
  out.set(sig.subarray(1), 0);
  out.set(sig.subarray(0, 1), 64);
  return hex(out);
}

/** The door code the phone shows; it changes every few seconds and the server refuses old ones. */
export function doorCode(paymentHash: string, ts = Date.now()): string {
  const message = hex(sha256(utf8ToBytes(`stubb-door:${paymentHash}:${ts}`)));
  return `stubb1:${paymentHash}:${ts}:${signWithDevice(message)}`;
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

export const usdt = (v: string | number) => `${Number(v).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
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
