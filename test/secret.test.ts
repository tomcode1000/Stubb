import { describe, expect, it } from "vitest";
import { hexToBytes, newBuyerSecret, sha256Hex, verifyPreimage } from "../src/fiber/secret.js";

describe("buyer secret", () => {
  it("makes a 32-byte preimage whose sha256 is the payment hash", () => {
    const s = newBuyerSecret();
    expect(hexToBytes(s.preimage)).toHaveLength(32);
    expect(sha256Hex(hexToBytes(s.preimage))).toBe(s.paymentHash);
  });

  it("matches the known sha256 of 32 zero bytes", () => {
    const s = newBuyerSecret(() => new Uint8Array(32));
    expect(s.paymentHash).toBe("0x66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925");
  });

  it("never repeats across 1,000 draws", () => {
    const seen = new Set(Array.from({ length: 1000 }, () => newBuyerSecret().paymentHash));
    expect(seen.size).toBe(1000);
  });

  it("rejects a random source that returns the wrong length", () => {
    expect(() => newBuyerSecret(() => new Uint8Array(31))).toThrow("32 bytes");
  });

  it("verifies the right preimage", () => {
    const s = newBuyerSecret();
    expect(verifyPreimage(s.preimage, s.paymentHash)).toBe(true);
    expect(verifyPreimage(s.preimage, s.paymentHash.toUpperCase().replace("0X", "0x"))).toBe(true);
  });

  it("refuses a wrong, short, or malformed preimage", () => {
    const s = newBuyerSecret();
    const other = newBuyerSecret();
    expect(verifyPreimage(other.preimage, s.paymentHash)).toBe(false);
    expect(verifyPreimage("0x1234", s.paymentHash)).toBe(false);
    expect(verifyPreimage("nothex", s.paymentHash)).toBe(false);
    expect(verifyPreimage(s.preimage, "0xabc")).toBe(false);
  });

  it("rejects odd-length hex", () => {
    expect(() => hexToBytes("0xabc")).toThrow();
  });
});
