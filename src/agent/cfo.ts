/**
 * The Stubb CFO: the organizer's rules for what the agent may spend, checked in code before every
 * payment. The AI never sees these numbers and can't change them. It only decides when a poster is
 * worth making and what look to try; this module decides whether it may pay for one.
 *
 * Ticket money is out of reach by design: buyers' payments are Fiber holds that only the ticket's
 * secret settles. The CFO spends from the organizer's own Fiber balance, up to the budget, and only
 * on Stubb's tools, each one a Fiber hold invoice that is settled when the poster is kept and
 * cancelled (money back) when it is discarded or fails.
 */

export const SHANNONS_PER_CKB = 100_000_000n;
const DAY = 86_400_000;
const HOUR = 3_600_000;
/** After the agent's payment fails, it waits this long before trying again. */
export const RETRY_AFTER_FAIL_MS = 10 * 60_000;

export interface CfoSettings {
  /** Most the agent may spend on this event, in whole CKB. 0: spending is off. */
  budgetCkb: number;
  /** Most it may spend in one day (UTC). */
  dailyCkb: number;
  /** Let the agent make and pay for marketing on its own. Off: only the organizer's own clicks spend. */
  auto: boolean;
  /** Stop all spending now, the agent's and the organizer's. */
  paused: boolean;
  /** Sales count as slow when, at half the sale's time or later, under this share is sold. */
  slowSalesPct: number;
  /** Warn the organizer when the budget left falls under this. */
  warnBelowCkb: number;
}

export const DEFAULT_SETTINGS: CfoSettings = { budgetCkb: 50, dailyCkb: 15, auto: false, paused: false, slowSalesPct: 30, warnBelowCkb: 10 };
/** The only thing the CFO may pay for. Fixed: there is no setting that widens it. */
export const ALLOWED = ["poster"] as const;
export type SpendKind = (typeof ALLOWED)[number];

export type ChargeState = "held" | "settled" | "refunded" | "failed";
export interface Charge {
  id: string;
  at: number;
  kind: SpendKind;
  ckb: number;
  /** Who started it: the agent on its own, or the organizer's click. */
  by: "agent" | "organizer";
  /** Why: shown to the organizer in the spending log. */
  why: string;
  paymentHash?: string;
  posterId?: string;
  state: ChargeState;
  /** When it settled, was refunded or failed. */
  doneAt?: number;
  note?: string;
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};

/** Settings from a form, every number kept in range. */
export function readSettings(b: Record<string, unknown>, current: CfoSettings = DEFAULT_SETTINGS): CfoSettings {
  const budgetCkb = clamp(b.budgetCkb, 0, 100_000, current.budgetCkb);
  return {
    budgetCkb,
    dailyCkb: Math.min(budgetCkb, clamp(b.dailyCkb, 0, 100_000, current.dailyCkb)),
    auto: typeof b.auto === "boolean" ? b.auto : current.auto,
    paused: typeof b.paused === "boolean" ? b.paused : current.paused,
    slowSalesPct: clamp(b.slowSalesPct, 0, 100, current.slowSalesPct),
    warnBelowCkb: clamp(b.warnBelowCkb, 0, 100_000, current.warnBelowCkb),
  };
}

/** Money that is spent or on its way: settled charges and ones still held. Refunded and failed ones cost nothing. */
const counts = (c: Charge) => c.state === "settled" || c.state === "held";
export const spent = (log: Charge[]) => log.filter(counts).reduce((s, c) => s + c.ckb, 0);
export const spentToday = (log: Charge[], now: number) => {
  const since = Math.floor(now / DAY) * DAY;
  return log.filter((c) => counts(c) && c.at >= since).reduce((s, c) => s + c.ckb, 0);
};

export type Verdict = { ok: true } | { ok: false; reason: string };

/** May this be paid? Checked before every payment, the agent's and the organizer's. */
export function mayPay(s: CfoSettings, log: Charge[], kind: string, ckb: number, by: Charge["by"], now: number): Verdict {
  if (!(ALLOWED as readonly string[]).includes(kind)) return { ok: false, reason: `the CFO only pays for ${ALLOWED.join(", ")}s` };
  if (!(ckb > 0)) return { ok: false, reason: "nothing to pay" };
  if (s.paused) return { ok: false, reason: "spending is paused" };
  if (by === "agent" && !s.auto) return { ok: false, reason: "the agent isn't allowed to spend on its own" };
  if (spent(log) + ckb > s.budgetCkb) return { ok: false, reason: `that would go over the ${s.budgetCkb} CKB budget (${Math.max(0, s.budgetCkb - spent(log))} CKB left)` };
  if (spentToday(log, now) + ckb > s.dailyCkb) return { ok: false, reason: `that would go over today's ${s.dailyCkb} CKB limit` };
  return { ok: true };
}

export interface SaleState { phase: string; opensAt: number; closesAt: number; tickets: number; sold: number }

/** Sales are slow when half the sale's time has passed and under the set share is sold. */
export function slowSales(s: CfoSettings, sale: SaleState, now: number): boolean {
  if (sale.phase !== "open" || now >= sale.closesAt || sale.tickets <= 0) return false;
  const elapsed = (now - sale.opensAt) / Math.max(1, sale.closesAt - sale.opensAt);
  return elapsed >= 0.5 && (sale.sold / sale.tickets) * 100 < s.slowSalesPct;
}

export type AgentMove = { make: false } | { make: true; why: string; look?: string };

/**
 * What the agent does on its own for an open sale: a first poster when there is none, then a fresh
 * look when sales are slow, at most one every 12 hours. It still has to pass `mayPay`.
 */
export function nextMove(s: CfoSettings, sale: SaleState, log: Charge[], now: number): AgentMove {
  if (!s.auto || s.paused || sale.phase !== "open" || now >= sale.closesAt) return { make: false };
  // A try that made no poster (the payment failed, or it was refunded because the image couldn't be
  // drawn) doesn't count as a poster made; the agent waits a while, then tries again.
  const noPoster = (c: Charge) => c.state === "failed" || (c.state === "refunded" && !c.posterId);
  const tries = log.filter((c) => c.by === "agent" && c.kind === "poster");
  const mine = tries.filter((c) => !noPoster(c));
  if (mine.some((c) => c.state === "held")) return { make: false }; // one at a time
  if (tries.some((c) => noPoster(c) && now - c.at < RETRY_AFTER_FAIL_MS)) return { make: false };
  if (!mine.length) return { make: true, why: "Sales opened, so the agent made your first poster." };
  const last = Math.max(...mine.map((c) => c.at));
  if (slowSales(s, sale, now) && now - last >= 12 * HOUR) {
    const pct = Math.round((sale.sold / sale.tickets) * 100);
    return { make: true, why: `Sales are slow (${pct}% sold with half the time gone), so the agent tried a fresh look.`, look: "a different scene and mood from before, brighter and more crowded" };
  }
  return { make: false };
}

/** Held charges not kept within this long are cancelled, so the money goes back. */
export const HOLD_KEEP_MS = HOUR;

export interface MoneyReport {
  budget: { total: number; spent: number; left: number; today: number; dailyLimit: number; held: number; refunded: number };
  warn?: string;
}

export function report(s: CfoSettings, log: Charge[], now: number): MoneyReport {
  const used = spent(log);
  const left = Math.max(0, s.budgetCkb - used);
  const held = log.filter((c) => c.state === "held").reduce((x, c) => x + c.ckb, 0);
  const refunded = log.filter((c) => c.state === "refunded").reduce((x, c) => x + c.ckb, 0);
  const warn = s.budgetCkb > 0 && left < s.warnBelowCkb ? (left === 0 ? "The budget is used up. The agent has stopped spending." : `Only ${left} CKB of your budget is left.`) : undefined;
  return { budget: { total: s.budgetCkb, spent: used, left, today: spentToday(log, now), dailyLimit: s.dailyCkb, held, refunded }, ...(warn ? { warn } : {}) };
}
