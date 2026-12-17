/**
 * The drop engine: create → enter → close → draw → issue tickets → settle or refund.
 *
 * The rules that keep money safe:
 * - Entries are Fiber hold invoices on the BUYER's payment hash. The engine never sees a secret
 *   until the buyer claims the ticket on CKB, so it can only settle what was claimed.
 * - Losers are refunded by cancelling their hold. Winners who never claim are refunded the same way
 *   once their ticket is taken back.
 * - The draw uses a seed committed at creation, the frozen entry list and a later Bitcoin block
 *   (draw.ts). If the organizer doesn't reveal the seed in time, the drop is cancelled and every
 *   entry is refunded.
 * Fiber and CKB are behind small ports so every rule is testable without a network.
 */
import type { Hex } from "../fiber/hex.js";
import type { InvoiceStatus } from "../fiber/rpc.js";
import { verifyPreimage } from "../fiber/secret.js";
import { draw as runDraw, entryListHash } from "./draw.js";
import { checkTiming, maxEntries, type DropTiming } from "./rules.js";

export interface FiberPort {
  holdInvoice(req: { paymentHash: Hex; amount: bigint; holdMs: number; description: string }): Promise<string>;
  invoiceStatus(paymentHash: Hex): Promise<InvoiceStatus>;
  settle(paymentHash: Hex, preimage: Hex): Promise<void>;
  cancel(paymentHash: Hex): Promise<void>;
}

export interface TicketPort {
  /** Mints ticket `ticketNo` under the ticket lock bound to `paymentHash` and the buyer's lock. */
  mint(t: { dropId: string; ticketNo: number; paymentHash: Hex; buyerLockHash: Hex }): Promise<string>;
  /** The secret the buyer revealed by claiming, if they have. */
  claimedSecret(ticketRef: string): Promise<Hex | undefined>;
  /** True once the organizer may take the ticket back. */
  expired(ticketRef: string): Promise<boolean>;
  takeBack(ticketRef: string): Promise<void>;
}

export type Phase = "open" | "closed" | "drawn" | "done" | "cancelled";
export type EntryState = "invoiced" | "held" | "unpaid" | "lost" | "won" | "waitlist" | "ticket" | "paid" | "expired" | "refunded";

export interface Entry {
  paymentHash: Hex;
  buyerLockHash: Hex;
  invoice: string;
  state: EntryState;
  /** The promoter link the buyer came through, if any. */
  promoter?: string;
  ticketNo?: number;
  ticketRef?: string;
  /** 1 = won in the draw (or bought in an instant sale), 2 = got a no-show's seat from the waitlist. */
  round?: 1 | 2;
  /** When the ticket was made: an instant sale's claim window runs from here. */
  mintedAt?: number;
  /** Last error from Fiber or CKB; the step is retried on the next call. */
  error?: string;
}

/**
 * How tickets are given out. "draw": everyone enters, a fair draw picks winners after entries close (for
 * events that will sell out). "instant": first come, first served; each paid entry gets the next ticket straight away, until
 * they run out. In both, the payment is held until the buyer claims the ticket, or it goes back.
 */
export type SaleMode = "draw" | "instant";

export interface Drop {
  id: string;
  name: string;
  /** Absent on drops made before instant sales existed: those are draws. */
  mode?: SaleMode;
  price: bigint;
  tickets: number;
  opensAt: number;
  closesAt: number;
  seedDeadline: number;
  holdMs: number;
  maxEntries: number;
  seedCommitment: Hex;
  /** Entries kept held after the draw, in draw order, to take the seats of winners who don't claim. */
  waitlist: number;
  /** Promoter code -> commission in basis points of the ticket price. */
  promoters: Record<string, number>;
  phase: Phase;
  entries: Entry[];
  /** `waitlist` continues the draw's order past the winners, so `verify:draw` checks it too. */
  draw?: { seed: Hex; blockHash: Hex; entryListHash: Hex; drawSeed: Hex; winners: Hex[]; waitlist: Hex[]; /** The frozen entry list, sorted: what anyone needs to recompute the draw. */ entries?: Hex[] };
  log: { at: number; event: string }[];
}

export interface CreateDrop {
  id: string;
  name: string;
  price: bigint;
  tickets: number;
  timing: DropTiming;
  channels: number;
  seedCommitment: Hex;
  waitlist?: number;
  promoters?: Record<string, number>;
  mode?: SaleMode;
}

/** Stubb's fee: 2% of each ticket that is claimed and paid. Losing and refunded entries pay nothing. */
export const STUBB_FEE_BPS = 200;
/**
 * The ticket guarantee: 3% of the ticket price, one line at checkout, for ticket-or-refund. Paid by the buyer
 * unless the organizer absorbs it. Taken only when a ticket is paid: a losing or refunded entry gets it back.
 */
export const GUARANTEE_BPS = 300;

/** The guarantee on `price`, rounded UP to `unit` (a cent, in the price's own units). */
export function guaranteeFor(price: bigint, unit: bigint): bigint {
  if (price <= 0n || unit <= 0n) throw new RangeError("price and unit must be positive");
  const exact = price * BigInt(GUARANTEE_BPS);
  const step = unit * 10_000n;
  return ((exact + step - 1n) / step) * unit;
}
const MAX_PROMOTER_BPS = 3_000;
const HASH = /^0x[0-9a-f]{64}$/;
/** How far ahead an instant sale can be extended. */
export const MAX_EXTEND_MS = 90 * 24 * 3_600_000;
const PROMOTER = /^[a-z0-9-]{2,24}$/;

export interface DropReport {
  ticketsPaid: number;
  gross: bigint;
  stubbFee: bigint;
  promoters: { code: string; ticketsPaid: number; commission: bigint }[];
  organizerNet: bigint;
}

export class DropEngine {
  private readonly drops = new Map<string, Drop>();

  constructor(
    private readonly fiber: FiberPort,
    private readonly tickets: TicketPort,
    private readonly now: () => number = Date.now,
  ) {}

  /** Puts back a drop saved before a restart. */
  load(d: Drop): void {
    this.drops.set(d.id, d);
  }

  list(): Drop[] {
    return [...this.drops.values()];
  }

  get(id: string): Drop {
    const d = this.drops.get(id);
    if (!d) throw new Error(`no drop ${id}`);
    return d;
  }

  private note(d: Drop, event: string) {
    d.log.push({ at: this.now(), event });
  }

  create(c: CreateDrop): Drop {
    if (this.drops.has(c.id)) throw new Error(`drop ${c.id} already exists`);
    if (!c.name.trim()) throw new Error("name is empty");
    if (!Number.isInteger(c.tickets) || c.tickets < 1) throw new RangeError("tickets must be a positive integer");
    if (c.price <= 0n) throw new RangeError("price must be positive");
    if (!HASH.test(c.seedCommitment)) throw new Error("seed commitment must be a 32-byte hex hash");
    const mode: SaleMode = c.mode ?? "draw";
    const waitlist = c.waitlist ?? 0;
    if (!Number.isInteger(waitlist) || waitlist < 0) throw new RangeError("waitlist must be a non-negative integer");
    if (mode === "instant" && waitlist > 0) throw new RangeError("an instant sale has no waitlist: a seat that isn't claimed goes back on sale");
    const promoters = c.promoters ?? {};
    for (const [code, bps] of Object.entries(promoters)) {
      if (!PROMOTER.test(code)) throw new Error(`promoter code "${code}" must be 2-24 lowercase letters, digits or dashes`);
      if (!Number.isInteger(bps) || bps < 0 || bps > MAX_PROMOTER_BPS) throw new RangeError(`promoter ${code}: commission must be 0-${MAX_PROMOTER_BPS} basis points`);
    }
    const hold = checkTiming(c.timing, waitlist > 0 ? 2 : 1);
    const opensAt = this.now();
    const closesAt = opensAt + c.timing.entryWindowMs;
    const d: Drop = {
      id: c.id, name: c.name.trim(), mode, price: c.price, tickets: c.tickets, opensAt, closesAt,
      seedDeadline: closesAt + c.timing.drawBufferMs, holdMs: hold, maxEntries: maxEntries(c.channels),
      seedCommitment: c.seedCommitment, waitlist, promoters: { ...promoters }, phase: "open", entries: [], log: [],
    };
    this.drops.set(d.id, d);
    this.note(d, `created: ${d.tickets} tickets${mode === "instant" ? ", instant sale" : ""}${waitlist ? `, waitlist ${waitlist}` : ""}, commitment ${d.seedCommitment}`);
    return d;
  }

  /** A buyer enters with their own payment hash; returns the hold invoice to pay. */
  async enter(id: string, e: { paymentHash: Hex; buyerLockHash: Hex; promoter?: string }): Promise<string> {
    const d = this.get(id);
    if (d.phase !== "open" || this.now() >= d.closesAt) throw new Error("entries are closed");
    if (!HASH.test(e.paymentHash) || !HASH.test(e.buyerLockHash)) throw new Error("payment hash and buyer lock hash must be 32-byte hex");
    if (e.promoter !== undefined && !(e.promoter in d.promoters)) throw new Error(`unknown promoter link "${e.promoter}"`);
    if (d.entries.some((x) => x.paymentHash === e.paymentHash)) throw new Error("this payment hash already entered");
    if (d.entries.filter((x) => x.state !== "unpaid").length >= d.maxEntries) throw new Error("the drop is full: the organizer's channels can't hold more entries");
    if (d.mode === "instant" && this.seatsTaken(d) >= d.tickets) {
      throw new Error(d.entries.some((x) => x.state === "invoiced") ? "sold out for now: the last tickets are in other buyers' checkouts; try again in a few minutes" : "sold out");
    }
    const invoice = await this.fiber.holdInvoice({ paymentHash: e.paymentHash, amount: d.price, holdMs: d.holdMs, description: `${d.name} entry` });
    d.entries.push({ paymentHash: e.paymentHash, buyerLockHash: e.buyerLockHash, ...(e.promoter ? { promoter: e.promoter } : {}), invoice, state: "invoiced" });
    return invoice;
  }

  /**
   * Marks entries whose payment is now held. In an instant sale a held payment gets the next free ticket
   * at once, and a checkout that lapsed gives its seat back.
   */
  async refresh(id: string): Promise<void> {
    const d = this.get(id);
    for (const e of d.entries.filter((x) => x.state === "invoiced")) {
      const status = await this.fiber.invoiceStatus(e.paymentHash);
      if (status === "Received") {
        if (d.mode !== "instant") e.state = "held";
        else {
          const taken = new Set(d.entries.filter((x) => x !== e && x.ticketNo && ["won", "ticket", "paid"].includes(x.state)).map((x) => x.ticketNo));
          let n = 1;
          while (taken.has(n)) n++;
          Object.assign(e, { state: "won", ticketNo: n, round: 1 });
          this.note(d, `ticket ${n} sold`);
        }
      } else if (d.mode === "instant" && (status === "Cancelled" || status === "Expired")) e.state = "unpaid";
    }
  }

  /** Seats in an instant sale that are sold or held in a checkout. */
  seatsTaken(d: Drop): number {
    return d.entries.filter((x) => ["invoiced", "held", "won", "ticket", "paid"].includes(x.state)).length;
  }

  /**
   * Keeps an instant sale open longer. Safe only for instant sales: each ticket's Fiber hold covers that buyer's
   * claim, not the whole sale. A draw holds every entry until the draw, so its window can't grow.
   */
  extend(id: string, closesAt: number): Drop {
    const d = this.get(id);
    if (d.mode !== "instant") throw new Error("only an instant sale can be extended; a draw's entries are held until the draw");
    if (d.phase !== "open") throw new Error(`drop is ${d.phase}`);
    if (!Number.isFinite(closesAt) || closesAt <= this.now()) throw new RangeError("the new end must be in the future");
    if (closesAt <= d.closesAt) throw new RangeError("the new end must be later than the current one");
    if (closesAt > this.now() + MAX_EXTEND_MS) throw new RangeError("a sale can be extended at most 90 days ahead");
    d.seedDeadline += closesAt - d.closesAt;
    d.closesAt = closesAt;
    this.note(d, `sales extended to ${new Date(closesAt).toISOString()}`);
    return d;
  }

  /** Ends an instant sale when its window closes: open checkouts are cancelled; sold tickets carry on to their claim. */
  async endSales(id: string): Promise<void> {
    const d = this.get(id);
    if (d.mode !== "instant") throw new Error("only an instant sale ends this way; a draw closes and draws");
    if (d.phase !== "open") throw new Error(`drop is ${d.phase}`);
    if (this.now() < d.closesAt) throw new Error("the sale window has not ended");
    await this.refresh(id);
    for (const e of d.entries.filter((x) => x.state === "invoiced")) {
      e.state = "unpaid";
      await this.tryStep(e, async () => {
        if ((await this.fiber.invoiceStatus(e.paymentHash)) === "Open") await this.fiber.cancel(e.paymentHash);
      });
    }
    d.phase = "drawn";
    this.note(d, `sales ended: ${d.entries.filter((x) => ["won", "ticket", "paid"].includes(x.state)).length} tickets sold`);
  }

  /** Freezes the entry list. Only held entries are in the draw; unpaid invoices are cancelled. */
  async close(id: string): Promise<Hex> {
    const d = this.get(id);
    if (d.mode === "instant") throw new Error("an instant sale has no draw; it ends on its own when the sale window closes");
    if (d.phase !== "open") throw new Error(`drop is ${d.phase}`);
    if (this.now() < d.closesAt) throw new Error("the entry window has not ended");
    await this.refresh(id);
    for (const e of d.entries.filter((x) => x.state === "invoiced")) {
      e.state = "unpaid";
      // An invoice that expired or was cancelled has nothing to refund; an open one is closed now.
      await this.tryStep(e, async () => {
        if ((await this.fiber.invoiceStatus(e.paymentHash)) === "Open") await this.fiber.cancel(e.paymentHash);
      });
    }
    d.phase = "closed";
    const listHash = entryListHash(this.held(d).map((x) => x.paymentHash));
    this.note(d, `closed: ${this.held(d).length} entries, entry list hash ${listHash}`);
    return listHash;
  }

  /** Runs the draw with the revealed seed and a Bitcoin block hash from after the close. */
  async draw(id: string, seed: Hex, blockHash: Hex): Promise<Hex[]> {
    const d = this.get(id);
    if (d.phase !== "closed") throw new Error(`drop is ${d.phase}`);
    if (this.now() > d.seedDeadline) throw new Error("the seed deadline has passed; cancel the drop");
    const held = this.held(d);
    // Drawing tickets + waitlist places continues the same shuffle: the first `tickets` are exactly
    // the winners a plain draw would give, and the rest is the waitlist, in order.
    const r = runDraw({ seed, commitment: d.seedCommitment, blockHash, entries: held.map((x) => x.paymentHash), winners: d.tickets + d.waitlist });
    const winners = r.winners.slice(0, d.tickets);
    const waitlist = r.winners.slice(d.tickets);
    d.draw = { seed, blockHash, entryListHash: r.entryListHash, drawSeed: r.drawSeed, winners, waitlist, entries: held.map((x) => x.paymentHash).sort() };
    winners.forEach((h, i) => Object.assign(held.find((x) => x.paymentHash === h)!, { state: "won", ticketNo: i + 1, round: 1 }));
    for (const h of waitlist) held.find((x) => x.paymentHash === h)!.state = "waitlist";
    for (const e of held.filter((x) => x.state === "held")) {
      e.state = "lost";
      await this.tryStep(e, () => this.fiber.cancel(e.paymentHash));
    }
    d.phase = "drawn";
    const refunded = held.length - winners.length - waitlist.length;
    this.note(d, `drawn: ${winners.length} winners, ${waitlist.length} on the waitlist, ${refunded} refunded; draw seed ${r.drawSeed}`);
    return winners;
  }

  /**
   * One pass of the work after the draw: retry failed refunds, mint tickets for winners, settle
   * claimed tickets with the revealed secret, take back expired ones. Call it until the drop is done.
   */
  async advance(id: string): Promise<Drop> {
    const d = this.get(id);
    // An instant sale makes and settles tickets while it is still selling.
    if (d.phase !== "drawn" && !(d.mode === "instant" && d.phase === "open")) return d;
    for (const e of d.entries) {
      if (e.error && (e.state === "lost" || e.state === "unpaid" || e.state === "expired")) {
        await this.tryStep(e, () => this.fiber.cancel(e.paymentHash));
      } else if (e.state === "won") {
        await this.tryStep(e, async () => {
          e.ticketRef = await this.tickets.mint({ dropId: d.id, ticketNo: e.ticketNo!, paymentHash: e.paymentHash, buyerLockHash: e.buyerLockHash });
          e.state = "ticket";
          e.mintedAt = this.now();
        });
      } else if (e.state === "ticket") {
        await this.tryStep(e, async () => {
          const secret = await this.tickets.claimedSecret(e.ticketRef!);
          if (secret) {
            if (!verifyPreimage(secret, e.paymentHash)) throw new Error("claimed secret does not match the payment hash");
            await this.fiber.settle(e.paymentHash, secret);
            e.state = "paid";
            this.note(d, `ticket ${e.ticketNo} claimed and paid`);
          } else if (await this.tickets.expired(e.ticketRef!)) {
            await this.tickets.takeBack(e.ticketRef!);
            e.state = "expired";
            await this.fiber.cancel(e.paymentHash);
            this.note(d, `ticket ${e.ticketNo} not claimed: taken back, buyer refunded`);
            if (e.round === 1 && d.mode !== "instant") this.refill(d, e.ticketNo!);
          }
        });
      }
    }
    // Once no first-round seat can open up, nobody left on the waitlist can get in: refund them.
    if (!d.entries.some((e) => e.round === 1 && (e.state === "won" || e.state === "ticket"))) {
      for (const e of d.entries.filter((x) => x.state === "waitlist")) {
        e.state = "lost";
        await this.tryStep(e, () => this.fiber.cancel(e.paymentHash));
      }
    }
    if (d.phase === "drawn" && d.entries.every((e) => ["paid", "lost", "unpaid", "expired", "refunded"].includes(e.state) && !e.error)) {
      d.phase = "done";
      this.note(d, "done");
    }
    return d;
  }

  /** Cancels a drop that can't finish fairly (e.g. the seed was never revealed): every hold is refunded. */
  async cancel(id: string, reason: string): Promise<void> {
    const d = this.get(id);
    if (d.phase === "done" || d.phase === "cancelled") throw new Error(`drop is ${d.phase}`);
    if (d.entries.some((e) => e.state === "ticket" || e.state === "paid")) {
      throw new Error("tickets are already issued; finish the drop instead");
    }
    for (const e of d.entries.filter((x) => ["invoiced", "held", "won", "waitlist"].includes(x.state))) {
      e.state = "refunded";
      await this.tryStep(e, () => this.fiber.cancel(e.paymentHash));
    }
    d.phase = "cancelled";
    this.note(d, `cancelled: ${reason}`);
  }

  /** Anyone can call this: past the seed deadline with no draw, the drop is cancelled. */
  async enforceSeedDeadline(id: string): Promise<boolean> {
    const d = this.get(id);
    if (d.phase !== "closed" || this.now() <= d.seedDeadline) return false;
    await this.cancel(id, "the organizer did not reveal the seed in time");
    return true;
  }

  /**
   * What the drop earned and who is owed what, from tickets claimed and paid. Commissions and
   * Stubb's fee are rounded down per drop; the organizer keeps the remainder.
   */
  report(id: string): DropReport {
    const d = this.get(id);
    const paid = d.entries.filter((e) => e.state === "paid");
    const gross = d.price * BigInt(paid.length);
    const stubbFee = (gross * BigInt(STUBB_FEE_BPS)) / 10_000n;
    const promoters = Object.entries(d.promoters).map(([code, bps]) => {
      const sold = paid.filter((e) => e.promoter === code).length;
      return { code, ticketsPaid: sold, commission: (d.price * BigInt(sold) * BigInt(bps)) / 10_000n };
    });
    const commissions = promoters.reduce((s, p) => s + p.commission, 0n);
    return { ticketsPaid: paid.length, gross, stubbFee, promoters, organizerNet: gross - stubbFee - commissions };
  }

  /** Gives a first-round no-show's seat to the next person on the waitlist, if any. */
  private refill(d: Drop, ticketNo: number) {
    const next = d.draw?.waitlist.map((h) => d.entries.find((x) => x.paymentHash === h)!).find((x) => x.state === "waitlist");
    if (!next) return;
    Object.assign(next, { state: "won", ticketNo, round: 2 });
    this.note(d, `ticket ${ticketNo} goes to the waitlist: ${next.paymentHash}`);
  }

  private held(d: Drop): Entry[] {
    return d.entries.filter((x) => x.state !== "invoiced" && x.state !== "unpaid");
  }

  private async tryStep(e: Entry, step: () => Promise<void>): Promise<void> {
    try {
      await step();
      delete e.error;
    } catch (err) {
      e.error = err instanceof Error ? err.message : String(err);
    }
  }
}
