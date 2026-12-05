/**
 * Fairness evaluation: how many tickets, and how much resale profit, go to bots under
 * first-come-first-served (FCFS), Fairlock's draw, and a uniform-price auction.
 *
 * Inputs are stated, not hidden: tickets, human entries, the share of entries that are bots
 * (Nike reports 10-50% on SNKRS), the face price, and the resale margin per ticket (the gap
 * between face value and what fans will pay; Bhave & Budish measured $135.85 on underpriced
 * Ticketmaster tickets). The draw uses the real draw code (src/drop/draw.ts) over many seeds.
 */
import { createHash } from "node:crypto";
import { commitSeed, draw } from "../drop/draw.js";
import type { Hex } from "../fiber/hex.js";

export interface Scenario {
  tickets: number;
  humanEntries: number;
  /** Share of all entries that come from bots, 0 <= botShare < 1. */
  botShare: number;
  price: number;
  /** Resale price minus face price, per ticket. */
  resaleMargin: number;
  /** Hours an entry's money stays held before the draw. */
  holdHours: number;
  /** Bots' yearly cost of capital, e.g. 0.10. */
  capitalRate: number;
}

export interface Outcome {
  botTickets: number;
  botTicketShare: number;
  scalperProfit: number;
}

export function botEntries(s: Scenario): number {
  if (s.botShare < 0 || s.botShare >= 1) throw new RangeError("botShare must be in [0, 1)");
  return Math.round((s.humanEntries * s.botShare) / (1 - s.botShare));
}

/** FCFS, worst case: bots are faster than every human, so they buy first. */
export function fcfs(s: Scenario): Outcome {
  const botTickets = Math.min(botEntries(s), s.tickets);
  return { botTickets, botTicketShare: botTickets / s.tickets, scalperProfit: botTickets * s.resaleMargin };
}

const h = (x: string): Hex => `0x${createHash("sha256").update(x).digest("hex")}`;

/** Fairlock's draw, run `runs` times with different seeds: mean and range of bot tickets. */
export function drawOutcome(s: Scenario, runs: number): Outcome & { minBotTickets: number; maxBotTickets: number } {
  const bots = botEntries(s);
  const entries: Hex[] = [];
  const isBot = new Set<Hex>();
  for (let i = 0; i < s.humanEntries; i++) entries.push(h(`human ${i}`));
  for (let i = 0; i < bots; i++) {
    const e = h(`bot ${i}`);
    entries.push(e);
    isBot.add(e);
  }
  let total = 0;
  let min = Infinity;
  let max = 0;
  for (let r = 0; r < runs; r++) {
    const seed = h(`seed ${r}`);
    const { winners } = draw({ seed, commitment: commitSeed(seed), blockHash: h(`block ${r}`), entries, winners: s.tickets });
    const n = winners.filter((w) => isBot.has(w)).length;
    total += n;
    min = Math.min(min, n);
    max = Math.max(max, n);
  }
  const mean = total / runs;
  return { botTickets: mean, botTicketShare: mean / s.tickets, scalperProfit: mean * s.resaleMargin, minBotTickets: min, maxBotTickets: max };
}

/**
 * Uniform-price auction: everyone pays the clearing price. Bots bid at most what they can resell for
 * (price + margin). If at least `tickets` humans value a ticket at that much, the clearing price
 * reaches it and a bot's resale profit is zero. This is the theory; Bhave & Budish found real
 * Ticketmaster auctions cut the margin from $135.85 to $19.49 (not to zero).
 */
export function auction(s: Scenario): Outcome & { clearingPrice: number } {
  return { botTickets: 0, botTicketShare: 0, scalperProfit: 0, clearingPrice: s.price + s.resaleMargin };
}

/** What it costs a bot to keep its entries held until the draw (losing entries are refunded in full, proof 1). */
export function botHoldingCost(s: Scenario): number {
  return botEntries(s) * s.price * s.capitalRate * (s.holdHours / 8760);
}

/** The non-refundable fee per entry at which a bot's expected profit per entry is zero. */
export function breakEvenEntryFee(s: Scenario): number {
  const total = s.humanEntries + botEntries(s);
  return (Math.min(s.tickets, total) / total) * s.resaleMargin;
}
