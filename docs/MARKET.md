# Market

Who Stubb is for, how big the opportunity is, and how we reach it. Every outside number has an
[R] source in [REFERENCES.md](REFERENCES.md); every number without one is marked **assumption**.
These are working notes: the CKBoost quest answers (quests 6–12) are written by the founder from them.

**In one line:** ticketing where nobody has to go first. The payment is locked on Fiber, not sent, and
the ticket unlocks with the same secret that releases it, so neither the fan nor the organizer has to
trust the other, or a platform holding the money. The draw only matters when an event is oversubscribed.

## 1. Who it is for

| User | Who exactly | What hurts today |
|---|---|---|
| **Organizer** (pays us) | Independent promoters, venues and event teams anywhere that sell paid tickets through social media and direct payments (bank transfer, mobile money, crypto) for 200–2,000-capacity events | Fake payment alerts hit clubs, lounges and restaurants hardest [R6]; fake tickets for their events damage their name [R3, R4]; overselling turns paying fans away at the gate [R5] |
| **Crypto event hosts** | Teams running crypto meetups, parties and side events, often sold through Telegram, X and Luma | Guests pay a stranger's wallet address with no refund if the ticket is fake. Their guests already hold crypto, so paying over Fiber needs no card or bank step |
| **Buyer** | Fans who pay strangers online for tickets and want a guaranteed ticket or their money back. Many already hold USDT, especially in emerging markets (Nigeria ranks 6th in crypto adoption [R12]) | Paying a stranger's account for a ticket that may be fake [R3, R4]; no way to get money back |
| **Later: token projects** | Teams running oversubscribed public sales | Everyone's money is locked to give most of it back (MegaETH: $1.39B bid for ~$50M [R2]) |

**Where the problem shows up:** fake tickets for Coldplay in Jakarta [R3]; fake event tickets and an
overcrowded concert in Lagos [R4, R5]; bots entering sneaker draws worldwide [R1]; oversubscribed token
sales [R2]. Stubb works in any city and currency: prices show in US dollars, with CKB and the buyer's local currency beside them.

**Why Lagos first:** every December brings fake tickets, fake bank alerts and diaspora visitors, many of them
already holding crypto [R4, R6, R9, R12], and we can reach its promoters directly. The same playbook then
repeats city by city (§3).

**Not for:** free events; promoters tied to an exclusive ticketing contract; buyers who hold no crypto at all, not even
on an exchange (no card on-ramp yet; buyers on an exchange withdraw CKB to their own wallet first); events that need ID checks at the door.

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
| **SOM, year 1** | $1.8M of tickets → **about $105k revenue** | 60 organizers in Lagos and Accra × 6 drops × 250 tickets × $20 (**assumptions**), at about 5% plus Pro and launch drops: §6.4 |

The year-1 number is what a two-person team can reach through promoters in two cities. The size comes
from repeating it city by city (Nairobi and the diaspora party circuit have the same December pattern;
**assumption**, not yet researched) and from launch drops, where one $5M sale at a 0.5% fee is $25k.

## 4. Competition and why now

| Option today | What it does | Where it fails |
|---|---|---|
| Bank transfer + WhatsApp | Free, instant | Fake alerts [R6], fake tickets [R4], no refunds |
| Tix Africa and similar | Card and bank checkout, 8% + ₦100 per ticket [R11] | First-come-first-served, manual refunds, tickets are QR images that can be copied (**our observation, not yet sourced**) |
| Crypto launchpads | Lock bids, allocate, refund later | Money locked for the whole sale; refunds are transactions someone must send |
| **Stubb** | Entries are held payments; losers refunded by cancelling (no transaction on Fiber; a USDT refund is an automatic BSC transaction); winners swap payment for an on-chain ticket with one secret | Needs a crypto wallet; drops are bounded by hold time and channel capacity [M3, M4] |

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

**The model in one line:** Stubb takes about 5% of each ticket that is actually used: 2% from the organizer and 3% from the
buyer for the ticket-or-refund guarantee. A second line, launch drops, sells the same checkout to token projects
and brand drops.

### 6.1 Revenue lines

| Line | Price | Who pays | Status |
|---|---|---|---|
| **Organizer fee** | 2% of each paid ticket | Organizer | Built (`STUBB_FEE_BPS`, `DropEngine.report`) |
| **Ticket guarantee** | 3% of each paid ticket, one line at checkout, rounded up to the cent | Buyer (the organizer may absorb it) | Built (`GUARANTEE_BPS`; the API shows it as its own checkout line and in the organizer's report) |
| **Posters (agent CFO)** | Per final poster, paid over Fiber from the organizer's marketing budget: settled only if kept (5 CKB on testnet) | Organizer | Built (`src/agent/cfo.ts`, `src/agent/tool-pay.ts`); the mainnet price is set above the image model's cost |
| **Stubb Pro** | $19 a month: more posters a day, automatic marketing across all events, promoter links and earnings reports. The setup agent stays free, because it is how organizers start | Organizers who run drops often | **Proposed** |
| **Launch drops** | 0.5% of the money raised, minimum $5,000 | Token projects, sneaker and merch drops | **Proposed**; same engine, larger sales |
| **Capped resale** | 5% of each resale, at no more than face value | Reseller | Later (2028) |

Losing entries, refunds and no-shows' refunds pay nothing: every fee is taken only when a ticket is paid.

**Why buyers would pay 3%:**
- Refund protection already sells at ticket checkouts for 7–10% of the price [R16, R17]. It covers
  cancellations only, not fake tickets.
- Stubb's guarantee covers fake tickets, and returns every entry in full if the sale is cancelled before
  tickets are claimed. It costs us nothing to honour: a refund is a cancelled hold, so no money moves [M1].
  It does not cover an event cancelled after tickets are claimed: by then the organizer has been paid
  (README, Known limitations).

**Against today's options:**
- Stubb's 5% in total compares with 8% + ₦100 at Tix Africa [R11].
- Card processing alone costs 1.5% + ₦100 through Paystack [R18].

### 6.2 What one ticket earns and costs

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
| CKB price risk, CKB payments only: the hub holds a winner's CKB until the claim | $0 on average; ±$0.60 on a bad day | A 3% move over the hold (**assumption**) on a $20 ticket, up or down. Losing entries carry none: they get back the same CKB. Can be hedged, or the quote widened |
| **Contribution** | **+$0.80 to +$0.87 (80–87%)** | |

Fixed costs: servers for our two Fiber nodes and a CKB node, about $150 a month (**assumption**), and the team.

### 6.3 Break-even

A two-person team in Lagos plus servers costs about **$5,000 a month** (**assumption**). At $0.80 per
ticket, that is **about 6,250 paid tickets a month, or 21 sold 300-person events.** Lagos alone sees
1.2M visitors in December [R9].

### 6.4 Three-year scenario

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

### 6.5 What has to be true, and how we will know

| Must be true | Test | If it fails |
|---|---|---|
| Buyers can pay: they hold USDT or CKB, or will get it | Share of people who open a drop link and finish paying, at the first drops | Add a naira on-ramp through a licensed partner (not built; roadmap) |
| Organizers come back | A second drop without being asked (§5) | Fix what the first drop got wrong before adding cities |
| Buyers accept the 3% guarantee | Run drops both ways: buyer pays, and organizer absorbs it | Fold it into a single organizer fee (still under 8% + ₦100 [R11]) |
| Liquidity keeps up | At 2028 volume, a December peak needs about **$1.4M** of hub working capital in flight (30% of the year's tickets in 4 weeks, 3-day holds, 2 entries per ticket: **assumption**) | Raise it as working capital, or bring in liquidity providers who earn the routing fee |
| The law allows it | Regulatory questions in [SECURITY.md](SECURITY.md) | Get advice per country before launch there |

We do not rely on token incentives.

## 7. Reaching users

1. **Promoter-led.** Start with promoters we can reach directly (the co-founder slot is meant for one).
   Each drop page says "by Stubb", so every buyer sees it.
2. **Crypto event hosts.** Their guests already use wallets, so they can pay over Fiber on day one. Start with
   Nervos community events, then the meetups and side events around big crypto weeks.
3. **Every poster is an ad that sells.** Posters carry the event's QR code to its ticket page, so each one an
   organizer shares on WhatsApp, Instagram or a wall brings buyers straight to a Stubb checkout.
4. **Every buyer is a lead.** A buyer who gets a ticket or a refund without chasing anyone has seen the guarantee
   work; the next time they run an event, the tool is already familiar.
5. **Onboarding, organizer:** sign up with a passkey → tell the Stubb agent about the event, typed or spoken →
   it asks for what's missing and fills the form → check and publish → share the link or a poster.
6. **Onboarding, buyer:** open the link → pay (CKB, or demo money to try it) → ticket or refund → ticket in
   "My tickets" → show the QR at the door.
7. **Cost to acquire:** founder time per promoter at first; no paid ads until repeat drops show up (§5).
