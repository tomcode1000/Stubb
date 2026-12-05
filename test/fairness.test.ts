import { describe, expect, it } from "vitest";
import { auction, botEntries, botHoldingCost, breakEvenEntryFee, drawOutcome, fcfs, type Scenario } from "../src/sim/fairness.js";

const S: Scenario = { tickets: 100, humanEntries: 900, botShare: 0.1, price: 25, resaleMargin: 100, holdHours: 24, capitalRate: 0.1 };

describe("fairness model", () => {
  it("turns a bot share of entries into a bot entry count", () => {
    expect(botEntries(S)).toBe(100); // 100 of 1000 entries = 10%
    expect(botEntries({ ...S, botShare: 0.5 })).toBe(900);
    expect(() => botEntries({ ...S, botShare: 1 })).toThrow(RangeError);
  });
  it("FCFS worst case: bots take every ticket they ask for, up to the supply", () => {
    expect(fcfs(S).botTickets).toBe(100);
    expect(fcfs({ ...S, botShare: 0.05 }).botTickets).toBe(47);
    expect(fcfs(S).scalperProfit).toBe(100 * 100);
  });
  it("the draw gives bots about their share of entries", () => {
    const d = drawOutcome(S, 200);
    expect(d.botTicketShare).toBeGreaterThan(0.07);
    expect(d.botTicketShare).toBeLessThan(0.13);
    expect(d.minBotTickets).toBeLessThanOrEqual(d.botTickets);
    expect(d.maxBotTickets).toBeGreaterThanOrEqual(d.botTickets);
  });
  it("the auction leaves bots no resale margin and clears at price + margin", () => {
    const a = auction(S);
    expect(a.scalperProfit).toBe(0);
    expect(a.clearingPrice).toBe(125);
  });
  it("holding cost is entries x price x rate x time", () => {
    expect(botHoldingCost(S)).toBeCloseTo((100 * 25 * 0.1 * 24) / 8760, 6);
  });
  it("break-even entry fee is win chance x margin", () => {
    expect(breakEvenEntryFee(S)).toBeCloseTo(0.1 * 100, 6);
    expect(breakEvenEntryFee({ ...S, humanEntries: 50, botShare: 0 })).toBe(100); // everyone wins
  });
});
