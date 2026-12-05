/**
 * The ticket HTLC lock's args, encoded exactly as contracts/ckb/htlc-logic/src/lib.rs reads them.
 *
 * | bytes   | field            |
 * |---------|------------------|
 * | 0..32   | payment_hash     | sha256 of the buyer's secret (same hash as the Fiber hold invoice)
 * | 32..64  | claim_lock_hash  | buyer's lock script hash
 * | 64..96  | refund_lock_hash | organizer's lock script hash
 * | 96..104 | timeout_since    | CKB `since` value, u64 little-endian
 */
export const HTLC_ARGS_LEN = 104;

/** Error codes the lock script exits with (must match `htlc_logic::Error`). */
export const HtlcError = {
  BadArgsLength: 5,
  BadWitness: 6,
  WrongSecret: 7,
  MissingOutput: 8,
  WrongRecipient: 9,
  TypeChanged: 10,
  WrongSince: 11,
} as const;

export interface HtlcArgs {
  paymentHash: string;
  claimLockHash: string;
  refundLockHash: string;
  timeoutSince: bigint;
}

function hash32(name: string, hex: string): Buffer {
  if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) throw new TypeError(`${name} must be a 32-byte 0x hex string`);
  return Buffer.from(hex.slice(2), "hex");
}

export function encodeHtlcArgs(a: HtlcArgs): `0x${string}` {
  if (a.timeoutSince < 0n || a.timeoutSince >= 1n << 64n) throw new RangeError("timeoutSince must fit in u64");
  const since = Buffer.alloc(8);
  since.writeBigUInt64LE(a.timeoutSince);
  const out = Buffer.concat([hash32("paymentHash", a.paymentHash), hash32("claimLockHash", a.claimLockHash), hash32("refundLockHash", a.refundLockHash), since]);
  return `0x${out.toString("hex")}`;
}

export function decodeHtlcArgs(hex: string): HtlcArgs {
  const b = Buffer.from(hex.replace(/^0x/, ""), "hex");
  if (b.length !== HTLC_ARGS_LEN) throw new RangeError(`HTLC args must be ${HTLC_ARGS_LEN} bytes, got ${b.length}`);
  const h = (s: number) => `0x${b.subarray(s, s + 32).toString("hex")}`;
  return { paymentHash: h(0), claimLockHash: h(32), refundLockHash: h(64), timeoutSince: b.readBigUInt64LE(96) };
}

/** A relative `since` measured in blocks: valid only once the input's cell is `blocks` deep. */
export function relativeBlocks(blocks: number): bigint {
  if (!Number.isInteger(blocks) || blocks < 0 || blocks >= 2 ** 56) throw new RangeError("blocks out of range");
  return (1n << 63n) | BigInt(blocks);
}

/** A relative `since` measured in seconds of median block time. */
export function relativeSeconds(seconds: number): bigint {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds >= 2 ** 56) throw new RangeError("seconds out of range");
  return (1n << 63n) | (0b10n << 61n) | BigInt(seconds);
}

/** Pulls the script's exit code out of a CKB node's rejection message, if there is one. */
export function scriptErrorCode(message: string): number | undefined {
  const m = /error code (-?\d+)/i.exec(message) ?? /exit code (-?\d+)/i.exec(message);
  return m ? Number(m[1]) : undefined;
}
