# Business model

How Stubb makes money, what each ticket costs us, when it breaks even, and what has to be true for it
to grow. Outside facts carry an [R] source in [REFERENCES.md](REFERENCES.md) and our measurements an
[M] number. Every other number is an **assumption** and is marked as one.

**In one line:** Stubb takes about 5% of each ticket that is actually used: 2% from the organizer and 3% from the
buyer for the ticket-or-refund guarantee. A second line, launch drops, sells the same checkout to token projects
and brand drops.

## 1. Revenue lines

| Line | Price | Who pays | Status |
|---|---|---|---|
| **Organizer fee** | 2% of each paid ticket | Organizer | Built (`STUBB_FEE_BPS`, `DropEngine.report`) |
| **Ticket guarantee** | 3% of each paid ticket, one line at checkout | Buyer (the organizer may absorb it) | **Proposed** |
| **Stubb Pro** | $19 a month: unlimited AI ticket designs, the Stubb agent, promoter links and earnings reports | Organizers who run drops often | **Proposed** |
| **Launch drops** | 0.5% of the money raised, minimum $5,000 | Token projects, sneaker and merch drops | **Proposed**; same engine, larger sales |
| **Capped resale** | 5% of each resale, at no more than face value | Reseller | Later (2028) |

Losing entries, refunds and no-shows' refunds pay nothing: every fee is taken only when a ticket is paid.

**Why buyers would pay 3%:**
- Refund protection already sells at ticket checkouts for 7–10% of the price [R16, R17]. It covers
  cancellations only, not fake tickets.
- Stubb's guarantee covers both, and it costs us nothing to honour: a refund is a cancelled hold, so no money moves [M1].

**Against today's options:**
- Stubb's 5% in total compares with 8% + ₦100 at Tix Africa [R11].
- Card processing alone costs 1.5% + ₦100 through Paystack [R18].

## 2. What one ticket earns and costs

A $20 ticket, paid:

| | Per paid ticket | Basis |
|---|---|---|
| Organizer fee, 2% | +$0.40 | Pricing above |
| Ticket guarantee, 3% | +$0.60 | Pricing above |
| **Revenue** | **+$1.00** | |
| Ticket storage: no-shows keep their ticket's CKB | −$0.08 | 368 CKB ≈ $0.53 a ticket [M11, M12] × 15% no-shows (**assumption**). Attended tickets cost 0.001 CKB [M12]. Stubb pays this, so organizers never handle CKB |
| Fiber routing, 0.1% | −$0.02 | Measured [M1] |
| BSC transactions: one claim, plus one refund per losing entry | −$0.01 to −$0.03 | **Assumption:** at most $0.01 per transaction |
| Hub liquidity: the hub fronts each entry's price while it is held (about 3 days) | −$0.02 to −$0.07 | 15% a year cost of capital (**assumption**); 1 entry per ticket (not oversubscribed) to 3 |
| **Contribution** | **+$0.80 to +$0.87 (80–87%)** | |

Fixed costs: servers for our two Fiber nodes and a CKB node, about $150 a month (**assumption**), and the team.

## 3. Break-even

A two-person team in Lagos plus servers costs about **$5,000 a month** (**assumption**). At $0.80 per
ticket, that is **about 6,250 paid tickets a month, or 21 sold 300-person events.** Lagos alone sees
1.2M visitors in December [R9].

## 4. Three-year scenario

Every input is an **assumption**. This is a plan to test, not a forecast.

| | 2027 | 2028 | 2029 |
|---|---|---|---|
| Where | Lagos, Accra | 6 cities + the diaspora party circuit | 15 cities |
| Organizers × drops each × tickets per drop | 60 × 6 × 250 | 400 × 8 × 300 | 1,500 × 10 × 350 |
| Paid tickets | 90,000 | 960,000 | 5.25M |
| Average ticket | $20 | $22 | $25 |
| Ticket sales through Stubb | $1.8M | $21.1M | $131M |
| Ticket revenue (5%) | $90k | $1.06M | $6.56M |
| Stubb Pro | 20 organizers: $5k | 120: $27k | 500: $114k |
| Launch drops | 2 × $5k: $10k | 10 × $15k: $150k | 30 × $20k: $600k |
| Capped resale | – | 2% of tickets resold: $24k | 3%: $197k |
| **Revenue** | **about $105k** | **about $1.26M** | **about $7.5M** |

$131M is about 0.2% of online event ticketing worldwide ($53–85B [R13]).

## 5. What has to be true, and how we will know

| Must be true | Test | If it fails |
|---|---|---|
| Buyers can pay: they hold USDT, or will get it | Share of people who open a drop link and finish paying, at the first drops | Add a naira on-ramp through a licensed partner (not built; roadmap) |
| Organizers come back | A second drop without being asked ([MARKET.md](MARKET.md) §5) | Fix what the first drop got wrong before adding cities |
| Buyers accept the 3% guarantee | Run drops both ways: buyer pays, and organizer absorbs it | Fold it into a single organizer fee (still under 8% + ₦100 [R11]) |
| Liquidity keeps up | At 2028 volume, a December peak needs about **$1.4M** of hub working capital in flight (30% of the year's tickets in 4 weeks, 3-day holds, 2 entries per ticket: **assumption**) | Raise it as working capital, or bring in liquidity providers who earn the routing fee |
| The law allows it | Regulatory questions in [SECURITY.md](SECURITY.md) | Get advice per country before launch there |

## 6. Why it can grow

- **Revenue moves with ticket sales.** At 80%+ contribution, most new revenue is margin.
- **Promoters sell for us.** Promoter links pay them per ticket out of the organizer's share. Every drop page says
  "Fair drop by Stubb", so every buyer sees the brand.
- **The second engine is launch drops.** The same checkout fits any sale where demand beats supply. One $5M token sale at 0.5% is $25k.
- **Hard to copy.** It took measured Fiber limits, a ticket lock bound to the payment and a cross-chain
  payment leg to get here ([PROOFS.md](PROOFS.md)). The promoter relationships still have to be built.

We do not rely on token incentives.
