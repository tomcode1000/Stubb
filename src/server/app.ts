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
 *   POST /api/drops/:id/checkin          organizer (gate staff): admit a ticket holder
 * Organizer routes need "Authorization: Bearer <organizer key>". `tick` runs the background work.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { formatUnits, parseUnits, type Address, type Hex } from "viem";
import { commitSeed } from "../drop/draw.js";
import { guaranteeFor, type Drop, type DropEngine } from "../drop/engine.js";
import { INVOICE_EXPIRY_SECONDS } from "../drop/fiber-port.js";
import { depositAddress, depositTerms, refundAddressProblems } from "../hub/deposit.js";
import { admit, type CheckinRule, type TxView } from "../gate/checkin.js";
import { ckbPayTerms, MIN_PAY_CAPACITY, quoteCkb, SHANNONS, type CkbPayTerms, type CkbScript } from "../hub/ckb-leg.js";
import type { Hub, HubEntry } from "../hub/hub.js";
import { EVENT_KINDS } from "../studio/themes.js";
import type { DropMeta, Store } from "./store.js";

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
  chain: { token: Address; swap: Address; factory: Address; hub: Address; blockTimeSec: number; currentBlock(): Promise<bigint> };
  /** What the organizer receives over Fiber for one ticket, fixed when the drop is published. */
  fiberPriceFor(priceUsdt: bigint): Promise<bigint>;
  /** A Bitcoin block hash mined after the close (the draw's outside randomness). */
  bitcoinBlockHash(): Promise<Hex>;
  channels: number;
  payWindowSec: number;
  marginSec: number;
  now?: () => number;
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
  };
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

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16_384) throw new HttpError(413, "request too large");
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
  return {
    id: d.id, name: d.name, kind: meta.ticketKind, phase: d.phase, tickets: d.tickets, waitlist: d.waitlist,
    priceUsdt: formatUnits(meta.priceUsdt, USDT_DECIMALS),
    checkout: { ticket: formatUnits(pay.ticket, USDT_DECIMALS), guarantee: formatUnits(pay.guarantee, USDT_DECIMALS), total: formatUnits(pay.total, USDT_DECIMALS), guaranteePaidBy: meta.guaranteePaidBy ?? "organizer" },
    entries,
    odds: entries > d.tickets ? `1 in ${Math.round((entries / d.tickets) * 10) / 10}` : "every entry wins",
    opensAt: d.opensAt, closesAt: d.closesAt, seedCommitment: d.seedCommitment,
    promoters: Object.keys(d.promoters),
    draw: d.draw ? { ...d.draw, verify: `npm run verify:draw` } : undefined,
  };
}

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
  const organizer = (req: IncomingMessage, id: string) => {
    const { meta } = drop(id);
    const key = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    const a = Buffer.from(sha(key)), b = Buffer.from(meta.organizerKeyHash);
    if (!key || a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(401, "organizer key required");
  };

  async function create(b: Record<string, unknown>) {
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
    const d = engine.create({
      id, name, price: await deps.fiberPriceFor(organizerUsdt), tickets: int(b.tickets, "tickets", 1, 10_000),
      timing: { entryWindowMs: int(b.entryWindowMinutes, "entryWindowMinutes", 2, 14 * 24 * 60) * 60_000, drawBufferMs: 2 * HOUR, claimWindowMs, settleMarginMs: 2 * HOUR },
      channels: deps.channels, seedCommitment: commitSeed(seed),
      waitlist: b.waitlist === undefined ? 0 : int(b.waitlist, "waitlist", 0, 10_000),
      promoters: (b.promoters ?? {}) as Record<string, number>,
    });
    const date = b.date === undefined ? undefined : str(b.date, "date", 32);
    const venue = b.venue === undefined ? undefined : str(b.venue, "venue", 40);
    const meta: DropMeta = { seed, organizerKeyHash: sha(organizerKey), priceUsdt, guaranteeUsdt, guaranteePaidBy, ticketKind: kind, claimWindowMs, ...(date ? { date } : {}), ...(venue ? { venue } : {}), createdAt: now() };
    store.saveDrop(d, meta);
    return { drop: publicDrop(d, meta), organizerKey };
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
      payBeforeBlock: terms.lockDeadline,
      ...(method === "address"
        ? { depositAddress: entry.depositAddress }
        : { lock: { contract: swap, preimageHash: paymentHash, amount: terms.amount, tokenAddress: token, claimAddress: hub, timelock: terms.timelock } }),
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
      address: ckb.payAddress(terms), payBeforeBlock: terms.payBeforeBlock,
    };
  }

  async function status(paymentHash: string) {
    const h = store.entry(paymentHash);
    if (!h) throw new HttpError(404, "no such entry");
    const e = engine.get(h.dropId).entries.find((x) => x.paymentHash === paymentHash);
    return { dropId: h.dropId, method: h.method, payment: h.stage, entry: e?.state, ticketNo: e?.ticketNo, ticketRef: e?.ticketRef, depositAddress: h.depositAddress, ...(h.ckb ? { payTo: deps.ckb?.payAddress(h.ckb), amountCkb: formatUnits(h.ckb.amount, 8) } : {}), ...(h.note ? { note: h.note } : {}), txs: h.txs };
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
      throw new HttpError(400, "tx must be the holder's signed check-in transaction");
    }
    const verdict = admit(view, rule, new Set());
    if (!verdict.ok) return { admitted: false, ticketNo, reason: verdict.reason };
    const txHash = await deps.gate.submit(b.tx);
    if (!store.checkIn(id, e.ticketRef!, txHash, now())) return { admitted: false, ticketNo, reason: "this ticket was already used to enter" };
    return { admitted: true, ticketNo, txHash };
  }

  async function route(req: IncomingMessage): Promise<unknown> {
    const url = new URL(req.url ?? "/", "http://x");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "api") throw new HttpError(404, "not found");
    const [, res, id, action] = parts;
    if (req.method === "POST" && res === "drops" && !id) return create(await body(req));
    if (req.method === "GET" && res === "drops" && id && !action) {
      const { d, meta } = drop(id);
      return publicDrop(d, meta);
    }
    if (req.method === "POST" && res === "drops" && id && action === "entries") return enter(id, await body(req));
    if (req.method === "GET" && res === "entries" && id) return status(id);
    if (res === "drops" && id && ["close", "draw", "report", "checkin"].includes(action ?? "")) {
      organizer(req, id);
      if (req.method === "POST" && action === "close") return { entryListHash: await engine.close(id) };
      if (req.method === "POST" && action === "draw") {
        const winners = await engine.draw(id, drop(id).meta.seed, await deps.bitcoinBlockHash());
        return { winners, draw: engine.get(id).draw };
      }
      if (req.method === "GET" && action === "report") {
        const r = engine.report(id);
        const meta = drop(id).meta;
        const guarantee = (meta.guaranteeUsdt ?? 0n) * BigInt(r.ticketsPaid);
        return { ...r, guarantee: { paidBy: meta.guaranteePaidBy ?? "organizer", perTicketUsdt: formatUnits(meta.guaranteeUsdt ?? 0n, USDT_DECIMALS), totalUsdt: formatUnits(guarantee, USDT_DECIMALS) } };
      }
      if (req.method === "POST" && action === "checkin") return checkin(id, await body(req));
    }
    throw new HttpError(404, "not found");
  }

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    let status = 200, out: unknown;
    try {
      out = await route(req);
      const id = new URL(req.url ?? "/", "http://x").pathname.split("/")[3];
      if (id && store.meta(id)) store.saveDrop(engine.get(id));
    } catch (e) {
      status = e instanceof HttpError ? e.status : 400;
      out = { error: e instanceof Error ? e.message : String(e) };
    }
    res.writeHead(status, { "content-type": "application/json" });
    res.end(json(out));
  };

  /** Background work, run every few seconds: payments, holds, the work after a draw, deadlines. */
  async function tick(): Promise<void> {
    const open = store.openEntries();
    for (const e of await deps.hub.tick(open)) store.saveEntry(e);
    for (const d of engine.list()) {
      if (d.phase === "open") await engine.refresh(d.id);
      if (d.phase === "closed") await engine.enforceSeedDeadline(d.id);
      if (d.phase === "drawn") await engine.advance(d.id);
      store.saveDrop(d);
    }
  }

  return { handler, tick };
}
