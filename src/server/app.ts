/**
 * The HTTP API behind the app. Plain node:http, JSON in and out, bigints as decimal strings.
 *
 *   POST /api/drops                      create a drop (returns the organizer key, once)
 *   GET  /api/drops/:id                  public drop page data
 *   POST /api/drops/:id/entries          enter: pay USDT from a wallet or to an address, or pay in CKB
 *   GET  /api/entries/:paymentHash       an entry's status (for the buyer's screens)
 *   POST /api/drops/:id/close            organizer: freeze the entry list
 *   POST /api/drops/:id/draw             organizer: draw with a Bitcoin block from after the close
 *   GET  /api/drops/:id/report           organizer: earnings, promoters, Stubb's fee and guarantee
 *   POST /api/drops/:id/checkin          organizer (gate staff): admit a ticket holder (door code, or ticketNo + tx)
 *   GET  /api/drops/:id/manage           organizer: the drop with its entries (anonymised), log and report
 *   GET  /api/drops                      every drop, public view (Explore)
 *   GET  /api/drops/:id/ticket.svg       the drop's ticket design; /api/entries/:hash/ticket.svg an entry's own ticket
 *   GET  /api/preview.svg                a ticket design from query fields (create-drop preview)
 *   GET  /api/rates/:currency            local currency per USDT, with the rate's time
 *   POST /api/ckb/lock                   the CKB lock for a buyer's on-device public key (where their ticket goes)
 *   POST /api/entries/:hash/claim        claim a won ticket with the buyer's secret, to their own lock
 *   POST /api/entries/:hash/door         prepare the check-in for the holder to sign; /door/sign stores it signed
 *   GET  /api/demo                       whether demo money is on, its wallet address and limits
 *   POST /api/entries/:hash/demo         pay a CKB entry with Stubb's demo money (refunds go back to the demo wallet)
 *   POST /api/auth/register|login/options, /verify   organizer passkeys; POST /api/auth/logout; GET /api/me
 *   GET  /api/drops/:id/gate             gate staff: the drop's name and how many are in
 *   GET|POST /api/me/vault               a signed-in buyer's tickets, encrypted in their browser (Stubb can't read them)
 *   POST /api/ask                        anyone: Ask Stubb answers a question about Stubb from fixed facts (30 an hour per visitor)
 *   POST /api/agent/draft                signed-in organizer: the Stubb agent drafts a drop from one message (never publishes)
 *   POST /api/studio/art                 signed-in organizer: AI background art for a ticket, checked before it is returned
 *   POST /api/studio/preview             a ticket design with that art (create-drop preview); the art is checked again
 * Organizer routes take the owner's session (passkey sign-in) or "Authorization: Bearer <organizer key>";
 * the gate takes those or the drop's gate-only key. `tick` runs the background work.
 *
 * Safety: every write must be JSON (a cross-site form can't post here), session cookies are HttpOnly and
 * SameSite=Strict, each address is rate limited, and every response carries headers that stop framing,
 * sniffing and scripts from anywhere but this site (the buyer's secrets live in this site's storage).
 */
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { encodeFunctionData, formatUnits, parseUnits, type Address, type Hex } from "viem";
import { verifyPreimage } from "../fiber/secret.js";
import { erc20SwapAbi, testTokenAbi } from "../hub/usdt-leg.js";
import { renderTicket, type TicketText } from "../studio/ticket.js";
import type { EventKind } from "../studio/themes.js";
import { commitSeed } from "../drop/draw.js";
import { DRAW_BUFFER_MS, maxEntryWindowMs, SETTLE_MARGIN_MS } from "../drop/rules.js";
import { guaranteeFor, type Drop, type DropEngine } from "../drop/engine.js";
import { INVOICE_EXPIRY_SECONDS } from "../drop/fiber-port.js";
import { depositAddress, depositTerms, refundAddressProblems } from "../hub/deposit.js";
import { admit, type CheckinRule, type TxView } from "../gate/checkin.js";
import { ckbPayTerms, MIN_PAY_CAPACITY, quoteCkb, SHANNONS, type CkbPayTerms, type CkbScript } from "../hub/ckb-leg.js";
import type { Hub, HubEntry } from "../hub/hub.js";
import { EVENT_KINDS } from "../studio/themes.js";
import { CURRENCIES, type Currency } from "../money/rates.js";
import { askStubb, cleanHistory } from "../agent/ask.js";
import { activity, AgentError, buyerShouldBeReminded, claimReminder, draftDrop, finalReport, MAX_MESSAGE } from "../agent/agent.js";
import { designArt, type Chat } from "../studio/design.js";
import { ALLOWED, DEFAULT_SETTINGS, HOLD_KEEP_MS, mayPay, nextMove, readSettings, report, SHANNONS_PER_CKB, type Charge } from "../agent/cfo.js";
import { FRAMINGS, fingerprint, ImageError, renderPoster, SIZES, writePosterPrompt, type DrawnImage, type DrawImage, type Framing, type PosterSize } from "../studio/poster.js";
import { checkArt, MAX_ART_BYTES } from "../studio/svg.js";
import { THEMES } from "../studio/themes.js";
import type { Passkeys } from "./passkeys.js";
import { shareCard, type ShareInfo } from "./share.js";
import type { CfoRecord, PosterRecord, DropMeta, Store } from "./store.js";

const HOUR = 3_600_000;
const USDT_DECIMALS = 18;
const HASH = /^0x[0-9a-f]{64}$/;
const CENT = 10n ** 16n; // one cent of USDT

/** What a buyer pays at checkout, as two lines: the ticket and the guarantee (zero if the organizer absorbs it). */
export function checkout(meta: Pick<DropMeta, "priceUsdt" | "guaranteeUsdt" | "guaranteePaidBy">) {
  const guarantee = meta.guaranteePaidBy === "buyer" ? (meta.guaranteeUsdt ?? 0n) : 0n;
  return { ticket: meta.priceUsdt, guarantee, total: meta.priceUsdt + guarantee };
}

export interface AppDeps {
  engine: DropEngine;
  hub: Hub;
  store: Store;
  chain: { token: Address; swap: Address; factory: Address; hub: Address; blockTimeSec: number; currentBlock(): Promise<bigint>; chainId?: number };
  /** Local currency per USDT, for showing prices beside USDT. */
  rates?: (currency: string) => Promise<{ perUsdt: number; asOf: number }>;
  /** The buyer's side on CKB: their on-device key holds the ticket. */
  holder?: {
    /** The secp256k1 lock for a compressed public key, and its address. */
    lockFor(pubkey: Hex): Promise<{ hash: Hex; address: string }>;
    /** Sends a won ticket to the holder's lock with the secret; returns the transaction hash. */
    claim(ticketRef: string, pubkey: Hex, preimage: Hex): Promise<Hex>;
    /** The unsigned check-in (melt) for the holder's ticket, and the message their key must sign. */
    prepareDoor(ticketRef: string, pubkey: Hex): Promise<{ tx: unknown; message: Hex; position: number }>;
    /** The check-in with the holder's signature in place. */
    signDoor(tx: unknown, position: number, signature: Hex): unknown;
    /** Checks a 65-byte CKB secp256k1 signature (r, s, recovery) of a 32-byte message. */
    verify(message: Hex, signature: Hex, pubkey: Hex): boolean;
  };
  /** What the organizer receives over Fiber for one ticket, fixed when the drop is published. */
  fiberPriceFor(priceUsdt: bigint): Promise<bigint>;
  /** Bitcoin, the draw's outside randomness: the tip's height, and a block's hash once it is mined. */
  bitcoin: { tipHeight(): Promise<number>; hashAt(height: number): Promise<Hex | undefined> };
  channels: number;
  payWindowSec: number;
  marginSec: number;
  now?: () => number;
  /** Organizer sign-in. Absent: only organizer keys work. */
  passkeys?: Passkeys;
  /** Publishing needs a signed-in organizer. */
  requireSignIn?: boolean;
  /** Session cookies only over HTTPS (set when hosted). */
  secureCookies?: boolean;
  /** Requests per address per minute: all, and writes. */
  rateLimit?: { perMinute: number; writesPerMinute: number };
  /** Behind a reverse proxy: rate limit by the client address it reports. */
  trustProxy?: boolean;
  /** Paying in CKB. Absent: the "ckb" method is refused. */
  ckb?: {
    hubLockHash: Hex;
    blockTimeSec: number;
    tipBlock(): Promise<bigint>;
    /** Dollars per CKB, and when the source last updated it. */
    usdPerCkb(): Promise<{ price: number; asOf: number }>;
    /** A CKB address's lock script and its hash; throws on a bad address. */
    parseAddress(address: string): Promise<{ script: CkbScript; hash: Hex }>;
    /** The address the buyer sends their CKB to: this entry's lock. */
    payAddress(t: CkbPayTerms): string;
    /**
     * The most the hub's Fiber node can send in one payment right now. A CKB payment the hub can't pass on over
     * Fiber would wait for nothing, so entries above it are refused before the buyer pays. Absent: not checked.
     */
    sendable?: () => Promise<bigint>;
    /**
     * Demo money: Stubb's own test CKB wallet pays an entry for a visitor who has no wallet. The entry's
     * refunds must go back to that wallet, so nothing is lost. Absent: off.
     */
    demo?: { address: string; lockHash: Hex; pay(to: string, shannons: bigint): Promise<Hex>; maxShannons: bigint; perVisitorPerDay?: number; perDay?: number };
  };
  /** The Stubb agent's model. Absent: drafting from a message is refused (503); the feed, reminders and report still work. */
  agent?: { chat: Chat; draftsPerHour?: number };
  /** The model that paints ticket backgrounds. Absent: tickets use their theme's own art (503 on /api/studio/art). */
  studio?: { chat: Chat; artPerHour?: number };
  /**
   * Posters: the brain (`chat`) writes the photo request, `draw` makes the photo, Stubb lays out the
   * words and QR. Absent: 503 on the poster routes. Daily limits per organizer: drafts and finals.
   */
  posters?: { draw: DrawImage; chat?: Chat; draftsPerDay?: number; finalsPerDay?: number };
  /**
   * Paying for Stubb's tools over Fiber: Stubb's node makes a hold invoice, the organizer's node pays it.
   * Absent: posters are free and the CFO has nothing to pay. Every payment passes the CFO's rules first.
   */
  toolPay?: {
    priceCkb: number;
    hold(paymentHash: Hex, shannons: bigint, description: string): Promise<string>;
    pay(invoice: string): Promise<void>;
    status(paymentHash: Hex): Promise<string>;
    settle(paymentHash: Hex, preimage: Hex): Promise<void>;
    cancel(paymentHash: Hex): Promise<void>;
    waitMs?: number;
    pollMs?: number;
  };
  /** The site's public address, for the QR code on posters. */
  origin?: string;
  /** The gate: where a ticket is now, and how to read and send the holder's signed check-in. */
  gate?: {
    rule(ticketRef: string): Promise<CheckinRule | undefined>;
    view(tx: unknown): TxView;
    submit(tx: unknown): Promise<Hex>;
  };
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const str = (v: unknown, name: string, max = 80): string => {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new HttpError(400, `${name} must be text of 1-${max} characters`);
  return v.trim();
};
const int = (v: unknown, name: string, min: number, max: number): number => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}`);
  return v as number;
};

async function body(req: IncomingMessage, max = 16_384): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > max) throw new HttpError(413, "request too large");
  }
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    /* fall through */
  }
  throw new HttpError(400, "body must be a JSON object");
}

/** What anyone may see about a drop. */
export function publicDrop(d: Drop, meta: DropMeta) {
  const pay = checkout(meta);
  const entries = d.entries.filter((e) => e.state !== "invoiced" && e.state !== "unpaid").length;
  const mode = d.mode ?? "draw";
  const sold = d.entries.filter((e) => ["won", "ticket", "paid"].includes(e.state)).length;
  const reserved = d.entries.filter((e) => ["invoiced", "held", "won", "ticket", "paid"].includes(e.state)).length;
  return {
    id: d.id, name: d.name, kind: meta.ticketKind, mode, phase: d.phase,
    ...(mode === "instant" ? { sold, left: Math.max(0, d.tickets - reserved) } : {}), tickets: d.tickets, waitlist: d.waitlist,
    date: meta.date, venue: meta.venue, claimWindowHours: meta.claimWindowMs / HOUR, maxEntries: d.maxEntries,
    priceUsdt: formatUnits(meta.priceUsdt, USDT_DECIMALS),
    checkout: { ticket: formatUnits(pay.ticket, USDT_DECIMALS), guarantee: formatUnits(pay.guarantee, USDT_DECIMALS), total: formatUnits(pay.total, USDT_DECIMALS), guaranteePaidBy: meta.guaranteePaidBy ?? "organizer" },
    entries,
    odds: mode === "instant" ? "first come, first served" : entries > d.tickets ? `1 in ${Math.round((entries / d.tickets) * 10) / 10}` : "every entry wins",
    opensAt: d.opensAt, closesAt: d.closesAt, seedCommitment: d.seedCommitment,
    promoters: Object.keys(d.promoters),
    ...(meta.drawHeight ? { drawBlock: meta.drawHeight } : {}),
    draw: d.draw ? { ...d.draw, verify: `npm run verify:draw` } : undefined,
  };
}

/** What a ticket prints: the event, the date, the venue and the price. Used for the on-chain design hash too. */
export function ticketText(d: Drop, meta: DropMeta): TicketText {
  return {
    EVENT: d.name,
    DATE: meta.date ?? new Date(d.closesAt).toUTCString().slice(0, 16),
    VENUE: meta.venue ?? "On your ticket page",
    PRICE: `$${formatUnits(meta.priceUsdt, 18)}`.slice(0, 16),
  };
}

/** The door code a holder's phone shows: fresh every few seconds, signed by the key that holds the ticket. */
export const DOOR_CODE_MAX_AGE_MS = 90_000;
export const doorMessage = (paymentHash: string, ts: number): Hex => `0x${createHash("sha256").update(`stubb-door:${paymentHash}:${ts}`).digest("hex")}`;

class Raw {
  constructor(readonly body: string | Buffer, readonly type: string, readonly cache?: string) {}
}
const PUBKEY = /^0x0[23][0-9a-f]{64}$/;

/** Headers on every response: no framing, no sniffing, no referrer, and scripts only from this site. */
export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(self), geolocation=(), microphone=(self)",
  "cross-origin-opener-policy": "same-origin",
};

const SESSION_MS = 7 * 24 * HOUR;
const cookie = (req: IncomingMessage, name: string) => (req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
const ip = (req: IncomingMessage, trustProxy?: boolean) =>
  (trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() : "") || req.socket.remoteAddress || "?";

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

export function createApp(deps: AppDeps) {
  const { engine, store } = deps;
  const now = deps.now ?? Date.now;
  for (const d of store.drops()) engine.load(d); // pick up where the last run stopped

  const drop = (id: string) => {
    const meta = store.meta(id);
    if (!meta) throw new HttpError(404, "no such drop");
    return { d: engine.get(id), meta };
  };
  const same = (x: string, y: string) => { const a = Buffer.from(x), b = Buffer.from(y); return a.length === b.length && timingSafeEqual(a, b); };
  const bearer = (req: IncomingMessage) => (req.headers.authorization ?? "").replace(/^Bearer /, "");
  /** The signed-in organizer account, from the session cookie. */
  const accountOf = (req: IncomingMessage) => { const t = cookie(req, "stubb_session"); return t ? store.session(sha(t), now()) : undefined; };
  /** A drop's gate-only key: lets door staff admit tickets and nothing else. */
  const gateKey = (id: string) => createHmac("sha256", store.secret()).update(`gate:${id}`).digest("base64url").slice(0, 32);
  const isOrganizer = (req: IncomingMessage, id: string) => {
    const { meta } = drop(id);
    const owner = accountOf(req);
    if (owner && meta.ownerId === owner) return true;
    const key = bearer(req);
    return !!key && same(sha(key), meta.organizerKeyHash);
  };
  const organizer = (req: IncomingMessage, id: string) => {
    if (!isOrganizer(req, id)) throw new HttpError(401, "organizer key required");
  };
  const gateStaff = (req: IncomingMessage, id: string) => {
    if (isOrganizer(req, id)) return;
    const key = bearer(req);
    if (!key || !same(key, gateKey(id))) throw new HttpError(401, "gate key required");
  };

  async function create(b: Record<string, unknown>, ownerId?: string) {
    if (deps.requireSignIn && !ownerId) throw new HttpError(401, "sign in to publish a drop");
    const name = str(b.name, "name", 40);
    const kind = str(b.kind, "kind", 20);
    if (!(EVENT_KINDS as readonly string[]).includes(kind)) throw new HttpError(400, `kind must be one of ${EVENT_KINDS.join(", ")}`);
    let priceUsdt: bigint;
    try {
      priceUsdt = parseUnits(str(b.priceUsdt, "priceUsdt", 16), USDT_DECIMALS);
    } catch {
      throw new HttpError(400, "priceUsdt must be a number like \"14.77\"");
    }
    if (priceUsdt <= 0n) throw new HttpError(400, "priceUsdt must be positive");
    const guaranteePaidBy = b.guaranteePaidBy === undefined || b.guaranteePaidBy === "buyer" ? "buyer" : b.guaranteePaidBy === "organizer" ? "organizer" : undefined;
    if (!guaranteePaidBy) throw new HttpError(400, "guaranteePaidBy must be \"buyer\" or \"organizer\"");
    const guaranteeUsdt = guaranteeFor(priceUsdt, CENT);
    // The organizer is paid over Fiber for the ticket price, less the guarantee if they absorb it.
    const organizerUsdt = guaranteePaidBy === "organizer" ? priceUsdt - guaranteeUsdt : priceUsdt;
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "drop"}-${randomBytes(3).toString("hex")}`;
    const seed = `0x${randomBytes(32).toString("hex")}` as Hex;
    const organizerKey = randomBytes(24).toString("base64url");
    const claimWindowMs = int(b.claimWindowHours ?? 24, "claimWindowHours", 1, 72) * HOUR;
    const mode = b.mode === undefined || b.mode === "draw" ? "draw" : b.mode === "instant" ? "instant" : undefined;
    if (!mode) throw new HttpError(400, "mode must be \"instant\" (first come, first served) or \"draw\"");
    const waitlist = b.waitlist === undefined ? 0 : int(b.waitlist, "waitlist", 0, 10_000);
    if (mode === "instant" && waitlist > 0) throw new HttpError(400, "an instant sale has no waitlist: a seat that isn't claimed goes back on sale");
    // Entries, the draw and every claim round must fit in one Fiber hold.
    const maxMinutes = Math.floor(maxEntryWindowMs(claimWindowMs, waitlist > 0) / 60_000);
    const d = engine.create({
      id, name, price: await deps.fiberPriceFor(organizerUsdt), tickets: int(b.tickets, "tickets", 1, 10_000),
      timing: { entryWindowMs: int(b.entryWindowMinutes, "entryWindowMinutes", 2, maxMinutes) * 60_000, drawBufferMs: DRAW_BUFFER_MS, claimWindowMs, settleMarginMs: SETTLE_MARGIN_MS },
      channels: deps.channels, seedCommitment: commitSeed(seed),
      waitlist, mode,
      promoters: (b.promoters ?? {}) as Record<string, number>,
    });
    const art = b.art === undefined || b.art === null || b.art === "" ? undefined : checkedArt(b.art);
    const date = b.date === undefined ? undefined : str(b.date, "date", 32);
    const venue = b.venue === undefined ? undefined : str(b.venue, "venue", 40);
    const meta: DropMeta = { seed, organizerKeyHash: sha(organizerKey), priceUsdt, guaranteeUsdt, guaranteePaidBy, ticketKind: kind, ...(art ? { art } : {}), claimWindowMs, ...(date ? { date } : {}), ...(venue ? { venue } : {}), ...(ownerId ? { ownerId } : {}), createdAt: now() };
    store.saveDrop(d, meta);
    return { drop: publicDrop(d, meta), organizerKey, gateKey: gateKey(id) };
  }

  async function enter(id: string, b: Record<string, unknown>) {
    const { d, meta } = drop(id);
    const paymentHash = str(b.paymentHash, "paymentHash", 66) as Hex;
    const buyerLockHash = str(b.buyerLockHash, "buyerLockHash", 66) as Hex;
    if (!HASH.test(paymentHash) || !HASH.test(buyerLockHash)) throw new HttpError(400, "paymentHash and buyerLockHash must be 32-byte hex");
    const method = b.method === "address" ? "address" : b.method === "wallet" ? "wallet" : b.method === "ckb" ? "ckb" : undefined;
    if (!method) throw new HttpError(400, "method must be \"wallet\", \"address\" or \"ckb\"");
    if (method === "ckb") return enterCkb(id, b, paymentHash, buyerLockHash);
    const refundAddress = str(b.refundAddress, "refundAddress", 42) as Address;
    const { token, swap, factory, hub } = deps.chain;
    const problems = refundAddressProblems(refundAddress, { hub, token, swap, factory });
    if (problems.length) throw new HttpError(400, `refund address: ${problems.join("; ")}`);
    const invoice = await engine.enter(id, { paymentHash, buyerLockHash, ...(typeof b.promoter === "string" ? { promoter: b.promoter } : {}) });
    const secondsLeft = Math.max(60, Math.floor((d.closesAt - now()) / 1000));
    const fiberHoldSec = d.holdMs / 1000 + INVOICE_EXPIRY_SECONDS;
    const terms = depositTerms({
      preimageHash: paymentHash, amount: checkout(meta).total, token, hub, refundAddress,
      currentBlock: await deps.chain.currentBlock(), blockTimeSec: deps.chain.blockTimeSec,
      payWindowSec: Math.min(deps.payWindowSec, secondsLeft), fiberHoldSec, marginSec: deps.marginSec,
    });
    const entry: HubEntry = { dropId: id, paymentHash, invoice, method, terms, fiberHoldSec, ...(method === "address" ? { depositAddress: depositAddress(factory, swap, terms) } : {}), stage: "awaiting", txs: {} };
    store.saveEntry(entry);
    store.saveDrop(d);
    return {
      method, amount: formatUnits(terms.amount, USDT_DECIMALS),
      lines: { ticket: formatUnits(checkout(meta).ticket, USDT_DECIMALS), guarantee: formatUnits(checkout(meta).guarantee, USDT_DECIMALS) },
      token, network: "BNB Smart Chain (BEP-20)",
      payBeforeBlock: terms.lockDeadline, payBy: now() + Math.min(deps.payWindowSec, secondsLeft) * 1000,
      ...(method === "address"
        ? { depositAddress: entry.depositAddress }
        : {
            lock: { contract: swap, preimageHash: paymentHash, amount: terms.amount, tokenAddress: token, claimAddress: hub, timelock: terms.timelock },
            // The two transactions the buyer's wallet sends (from the refund address): allow the USDT once, then lock it.
            wallet: {
              chainId: deps.chain.chainId ?? 97,
              from: refundAddress,
              approve: { to: token, data: encodeFunctionData({ abi: testTokenAbi, functionName: "approve", args: [swap, terms.amount] }) },
              lock: { to: swap, data: encodeFunctionData({ abi: erc20SwapAbi, functionName: "lock", args: [paymentHash, terms.amount, token, hub, terms.timelock] }) },
            },
          }),
    };
  }

  async function enterCkb(id: string, b: Record<string, unknown>, paymentHash: Hex, buyerLockHash: Hex) {
    const ckb = deps.ckb;
    if (!ckb) throw new HttpError(503, "paying in CKB is not available");
    const { d, meta } = drop(id);
    let refund: { script: CkbScript; hash: Hex };
    try {
      refund = await ckb.parseAddress(str(b.refundAddress, "refundAddress", 200));
    } catch (e) {
      throw new HttpError(400, e instanceof HttpError ? e.message : "refundAddress must be a CKB address the buyer controls");
    }
    if (refund.hash === ckb.hubLockHash) throw new HttpError(400, "refund address: that is Stubb's own address, not yours");
    const total = checkout(meta).total;
    const rate = await ckb.usdPerCkb();
    const amount = quoteCkb(total, rate.price);
    if (ckb.sendable && amount > (await ckb.sendable())) throw new HttpError(503, "ticket sales are paused for a few minutes while Stubb tops up its Fiber channel. Nothing has been charged; please try again shortly");
    if (amount < MIN_PAY_CAPACITY) throw new HttpError(400, `this ticket is too cheap to pay in CKB (a CKB payment must be at least ${MIN_PAY_CAPACITY / SHANNONS + 1n} CKB); pay in USDT`);
    const invoice = await engine.enter(id, { paymentHash, buyerLockHash, ...(typeof b.promoter === "string" ? { promoter: b.promoter } : {}) });
    const secondsLeft = Math.max(60, Math.floor((d.closesAt - now()) / 1000));
    const fiberHoldSec = d.holdMs / 1000 + INVOICE_EXPIRY_SECONDS;
    const terms = ckbPayTerms({
      paymentHash, amount, hubLockHash: ckb.hubLockHash, refundLock: refund.script, refundLockHash: refund.hash,
      tipBlock: await ckb.tipBlock(), blockTimeSec: ckb.blockTimeSec, payWindowSec: Math.min(deps.payWindowSec, secondsLeft), fiberHoldSec, marginSec: deps.marginSec,
    });
    const entry: HubEntry = { dropId: id, paymentHash, invoice, method: "ckb", ckb: terms, fiberHoldSec, stage: "awaiting", txs: {} };
    store.saveEntry(entry);
    store.saveDrop(d);
    return {
      method: "ckb", amount: formatUnits(amount, 8), network: "CKB",
      lines: { ticket: formatUnits(checkout(meta).ticket, USDT_DECIMALS), guarantee: formatUnits(checkout(meta).guarantee, USDT_DECIMALS), totalUsdt: formatUnits(total, USDT_DECIMALS) },
      rate: { usdPerCkb: rate.price, asOf: rate.asOf },
      address: ckb.payAddress(terms), payBeforeBlock: terms.payBeforeBlock, payBy: now() + Math.min(deps.payWindowSec, secondsLeft) * 1000,
    };
  }

  // Demo payments: when each visitor used one (last 24 h), and the entries already paid this way.
  const demoUse = new Map<string, number[]>();
  const demoPaid = new Set<string>();
  function demoInfo() {
    const demo = deps.ckb?.demo;
    return demo ? { available: true, address: demo.address, maxCkb: formatUnits(demo.maxShannons, 8), perVisitorPerDay: demo.perVisitorPerDay ?? 3 } : { available: false };
  }
  async function demoPay(paymentHash: string, visitor: string) {
    const demo = deps.ckb?.demo;
    if (!demo || !deps.ckb) throw new HttpError(503, "demo money is not available here; pay from your own CKB wallet");
    const h = store.entry(paymentHash);
    if (!h || h.method !== "ckb" || !h.ckb) throw new HttpError(404, "no such CKB entry");
    if (h.ckb.refundLockHash !== demo.lockHash) throw new HttpError(400, "this entry's refunds go to your own wallet, so pay it from there");
    if (h.stage !== "awaiting" || demoPaid.has(paymentHash)) throw new HttpError(409, "this entry is already paid");
    if (h.ckb.amount > demo.maxShannons) throw new HttpError(400, `demo money covers tickets up to ${formatUnits(demo.maxShannons, 8)} CKB, and this one costs ${formatUnits(h.ckb.amount, 8)} CKB; pay from your own CKB wallet`);
    const t = now(), day = 24 * HOUR;
    const mine = (demoUse.get(visitor) ?? []).filter((x) => t - x < day);
    if (mine.length >= (demo.perVisitorPerDay ?? 3)) throw new HttpError(429, `you've used today's demo money (${demo.perVisitorPerDay ?? 3} tickets); pay from your own CKB wallet, or come back tomorrow`);
    if ([...demoUse.values()].flat().filter((x) => t - x < day).length >= (demo.perDay ?? 60)) throw new HttpError(429, "today's demo money is used up; pay from your own CKB wallet, or come back tomorrow");
    demoUse.set(visitor, [...mine, t]);
    demoPaid.add(paymentHash);
    try {
      return { tx: await demo.pay(deps.ckb.payAddress(h.ckb), h.ckb.amount) };
    } catch (e) {
      demoUse.set(visitor, mine);
      demoPaid.delete(paymentHash);
      throw new HttpError(502, `the demo payment didn't go through (${e instanceof Error ? e.message.slice(0, 120) : "unknown error"}); try again in a minute`);
    }
  }

  async function status(paymentHash: string) {
    const h = store.entry(paymentHash);
    if (!h) throw new HttpError(404, "no such entry");
    const d = engine.get(h.dropId);
    const e = d.entries.find((x) => x.paymentHash === paymentHash);
    // When the draw ran: winners have the claim window from then.
    // A draw's winners have the claim window from the draw; an instant sale's buyers from when their ticket was made.
    const drawnAt = d.mode === "instant" ? e?.mintedAt : d.log.find((l) => l.event.startsWith("drawn"))?.at;
    const claimWindowMs = store.meta(h.dropId)?.claimWindowMs;
    const waitlistAt = d.draw?.waitlist.indexOf(paymentHash as Hex) ?? -1;
    return {
      dropId: h.dropId, method: h.method, payment: h.stage, entry: e?.state, ticketNo: e?.ticketNo, ticketRef: e?.ticketRef, depositAddress: h.depositAddress,
      ...(drawnAt !== undefined && claimWindowMs ? { claimBy: drawnAt + claimWindowMs, remind: buyerShouldBeReminded(e?.state, drawnAt + claimWindowMs, claimWindowMs, now()) } : {}),
      ...(waitlistAt >= 0 ? { waitlistPosition: waitlistAt + 1 } : {}),
      ...(e?.ticketRef && store.checkinAt(e.ticketRef) ? { usedAt: store.checkinAt(e.ticketRef) } : {}), ...(h.ckb ? { payTo: deps.ckb?.payAddress(h.ckb), amountCkb: formatUnits(h.ckb.amount, 8) } : {}), ...(h.note ? { note: h.note } : {}), txs: h.txs };
  }

  async function checkin(id: string, b: Record<string, unknown>) {
    if (!deps.gate) throw new HttpError(503, "the gate is not connected");
    const ticketNo = int(b.ticketNo, "ticketNo", 1, 20_000);
    const e = engine.get(id).entries.find((x) => x.ticketNo === ticketNo && x.ticketRef);
    if (!e) throw new HttpError(404, `no ticket #${ticketNo} in this drop`);
    if (e.state !== "paid") throw new HttpError(409, "this ticket has not been claimed by its winner");
    const used = store.checkedIn(id);
    if (used.has(e.ticketRef!)) return { admitted: false, ticketNo, reason: "this ticket was already used to enter" };
    const rule = await deps.gate.rule(e.ticketRef!);
    if (!rule) return { admitted: false, ticketNo, reason: "this ticket no longer exists" };
    let view: TxView;
    try {
      view = deps.gate.view(b.tx);
    } catch {
      throw new HttpError(400, "tx must be the holder's signed door transaction");
    }
    const verdict = admit(view, rule, new Set());
    if (!verdict.ok) return { admitted: false, ticketNo, reason: verdict.reason };
    const txHash = await deps.gate.submit(b.tx);
    if (!store.checkIn(id, e.ticketRef!, txHash, now())) return { admitted: false, ticketNo, reason: "this ticket was already used to enter" };
    return { admitted: true, ticketNo, txHash };
  }

  const svg = (kind: string, text: TicketText, ticketNo: number, id: string, art?: string) => new Raw(renderTicket({ kind: kind as EventKind, text, ticketNo, dropId: id, ...(art ? { art } : {}) }), "image/svg+xml");

  function manage(id: string) {
    const { d, meta } = drop(id);
    const used = store.checkedIn(id);
    return {
      ...publicDrop(d, meta), holdMs: d.holdMs, maxEntries: d.maxEntries, seedDeadline: d.seedDeadline, claimWindowMs: meta.claimWindowMs,
      entries: d.entries.map((e) => ({ id: e.paymentHash.slice(2, 10), state: e.state, ticketNo: e.ticketNo, promoter: e.promoter, round: e.round, checkedIn: !!e.ticketRef && used.has(e.ticketRef) })),
      log: d.log, report: engine.report(id), checkedIn: used.size, gateKey: gateKey(id),
      agent: agentView(d, meta.claimWindowMs, used.size),
    };
  }

  /** What the agent shows on the manage page: what it did, who it is reminding, and the report once the drop ends. */
  function agentView(d: Drop, claimWindowMs: number, checkedIn: number) {
    const final = finalReport(d, engine.report(d.id), checkedIn);
    return {
      activity: activity(d.log),
      reminder: claimReminder(d, claimWindowMs, now()),
      ...(final ? { final: { outcome: final.outcome, entries: final.entries, sold: final.sold, tickets: final.tickets, refunded: final.refunded, checkedIn: final.checkedIn, lines: final.lines } } : {}),
    };
  }

  /** Drafts per organizer account in the last hour: the model costs money, so each account gets a few. */
  const drafts = new Map<string, number[]>();
  async function agentDraft(req: IncomingMessage) {
    const accountId = accountOf(req);
    if (!accountId) throw new HttpError(401, "sign in to ask Stubb");
    if (!deps.agent) throw new HttpError(503, "the Stubb agent is not connected; fill the form by hand");
    const b = await body(req, 4_096);
    if (typeof b.message !== "string") throw new HttpError(400, "message must be text");
    if (b.message.length > MAX_MESSAGE) throw new HttpError(400, `message must be at most ${MAX_MESSAGE} characters`);
    const offsetMin = b.offsetMin === undefined ? 0 : int(b.offsetMin, "offsetMin", -840, 840);
    const recent = (drafts.get(accountId) ?? []).filter((t) => t > now() - HOUR);
    if (recent.length >= (deps.agent.draftsPerHour ?? 20)) throw new HttpError(429, "Stubb has drafted a lot for you this hour; try again later or fill the form by hand");
    drafts.set(accountId, [...recent, now()]);
    try {
      const cur = typeof b.cur === "string" && (CURRENCIES as readonly string[]).includes(b.cur) ? (b.cur as Currency) : undefined;
      const ckb = deps.ckb;
      const usdPerCkb = ckb ? async () => (await ckb.usdPerCkb()).price : undefined;
      const r = await draftDrop(b.message, deps.agent.chat, { now: now(), offsetMin, cur, usdPerCkb });
      return { draft: r.draft, notes: r.notes, publish: "review each step, then press Publish: Stubb never publishes for you" };
    } catch (e) {
      throw new HttpError(e instanceof AgentError ? 422 : 502, e instanceof Error ? e.message : "Stubb couldn't make a draft");
    }
  }

  const asks = new Map<string, number[]>();
  async function ask(req: IncomingMessage) {
    if (!deps.agent) throw new HttpError(503, "Ask Stubb is not connected here; read the docs at /docs");
    const b = await body(req, 16_384);
    if (typeof b.question !== "string" || !b.question.trim()) throw new HttpError(400, "question must be text");
    const who = ip(req, deps.trustProxy);
    const recent = (asks.get(who) ?? []).filter((t) => t > now() - HOUR);
    if (recent.length >= 30) throw new HttpError(429, "you've asked a lot this hour; try again later, or read the docs at /docs");
    asks.set(who, [...recent, now()]);
    try {
      return { answer: await askStubb(b.question, cleanHistory(b.history), deps.agent.chat) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      throw new HttpError(/^(ask a question|questions must)/.test(msg) ? 400 : 502, msg || "Stubb couldn't answer that just now");
    }
  }

  /** AI art from a client is never trusted: it passes the same allow-list as the model's output. */
  function checkedArt(v: unknown): string {
    if (typeof v !== "string" || v.length > MAX_ART_BYTES) throw new HttpError(400, `art must be an SVG of at most ${MAX_ART_BYTES} bytes`);
    const c = checkArt(v);
    if (!c.ok) throw new HttpError(400, `art rejected: ${c.errors.slice(0, 3).join("; ")}`);
    return v;
  }
  const kindOf = (v: unknown) => {
    const k = str(v, "kind", 20);
    if (!(EVENT_KINDS as readonly string[]).includes(k)) throw new HttpError(400, `kind must be one of ${EVENT_KINDS.join(", ")}`);
    return k as EventKind;
  };

  /** Paints a ticket background from a short style. Signed in and limited per hour: each one is a paid model call. */
  const paints = new Map<string, number[]>();
  async function studioArt(req: IncomingMessage) {
    const accountId = accountOf(req);
    if (!accountId) throw new HttpError(401, "sign in to paint a ticket background");
    if (!deps.studio) throw new HttpError(503, "ticket backgrounds are not connected; the theme's own art is used");
    const b = await body(req, 2_048);
    const kind = kindOf(b.kind);
    const brief = str(b.brief, "brief", 120);
    const recent = (paints.get(accountId) ?? []).filter((x) => x > now() - HOUR);
    if (recent.length >= (deps.studio.artPerHour ?? 12)) throw new HttpError(429, "you have painted a lot of backgrounds this hour; try again later");
    paints.set(accountId, [...recent, now()]);
    let r;
    try {
      r = await designArt(brief, THEMES[kind], deps.studio.chat);
    } catch {
      throw new HttpError(502, "the background could not be painted just now; try again, or keep the theme's art");
    }
    if (!r.check.ok) throw new HttpError(422, "the background didn't pass our checks; try another style, or keep the theme's art");
    return { art: r.art, attempts: r.attempts, bytes: r.check.bytes };
  }

  /** Posters for a drop: who may make them, and the words printed on them. */
  const DAY = 24 * HOUR;
  const posterMaker = (req: IncomingMessage, dropId: string) => {
    organizer(req, dropId);
    return accountOf(req) ?? `key:${dropId}`;
  };
  const posterText = (dropId: string) => {
    const { d, meta } = drop(dropId);
    return { name: d.name, date: meta.date, venue: meta.venue, price: `$${Number(formatUnits(meta.priceUsdt, 18)).toFixed(2)}`, url: new URL(`/d/${dropId}`, deps.origin ?? "http://localhost").href };
  };
  const posterView = (r: PosterRecord) => ({
    id: r.id, dropId: r.dropId, framing: r.framing, look: r.look ?? "", quality: r.quality, prompt: r.prompt, promptBy: r.promptBy, model: r.model, createdAt: r.createdAt,
    story: `/api/posters/${r.id}/story.png`, square: `/api/posters/${r.id}/square.png`,
    ...(r.kept ? { kept: { ...r.kept, check: `/posters/check` } } : {}),
    by: r.by ?? "organizer", ...(r.discardedAt ? { discardedAt: r.discardedAt } : {}),
    ...(r.chargeId ? { charge: cfoOf(r.dropId).log.find((x) => x.id === r.chargeId) } : {}),
  });
  const drawnOf = (p: { record: PosterRecord; image: Buffer }): DrawnImage => ({ bytes: p.image, mime: p.record.mime, model: p.record.model });

  /** A drop's CFO, with the default rules until the organizer sets their own. */
  const cfoOf = (dropId: string): CfoRecord => store.cfo(dropId) ?? { settings: { ...DEFAULT_SETTINGS }, log: [], secrets: {} };
  const cfoView = (dropId: string) => {
    const c = cfoOf(dropId);
    return { settings: c.settings, report: report(c.settings, c.log, now()), log: c.log.slice().reverse(), priceCkb: deps.toolPay?.priceCkb ?? 0, connected: !!deps.toolPay, allowed: ALLOWED };
  };
  const finish = (dropId: string, chargeId: string, state: Charge["state"], note?: string) => {
    const c = cfoOf(dropId);
    c.log = c.log.map((x) => (x.id === chargeId ? { ...x, state, doneAt: now(), ...(note ? { note } : {}) } : x));
    delete c.secrets[chargeId];
    store.saveCfo(dropId, c);
  };

  /**
   * Pays for one of Stubb's tools from the organizer's Fiber balance, through the CFO's rules: a hold
   * invoice from Stubb that the organizer's node pays. It stays held until the poster is kept (settled)
   * or discarded or failed (cancelled: the CKB goes back).
   */
  async function charge(dropId: string, by: Charge["by"], why: string): Promise<Charge> {
    const pay = deps.toolPay!;
    const c = cfoOf(dropId);
    const verdict = mayPay(c.settings, c.log, "poster", pay.priceCkb, by, now());
    if (!verdict.ok) throw new HttpError(402, `The CFO said no: ${verdict.reason}.`);
    const preimage = randomBytes(32);
    const paymentHash = `0x${createHash("sha256").update(preimage).digest("hex")}` as Hex;
    const ch: Charge = { id: randomBytes(8).toString("hex"), at: now(), kind: "poster", ckb: pay.priceCkb, by, why, paymentHash, state: "held" };
    c.log.push(ch);
    c.secrets[ch.id] = `0x${preimage.toString("hex")}`;
    store.saveCfo(dropId, c); // counted against the budget before any money moves
    try {
      const invoice = await pay.hold(paymentHash, BigInt(pay.priceCkb) * SHANNONS_PER_CKB, `Stubb poster for ${drop(dropId).d.name}`);
      await pay.pay(invoice);
      const until = now() + (pay.waitMs ?? 30_000);
      for (;;) {
        const st = await pay.status(paymentHash);
        if (st === "Received" || st === "Paid") break;
        if (st === "Cancelled" || st === "Expired" || now() > until) throw new Error(`payment ${st}`);
        await new Promise((ok) => setTimeout(ok, pay.pollMs ?? 500));
      }
    } catch (e) {
      await pay.cancel(paymentHash).catch(() => undefined);
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 160);
      console.error(`poster payment for ${dropId} failed: ${reason}`);
      finish(dropId, ch.id, "failed", `The Fiber payment didn't go through (${reason}), so nothing was spent.`);
      throw new HttpError(502, "The Fiber payment for the poster didn't go through; nothing was spent. Try again.");
    }
    return ch;
  }

  /** Draws a poster for a drop: the brain writes the photo request, the image model draws it. Finals are paid through the CFO. */
  async function drawPoster(dropId: string, maker: string, o: { framing: Framing; quality: "draft" | "final"; look: string; by: "agent" | "organizer"; why: string }) {
    if (!deps.posters) throw new HttpError(503, "posters are not connected");
    const since = Math.floor(now() / DAY) * DAY; // since 00:00 UTC
    const cap = o.quality === "final" ? (deps.posters.finalsPerDay ?? 3) : (deps.posters.draftsPerDay ?? 12);
    if (store.postersMadeSince(maker, since, o.quality) >= cap) throw new HttpError(429, `you have made ${cap} ${o.quality} posters today; more tomorrow (00:00 UTC)`);
    const ch = o.quality === "final" && deps.toolPay ? await charge(dropId, o.by, o.why) : undefined;
    const { d, meta } = drop(dropId);
    const { prompt, by } = await writePosterPrompt({ name: d.name, kind: meta.ticketKind, date: meta.date, venue: meta.venue, look: o.look }, o.framing, deps.posters.chat);
    const seed = randomInt(1, 2 ** 31);
    let img: DrawnImage;
    try {
      img = await deps.posters.draw({ prompt, quality: o.quality, seed });
    } catch (e) {
      if (ch) await refund(dropId, ch.id, "The poster couldn't be drawn, so the payment was cancelled and the CKB went back.");
      if (e instanceof ImageError && e.outOfQuota) throw new HttpError(429, "the image model has used today's allowance; try again after 00:00 UTC");
      throw new HttpError(502, "the poster could not be drawn just now; try again");
    }
    const record: PosterRecord = { id: randomBytes(12).toString("hex"), dropId, maker, prompt, promptBy: by, framing: o.framing, ...(o.look ? { look: o.look } : {}), quality: o.quality, seed, model: img.model, mime: img.mime, createdAt: now(), by: o.by, ...(ch ? { chargeId: ch.id } : {}) };
    store.savePoster(record, img.bytes);
    if (ch) {
      const c = cfoOf(dropId);
      c.log = c.log.map((x) => (x.id === ch.id ? { ...x, posterId: record.id } : x));
      store.saveCfo(dropId, c);
    }
    return record;
  }

  async function refund(dropId: string, chargeId: string, note: string) {
    const ch = cfoOf(dropId).log.find((x) => x.id === chargeId);
    if (!ch || ch.state !== "held") return;
    await deps.toolPay!.cancel(ch.paymentHash as Hex);
    finish(dropId, chargeId, "refunded", note);
  }

  async function makePoster(req: IncomingMessage, dropId: string) {
    const maker = posterMaker(req, dropId);
    if (!deps.posters) throw new HttpError(503, "posters are not connected");
    const b = await body(req, 2_048);
    const framing = (typeof b.framing === "string" ? b.framing : "medium") as Framing;
    if (!(FRAMINGS as readonly string[]).includes(framing)) throw new HttpError(400, `framing must be one of ${FRAMINGS.join(", ")}`);
    const quality = b.quality === "final" ? "final" : "draft";
    const look = typeof b.look === "string" ? b.look.trim().slice(0, 160) : "";
    return posterView(await drawPoster(dropId, maker, { framing, quality, look, by: "organizer", why: "You made a final poster." }));
  }

  /** Keeps a final poster: its held payment settles, and both sizes are rendered once, stored, and fingerprinted. */
  async function keepRecord(posterId: string) {
    const p = store.poster(posterId);
    if (!p) throw new HttpError(404, "no such poster");
    if (p.record.kept) return p.record;
    if (p.record.discardedAt) throw new HttpError(409, "this poster was discarded");
    if (p.record.quality !== "final") throw new HttpError(409, "make a final poster from this look before keeping it");
    if (p.record.chargeId && deps.toolPay) {
      const c = cfoOf(p.record.dropId);
      const ch = c.log.find((x) => x.id === p.record.chargeId);
      if (ch?.state === "held") {
        await deps.toolPay.settle(ch.paymentHash as Hex, c.secrets[ch.id] as Hex);
        finish(p.record.dropId, ch.id, "settled");
      } else if (ch && ch.state !== "settled") throw new HttpError(409, "this poster's payment was cancelled; make a new one");
    }
    const text = posterText(p.record.dropId);
    const prints = Object.fromEntries((Object.keys(SIZES) as PosterSize[]).map((size) => {
      const png = renderPoster(drawnOf(p), text, size);
      const fp = fingerprint(png);
      store.savePosterFile(fp, posterId, size, png);
      return [size, fp];
    })) as Record<PosterSize, string>;
    const record = { ...p.record, kept: { at: now(), story: prints.story, square: prints.square } };
    store.updatePoster(record);
    return record;
  }
  async function keepPoster(req: IncomingMessage, posterId: string) {
    const p = store.poster(posterId);
    if (!p) throw new HttpError(404, "no such poster");
    posterMaker(req, p.record.dropId);
    return posterView(await keepRecord(posterId));
  }

  /** Discards a poster that isn't kept: its held payment is cancelled, so the CKB goes back. */
  async function discardPoster(req: IncomingMessage, posterId: string) {
    const p = store.poster(posterId);
    if (!p) throw new HttpError(404, "no such poster");
    posterMaker(req, p.record.dropId);
    if (p.record.kept) throw new HttpError(409, "a kept poster can't be discarded; its payment has settled");
    if (p.record.chargeId && deps.toolPay) await refund(p.record.dropId, p.record.chargeId, "You discarded the poster, so the payment was cancelled and the CKB went back.");
    const record = { ...p.record, discardedAt: now() };
    store.updatePoster(record);
    return posterView(record);
  }

  /** The CFO's page: rules, money report and spending log. Only the organizer can read or change them. */
  async function cfoRoute(req: IncomingMessage, dropId: string) {
    organizer(req, dropId);
    if (req.method === "POST") {
      const c = cfoOf(dropId);
      c.settings = readSettings(await body(req, 2_048), c.settings);
      store.saveCfo(dropId, c);
    }
    const { d, meta } = drop(dropId);
    const pub = publicDrop(d, meta);
    const rep = engine.report(dropId);
    const ckbOf = (shannons: bigint) => Number(shannons) / Number(SHANNONS_PER_CKB);
    return { ...cfoView(dropId), tickets: { sold: pub.sold ?? pub.entries, total: pub.tickets, phase: d.phase, ticketsPaid: rep.ticketsPaid, paidToYouCkb: ckbOf(rep.organizerNet) } };
  }

  /** The agent's own marketing moves, run in the background for drops whose organizer switched it on. */
  async function agentMarketing() {
    for (const dropId of store.cfoDrops()) {
      // One drop's failure (a node down, a poster that won't draw) never stops the agent for the others.
      try {
        await agentStep(dropId);
      } catch (e) {
        tickError(`agent ${dropId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  async function agentStep(dropId: string) {
    const meta = store.meta(dropId);
    if (!meta) return;
    // Held payments nobody kept: the agent's own are kept after an hour (the organizer could discard
    // them until then); the organizer's own are cancelled, so their CKB goes back.
    for (const ch of cfoOf(dropId).log.filter((x) => x.state === "held" && now() - x.at >= HOLD_KEEP_MS)) {
      const poster = ch.posterId ? store.poster(ch.posterId) : undefined;
      if (ch.by === "agent" && poster && !poster.record.discardedAt) await keepRecord(poster.record.id);
      else await refund(dropId, ch.id, "Nobody kept the poster within an hour, so the payment was cancelled and the CKB went back.");
    }
    if (!deps.posters || !deps.toolPay) return;
    const c = cfoOf(dropId);
    const d = engine.get(dropId);
    const pub = publicDrop(d, meta);
    const move = nextMove(c.settings, { phase: d.phase, opensAt: d.opensAt, closesAt: d.closesAt, tickets: d.tickets, sold: pub.sold ?? pub.entries }, c.log, now());
    if (!move.make) return;
    if (!mayPay(c.settings, c.log, "poster", deps.toolPay.priceCkb, "agent", now()).ok) return;
    await drawPoster(dropId, `agent:${dropId}`, { framing: c.log.some((x) => x.by === "agent") ? "wide" : "medium", quality: "final", look: move.look ?? "", by: "agent", why: move.why });
  }

  /** CKB per dollar, in the same shape as the other rates; cached for five minutes. */
  let ckbCache: { at: number; v: { perUsdt: number; asOf: number } } | undefined;
  async function ckbRate() {
    if (!deps.ckb) throw new HttpError(503, "rates are not connected");
    if (ckbCache && now() - ckbCache.at < 300_000) return ckbCache.v;
    const r = await deps.ckb.usdPerCkb();
    ckbCache = { at: now(), v: { perUsdt: 1 / r.price, asOf: r.asOf * 1000 } };
    return ckbCache.v;
  }

  /** A poster's PNG. Kept posters: the exact stored file (its fingerprint matches). Others: drawn now. */
  function posterPng(posterId: string, file: string) {
    const size = file.replace(/\.png$/, "") as PosterSize;
    if (!(size in SIZES) || !file.endsWith(".png")) throw new HttpError(404, "not found");
    const p = store.poster(posterId);
    if (!p) throw new HttpError(404, "no such poster");
    if (p.record.kept) {
      const f = store.posterFile(p.record.kept[size]);
      if (f) return new Raw(f.png, "image/png", "public, max-age=86400, immutable");
    }
    return new Raw(renderPoster(drawnOf(p), posterText(p.record.dropId), size), "image/png", "private, max-age=60");
  }

  /** Is this file a poster an organizer kept on Stubb? Looked up by its fingerprint. */
  function checkPoster(fp: string) {
    if (!/^0x[0-9a-f]{64}$/.test(fp)) throw new HttpError(400, "fingerprint must be 0x and 64 hex characters");
    const f = store.posterFile(fp);
    const p = f && store.poster(f.posterId);
    if (!f || !p?.record.kept) return { match: false, fingerprint: fp };
    const { d } = drop(p.record.dropId);
    return { match: true, fingerprint: fp, size: f.size, posterId: p.record.id, dropId: p.record.dropId, event: d.name, keptAt: p.record.kept.at, page: `/d/${p.record.dropId}` };
  }

  /** Closes entries and fixes the draw's Bitcoin block: the first one mined after this moment. */
  async function closeDrop(id: string) {
    const height = await deps.bitcoin.tipHeight();
    const entryListHash = await engine.close(id);
    const meta = drop(id).meta;
    store.updateMeta(id, { ...meta, drawHeight: height + 1 });
    return { entryListHash, drawBlock: height + 1 };
  }
  /** The organizer keeps an instant sale open longer, and may move the event date with it. */
  function extendDrop(id: string, b: Record<string, unknown>) {
    const { meta } = drop(id);
    const closesAt = typeof b.closesAt === "number" ? b.closesAt : typeof b.closesAt === "string" ? Date.parse(b.closesAt) : NaN;
    if (!Number.isFinite(closesAt)) throw new HttpError(400, "closesAt must be a time (milliseconds or an ISO date)");
    let d;
    try { d = engine.extend(id, closesAt); } catch (e) { throw new HttpError(400, (e as Error).message); }
    const date = b.date === undefined ? undefined : str(b.date, "date", 32);
    const next = date ? { ...meta, date } : meta;
    store.saveDrop(d);
    if (date) store.updateMeta(id, next);
    return publicDrop(d, next);
  }
  class Waiting extends HttpError {}
  /** Draws once the chosen Bitcoin block exists. Until then: 409, and the background work tries again. */
  async function drawDrop(id: string) {
    const meta = drop(id).meta;
    const height = meta.drawHeight ?? (await deps.bitcoin.tipHeight()) + 1; // drops closed before heights were recorded
    if (!meta.drawHeight) store.updateMeta(id, { ...meta, drawHeight: height });
    const hash = await deps.bitcoin.hashAt(height);
    if (!hash) throw new Waiting(409, `waiting for Bitcoin block ${height}, the first mined after entries closed (about 10 minutes); Stubb draws as soon as it arrives`);
    const winners = await engine.draw(id, meta.seed, hash);
    return { winners, draw: engine.get(id).draw, drawBlock: height };
  }

  function holderEntry(paymentHash: string) {
    const h = store.entry(paymentHash);
    if (!h) throw new HttpError(404, "no such entry");
    const e = engine.get(h.dropId).entries.find((x) => x.paymentHash === paymentHash);
    if (!e) throw new HttpError(404, "no such entry");
    return { h, e };
  }
  const pubkeyOf = (b: Record<string, unknown>) => {
    const k = str(b.pubkey, "pubkey", 68).toLowerCase() as Hex;
    if (!PUBKEY.test(k)) throw new HttpError(400, "pubkey must be a compressed secp256k1 public key (0x02… or 0x03…)");
    return k;
  };
  async function ownLock(e: { buyerLockHash: Hex }, pubkey: Hex) {
    if (!deps.holder) throw new HttpError(503, "tickets are not connected");
    if ((await deps.holder.lockFor(pubkey)).hash !== e.buyerLockHash) throw new HttpError(403, "this key does not hold this entry");
  }

  async function claim(paymentHash: string, b: Record<string, unknown>) {
    const { e } = holderEntry(paymentHash);
    const preimage = str(b.preimage, "preimage", 66) as Hex;
    if (!verifyPreimage(preimage, paymentHash)) throw new HttpError(403, "that secret does not match this entry");
    const pubkey = pubkeyOf(b);
    await ownLock(e, pubkey);
    if (e.state !== "ticket" || !e.ticketRef) throw new HttpError(409, e.state === "paid" ? "this ticket is already claimed" : "there is no ticket to claim for this entry yet");
    return { txHash: await deps.holder!.claim(e.ticketRef, pubkey, preimage) };
  }

  async function door(paymentHash: string, b: Record<string, unknown>, sign: boolean) {
    const { h, e } = holderEntry(paymentHash);
    if (!deps.holder) throw new HttpError(503, "tickets are not connected");
    if (e.state !== "paid" || !e.ticketRef) throw new HttpError(409, "claim your ticket first");
    if (!sign) {
      const pubkey = pubkeyOf(b);
      await ownLock(e, pubkey);
      const prepared = await deps.holder.prepareDoor(e.ticketRef, pubkey);
      store.saveDoor(paymentHash, { pubkey, position: prepared.position, tx: prepared.tx, message: prepared.message });
      return { message: prepared.message };
    }
    const pending = store.door(paymentHash);
    if (!pending) throw new HttpError(409, "prepare the door check first");
    const signature = str(b.signature, "signature", 132) as Hex;
    if (!deps.holder.verify(pending.message, signature, pending.pubkey)) throw new HttpError(403, "the signature does not match this ticket's key");
    store.saveDoor(paymentHash, { ...pending, signed: deps.holder.signDoor(pending.tx, pending.position, signature) });
    return { ready: true, dropId: h.dropId };
  }

  /** Gate: a door code "stubb1:<paymentHash>:<ms>:<signature>" from the holder's phone. */
  async function admitCode(id: string, code: string) {
    const [tag, paymentHash, ts, signature] = code.split(":");
    if (tag !== "stubb1" || !paymentHash || !HASH.test(paymentHash) || !ts || !signature) return { admitted: false, reason: "this is not a Stubb ticket code" };
    const h = store.entry(paymentHash);
    const e = engine.get(id).entries.find((x) => x.paymentHash === paymentHash);
    if (!h || h.dropId !== id || !e?.ticketNo) return { admitted: false, reason: "this ticket is not for this event" };
    if (Math.abs(now() - Number(ts)) > DOOR_CODE_MAX_AGE_MS) return { admitted: false, ticketNo: e.ticketNo, reason: "this code is old: ask the holder to open their ticket again (a screenshot will not work)" };
    const pending = store.door(paymentHash);
    if (!pending?.signed || !deps.holder) return { admitted: false, ticketNo: e.ticketNo, reason: "the holder has not opened their ticket for the door yet" };
    if (!deps.holder.verify(doorMessage(paymentHash, Number(ts)), signature as Hex, pending.pubkey)) return { admitted: false, ticketNo: e.ticketNo, reason: "the code is not signed by this ticket's key" };
    return checkin(id, { ticketNo: e.ticketNo, tx: pending.signed });
  }

  // ---------- organizer passkeys ----------

  /** Open sign-in ceremonies: one challenge each, for five minutes. */
  const flows = new Map<string, { challenge: string; expires: number; register?: { accountId: string; name: string } }>();
  const newFlow = (challenge: string, register?: { accountId: string; name: string }) => {
    for (const [k, f] of flows) if (f.expires < now()) flows.delete(k);
    if (flows.size > 10_000) throw new HttpError(429, "too many sign ins in progress; try again shortly");
    const flow = randomUUID();
    flows.set(flow, { challenge, expires: now() + 5 * 60_000, ...(register ? { register } : {}) });
    return flow;
  };
  const takeFlow = (b: Record<string, unknown>) => {
    const f = typeof b.flow === "string" ? flows.get(b.flow) : undefined;
    if (typeof b.flow === "string") flows.delete(b.flow); // a challenge is answered once
    if (!f || f.expires < now()) throw new HttpError(400, "this sign in expired; start again");
    return f;
  };
  const startSession = (accountId: string) => {
    const token = randomBytes(32).toString("base64url");
    store.saveSession(sha(token), accountId, now() + SESSION_MS);
    return `stubb_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${deps.secureCookies ? "; Secure" : ""}`;
  };
  const passkeys = () => {
    if (!deps.passkeys) throw new HttpError(503, "passkey sign in is not available");
    return deps.passkeys;
  };

  async function auth(action: string, b: Record<string, unknown>, setCookie: (c: string) => void) {
    if (action === "register-options") {
      const name = str(b.name, "name", 40);
      const accountId = randomUUID();
      const { options, challenge } = await passkeys().registrationOptions({ id: accountId, name });
      return { flow: newFlow(challenge, { accountId, name }), options };
    }
    if (action === "register-verify") {
      const f = takeFlow(b);
      if (!f.register) throw new HttpError(400, "this sign in expired; start again");
      let pk;
      try {
        pk = await passkeys().verifyRegistration(b.response, f.challenge);
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : "the passkey could not be verified");
      }
      store.createAccount(f.register.accountId, f.register.name, now());
      store.savePasskey({ ...pk, accountId: f.register.accountId });
      setCookie(startSession(f.register.accountId));
      return { account: store.account(f.register.accountId) };
    }
    if (action === "login-options") {
      const { options, challenge } = await passkeys().authenticationOptions();
      return { flow: newFlow(challenge), options };
    }
    if (action === "login-verify") {
      const f = takeFlow(b);
      const id = (b.response as { id?: unknown } | undefined)?.id;
      const pk = typeof id === "string" ? store.passkey(id) : undefined;
      if (!pk) throw new HttpError(401, "this passkey isn't registered with Stubb");
      let counter: number;
      try {
        counter = (await passkeys().verifyAuthentication(b.response, f.challenge, pk)).counter;
      } catch (e) {
        throw new HttpError(401, e instanceof Error ? e.message : "the passkey could not be verified");
      }
      store.savePasskey({ ...pk, counter });
      setCookie(startSession(pk.accountId));
      return { account: store.account(pk.accountId) };
    }
    throw new HttpError(404, "not found");
  }

  async function route(req: IncomingMessage, setCookie: (c: string) => void): Promise<unknown> {
    const url = new URL(req.url ?? "/", "http://x");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "api") throw new HttpError(404, "not found");
    const [, res, id, action] = parts;
    if (req.method === "POST" && res === "auth" && id === "logout") {
      const t = cookie(req, "stubb_session");
      if (t) store.endSession(sha(t));
      setCookie(`stubb_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${deps.secureCookies ? "; Secure" : ""}`);
      return { ok: true };
    }
    if (req.method === "POST" && res === "auth" && id && action) return auth(`${id}-${action}`, await body(req), setCookie);
    if (res === "me" && id === "vault") {
      const accountId = accountOf(req);
      if (!accountId) throw new HttpError(401, "not signed in");
      if (req.method === "GET") return store.vault(accountId) ?? { box: null };
      if (req.method === "POST") {
        const box = (await body(req, 300_000)).box;
        if (typeof box !== "string" || !/^[A-Za-z0-9_-]{24,280000}$/.test(box)) throw new HttpError(400, "box must be the encrypted vault (base64url)");
        store.saveVault(accountId, box, now());
        return { ok: true, updatedAt: now() };
      }
    }
    if (req.method === "GET" && res === "me" && !id) {
      const accountId = accountOf(req);
      const account = accountId ? store.account(accountId) : undefined;
      if (!account) throw new HttpError(401, "not signed in");
      return { account, drops: store.dropsOwnedBy(account.id) };
    }
    if (req.method === "POST" && res === "agent" && id === "draft") return agentDraft(req);
    if (req.method === "POST" && res === "ask" && !id) return ask(req);
    if (req.method === "POST" && res === "studio" && id === "art") return studioArt(req);
    if (req.method === "POST" && res === "studio" && id === "preview") {
      const b = await body(req, 16_384);
      const field = (k: string, fallback: string, max: number) => (typeof b[k] === "string" && (b[k] as string).trim() ? (b[k] as string).trim() : fallback).slice(0, max);
      const art = b.art ? checkedArt(b.art) : undefined;
      return { svg: renderTicket({ kind: kindOf(b.kind), text: { EVENT: field("name", "Your event", 40), DATE: field("date", "Date", 32), VENUE: field("venue", "Venue", 40), PRICE: field("price", "Price", 16) }, ticketNo: 1, dropId: "00000000a1b2c3d4", ...(art ? { art } : {}) }) };
    }
    if (req.method === "POST" && res === "drops" && !id) return create(await body(req), accountOf(req));
    if (res === "drops" && id && action === "posters") {
      if (req.method === "POST") return makePoster(req, id);
      if (req.method === "GET") { posterMaker(req, id); return { posters: store.postersOf(id).map(posterView), connected: !!deps.posters }; }
    }
    if (req.method === "GET" && res === "posters" && id === "check" && action) return checkPoster(action.toLowerCase());
    if (req.method === "POST" && res === "posters" && id && action === "keep") return keepPoster(req, id);
    if (req.method === "POST" && res === "posters" && id && action === "discard") return discardPoster(req, id);
    if (res === "drops" && id && action === "cfo" && (req.method === "GET" || req.method === "POST")) return cfoRoute(req, id);
    if (req.method === "GET" && res === "posters" && id && action) return posterPng(id, action);
    if (req.method === "GET" && res === "drops" && id && action === "gate") {
      gateStaff(req, id);
      const { d } = drop(id);
      return { id, name: d.name, phase: d.phase, checkedIn: store.checkedIn(id).size };
    }
    if (req.method === "POST" && res === "drops" && id && action === "checkin") {
      gateStaff(req, id);
      const b = await body(req);
      return typeof b.code === "string" ? admitCode(id, b.code) : checkin(id, b);
    }
    if (req.method === "GET" && res === "drops" && !id) return engine.list().flatMap((d) => { const m = store.meta(d.id); return m ? [publicDrop(d, m)] : []; }).sort((a, b) => b.opensAt - a.opensAt);
    if (req.method === "GET" && res === "drops" && id && action === "ticket.svg") {
      const { d, meta } = drop(id);
      return svg(meta.ticketKind, ticketText(d, meta), 1, d.seedCommitment.slice(2, 18), meta.art);
    }
    if (req.method === "GET" && res === "drops" && id && action === "share.png") {
      const { d, meta } = drop(id);
      return new Raw(shareCard(renderTicket({ kind: meta.ticketKind as EventKind, text: ticketText(d, meta), ticketNo: 1, dropId: d.seedCommitment.slice(2, 18), ...(meta.art ? { art: meta.art } : {}) })), "image/png", "public, max-age=300");
    }
    if (req.method === "GET" && res === "entries" && id && action === "ticket.svg") {
      const { h, e } = holderEntry(id);
      const { d, meta } = drop(h.dropId);
      return svg(meta.ticketKind, ticketText(d, meta), e.ticketNo ?? 1, id.slice(2, 18), meta.art); // the design the ticket record hashes
    }
    if (req.method === "GET" && res === "preview.svg") {
      const q = url.searchParams;
      const kind = q.get("kind") ?? "party";
      if (!(EVENT_KINDS as readonly string[]).includes(kind)) throw new HttpError(400, `kind must be one of ${EVENT_KINDS.join(", ")}`);
      const field = (k: string, fallback: string) => (q.get(k) ?? "").trim() || fallback;
      return svg(kind, { EVENT: field("name", "Your event").slice(0, 40), DATE: field("date", "Date").slice(0, 32), VENUE: field("venue", "Venue").slice(0, 40), PRICE: field("price", "Price").slice(0, 16) }, 1, "00000000a1b2c3d4");
    }
    if (req.method === "GET" && res === "rates" && id) {
      if (id.toUpperCase() === "CKB") return ckbRate();
      if (!deps.rates) throw new HttpError(503, "rates are not connected");
      return deps.rates(id.toUpperCase());
    }
    if (req.method === "POST" && res === "ckb" && id === "lock") {
      if (!deps.holder) throw new HttpError(503, "tickets are not connected");
      return deps.holder.lockFor(pubkeyOf(await body(req)));
    }
    if (req.method === "GET" && res === "demo" && !id) return demoInfo();
    if (req.method === "POST" && res === "entries" && id && action === "demo") return demoPay(id, ip(req, deps.trustProxy));
    if (req.method === "POST" && res === "entries" && id && action === "claim") return claim(id, await body(req));
    if (req.method === "POST" && res === "entries" && id && action === "door") return door(id, await body(req), parts[4] === "sign");
    if (req.method === "GET" && res === "drops" && id && !action) {
      const { d, meta } = drop(id);
      const kept = store.postersOf(d.id).filter((p) => p.kept).sort((a, b) => b.kept!.at - a.kept!.at)[0];
      return { ...publicDrop(d, meta), ...(kept ? { poster: { story: `/api/posters/${kept.id}/story.png`, square: `/api/posters/${kept.id}/square.png` } } : {}) };
    }
    if (req.method === "POST" && res === "drops" && id && action === "entries") return enter(id, await body(req));
    if (req.method === "GET" && res === "entries" && id) return status(id);
    if (res === "drops" && id && ["close", "draw", "report", "manage", "extend"].includes(action ?? "")) {
      organizer(req, id);
      if (req.method === "POST" && action === "extend") return extendDrop(id, await body(req));
      if (req.method === "POST" && action === "close") return closeDrop(id);
      if (req.method === "POST" && action === "draw") return drawDrop(id);
      if (req.method === "GET" && action === "report") {
        const r = engine.report(id);
        const meta = drop(id).meta;
        const guarantee = (meta.guaranteeUsdt ?? 0n) * BigInt(r.ticketsPaid);
        return { ...r, guarantee: { paidBy: meta.guaranteePaidBy ?? "organizer", perTicketUsdt: formatUnits(meta.guaranteeUsdt ?? 0n, USDT_DECIMALS), totalUsdt: formatUnits(guarantee, USDT_DECIMALS) } };
      }
      if (req.method === "GET" && action === "manage") return manage(id);
    }
    throw new HttpError(404, "not found");
  }

  // Fixed one-minute windows per address.
  const limits = deps.rateLimit ?? { perMinute: 600, writesPerMinute: 60 };
  let window = 0;
  const hits = new Map<string, { all: number; writes: number }>();
  const limited = (req: IncomingMessage) => {
    const w = Math.floor(now() / 60_000);
    if (w !== window) { window = w; hits.clear(); }
    const h = hits.get(ip(req, deps.trustProxy)) ?? { all: 0, writes: 0 };
    h.all++;
    if (req.method !== "GET") h.writes++;
    hits.set(ip(req, deps.trustProxy), h);
    return h.all > limits.perMinute || (req.method !== "GET" && h.writes > limits.writesPerMinute);
  };

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    let status = 200, out: unknown;
    const headers: Record<string, string> = { ...SECURITY_HEADERS, "cache-control": "no-store" };
    try {
      if (limited(req)) throw new HttpError(429, "too many requests; wait a minute and try again");
      // Writes must be JSON: a page on another site can't send that without the browser asking first.
      if (req.method !== "GET" && !/^application\/json\b/.test(req.headers["content-type"] ?? "")) throw new HttpError(415, "send JSON (content-type: application/json)");
      out = await route(req, (c) => (headers["set-cookie"] = c));
      const id = new URL(req.url ?? "/", "http://x").pathname.split("/")[3];
      if (id && store.meta(id)) store.saveDrop(engine.get(id));
    } catch (e) {
      status = e instanceof HttpError ? e.status : 400;
      out = { error: e instanceof Error ? e.message : String(e) };
    }
    if (out instanceof Raw) {
      res.writeHead(status, { ...headers, "content-type": out.type, ...(out.cache && status === 200 ? { "cache-control": out.cache } : {}) });
      res.end(out.body);
      return;
    }
    res.writeHead(status, { ...headers, "content-type": "application/json" });
    res.end(json(out));
  };

  let lastTickError: string | undefined;
  /** Keeps a background error and logs it once (not every few seconds while it repeats). */
  function tickError(msg: string) {
    if (msg !== lastTickError) console.error(`tick: ${msg}`);
    lastTickError = msg;
  }
  /** Background work, run every few seconds: payments, holds, closing, the draw, the work after it, deadlines. */
  async function tick(): Promise<void> {
    const open = store.openEntries();
    for (const e of await deps.hub.tick(open)) store.saveEntry(e);
    for (const d of engine.list()) {
      // Stubb runs the sale: it closes entries when the window ends and draws when the chosen block arrives.
      // A failure on one drop (a node or Bitcoin source down) is retried next time and never stops the others.
      try {
        if (d.phase === "open") {
          await engine.refresh(d.id);
          if (d.mode === "instant") {
            await engine.advance(d.id); // tickets are made and paid for while the sale runs
            if (now() >= d.closesAt) await engine.endSales(d.id);
          } else if (now() >= d.closesAt && store.meta(d.id)) await closeDrop(d.id);
        }
        if (d.phase === "closed" && !(await engine.enforceSeedDeadline(d.id))) await drawDrop(d.id).catch((e) => { if (!(e instanceof Waiting)) throw e; });
        if (d.phase === "drawn") await engine.advance(d.id);
      } catch (e) {
        tickError(`${d.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
      store.saveDrop(d);
    }
    try {
      await agentMarketing();
    } catch (e) {
      tickError(`agent marketing: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** What a page's link preview shows: a drop's link, or a ticket's (which shows the drop, nothing of the holder). */
  function share(path: string): ShareInfo | undefined {
    const dropId = path.match(/^\/d\/([^/]+)(?:\/enter)?$/)?.[1] ?? (() => {
      const hash = path.match(/^\/t\/(0x[0-9a-f]{64})$/)?.[1];
      return hash ? store.entry(hash)?.dropId : undefined;
    })();
    const id = dropId ? decodeURIComponent(dropId) : undefined;
    const meta = id ? store.meta(id) : undefined;
    if (!id || !meta) return undefined;
    const d = engine.get(id);
    const t = ticketText(d, meta);
    const when = { open: "Entries open now.", closed: "Entries are closed.", drawn: "The draw is done.", done: "The draw is done.", cancelled: "This drop was cancelled." }[d.phase];
    return {
      title: d.name,
      description: [meta.date, meta.venue, t.PRICE].filter(Boolean).join(" · ") + `. ${when} Get a ticket or get your money back.`,
      image: `/api/drops/${encodeURIComponent(d.id)}/share.png`,
    };
  }

  return { handler, tick, share, lastTickError: () => lastTickError };
}
