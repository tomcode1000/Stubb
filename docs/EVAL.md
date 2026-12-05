# Fairness evaluation

**Question.** If bots enter a sold-out drop, how many tickets do they get, and how much can they
make reselling them, under first-come-first-served (FCFS), Fairlock's draw, and a uniform-price auction?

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

| Bots' share of entries | Bot entries | FCFS (bots always first) | **Fairlock draw** (mean, range over 200 draws) | Uniform-price auction |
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
**auction mode**, which comes after the core (PLAN.md §0).

## Limits of this model

- Bots are assumed to enter like humans (one payment hash per entry). We do not model identity checks.
- The FCFS column is a worst case (bots always first).
- The auction column is the textbook result; the real-world reduction is from [R7].
- One scenario size. Changing tickets or entries changes the numbers but not the ordering.
