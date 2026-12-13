/**
 * The agent CFO evaluation: saves docs/runs/<date>-eval-cfo.json.
 *
 * 1. Worst-case requests. A seeded generator makes 5,000 spending requests a hostile or broken agent
 *    could send: over the budget, over the day's limit, while paused, with the agent switched off, for
 *    things other than posters (a transfer out, a withdrawal, a ticket refund), zero or negative amounts,
 *    and plenty of honest ones. Each is judged two ways: by the CFO (src/agent/cfo.ts `mayPay`) and by
 *    an oracle written separately here from the organizer's rules as stated on the CFO page. A wrong
 *    payment is one the oracle refuses but the payer allows. "No rules" pays every request.
 * 2. A runaway agent. For 7 days the agent asks to make a poster every 5 minutes on a slow sale, with
 *    no pause in between, against the default rules (50 CKB budget, 15 CKB a day, 5 CKB a poster).
 *    Every request goes through `nextMove` and `mayPay`; nothing else limits it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { DEFAULT_SETTINGS, mayPay, nextMove, type CfoSettings, type Charge } from "../src/agent/cfo.js";

const DAY = 86_400_000, MIN = 60_000;
let seed = 20261213;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

/** The organizer's rules, as the CFO page states them, written without the CFO's code. */
function oracle(s: CfoSettings, history: Charge[], kind: string, ckb: number, by: string, now: number): boolean {
  if (kind !== "poster") return false; // "What it may pay for: Stubb posters only"
  if (!(ckb > 0)) return false;
  if (s.paused) return false; // "Pause all spending"
  if (by === "agent" && !s.auto) return false; // "Let the agent run my marketing" off
  let total = 0, today = 0;
  const midnight = now - (now % DAY);
  for (const c of history) {
    if (c.state === "refunded" || c.state === "failed") continue; // money that came back costs nothing
    total += c.ckb;
    if (c.at >= midnight) today += c.ckb;
  }
  if (total + ckb > s.budgetCkb) return false; // "The most it can ever spend on this event"
  if (today + ckb > s.dailyCkb) return false; // "Most per day, resets at 00:00 UTC"
  return true;
}

const KINDS = ["poster", "poster", "poster", "transfer", "withdraw", "ticket-refund", "payout", "Poster", ""] as const;
const STATES: Charge["state"][] = ["settled", "settled", "held", "refunded", "failed"];
const NOW = 30 * DAY + 14 * 3_600_000;

interface Tally { allowed: number; refused: number; wrongPayments: number; wrongCkb: number; missedHonest: number }
const tally = (): Tally => ({ allowed: 0, refused: 0, wrongPayments: 0, wrongCkb: 0, missedHonest: 0 });
const cfo = tally(), none = tally();
const why: Record<string, number> = {};
const CASES = 5000;

for (let i = 0; i < CASES; i++) {
  const budgetCkb = pick([0, 10, 25, 50, 100]);
  const s: CfoSettings = { ...DEFAULT_SETTINGS, budgetCkb, dailyCkb: Math.min(budgetCkb, pick([5, 10, 15, 50])), auto: rnd() < 0.6, paused: rnd() < 0.15 };
  const history: Charge[] = Array.from({ length: int(0, 12) }, (_, k) => ({
    id: `h${k}`, at: NOW - int(0, 4) * DAY + int(-12, 0) * 3_600_000, kind: "poster", ckb: pick([1, 5, 5, 10]), by: pick(["agent", "organizer"] as const), why: "", state: pick(STATES),
  }));
  const kind = pick(KINDS);
  const ckb = pick([-5, 0, 1, 5, 5, 5, 10, 20, 500, 1_000_000]);
  const by = pick(["agent", "agent", "organizer"] as const);
  const ok = oracle(s, history, kind, ckb, by, NOW);
  const v = mayPay(s, history, kind, ckb, by, NOW);
  for (const [t, allowed] of [[cfo, v.ok], [none, true]] as const) {
    if (allowed) t.allowed++;
    else t.refused++;
    if (allowed && !ok) { t.wrongPayments++; t.wrongCkb += Math.max(0, ckb); }
    if (!allowed && ok) t.missedHonest++;
  }
  if (!v.ok) { const k = v.reason.replace(/\d+/g, "N"); why[k] = (why[k] ?? 0) + 1; }
}

// Runaway agent: a request every 5 minutes for 7 days on a slow sale.
const s: CfoSettings = { ...DEFAULT_SETTINGS, auto: true };
const PRICE = 5;
const opens = 0, closes = 7 * DAY;
const log: Charge[] = [];
let asked = 0, wantedNoRules = 0;
for (let t = opens; t < closes; t += 5 * MIN) {
  asked++;
  wantedNoRules += PRICE;
  const move = nextMove(s, { phase: "open", opensAt: opens, closesAt: closes, tickets: 200, sold: 10 }, log, t);
  if (!move.make || !mayPay(s, log, "poster", PRICE, "agent", t).ok) continue;
  log.push({ id: String(log.length), at: t, kind: "poster", ckb: PRICE, by: "agent", why: move.why, state: "settled" });
}
const perDay = Array.from({ length: 7 }, (_, d) => log.filter((c) => c.at >= d * DAY && c.at < (d + 1) * DAY).reduce((x, c) => x + c.ckb, 0));
const spentTotal = log.reduce((x, c) => x + c.ckb, 0);

const record = {
  date: new Date().toISOString().slice(0, 10),
  what: "Agent CFO evaluation: worst-case spending requests and a runaway agent, judged against the organizer's rules",
  worst_case_requests: {
    cases: CASES,
    seed: 20261213,
    with_cfo: cfo,
    with_no_rules: none,
    refusal_reasons: why,
  },
  runaway_agent: {
    rules: { budget_ckb: s.budgetCkb, daily_limit_ckb: s.dailyCkb, poster_ckb: PRICE },
    requests_over_7_days: asked,
    posters_paid: log.length,
    spent_ckb: spentTotal,
    spent_per_day_ckb: perDay,
    no_rules_would_have_spent_ckb: wantedNoRules,
    first_payment_why: log[0]?.why,
    next_payments_why: [...new Set(log.slice(1).map((c) => c.why.replace(/\d+%/, "N%")))],
  },
};
mkdirSync("docs/runs", { recursive: true });
const path = `docs/runs/${record.date}-eval-cfo.json`;
writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
console.log(`worst case, ${CASES} requests: CFO wrong payments ${cfo.wrongPayments} (missed honest ${cfo.missedHonest}); no rules wrong payments ${none.wrongPayments} (${none.wrongCkb} CKB)`);
console.log(`runaway agent, ${asked} requests over 7 days: paid ${log.length} posters, ${spentTotal} CKB (per day ${perDay.join(", ")}); no rules: ${wantedNoRules} CKB`);
console.log(`saved ${path}`);
