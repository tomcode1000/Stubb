import { describe, expect, it } from "vitest";
import { ckb, fromHex, isHash256, toHex } from "../src/fiber/hex.js";

describe("hex quantities", () => {
  it("round-trips numbers", () => {
    for (const n of [0n, 1n, 255n, 10n ** 18n]) expect(fromHex(toHex(n))).toBe(n);
  });
  it("refuses negatives and junk", () => {
    expect(() => toHex(-1)).toThrow(RangeError);
    expect(() => fromHex("12")).toThrow(TypeError);
    expect(() => fromHex("0x")).toThrow(TypeError);
  });
  it("converts CKB to shannons", () => {
    expect(ckb(1)).toBe(100_000_000n);
    expect(ckb(0.5)).toBe(50_000_000n);
    expect(ckb(3n)).toBe(300_000_000n);
    expect(() => ckb(-1)).toThrow(RangeError);
    expect(() => ckb(Number.NaN)).toThrow(RangeError);
  });
  it("recognises a 32-byte hash", () => {
    expect(isHash256(`0x${"ab".repeat(32)}`)).toBe(true);
    expect(isHash256(`0x${"ab".repeat(31)}`)).toBe(false);
    expect(isHash256(`0x${"AB".repeat(32)}`)).toBe(false);
  });
});
