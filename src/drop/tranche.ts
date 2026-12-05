/**
 * Tranche bids.
 *
 * A buyer who wants up to q tickets does not make one payment of q x price. They make q separate
 * hold payments, each locked by its own secret. After the draw (or the auction clears) the
 * organizer settles exactly the k the buyer won and cancels the other q - k. So a partial win is
 * exact to the ticket, with no refund math and no trust: the unsettled tranches simply never
 * leave the buyer.
 */
import { newBuyerSecret, type BuyerSecret } from "../fiber/secret.js";

export interface Tranche extends BuyerSecret {
  index: number;
  amount: bigint;
}

export const MAX_TRANCHES = 50;

export function planTranches(quantity: number, unitPrice: bigint, makeSecret: () => BuyerSecret = newBuyerSecret): Tranche[] {
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError(`quantity must be a positive integer, got ${quantity}`);
  if (quantity > MAX_TRANCHES) throw new RangeError(`at most ${MAX_TRANCHES} tranches per bid, got ${quantity}`);
  if (unitPrice <= 0n) throw new RangeError("unit price must be positive");
  return Array.from({ length: quantity }, (_, index) => ({ index, amount: unitPrice, ...makeSecret() }));
}

export interface Split<T> {
  settle: T[];
  cancel: T[];
}

/** Settle the first `won` tranches, cancel the rest. Order is fixed so the result is reproducible. */
export function splitTranches<T extends { index: number }>(tranches: T[], won: number): Split<T> {
  if (!Number.isInteger(won) || won < 0 || won > tranches.length) {
    throw new RangeError(`won must be an integer from 0 to ${tranches.length}, got ${won}`);
  }
  const sorted = [...tranches].sort((a, b) => a.index - b.index);
  return { settle: sorted.slice(0, won), cancel: sorted.slice(won) };
}

/** What the buyer ends up paying for `won` tranches (before routing fees). */
export function trancheCost(unitPrice: bigint, won: number): bigint {
  return unitPrice * BigInt(won);
}
