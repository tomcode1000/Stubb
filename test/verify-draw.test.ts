import { describe, expect, it } from "vitest";
import { commitSeed, draw, entryListHash } from "../src/drop/draw.js";
import type { Hex } from "../src/fiber/hex.js";
import { newBuyerSecret } from "../src/fiber/secret.js";
import { verifyDraw } from "../scripts/verify-draw.js";

const seed = `0x${"5a".repeat(32)}` as Hex;
const block = `0x${"00".repeat(8)}${"7b".repeat(24)}` as Hex;
const entries = Array.from({ length: 8 }, () => newBuyerSecret().paymentHash).sort();
const record = () => ({
  seed_commitment: commitSeed(seed),
  revealed_seed: seed,
  entry_list_hash: entryListHash(entries),
  entries,
  tickets: 3,
  bitcoin_block: { height: 1, hash: block },
  winners: draw({ seed, commitment: commitSeed(seed), blockHash: block, entries, winners: 3 }).winners,
});

describe("verify:draw", () => {
  it("passes an honest record", () => {
    expect(verifyDraw(record()).every((r) => r.ok)).toBe(true);
  });
  it("catches swapped winners", () => {
    const r = record();
    r.winners = [entries.find((e) => !r.winners.includes(e))!, ...r.winners.slice(1)];
    expect(verifyDraw(r).find((c) => c.check.startsWith("recomputed"))!.ok).toBe(false);
  });
  it("catches an entry added or removed after close", () => {
    const r = record();
    r.entries = r.entries.slice(1);
    expect(verifyDraw(r).find((c) => c.check.startsWith("entry list"))!.ok).toBe(false);
  });
  it("throws on a seed that doesn't match the commitment", () => {
    expect(() => verifyDraw({ ...record(), revealed_seed: `0x${"99".repeat(32)}` })).toThrow(/commitment/);
  });
  it("checks a waitlist too, in order", () => {
    const full = draw({ seed, commitment: commitSeed(seed), blockHash: block, entries, winners: 5 }).winners;
    const r = { ...record(), waitlist: full.slice(3) };
    expect(verifyDraw(r)).toHaveLength(4);
    expect(verifyDraw(r).every((c) => c.ok)).toBe(true);
    expect(verifyDraw({ ...r, waitlist: [...r.waitlist].reverse() }).at(-1)!.ok).toBe(false);
  });
});
