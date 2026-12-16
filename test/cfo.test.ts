import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mayPay, nextMove, readSettings, report, RETRY_AFTER_FAIL_MS, slowSales, spent, spentToday, type Charge, type CfoSettings } from "../src/agent/cfo.js";

const DAY = 86_400_000, HOUR = 3_600_000;
const T = 20 * DAY + 10 * HOUR; // 10:00 UTC on some day
const on: CfoSettings = { ...DEFAULT_SETTINGS, auto: true, budgetCkb: 20, dailyCkb: 10 };
let n = 0;
const ch = (over: Partial<Charge> = {}): Charge => ({ id: String(n++), at: T, kind: "poster", ckb: 5, by: "agent", why: "x", state: "settled", ...over });
const sale = (over: Partial<{ phase: string; opensAt: number; closesAt: number; tickets: number; sold: number }> = {}) => ({ phase: "open", opensAt: T - 10 * HOUR, closesAt: T + 10 * HOUR, tickets: 100, sold: 10, ...over });

describe("CFO: what may be paid", () => {
  it("pays within the budget and the day's limit", () => {
    expect(mayPay(on, [], "poster", 5, "agent", T)).toEqual({ ok: true });
  });

  it("only ever pays for Stubb posters: no setting widens it", () => {
    for (const kind of ["transfer", "withdraw", "ticket", "payout", ""]) expect(mayPay(on, [], kind, 5, "organizer", T).ok).toBe(false);
  });

  it("never goes over the budget, counting held payments as spent", () => {
    const log = [ch({ ckb: 10, at: T - 2 * DAY }), ch({ ckb: 5, state: "held", at: T - 2 * DAY })];
    expect(spent(log)).toBe(15);
    expect(mayPay(on, log, "poster", 5, "agent", T).ok).toBe(true);
    const v = mayPay(on, log, "poster", 6, "agent", T);
    expect(v).toMatchObject({ ok: false });
    expect(!v.ok && v.reason).toMatch(/over the 20 CKB budget \(5 CKB left\)/);
  });

  it("a budget lowered below what is already spent says 0 CKB left, never a negative number", () => {
    const v = mayPay({ ...on, budgetCkb: 10 }, [ch({ ckb: 15, at: T - 2 * DAY })], "poster", 5, "organizer", T);
    expect(!v.ok && v.reason).toMatch(/\(0 CKB left\)/);
  });

  it("refunded and failed payments cost nothing", () => {
    const log = [ch({ ckb: 20, state: "refunded", at: T - 2 * DAY }), ch({ ckb: 20, state: "failed", at: T - 2 * DAY })];
    expect(spent(log)).toBe(0);
    expect(mayPay(on, log, "poster", 5, "agent", T).ok).toBe(true);
  });

  it("never goes over the day's limit, which resets at 00:00 UTC", () => {
    const log = [ch({ ckb: 10 })];
    expect(spentToday(log, T)).toBe(10);
    expect(mayPay(on, log, "poster", 1, "organizer", T)).toMatchObject({ ok: false });
    expect(spentToday(log, T + DAY)).toBe(0);
    expect(mayPay(on, log, "poster", 5, "organizer", T + DAY).ok).toBe(true);
  });

  it("pause stops everyone; with the agent switched off, only the organizer can spend", () => {
    expect(mayPay({ ...on, paused: true }, [], "poster", 5, "organizer", T)).toMatchObject({ ok: false, reason: "spending is paused" });
    expect(mayPay({ ...on, auto: false }, [], "poster", 5, "agent", T).ok).toBe(false);
    expect(mayPay({ ...on, auto: false }, [], "poster", 5, "organizer", T).ok).toBe(true);
  });

  it("a zero budget means no spending, and nothing or less costs nothing", () => {
    expect(mayPay({ ...on, budgetCkb: 0 }, [], "poster", 5, "organizer", T).ok).toBe(false);
    expect(mayPay(on, [], "poster", 0, "organizer", T).ok).toBe(false);
    expect(mayPay(on, [], "poster", -5, "organizer", T).ok).toBe(false);
  });
});

describe("CFO: settings", () => {
  it("keeps every number in range and the daily limit within the budget", () => {
    const s = readSettings({ budgetCkb: "30", dailyCkb: 99, slowSalesPct: 250, warnBelowCkb: -4, auto: true });
    expect(s).toMatchObject({ budgetCkb: 30, dailyCkb: 30, slowSalesPct: 100, warnBelowCkb: 0, auto: true });
  });

  it("ignores junk and keeps what was set", () => {
    const s = readSettings({ budgetCkb: "lots", auto: "yes", paused: 1 }, on);
    expect(s).toEqual(on);
  });

  it("defaults: the agent is off until the organizer switches it on", () => {
    expect(DEFAULT_SETTINGS.auto).toBe(false);
    expect(DEFAULT_SETTINGS.paused).toBe(false);
  });
});

describe("CFO: when the agent acts on its own", () => {
  it("makes the first poster when sales open", () => {
    expect(nextMove(on, sale(), [], T)).toMatchObject({ make: true, why: expect.stringMatching(/first poster/) });
  });

  it("does nothing when switched off, paused, or the sale isn't open", () => {
    expect(nextMove({ ...on, auto: false }, sale(), [], T).make).toBe(false);
    expect(nextMove({ ...on, paused: true }, sale(), [], T).make).toBe(false);
    expect(nextMove(on, sale({ phase: "closed" }), [], T).make).toBe(false);
    expect(nextMove(on, sale({ closesAt: T - 1 }), [], T).make).toBe(false);
  });

  it("one at a time: waits while a payment is held", () => {
    expect(nextMove(on, sale(), [ch({ state: "held" })], T).make).toBe(false);
  });

  it("after a failed payment, waits 10 minutes before trying again", () => {
    const failed = [ch({ state: "failed", at: T - 60_000 })];
    expect(nextMove(on, sale(), failed, T).make).toBe(false);
    expect(nextMove(on, sale(), failed, T + RETRY_AFTER_FAIL_MS).make).toBe(true);
  });

  it("a poster that couldn't be drawn (refunded, no poster) is retried after the wait, not counted as made", () => {
    const undrawn = [ch({ state: "refunded", at: T - 60_000 })];
    expect(nextMove(on, sale(), undrawn, T).make).toBe(false);
    expect(nextMove(on, sale(), undrawn, T + RETRY_AFTER_FAIL_MS)).toMatchObject({ make: true, why: expect.stringMatching(/first poster/) });
    // a drawn poster the organizer discarded (refunded, with a poster) still counts as made
    expect(nextMove(on, sale({ sold: 50 }), [ch({ state: "refunded", posterId: "p1", at: T - 13 * HOUR })], T + RETRY_AFTER_FAIL_MS).make).toBe(false);
  });

  it("tries a fresh look when sales are slow, at most every 12 hours", () => {
    const log = [ch({ at: T - 13 * HOUR })];
    const m = nextMove(on, sale({ sold: 10 }), log, T);
    expect(m).toMatchObject({ make: true, why: expect.stringMatching(/Sales are slow \(10% sold/) });
    expect(nextMove(on, sale({ sold: 10 }), [ch({ at: T - 2 * HOUR })], T).make).toBe(false);
    expect(nextMove(on, sale({ sold: 50 }), log, T).make).toBe(false); // selling fine
  });

  it("a failed first try doesn't count as a poster made (once the retry wait is over)", () => {
    expect(nextMove(on, sale(), [ch({ state: "failed", at: T - RETRY_AFTER_FAIL_MS })], T).make).toBe(true);
  });

  it("slow sales need half the time gone and fewer sold than the setting", () => {
    expect(slowSales(on, sale({ opensAt: T - HOUR, closesAt: T + 10 * HOUR }), T)).toBe(false); // too early to say
    expect(slowSales(on, sale({ sold: 29 }), T)).toBe(true);
    expect(slowSales(on, sale({ sold: 30 }), T)).toBe(false);
    expect(slowSales(on, sale({ tickets: 0 }), T)).toBe(false);
  });
});

describe("CFO: money report", () => {
  it("shows spent, left, held, refunded and today's spending", () => {
    const log = [ch({ ckb: 5 }), ch({ ckb: 5, state: "held" }), ch({ ckb: 5, state: "refunded" }), ch({ ckb: 5, at: T - 2 * DAY })];
    expect(report(on, log, T).budget).toEqual({ total: 20, spent: 15, left: 5, today: 10, dailyLimit: 10, held: 5, refunded: 5 });
    expect(report({ ...on, warnBelowCkb: 2 }, log, T).warn).toBeUndefined();
  });

  it("warns when the budget left is low, and says when it is used up", () => {
    expect(report({ ...on, warnBelowCkb: 10 }, [ch({ ckb: 15, at: T - 2 * DAY })], T).warn).toBe("Only 5 CKB of your budget is left.");
    expect(report(on, [ch({ ckb: 20, at: T - 2 * DAY })], T).warn).toMatch(/used up/);
  });
});
