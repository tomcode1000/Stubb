import { describe, expect, it } from "vitest";
import { channelsFor, checkTiming, ENTRIES_PER_CHANNEL, holdMs, MAX_HOLD_MS, maxEntries, maxEntryWindowMs, MIN_HOLD_MS } from "../src/drop/rules.js";

const HOUR = 3_600_000;
const timing = { entryWindowMs: 48 * HOUR, drawBufferMs: 2 * HOUR, claimWindowMs: 24 * HOUR, settleMarginMs: 2 * HOUR };

describe("drop limits (docs/MATH.md §2, §3)", () => {
  it("holds each entry through entry, draw, claim and settlement", () => {
    expect(holdMs(timing)).toBe(76 * HOUR);
  });
  it("uses the measured hold limits: 2 h 40 min to 328 h", () => {
    expect(MIN_HOLD_MS).toBe(9_600_000);
    expect(MAX_HOLD_MS).toBe(328 * HOUR);
  });
  it("raises a very short drop to the node's minimum hold", () => {
    expect(checkTiming({ entryWindowMs: HOUR / 2, drawBufferMs: 60_000, claimWindowMs: 60_000, settleMarginMs: 60_000 })).toBe(MIN_HOLD_MS);
  });
  it("refuses a drop that would hold money longer than one hub allows", () => {
    expect(() => checkTiming({ ...timing, entryWindowMs: 320 * HOUR })).toThrow(/328 h/);
    expect(checkTiming({ ...timing, entryWindowMs: 300 * HOUR })).toBe(328 * HOUR);
  });
  it("refuses zero, negative or missing durations", () => {
    expect(() => holdMs({ ...timing, claimWindowMs: 0 })).toThrow(/claimWindowMs/);
    expect(() => holdMs({ ...timing, drawBufferMs: Number.NaN })).toThrow(/drawBufferMs/);
  });
  it("caps entries at 64 per channel, and sizes channels for a drop", () => {
    expect(ENTRIES_PER_CHANNEL).toBe(64);
    expect(maxEntries(8)).toBe(512);
    expect(channelsFor(500)).toBe(8);
    expect(channelsFor(64)).toBe(1);
    expect(() => maxEntries(0)).toThrow(/channels/);
  });
});

describe("how long entries can stay open", () => {
  it("leaves room in the 328 h hold for the draw and every claim round", () => {
    expect(maxEntryWindowMs(24 * HOUR, false)).toBe(300 * HOUR); // 12.5 days
    expect(maxEntryWindowMs(24 * HOUR, true)).toBe(274 * HOUR);
    expect(maxEntryWindowMs(72 * HOUR, true)).toBe(178 * HOUR);
    expect(maxEntryWindowMs(6 * HOUR, false)).toBe(318 * HOUR);
    expect(() => checkTiming({ entryWindowMs: 300 * HOUR, drawBufferMs: 2 * HOUR, claimWindowMs: 24 * HOUR, settleMarginMs: 2 * HOUR })).not.toThrow();
    expect(() => checkTiming({ entryWindowMs: 301 * HOUR, drawBufferMs: 2 * HOUR, claimWindowMs: 24 * HOUR, settleMarginMs: 2 * HOUR })).toThrow(/328 h/);
  });
});
