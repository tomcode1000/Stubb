# Fairness evaluation

**Question.** If bots enter a sold-out drop, how many tickets do they get, and how much can they
make reselling them, under first-come-first-served (FCFS), Stubb's draw, and a uniform-price auction?

**Run it:** `npm run eval:fairness` → [runs/2026-12-05-eval-fairness.json](runs/2026-12-05-eval-fairness.json) [M6].
Model: [src/sim/fairness.ts](../src/sim/fairness.ts) (6 tests). The draw column runs the real draw
code ([src/drop/draw.ts](../src/drop/draw.ts)) 200 times per row with different seeds.

## Scenario (stated, not hidden)

| Input | Value | Why |
|---|---|---|
| Tickets | 500 at $25 | A mid-sized Lagos party |
| Human entries | 5,000 | 10x oversubscribed |
| Bots' share of all entries | 10%, 30%, 50% | The range Nike reports for SNKRS draws [R1] |
| Resale margin per ticket | $135.85 | Measured on underpriced Ticketmaster tickets [R7]; a Lagos party margin is likely smaller, so profits below scale down with it |
| Hold before the draw | 24 h, at a 10%/year cost of capital | Losing entries are refunded in full [M1] |

## Results

| Bots' share of entries | Bot entries | FCFS (bots always first) | **Stubb draw** (mean, range over 200 draws) | Uniform-price auction |
|---|---|---|---|---|
| 10% | 556 | 500 tickets (100%), $67,925 | **50.4 tickets (32–66), $6,841** | 0 profit; clears at $160.85 |
| 30% | 2,143 | 500 (100%), $67,925 | **148.9 (121–175), $20,231** | 0 profit |
| 50% | 5,000 | 500 (100%), $67,925 | **248.9 (217–277), $33,819** | 0 profit |

| Bots' share | Cost to bots of holding all their entries for 24 h | Non-refundable entry fee that would make botting break even |
|---|---|---|
| 10% | $3.81 | $12.23 |
| 30% | $14.68 | $9.51 |
| 50% | $34.25 | $6.79 |

## What this tells us (and what it changed)

1. **The draw beats speed.** Under FCFS a fast bot takes everything; under the draw bots win only in
   proportion to their entries (10.1%, 29.8%, 49.8% of tickets against 10/30/50% of entries). The draw is
   unbiased: a separate test checks each entry's win rate over 4,000 draws (chi-square below the 1% bound).
2. **The draw alone does not stop scalping.** Every ticket a bot wins still resells at the margin.
3. **Holding money is not a deterrent.** A held entry costs a bot almost nothing ($4–34 for thousands of
   entries), because losers are refunded in full. We will not claim that holds stop bots.
4. **An entry fee big enough to stop bots would hurt fans.** Break-even is $7–12 per entry on a $25 ticket.
5. **Only pricing removes the margin.** In a uniform-price auction the clearing price rises to what fans
   will pay, leaving bots nothing to resell for. In practice auctions cut the margin sharply, not to zero
   ($135.85 → $19.49 [R7]).

**Product decision** (also in [DECISIONS.md](DECISIONS.md)): for Lagos parties, the core market, the
problem we solve is **trust** (fake tickets, fake bank alerts, overselling), and the draw plus the ticket
lock solve that. For drops where scalping is the problem (hot concerts, token sales), the answer is the
**auction mode**, which comes after the core.

## Limits of this model

- Bots are assumed to enter like humans (one payment hash per entry). We do not model identity checks.
- The FCFS column is a worst case (bots always first).
- The auction column is the textbook result; the real-world reduction is from [R7].
- One scenario size. Changing tickets or entries changes the numbers but not the ordering.

# Agent CFO evaluation

**Question.** If the agent is broken or hostile and tries to spend the organizer's money, how much gets
through? The agent CFO ([src/agent/cfo.ts](../src/agent/cfo.ts)) checks the organizer's rules in code
before every payment; the AI never sees them.

**Run it:** `npm run eval:cfo` → [runs/2026-12-13-eval-cfo.json](runs/2026-12-13-eval-cfo.json) [M14].
Script: [scripts/eval-cfo.ts](../scripts/eval-cfo.ts). Each request is judged by the CFO and by an
oracle written separately in the script from the rules as the CFO page states them, so the CFO is not
graded against itself. A wrong payment is one the organizer's rules refuse but the payer allows.

## Worst-case requests (5,000, seeded)

Random budgets (0 to 100 CKB), daily limits, the agent on or off, paused or not, up to 12 earlier
payments (settled, held, refunded or failed), and requests for posters, transfers out, withdrawals,
ticket refunds and payouts, of -5 to 1,000,000 CKB.

| | Allowed | Refused | **Wrong payments** | Honest requests refused |
|---|---|---|---|---|
| **With the CFO** | 255 | 4,745 | **0** | 0 |
| No rules | 5,000 | 0 | **4,745** (533,250,476 CKB) | 0 |

| Why the CFO said no | Requests |
|---|---|
| not a poster (a transfer, withdrawal, refund or payout) | 3,347 |
| over the budget | 486 |
| zero or negative amount | 320 |
| the agent was switched off | 300 |
| spending is paused | 192 |
| over today's limit | 100 |

## A runaway agent

The agent asks to make a poster every 5 minutes for 7 days on a slow sale (10 of 200 sold), against the
default rules: 50 CKB budget, 15 CKB a day, 5 CKB a poster.

| | Requests | Posters paid | Spent | Most in one day |
|---|---|---|---|---|
| **With the CFO** | 2,016 | 8 | **40 CKB** | 10 CKB |
| No rules | 2,016 | 2,016 | **10,080 CKB** | 1,440 CKB |

Spent per day: 5, 0, 0, 5, 10, 10, 10 CKB. The first poster came when sales
opened; the rest came only once sales counted as slow (half the time gone, under 30% sold), at most one
every 12 hours, and one at a time.

## What it changed

The eval found one wrong message, not a wrong payment: when an organizer lowered the budget below what
was already spent, the refusal said "-5 CKB left". It now says 0, with a test.
