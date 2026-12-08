/**
 * Check-in at the gate. The buyer's app signs a transaction that destroys (melts) the ticket and
 * sends its CKB back to the organizer; the gate checks it with these rules, then submits it.
 *
 * Why: the ticket cell holds 363 CKB of capacity that the organizer paid for at mint. Melting at
 * the gate returns it, so an attended ticket costs the organizer only transaction fees. And a ticket
 * that no longer exists can't get anyone in a second time.
 *
 * Plain data in, a list of problems out: no chain library, so every rule is unit-tested.
 */
import type { Hex } from "../fiber/hex.js";

export interface OutPoint {
  txHash: Hex;
  index: number;
}

export interface TxView {
  inputs: OutPoint[];
  outputs: { lockHash: Hex; typeHash?: Hex; capacity: bigint }[];
}

export interface CheckinRule {
  ticket: OutPoint;
  /** Hash of the ticket's Spore type script: unique to this ticket. */
  ticketTypeHash: Hex;
  ticketCapacity: bigint;
  organizerLockHash: Hex;
  /** Most the transaction fee may take from the ticket's capacity. */
  maxFee: bigint;
}

/** Default fee allowance: 0.001 CKB, far above what a one-input transaction needs. */
export const CHECKIN_MAX_FEE = 100_000n;

export function checkinProblems(tx: TxView, r: CheckinRule): string[] {
  const problems: string[] = [];
  if (!tx.inputs.some((i) => i.txHash === r.ticket.txHash && i.index === r.ticket.index)) problems.push("does not use this ticket");
  if (tx.outputs.some((o) => o.typeHash === r.ticketTypeHash)) problems.push("the ticket is not destroyed: it could be used again");
  const returned = tx.outputs.filter((o) => o.lockHash === r.organizerLockHash).reduce((s, o) => s + o.capacity, 0n);
  if (returned < r.ticketCapacity - r.maxFee) problems.push(`returns ${returned} shannons to the organizer, but at least ${r.ticketCapacity - r.maxFee} is required`);
  return problems;
}

/** The gate's answer for one scan: in, or why not. */
export function admit(tx: TxView, r: CheckinRule, alreadyAdmitted: ReadonlySet<string>): { ok: true } | { ok: false; reason: string } {
  const key = `${r.ticket.txHash}:${r.ticket.index}`;
  if (alreadyAdmitted.has(key)) return { ok: false, reason: "this ticket was already used to enter" };
  const problems = checkinProblems(tx, r);
  return problems.length ? { ok: false, reason: problems.join("; ") } : { ok: true };
}
