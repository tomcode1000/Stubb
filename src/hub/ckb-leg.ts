/**
 * Paying in CKB: the buyer sends CKB to an address that is Stubb's HTLC lock with the roles of a ticket
 * reversed: the hub can claim it only with the buyer's secret (which Fiber hands the hub once the
 * organizer is paid), and it goes back to the buyer otherwise. As with USDT, the hub pays the
 * organizer's Fiber hold only after it checks the lock, so the buyer never has to trust the hub.
 *
 *   claim  = the hub, with the secret (the lock checks the hub receives the whole cell)
 *   refund = the buyer: at once if the hub consents (a losing entry), or by itself after the timeout
 *
 * Pure rules here; the chain side is behind CkbPort (src/hub/hub.ts).
 */
import { encodeHtlcArgs, HTLC_MAX_FEE, relativeBlocks } from "../ckb/htlc.js";
import type { Hex } from "../fiber/hex.js";

export const SHANNONS = 100_000_000n;
/** Smallest cell the lock can hold: 8 bytes capacity + lock script (32 code hash + 1 hash type + 104 args). */
export const MIN_PAY_CAPACITY = 145n * SHANNONS + HTLC_MAX_FEE;
/** Blocks the hub allows between the buyer's lock landing and the hub's check (the background work runs every few seconds). */
const DETECT_SLACK_BLOCKS = 75;

/** A CKB lock script as the chain stores it. */
export interface CkbScript {
  codeHash: Hex;
  hashType: "type" | "data" | "data1" | "data2";
  args: Hex;
}

export interface CkbPayTerms {
  paymentHash: Hex;
  /** Shannons the buyer must lock: the ticket and guarantee in USDT, at the CKB rate fixed at entry. */
  amount: bigint;
  hubLockHash: Hex;
  /** Where refunds go: a lock the buyer controls (their wallet, or an exchange deposit address). */
  refundLock: CkbScript;
  refundLockHash: Hex;
  /** Relative timeout, in blocks from when the buyer's cell lands. */
  timeoutBlocks: number;
  /** CKB block after which the hub no longer accepts the lock (and returns a late one). */
  payBeforeBlock: bigint;
}

export interface CkbPayRequest {
  paymentHash: Hex;
  amount: bigint;
  hubLockHash: Hex;
  refundLock: CkbScript;
  refundLockHash: Hex;
  tipBlock: bigint;
  blockTimeSec: number;
  payWindowSec: number;
  fiberHoldSec: number;
  marginSec: number;
}

export function ckbPayTerms(r: CkbPayRequest): CkbPayTerms {
  if (r.amount < MIN_PAY_CAPACITY) throw new RangeError(`a CKB payment must be at least ${MIN_PAY_CAPACITY / SHANNONS + 1n} CKB`);
  if (!(r.blockTimeSec > 0)) throw new RangeError("blockTimeSec must be positive");
  return {
    paymentHash: r.paymentHash,
    amount: r.amount,
    hubLockHash: r.hubLockHash,
    refundLock: r.refundLock,
    refundLockHash: r.refundLockHash,
    timeoutBlocks: Math.ceil((r.fiberHoldSec + r.marginSec) / r.blockTimeSec) + DETECT_SLACK_BLOCKS,
    payBeforeBlock: r.tipBlock + BigInt(Math.ceil(r.payWindowSec / r.blockTimeSec)),
  };
}

/** The lock's args: the buyer's hash, the hub as claimer, the buyer as refund, the timeout. */
export function ckbPayArgs(t: CkbPayTerms): Hex {
  return encodeHtlcArgs({ paymentHash: t.paymentHash, claimLockHash: t.hubLockHash, refundLockHash: t.refundLockHash, timeoutSince: relativeBlocks(t.timeoutBlocks) });
}

export interface LockedCell {
  capacity: bigint;
  /** Block the buyer's cell landed in. */
  blockNumber: bigint;
}

/** Why the hub must not pay the organizer against this cell yet; empty when it may. */
export function ckbLockProblems(cell: LockedCell, t: CkbPayTerms, p: { tipBlock: bigint; blockTimeSec: number; fiberHoldSec: number; marginSec: number }): string[] {
  const problems: string[] = [];
  if (cell.capacity < t.amount) problems.push(`locks ${cell.capacity} shannons, but the entry costs ${t.amount}`);
  const left = BigInt(t.timeoutBlocks) - (p.tipBlock - cell.blockNumber);
  const need = BigInt(Math.ceil((p.fiberHoldSec + p.marginSec) / p.blockTimeSec));
  if (left < need) problems.push(`the buyer could take the CKB back in ${left} blocks, before the Fiber hold ends (${need} needed)`);
  if (cell.blockNumber > t.payBeforeBlock) problems.push("paid after the pay window closed");
  return problems;
}

/** Shannons for `usdt` (18 decimals) at `usdPerCkb`, rounded UP to a whole CKB so the hub is never short. */
export function quoteCkb(usdt: bigint, usdPerCkb: number): bigint {
  if (!(usdPerCkb > 0) || !Number.isFinite(usdPerCkb)) throw new RangeError("usdPerCkb must be a positive number");
  // Price to 1e-12 dollars per CKB, kept in integers.
  const micro = BigInt(Math.round(usdPerCkb * 1e12));
  const ckb = (usdt * 10n ** 12n + micro * 10n ** 18n - 1n) / (micro * 10n ** 18n);
  return ckb * SHANNONS;
}
