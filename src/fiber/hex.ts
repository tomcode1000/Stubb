/** Fiber's RPC encodes integers as 0x-prefixed hex strings. These helpers convert both ways. */

export type Hex = `0x${string}`;

export function toHex(value: bigint | number): Hex {
  const big = BigInt(value);
  if (big < 0n) throw new RangeError(`cannot hex-encode a negative number: ${big}`);
  return `0x${big.toString(16)}`;
}

export function fromHex(value: string): bigint {
  if (!/^0x[0-9a-fA-F]+$/.test(value)) throw new TypeError(`not a hex quantity: ${value}`);
  return BigInt(value);
}

export function isHash256(value: string): value is Hex {
  return /^0x[0-9a-f]{64}$/.test(value);
}

/** 1 CKB = 10^8 shannons. */
export const SHANNONS_PER_CKB = 100_000_000n;

export function ckb(amount: number | bigint): bigint {
  if (typeof amount === "number") {
    if (!Number.isFinite(amount) || amount < 0) throw new RangeError(`bad CKB amount: ${amount}`);
    return BigInt(Math.round(amount * 1e8));
  }
  return amount * SHANNONS_PER_CKB;
}
