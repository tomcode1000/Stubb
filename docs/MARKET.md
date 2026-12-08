# Market

Who Stubb is for, how big the opportunity is, and how we reach it. Every outside number has an
[R] source in [REFERENCES.md](REFERENCES.md); every number without one is marked **assumption**.
These are working notes: the CKBoost quest answers (quests 6–12) are written by the founder from them.

**In one line:** ticket-or-refund checkout for events. The core value is trust (real tickets, no fake
alerts, refunds); the draw only matters when an event is oversubscribed.

## 1. Who it is for

| User | Who exactly | What hurts today |
|---|---|---|
| **Organizer** (pays us) | Lagos party promoters and small venues running 200–2,000-capacity paid events, selling by bank transfer plus Instagram and WhatsApp | Fake bank alerts hit clubs, lounges and restaurants hardest [R6]; fake tickets for their events damage their name [R4]; overselling turns paying fans away at the gate [R5] |
| **Buyer** | Young Lagos partygoers and diaspora visitors in December, many already holding crypto (Nigeria ranks 6th in crypto adoption [R12]) | Paying a stranger's account for a ticket that may be fake [R3, R4]; no way to get money back |
| **Later: token projects** | Teams running oversubscribed public sales | Everyone's money is locked to give most of it back (MegaETH: $1.39B bid for ~$50M [R2]) |

**Not for:** free events; promoters tied to an exclusive ticketing contract; buyers with no crypto wallet
and no wish to get one (we have no card on-ramp planned); events that need ID checks at the door.

## 2. Evidence the problem is real

- Ticket fraud at scale: one Coldplay Jakarta suspect was linked to Rp5.1bn across 2,268 tickets [R3].
- Lagos' consumer agency warned Detty December visitors about fake event tickets [R4].
- Paying fans were turned away at a Lagos concert in December 2025 [R5]. That was overcrowding: with
  tickets as on-chain cells, a drop cannot sell more tickets than exist.
- Nigerians lost ₦25.85bn to digital payment fraud in 2025 [R8]; fake alerts target exactly the venues
  our organizers run [R6]. A Fiber payment is confirmed by the organizer's own node, so there is no alert to fake.
- **Formal ticketing barely records this market**: Nigeria's recorded live-music ticket sales were about
  $1M in 2024 [R10], while Lagos reported $71.6M of Detty December 2024 revenue across hospitality and
  events [R9]. Most event money moves informally, which is the gap we target.
- **Still to do:** conversations with 10 promoters and 10 buyers, logged in docs/VALIDATION.md (founder).

## 3. Size (TAM, SAM, SOM)

| | Size | How we got it |
|---|---|---|
| **TAM** | $53–85B a year: online event ticketing worldwide [R13] (plus public token sales, where the top five alone raised $2.92B in 2025 [R14]) | Published estimates; they differ by method, so we quote the range |
| **SAM** | about **$18M** of ticket sales per Lagos December, plus oversubscribed token sales | Lagos December: 1.2M visitors [R9] × 30% attend a paid party (**assumption**) × 2 events each (**assumption**) × $25 average ticket (**assumption**). Residents are not counted, so this is conservative on volume and uncertain on price |
| **SOM, year 1** | $1.8M of tickets → **about $105k revenue** | 60 organizers in Lagos and Accra × 6 drops × 250 tickets × $20 (**assumptions**), at about 5% plus Pro and launch drops: [BUSINESS.md](BUSINESS.md) §4 |

The year-1 number is what a two-person team can reach through promoters in two cities. The size comes
from repeating it city by city (Nairobi and the diaspora party circuit have the same December pattern;
**assumption**, not yet researched) and from launch drops, where one $5M sale at a 0.5% fee is $25k.

## 4. Competition and why now

| Option today | What it does | Where it fails |
|---|---|---|
| Bank transfer + WhatsApp | Free, instant | Fake alerts [R6], fake tickets [R4], no refunds |
| Tix Africa and similar | Card and bank checkout, 8% + ₦100 per ticket [R11] | First-come-first-served, manual refunds, tickets are QR images that can be copied |
| Crypto launchpads | Lock bids, allocate, refund later | Money locked for the whole sale; refunds are transactions someone must send |
| **Stubb** | Entries are held payments; losers refunded by cancelling (no transaction); winners swap payment for an on-chain ticket with one secret | Needs a crypto wallet; drops are bounded by hold time and channel capacity [M3, M4] |

**Why now:** the drop needs Fiber hold invoices where the *buyer* holds the secret. Fiber 0.10.1
supports them, and we have measured its real limits [M1–M4].

**Hard to copy:** the product depends on three things working together and measured: hold invoices on
Fiber, a CKB lock bound to the same hash and the buyer's address [M5], and operating limits nobody has
published (64 entries per channel, holds from 2 h 40 min to 328 h). The relationships with promoters are
the other moat, and those we still have to build.

## 5. Signs of product–market fit (measured once live, no incentives)

- A promoter's second and third drops run on Stubb without us asking.
- Buyers who come back for a different promoter's drop.
- Drops that sell out, with zero refund disputes.
- Organizers paying the fee with no rebates or token rewards.

## 6. Revenue and costs

The full model (pricing, cost per ticket, break-even, three-year scenario, what has to be true) is in
[BUSINESS.md](BUSINESS.md). The notes below are the earlier summary.

| Line | Rate | Note |
|---|---|---|
| Ticket fee | 2% of settled tickets; losing entries pay nothing | **Assumption**, chosen to undercut 8% + ₦100 [R11] |
| Auction mode (later) | share of revenue above face value | **Assumption**; only after the core |
| USDT conversion (later) | 0.5% hub spread | **Assumption**; PLAN.md §4a |
| Promoter commission | set by the organizer per link (0–30%), paid out of the organizer's share | Not Stubb revenue: it is how organizers reach buyers, and how we reach organizers (§7). Built: `DropEngine.report` |
| Waitlist refill | no extra fee | A no-show's seat goes to the next person in the draw, so more seats are paid and the 2% applies to more tickets. Built |

Costs: one server running our Fiber node and a CKB node; channel liquidity (capital that comes back, not
spend); and the CKB each ticket holds on chain. Measured on testnet:
- **At mint:** the organizer locks 368 CKB in each ticket, the small ticket record.
- **At the gate:** check-in destroys the ticket and returns those 368 CKB. An attended ticket costs the
  organizer **0.001 CKB** in fees, a tiny fraction of a cent ([proof 12](PROOFS.md#proof-12-check-in-gives-the-tickets-ckb-back-to-the-organizer)).
- **No-shows:** the ticket stays with the buyer, so the organizer loses its 368 CKB (about $0.53 at
  $0.00145 per CKB). At a 15% no-show rate, that averages about 8 cents per ticket sold.

We do not rely on token incentives.

## 7. Reaching users

1. **Promoter-led.** Start with promoters we can reach directly (the co-founder slot is meant for one).
   Each drop page and flyer says "Fair drop by Stubb", so every buyer sees it.
2. **Onboarding, organizer:** create drop (name, date, price, tickets, artwork) → share the link. One screen.
3. **Onboarding, buyer:** open the link → enter (pay) → see "won" or "refunded" → ticket in "My tickets"
   → show the QR at the gate.
4. **Cost to acquire:** founder time per promoter at first; no paid ads until repeat drops show up (§5).
