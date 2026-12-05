import { describe, expect, it } from "vitest";
import { MAX_TRANCHES, planTranches, splitTranches, trancheCost } from "../src/drop/tranche.js";

describe("planTranches", () => {
  it("makes one secret per tranche, all different", () => {
    const t = planTranches(10, 5n);
    expect(t).toHaveLength(10);
    expect(new Set(t.map((x) => x.paymentHash)).size).toBe(10);
    expect(t.every((x) => x.amount === 5n)).toBe(true);
    expect(t.map((x) => x.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it("refuses zero, fractional, negative and oversized quantities", () => {
    for (const q of [0, -1, 1.5, MAX_TRANCHES + 1]) expect(() => planTranches(q, 1n)).toThrow(RangeError);
  });
  it("refuses a non-positive price", () => {
    expect(() => planTranches(1, 0n)).toThrow(RangeError);
  });
  it("allows exactly the maximum", () => {
    expect(planTranches(MAX_TRANCHES, 1n)).toHaveLength(MAX_TRANCHES);
  });
});

describe("splitTranches", () => {
  const t = planTranches(10, 1n);
  it("settles 4, cancels 6", () => {
    const s = splitTranches(t, 4);
    expect(s.settle.map((x) => x.index)).toEqual([0, 1, 2, 3]);
    expect(s.cancel.map((x) => x.index)).toEqual([4, 5, 6, 7, 8, 9]);
  });
  it("covers every tranche exactly once", () => {
    for (let k = 0; k <= 10; k++) {
      const s = splitTranches(t, k);
      expect(s.settle.length + s.cancel.length).toBe(10);
      expect(new Set([...s.settle, ...s.cancel].map((x) => x.index)).size).toBe(10);
    }
  });
  it("is independent of input order", () => {
    const shuffled = [...t].reverse();
    expect(splitTranches(shuffled, 3).settle.map((x) => x.index)).toEqual([0, 1, 2]);
  });
  it("handles all-lose and all-win", () => {
    expect(splitTranches(t, 0).settle).toEqual([]);
    expect(splitTranches(t, 10).cancel).toEqual([]);
  });
  it("refuses a win count out of range", () => {
    for (const k of [-1, 11, 2.5]) expect(() => splitTranches(t, k)).toThrow(RangeError);
  });
});

describe("trancheCost", () => {
  it("is unit price times tranches won", () => {
    expect(trancheCost(1_000_000_000n, 4)).toBe(4_000_000_000n);
    expect(trancheCost(7n, 0)).toBe(0n);
  });
});
