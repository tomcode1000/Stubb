/**
 * Runs the fairness evaluation and saves docs/runs/<date>-eval-fairness.json.
 * Scenario: a Lagos party drop of 500 tickets at $25, 10x oversubscribed by humans, a 24-hour hold,
 * and bots at 10%, 30% and 50% of entries (the range Nike reports). The resale margin is Bhave &
 * Budish's measured $135.85 (US concerts; a Lagos party margin is likely smaller).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { auction, botEntries, botHoldingCost, breakEvenEntryFee, drawOutcome, fcfs, type Scenario } from "../src/sim/fairness.js";

const base: Omit<Scenario, "botShare"> = { tickets: 500, humanEntries: 5000, price: 25, resaleMargin: 135.85, holdHours: 24, capitalRate: 0.1 };
const RUNS = 200;
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

const rows = [0.1, 0.3, 0.5].map((botShare) => {
  const s = { ...base, botShare };
  const f = fcfs(s);
  const d = drawOutcome(s, RUNS);
  const a = auction(s);
  return {
    bot_share_of_entries: botShare,
    bot_entries: botEntries(s),
    fcfs_worst_case: { bot_tickets: f.botTickets, bot_ticket_share: round(f.botTicketShare, 3), scalper_profit_usd: round(f.scalperProfit) },
    fairlock_draw: {
      bot_tickets_mean: round(d.botTickets, 1),
      bot_tickets_range: [d.minBotTickets, d.maxBotTickets],
      bot_ticket_share: round(d.botTicketShare, 3),
      scalper_profit_usd: round(d.scalperProfit),
    },
    uniform_price_auction: { bot_tickets: a.botTickets, scalper_profit_usd: a.scalperProfit, clearing_price_usd: a.clearingPrice },
    bot_cost_to_hold_all_entries_usd: round(botHoldingCost(s)),
    break_even_non_refundable_entry_fee_usd: round(breakEvenEntryFee(s)),
  };
});

const record = {
  eval: "eval-fairness",
  date: new Date().toISOString().slice(0, 10),
  question: "How many tickets, and how much resale profit, go to bots under FCFS, Fairlock's draw, and a uniform-price auction?",
  scenario: { ...base, draw_runs_per_row: RUNS },
  sources: { bot_share_range: "Nike, Inside SNKRS bot protection (R1)", resale_margin: "Bhave & Budish, NBER w23770 (R7)" },
  rows,
};
mkdirSync("docs/runs", { recursive: true });
const path = `docs/runs/${record.date}-eval-fairness.json`;
writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
console.log(JSON.stringify(rows, null, 2));
console.log(`saved ${path}`);
