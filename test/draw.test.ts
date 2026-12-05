import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { commitSeed, draw, entryListHash, SeedStream } from "../src/drop/draw.js";
import type { Hex } from "../src/fiber/hex.js";

const h = (s: string): Hex => `0x${createHash("sha256").update(s).digest("hex")}`;
const SEED = h("organizer seed");
const BLOCK = h("bitcoin block");
const entries = (n: number) => Array.from({ length: n }, (_, i) => h(`entry ${i}`));
const base = (n = 20, k = 5) => ({ seed: SEED, commitment: commitSeed(SEED), blockHash: BLOCK, entries: entries(n), winners: k });

describe("draw", () => {
  it("picks exactly k winners and splits every entry into winner or loser once", () => {
    const r = draw(base(20, 5));
    expect(r.winners).toHaveLength(5);
    expect(r.losers).toHaveLength(15);
    expect(new Set([...r.winners, ...r.losers]).size).toBe(20);
  });
  it("is reproducible: same inputs, same winners", () => {
    expect(draw(base()).winners).toEqual(draw(base()).winners);
  });
  it("does not depend on the order entries arrived in", () => {
    const a = base();
    const b = { ...a, entries: [...a.entries].reverse() };
    expect(draw(b).winners).toEqual(draw(a).winners);
  });
  it("changes when the Bitcoin block changes", () => {
    expect(draw({ ...base(), blockHash: h("another block") }).winners).not.toEqual(draw(base()).winners);
  });
  it("changes when one entry is added", () => {
    const a = base();
    expect(draw({ ...a, entries: [...a.entries, h("late entry")] }).drawSeed).not.toBe(draw(a).drawSeed);
  });
  it("refuses a seed that does not match the commitment", () => {
    expect(() => draw({ ...base(), seed: h("a different seed") })).toThrow("does not match the commitment");
  });
  it("refuses duplicate entries", () => {
    const a = base();
    expect(() => draw({ ...a, entries: [...a.entries, a.entries[0]!] })).toThrow("duplicate");
  });
  it("gives everyone a ticket when there are fewer entries than tickets", () => {
    const r = draw(base(3, 10));
    expect(r.winners).toHaveLength(3);
    expect(r.losers).toEqual([]);
  });
  it("handles zero tickets and zero entries", () => {
    expect(draw(base(5, 0)).winners).toEqual([]);
    expect(draw(base(0, 3)).winners).toEqual([]);
  });
  it("refuses malformed hashes and a negative winner count", () => {
    expect(() => draw({ ...base(), blockHash: "0x12" as Hex })).toThrow(TypeError);
    expect(() => draw({ ...base(), winners: -1 })).toThrow(RangeError);
  });
  it("is fair: over 4,000 draws each of 10 entries wins 3-of-10 about 30% of the time", () => {
    const pool = entries(10);
    const wins = new Map(pool.map((e) => [e, 0]));
    const runs = 4000;
    for (let i = 0; i < runs; i++) {
      const seed = h(`seed ${i}`);
      for (const w of draw({ seed, commitment: commitSeed(seed), blockHash: BLOCK, entries: pool, winners: 3 }).winners) wins.set(w, wins.get(w)! + 1);
    }
    // Chi-square with 9 degrees of freedom; 21.67 is the 1% critical value.
    const expected = (runs * 3) / 10;
    const chi2 = [...wins.values()].reduce((s, o) => s + (o - expected) ** 2 / expected, 0);
    expect(chi2).toBeLessThan(21.67);
  });
});

describe("entryListHash", () => {
  it("is order independent and refuses duplicates", () => {
    const e = entries(4);
    expect(entryListHash([...e].reverse())).toBe(entryListHash(e));
    expect(() => entryListHash([e[0]!, e[0]!])).toThrow("duplicate");
  });
});

describe("SeedStream.below", () => {
  it("stays in range and covers every value", () => {
    const s = new SeedStream(Buffer.alloc(32, 1));
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const x = s.below(7);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(7);
      seen.add(x);
    }
    expect(seen.size).toBe(7);
  });
  it("refuses n below 1 or not an integer", () => {
    const s = new SeedStream(Buffer.alloc(32));
    expect(() => s.below(0)).toThrow(RangeError);
    expect(() => s.below(2.5)).toThrow(RangeError);
  });
});
