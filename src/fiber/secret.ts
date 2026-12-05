/**
 * The buyer's secret.
 *
 * In Fairlock the BUYER makes the 32-byte secret, not the organizer. The organizer
 * only ever sees sha256(secret) and issues a hold invoice on that hash. Until the
 * buyer reveals the secret, the organizer cannot take the money; until the draw
 * says "won", the buyer has no reason to reveal it. The same hash later locks the
 * Spore ticket on CKB, so revealing the secret to claim the ticket is what pays.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Hex } from "./hex.js";

export interface BuyerSecret {
  preimage: Hex;
  paymentHash: Hex;
}

export function sha256Hex(bytes: Uint8Array): Hex {
  return `0x${createHash("sha256").update(bytes).digest("hex")}`;
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^0x([0-9a-fA-F]{2})*$/.test(hex)) throw new TypeError(`not even-length hex: ${hex}`);
  return Uint8Array.from(Buffer.from(hex.slice(2), "hex"));
}

export function newBuyerSecret(random: (n: number) => Uint8Array = randomBytes): BuyerSecret {
  const bytes = random(32);
  if (bytes.length !== 32) throw new Error("secret must be 32 bytes");
  return {
    preimage: `0x${Buffer.from(bytes).toString("hex")}`,
    paymentHash: sha256Hex(bytes),
  };
}

/** True when `preimage` hashes to `paymentHash` (constant-time compare). */
export function verifyPreimage(preimage: string, paymentHash: string): boolean {
  let actual: Uint8Array;
  let expected: Uint8Array;
  try {
    const bytes = hexToBytes(preimage);
    if (bytes.length !== 32) return false;
    actual = hexToBytes(sha256Hex(bytes));
    expected = hexToBytes(paymentHash.toLowerCase());
  } catch {
    return false;
  }
  return expected.length === 32 && timingSafeEqual(actual, expected);
}
