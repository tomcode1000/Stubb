/**
 * The limits a drop must fit, from what we measured on Fiber 0.10.1 (docs/MATH.md §2, §3, §6).
 */

const HOUR = 3_600_000;

/** Shortest hold the node accepts, and the longest payable through one hub [M4]. */
export const MIN_HOLD_MS = 9_600_000; // 2 h 40 min
export const MAX_HOLD_MS = 328 * HOUR;
/** Open entries one channel path can hold at once [M3]. */
export const ENTRIES_PER_CHANNEL = 64;

export interface DropTiming {
  /** How long entries are accepted. */
  entryWindowMs: number;
  /** Time after close for the organizer to reveal the seed and run the draw. */
  drawBufferMs: number;
  /** Time winners have to claim their ticket on CKB. */
  claimWindowMs: number;
  /** Time after the last possible claim for the organizer to see it and settle on Fiber (MATH §6). */
  settleMarginMs: number;
}

/**
 * How long each entry's payment must stay held: through entry, draw, claim and settlement. With a
 * waitlist there are two claim rounds: a no-show's seat goes to the waitlist, who need their own
 * claim window and settlement time.
 */
export function holdMs(t: DropTiming, claimRounds: 1 | 2 = 1): number {
  for (const [name, v] of Object.entries(t)) {
    if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${name} must be a positive number of ms`);
  }
  return t.entryWindowMs + t.drawBufferMs + claimRounds * (t.claimWindowMs + t.settleMarginMs);
}

/** The time after entries close: to reveal the seed and draw, and to settle each claim. */
export const DRAW_BUFFER_MS = 2 * HOUR;
export const SETTLE_MARGIN_MS = 2 * HOUR;

/**
 * The longest a drop's entries can stay open: what is left of the longest hold after the draw and the
 * claim rounds (two with a waitlist). With a 24-hour claim window and no waitlist: 300 h, 12.5 days.
 */
export function maxEntryWindowMs(claimWindowMs: number, waitlist: boolean): number {
  return MAX_HOLD_MS - DRAW_BUFFER_MS - (waitlist ? 2 : 1) * (claimWindowMs + SETTLE_MARGIN_MS);
}

/** Throws unless the hold fits what Fiber allows; returns the hold length. */
export function checkTiming(t: DropTiming, claimRounds: 1 | 2 = 1): number {
  const ms = holdMs(t, claimRounds);
  if (ms > MAX_HOLD_MS) {
    throw new RangeError(`entries would be held ${(ms / HOUR).toFixed(1)} h; the limit through one hub is 328 h. Shorten the entry window`);
  }
  return Math.max(ms, MIN_HOLD_MS);
}

/** Most open entries the organizer's channels can hold. */
export function maxEntries(channels: number): number {
  if (!Number.isInteger(channels) || channels < 1) throw new RangeError("channels must be a positive integer");
  return channels * ENTRIES_PER_CHANNEL;
}

/** Channels needed for `entries` open entries. */
export function channelsFor(entries: number): number {
  return Math.ceil(entries / ENTRIES_PER_CHANNEL);
}
