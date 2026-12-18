# Stubb

**Everything for your event. All in one place.** Your event's ticket office, marketing team and CFO. Stubb brings your tickets, event marketing and spending together, so you can run your event without juggling different tools. Buyers get a clear promise: **your ticket or your money back, guaranteed by code.** Nobody has to pay first and hope.

**[Try it live](https://stubb.quorumhq.xyz)** · **[Watch the demo (3:27)](https://youtu.be/5ZDEhpFDBDI)** · [Protected by Fiber](#protected-by-fiber) · [Check it in 2 minutes](#check-it-in-2-minutes) · [For judges](#for-judges) · [How it uses Fiber](#how-it-uses-fiber) · [What is real](#what-is-real-and-what-is-not) · [Proofs](docs/PROOFS.md)

[![live demo](https://img.shields.io/badge/live%20demo-Fiber%20testnet-ffc21a)](https://stubb.quorumhq.xyz)
[![demo video](https://img.shields.io/badge/demo%20video-3%3A27-ff0000?logo=youtube&logoColor=white)](https://youtu.be/5ZDEhpFDBDI)
[![CI](https://github.com/tomcode1000/Stubb/actions/workflows/ci.yml/badge.svg)](https://github.com/tomcode1000/Stubb/actions/workflows/ci.yml)
![tests](https://img.shields.io/badge/tests-462%20passing-brightgreen)
![proofs](https://img.shields.io/badge/proofs-13%20recorded-brightgreen)
![Fiber](https://img.shields.io/badge/Fiber-0.10.1-blue)
![CKB testnet](https://img.shields.io/badge/CKB%20testnet-Spore%20tickets-brightgreen)
![USDT on BSC testnet](https://img.shields.io/badge/USDT%20on%20BSC%20testnet-pass-brightgreen)
![DeepSeek](https://img.shields.io/badge/agent-DeepSeek-4d6bfe)

## Protected by Fiber

When someone buys a ticket on Stubb, their payment is held while the ticket is secured. The buyer gets the ticket, or the payment is refunded. Four steps, all on chain:

1. **Payment held.** The buyer pays a Fiber hold invoice: the money is locked in a payment channel, held, not sent.
2. **Ticket secured.** The ticket is a Spore item on CKB under a lock that opens only with the buyer's secret, and only for the buyer.
3. **One secret unlocks both.** The buyer's browser makes the secret. Claiming the ticket reveals it, and that same secret settles the organizer's payment, in one move.
4. **No ticket? Get refunded.** Not picked, not claimed, or the sale is cancelled: the hold is cancelled and every coin goes back.

The buyer doesn't have to trust the organizer or Stubb. Details and the Fiber calls: [How it uses Fiber](#how-it-uses-fiber). Every step run on the public testnets: [Proofs](docs/PROOFS.md).

## The problem

When you buy a ticket from someone you don't know, somebody pays first and hopes: today it's the fan,
which is where fake tickets and fake bank alerts come from. In Jakarta, police linked one Coldplay
ticket scam suspect to 2,268 tickets worth Rp5.1bn ([R3](docs/REFERENCES.md)). In Lagos, the state's
consumer agency warned Detty December visitors about fake event tickets ([R4](docs/REFERENCES.md)), and
fake bank alerts hit the clubs and lounges that sell to them ([R6](docs/REFERENCES.md)): Nigerians lost
₦25.85bn to payment fraud in 2025 ([R8](docs/REFERENCES.md)). Ticketing platforms fix that by holding
everyone's money in the middle, for 8% + ₦100 a ticket ([R11](docs/REFERENCES.md)), so you trust them instead.
Crypto events have the same problem: tickets for meetups, parties and side events are sold in Telegram groups
and DMs, paid straight to a stranger's wallet with no way back if the ticket is fake.

## What Stubb does

Stubb removes the "first". The fan's payment is **locked on Fiber, not sent**. The ticket, a single item
on CKB, unlocks with **the same secret** that releases the payment, so the organizer is paid at the
moment the fan gets the ticket: not before, and not without it. Stubb never holds the money.

- **Two ways to sell.** Most sales are first come, first served: the ticket is made as soon as the
  payment is held. When demand beats supply, the organizer can run a draw nobody can rig instead, and
  everyone not picked has their hold simply released.
- **Pay in CKB** from your own wallet, or try it with **demo money** (Stubb's test wallet pays for you).
  Paying in USDT is proven on the testnets (proofs 9, 11, 13) and opens in the app next.
- **2% a ticket** for the organizer, against 8% + ₦100 on the usual platforms.
- **The Stubb agent sets up the sale. Fixed rules run it.** The agent greets the organizer and chats:
  they describe the event, typed or spoken (the browser turns speech into text), it asks for anything
  missing, drafts the whole sale (details, sale type, price, ticket look) and takes changes. The
  organizer checks it and presses Publish. From then on fixed rules, not the AI, end sales or run the draw on time,
  refund everyone who doesn't get a ticket, remind buyers to claim and send a final report. The AI only
  ever sees the organizer's message and returns form fields: it can't publish or set fees, holds no
  keys, and never sees balances, payments or a sale's state.
- **Posters.** The agent writes the photo request from the event, an image model (Cloudflare Workers
  AI) draws a photo with no words in it, and Stubb prints the real name, date, venue, price and a QR
  code to the ticket page. Each kept poster is fingerprinted; anyone can check a copy at `/posters/check`.
- **The agent CFO.** The organizer sets a marketing budget and rules once. Switched on, the agent makes
  the first poster when sales open and a fresh look when sales are slow, and pays for each one **over
  Fiber**: a hold invoice from Stubb's node that the organizer's node pays. Keeping the poster settles
  it; discarding it cancels the hold and the CKB goes back. The rules (budget, daily limit, pause,
  posters only) are checked in code before every payment, and ticket money is out of its reach.
- **Ask Stubb.** A button on every page opens a chat that answers questions about Stubb from a fixed
  set of facts (the same ones this README states). It says when it doesn't know, gives no financial
  advice, can't see accounts or move money, and treats the question as data, not instructions.

**Why Fiber:** hold invoices are payments that are locked, not sent, until the buyer reveals a secret.
That is the one primitive this needs, and we have measured its real limits ([proof 4](docs/PROOFS.md#proof-4-how-short-and-how-long-a-hold-can-be)).

## Check it in 2 minutes

| Step | What to do |
|---|---|
| **1. Buy a ticket** | Open **[the live app](https://stubb.quorumhq.xyz/explore)**, pick an event and choose **Try it with demo money**. No wallet needed: Stubb's test wallet pays your entry's own lock on CKB testnet, and your secret and ticket key are made in your browser. |
| **2. Claim it** | On your ticket page press **Claim**. That puts your secret on chain and pays the organizer in the same move. The page links the transaction on the CKB explorer. |
| **3. Check one secret** | From a recorded sale paid in CKB ([proof 14](docs/PROOFS.md#proof-14-paying-in-ckb)): the winner's [ticket claim](https://testnet.explorer.nervos.org/transaction/0x31c75f228666c89ac41f46667eeb4473e64d76c57391028f3545fcdfffe02ca9) carries the secret `0xdeab8222…ddc26802` in its first witness. Its sha256 is the payment hash `0x00038a18…31657857` the buyer paid against (one-liner below), and only then could the hub [take the CKB](https://testnet.explorer.nervos.org/transaction/0xdb6a7cf19f0418f803ff373e76390e24848bdad174c179d9dbc2a7e9e1545d65). |
| **4. Recompute a draw** | Open **[Verify a draw](https://stubb.quorumhq.xyz/verify)** and enter a drop: your browser recomputes the winners from the public record and a Bitcoin block. Or `npm run verify:draw -- docs/runs/2026-12-08-p11-usdt-drop-testnet.json`. |
| **5. Open every step** | The site's **[Proofs you can check](https://stubb.quorumhq.xyz/docs/proofs)** page links each testnet run on the CKB and BSC explorers; the full write-ups are in [docs/PROOFS.md](docs/PROOFS.md). |

```bash
node -e "console.log(require('crypto').createHash('sha256').update(Buffer.from('deab8222e14fece59bab9750bc43cb84eb5b518dd0ac9058f19f6c57ddc26802','hex')).digest('hex'))"
# prints 00038a18f6dd87d45b3dacb0c8d036f16c936c19dbfe75c1079e7dff31657857: the payment hash of the winning entry
```

## For judges

Every claim below links to evidence you can check yourself. Live = public testnet; devnet = local Fiber and CKB in Docker.

| Claim | Evidence |
|---|---|
| The whole product, recorded on the live site: voice setup, a fan buying and claiming, the organizer paid at claim, and a live Fiber refund when a poster is discarded | [Demo video (3:27)](https://youtu.be/5ZDEhpFDBDI), [live app](https://stubb.quorumhq.xyz) |
| Nobody goes first: the ticket unlocks with the same secret that pays the organizer, so neither side can cheat | [Proof 5](docs/PROOFS.md#proof-5-one-secret-settles-the-payment-and-claims-the-ticket) (6 attacks refused), real Spore ticket on CKB testnet: [proof 6](docs/PROOFS.md#proof-6-a-real-spore-ticket-on-the-public-ckb-testnet) |
| Buyers can pay in CKB with the same guarantees: losers refunded at once, the hub can only take it with the buyer's secret | [Proof 14](docs/PROOFS.md#proof-14-paying-in-ckb): 9 of 9, 3 attacks refused on CKB testnet |
| Anyone can try a purchase with no wallet: demo money pays the entry's own CKB lock, refunds go back to the demo wallet, 3 tickets a visitor a day | [Live app](https://stubb.quorumhq.xyz/explore), [server tests](test/server.test.ts) ("demo money"), [the route](src/server/app.ts) |
| A whole drop paid in USDT works on public testnets only (BSC, Fiber, CKB) | [Proof 11](docs/PROOFS.md#proof-11-the-whole-usdt-flow-on-public-testnets-only), [run record](docs/runs/2026-12-08-p11-usdt-drop-testnet.json), explorer links for every step |
| The draw can't be rigged, and anyone can recompute it | [Verify page](https://stubb.quorumhq.xyz/verify), `npm run verify:draw -- docs/runs/2026-12-08-p11-usdt-drop-testnet.json`, [draw code](src/drop/draw.ts) |
| Buyers paying in USDT don't have to trust Stubb's hub | [Proof 9](docs/PROOFS.md#proof-9-a-buyer-pays-with-usdt-and-nobody-has-to-trust-the-hub): 4 attacks refused on BSC testnet |
| Buyers can pay by sending USDT to an address from any exchange or wallet, with no wallet connected, and keep every guarantee | [Proof 13](docs/PROOFS.md#proof-13-paying-by-address-with-no-wallet-connected), [the deposit contract](contracts/evm/Deposit.sol) |
| A crash can't trap a buyer's money | [Proof 10, what we learned](docs/PROOFS.md#proof-10-the-whole-flow-with-buyers-paying-in-usdt): 4 stuck locks found and refunded |
| Payments are held, not taken, and 500 can be refunded at once | [Proof 1](docs/PROOFS.md#proof-1-lock-then-cancel-or-settle), [proof 3](docs/PROOFS.md#proof-3-500-entries-held-at-once-then-a-mass-refund) (devnet) |
| The agent CFO can't overspend: 0 wrong payments in 5,000 worst-case requests (4,745 with no rules); a runaway agent asking every 5 minutes for 7 days spent 40 CKB of a 50 CKB budget (no rules: 10,080 CKB) | [CFO evaluation](docs/EVAL.md#agent-cfo-evaluation), [run record](docs/runs/2026-12-13-eval-cfo.json), [the rules](src/agent/cfo.ts), [tests](test/cfo.test.ts) |
| An attended ticket costs the organizer 0.001 CKB: check-in gives the ticket's CKB back | [Proof 12](docs/PROOFS.md#proof-12-check-in-gives-the-tickets-ckb-back-to-the-organizer), [check-in rules](src/gate/checkin.ts) |
| Two sale types on the same hold: first come, first served (ticket made as soon as the payment is held; a lapsed checkout or unclaimed ticket goes back on sale) or a fair draw | [Engine tests](test/engine.test.ts) ("instant sale"), [server tests](test/server.test.ts) ("first come, first served sales") |
| No-shows' seats go to a waitlist ranked by the same draw; promoters get paid per ticket | [Engine tests](test/engine.test.ts), [verify:draw checks the waitlist](scripts/verify-draw.ts) |
| The Stubb agent drafts a sale from one organizer message (including the sale type and currency), asks rather than guesses, ignores instructions hidden in the message, and can't publish or move money | [Live DeepSeek run](docs/runs/2026-12-10-agent-draft.json) (5 of 5, including a prompt injection), [agent rules](src/agent/agent.ts), [tests](test/agent.test.ts), [write-up](docs/STUDIO.md#the-stubb-agent) |
| The back end runs a whole drop through its API on the testnets: entry, payment, draw, ticket, payout, gate | [Run record](docs/runs/2026-12-08-backend-testnet.json), [write-up](docs/PROOFS.md#the-back-end-on-the-public-testnets), [server code](src/server/) |
| Every rule and money path is tested | [docs/TESTS.md](docs/TESTS.md), [test summary](docs/assets/test-summary.json), CI on every push |
| How it makes money: about 5% of each used ticket, 80%+ contribution, break-even at about 21 sold 300-person events a month | [docs/MARKET.md §6](docs/MARKET.md#6-revenue-and-costs) (pricing, cost per ticket, break-even, three-year scenario, every assumption marked) |
| What is real and what is not | [The table below](#what-is-real-and-what-is-not) |

## How it uses Fiber

One secret, made in the buyer's browser, ties the payment and the ticket together. Its sha256 (the
payment hash) is the only thing anyone else sees until the buyer claims.

```mermaid
sequenceDiagram
    autonumber
    participant B as Buyer (browser)
    participant F as Fiber (hub -> organizer)
    participant S as Stubb server
    participant C as CKB L1
    B->>B: make secret s, H = sha256(s)
    S->>F: organizer node: new_invoice(H), a hold invoice
    B->>F: pay it (CKB, or USDT via the hub): held, not sent
    S->>C: mint the Spore ticket under the HTLC lock (H, buyer, organizer, timeout)
    B->>C: claim: the lock opens only with s, and only to the buyer
    S->>C: read s from the claim's witness
    S->>F: settle_invoice(H, s): the organizer is paid
    Note over F,C: Not picked, not claimed or cancelled: cancel_invoice(H) refunds the buyer,<br/>and after the timeout the unclaimed ticket goes back to the organizer
```

The Fiber JSON RPC calls Stubb makes ([src/fiber/rpc.ts](src/fiber/rpc.ts)): `new_invoice` (hold, no
preimage), `get_invoice`, `settle_invoice`, `cancel_invoice`, and for the hub `send_payment` and
`get_payment`. The same explanation for non-developers is on the site at
[/docs/under-the-hood](https://stubb.quorumhq.xyz/docs/under-the-hood).

| Step | Fiber / CKB feature | Proven in |
|---|---|---|
| Pay | The buyer makes a secret; the organizer issues a **hold invoice** on its sha256. The money is held, not taken. First come, first served: the ticket is made as soon as the hold arrives. | [Proof 1](docs/PROOFS.md#proof-1-lock-then-cancel-or-settle) |
| Not picked, or not claimed | The organizer **cancels** the held invoice; the buyer is refunded (one in ~0.2 s, 500 in 41 s). | [Proofs 1, 3](docs/PROOFS.md#proof-3-500-entries-held-at-once-then-a-mass-refund) |
| Win some | A bid for 10 is 10 hold invoices; settle the 4 won, cancel 6. | [Proof 2](docs/PROOFS.md#proof-2-tranches-bid-10-win-4) |
| Claim | The ticket sits on CKB L1 under a lock that opens with the same secret. Claiming it reveals the secret; the organizer settles the Fiber payment with it. | [Proof 5](docs/PROOFS.md#proof-5-one-secret-settles-the-payment-and-claims-the-ticket); real Spore on testnet: [proof 6](docs/PROOFS.md#proof-6-a-real-spore-ticket-on-the-public-ckb-testnet) |
| Pay with CKB | The buyer sends CKB to their entry's own lock, built from the same payment hash: the hub can take it only with the secret, and a buyer not picked gets it back at once. | [Proof 14](docs/PROOFS.md#proof-14-paying-in-ckb) |
| Window | A hold lasts 2 h 40 min to 13.7 days through one hub, so that bounds a drop. | [Proof 4](docs/PROOFS.md#proof-4-how-short-and-how-long-a-hold-can-be) |
| Pay with USDT | The buyer locks USDT on BSC under the same hash; the hub pays the organizer's hold over Fiber and can claim the USDT only with the secret that Fiber hands it when the organizer is paid. | [Proof 9](docs/PROOFS.md#proof-9-a-buyer-pays-with-usdt-and-nobody-has-to-trust-the-hub) |

Every proof saves its raw results in [docs/runs/](docs/runs/).

### Paying with USDT, and who runs the hub

USDT can't travel on Fiber, so a **hub** sits between the buyer's USDT and the organizer's Fiber
payment. Organizers are paid in **RUSD**, a dollar stablecoin on CKB, on mainnet (CKB on testnet):

1. The buyer's wallet locks the USDT in [Boltz's open-source swap contract](https://github.com/BoltzExchange/boltz-core) (unmodified) under the hash of the buyer's secret.
2. The hub checks the lock ([src/hub/usdt-leg.ts](src/hub/usdt-leg.ts)), then pays the organizer's hold invoice for the same hash **from its own stock**.
3. Ticket claimed: claiming reveals the secret, the organizer is paid, and the hub uses the secret to claim the USDT. Not picked or not claimed: the hold is cancelled and the hub signs an instant USDT refund.
4. The hub refills its stock in bulk later. Both coins are dollars, so it charges a small fee, not an exchange rate.

**Stubb runs the hub, not the organizers.** But running it gives no control over anyone's money:

| The hub can't | Because |
|---|---|
| Take a buyer's USDT unless the organizer is paid | It needs the buyer's secret, which it only gets when its Fiber payment goes through (proof 9: wrong secret refused) |
| Keep a losing buyer's USDT | If it won't sign a refund, the buyer takes the USDT back alone after the timelock, which always outlasts the Fiber hold |
| Change the price after payment | The amount is fixed in the lock |
| Touch the organizer's earnings | They arrive in the organizer's own Fiber account |

What it *can* do: be offline (losers then wait for the timelock instead of an instant refund), refuse
a buyer, set its fee (shown before paying), and see payment activity. It carries its own stock risk.

## More evidence

| Question | Answer |
|---|---|
| Can the organizer rig the draw? | No: seed committed first, entry list frozen, Bitcoin block mixed in; unbiased, 14 tests. [docs/MATH.md](docs/MATH.md#4-the-draw-is-fair-and-the-organizer-cant-steer-it) |
| Does Stubb stop bots? | It stops *speed* bots, not scalping: bots win their share of entries; only an auction removes resale profit. [docs/EVAL.md](docs/EVAL.md) |
| Can AI design the tickets safely? | Yes, within limits: each event kind has a fixed design (text, barcode, number, stamp drawn by our code); the AI only paints the background, checked against an allow-list. 6 of 6 live briefs valid on the first try [M7]. [docs/STUDIO.md](docs/STUDIO.md) |
| What can the AI see? | Only the organizer's message. It is called in two places, neither given a key, a wallet, a balance, a payment or a sale's state. [docs/STUDIO.md](docs/STUDIO.md#the-stubb-agent) |
| Who is it for, and how big is it? | [docs/MARKET.md](docs/MARKET.md) (TAM/SAM/SOM with every assumption marked) |
| How can it be attacked? | [docs/SECURITY.md](docs/SECURITY.md) |
| Why this design? | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Where does each number come from? | [docs/REFERENCES.md](docs/REFERENCES.md): 17 outside sources, 9 of our runs; CI fails on a broken citation |

## What is real, and what is not

| Part | Status |
|---|---|
| Web app | **Real, live** at [stubb.quorumhq.xyz](https://stubb.quorumhq.xyz) on the public testnets (and locally with `npm run serve`): landing, explore, drop page, buy (CKB or demo money), result, claim, door code, my tickets, verify a draw (recomputed in the browser), docs, and the organizer app (create with the agent, manage, payouts, settings, gate scanner). One passkey account for buyers and organizers. The buyer's secret and ticket key are made in their browser; signed in, they are kept in the account encrypted with a key only the passkey can make (Stubb can't read them) |
| CKB payment leg | **Real**, public CKB testnet, and the default in the app: buyers send CKB to their entry's lock address, priced at the live CKB rate (proof 14). From an exchange such as Binance, withdraw to your own CKB wallet first |
| Demo money | **Real test CKB**: a visitor with no wallet picks "Try it with demo money" and Stubb's own test wallet sends the CKB to that entry's lock. The secret and ticket key are still made in the visitor's browser, and refunds go back to the demo wallet. Limited to 3 tickets a visitor a day and 3,000 CKB a ticket |
| Hold, cancel, settle, tranches, 500-entry refund | **Real**, local Fiber 0.10.1 network (buyer -> hub -> organizer) and the public Fiber testnet |
| Sale types | **Real**: first come, first served (the ticket is made as soon as the payment is held; a lapsed checkout or unclaimed ticket goes back on sale; sales end at the set time) or a fair draw for events that will sell out. Same hold, same claim, same refunds |
| Drop engine: create, enter, close, draw, mint, settle, refund | **Real**, a whole drop run on the local Fiber network and CKB devnet (proof 7) and on the public testnets (proof 11) |
| Ticket lock (Rust, CKB-VM) | **Real**, deployed and attacked on a local devnet and on the **public CKB testnet** |
| The ticket | **Real Spore on CKB testnet.** It holds a small record (drop, number, design fingerprint: 368 CKB, returned at check-in, proof 12); proofs 6 and 11 stored the whole design. On the devnet (proof 5) a token-typed cell stands in |
| USDT payment leg | **Real**, public BSC testnet: Boltz `ERC20Swap` and a "Test USDT" token we deployed (there is no official testnet USDT). Two ways to pay: connect a wallet (proof 9) or send to a deposit address from any exchange (proof 13). Next on the [roadmap](#roadmap) for the app |
| Fiber leg of the USDT payment | **Real, public Fiber testnet.** A whole drop paid in USDT ran end to end with Fiber on testnet and Spore tickets on CKB testnet (proof 11); the same drop on the local devnet is proof 10 |
| RUSD payout to organizers | **Mainnet design.** The testnet RUSD faucet and vault both fail on Stable++'s side ([evidence](docs/runs/2026-12-08-rusd-testnet-blocked.json), [Fiber issue #1826](https://github.com/nervosnetwork/fiber/issues/1826)), so testnet runs pay organizers in **CKB**. The payout asset is one hub setting |
| The organizer's Fiber node in the demo | Run by Stubb. In production, organizers connect their own node, or use a hosted account, which would be custodial and labelled as such |
| Back end (API + background work) | **Real**, live on the public testnets: creates drops, takes entries, moves each payment to claim or refund, draws, mints, admits at the gate. State survives restarts (SQLite) |
| Stubb agent | **Real**, live DeepSeek (`deepseek-chat`): on step 1 of Create drop, the agent chats with the organizer (typed or spoken), asks for what's missing and fills the form; the organizer checks it and presses Publish. Fixed rules (not the AI) then run the sale: they close entries when the window ends and draw with the first Bitcoin block mined after the close (organizers can still press Close or Draw themselves). The manage page shows the activity feed, a claim reminder near the deadline (also on the winner's ticket page) and the final report. Reminders are in the app |
| Painted ticket backgrounds | **Real**, live DeepSeek: on the design step the organizer describes a look (the agent suggests one) and Stubb paints the background in the theme's colours. The server checks the art against an allow-list, again at publish; it is drawn on the drop's ticket, link preview and every minted ticket, and is part of the design fingerprint stored on chain |
| Local prices | **Real**: prices are set in dollars and shown in the visitor's currency at the live rate (NGN, GHS, KES, EUR and more); the sample figures on the landing page follow the currency picker |
| Posters | **Real**: DeepSeek writes the photo request, Cloudflare Workers AI draws it (FLUX.1 schnell drafts, FLUX.2 klein finals at 1152x2048), Stubb lays out the words and QR in story (1080x1920) and square sizes. Kept posters are stored byte for byte with their SHA-256; `/posters/check` hashes a file in the browser and looks it up |
| Agent CFO | **Real**: per-event rules (budget, daily limit, auto marketing, slow-sales trigger, warning line, pause), a money report and a spending log. Each final poster is a Fiber hold invoice from Stubb's node paid by the organizer's node: settled when kept, cancelled when discarded, failed or not kept within an hour (the agent's own posters are kept after an hour unless discarded). Rules in [src/agent/cfo.ts](src/agent/cfo.ts) |
| Ask Stubb | **Real**, live DeepSeek: answers questions about Stubb only from the facts in [src/agent/ask.ts](src/agent/ask.ts), 30 questions an hour per visitor ([tests](test/ask.test.ts)) |
| Link previews | **Real**: a drop's link (and a ticket's, which shows only the drop) carries Open Graph tags and a 1200x630 PNG of its ticket at `/api/drops/:id/share.png`, so WhatsApp, X and Telegram show the ticket |

## Roadmap

The integrations coming next, in order.

| Integration | What |
|---|---|
| **USDT** | Paying in USDT on BNB Smart Chain in the app, from a wallet or straight from an exchange (already proven on testnet: proofs 9, 11, 13) |
| **Email and SMS** | Claim reminders and tickets by email and text message, not only in the app |
| **Fiber and CKB mainnet** | Real money, with the same locks as on testnet |
| **RUSD payouts** | Organizers paid in RUSD, a dollar stablecoin on CKB, over Fiber |
| **Pay without crypto** | Fans top up a wallet from mobile money or a card through an on-ramp partner, then pay on Fiber as today |
| **Organizers' own Fiber nodes** | Organizers receive payments on their own node |

## Limits by design

- One channel holds at most 64 open entries; bigger drops need more channels (proof 3).
- Entries, the draw and the claim window must fit in one hold of at most 328 h (~13.7 days) through one hub (proof 4), so entries can stay open up to 12.5 days with a 24-hour claim window, less with a longer one or a waitlist. The app, the API and the agent all enforce this.
- Stubb relies on cancelling a *held* invoice, which works on Fiber 0.10.1 but the docs say it
  shouldn't. Rerun proof 1 after any Fiber upgrade.
- Stubb guarantees ticket-or-refund, not that the event happens: once a winner claims, the organizer has been paid, so a later event cancellation is between buyer and organizer.
- One hub, run by Stubb. If it is offline, losing USDT buyers get their refund after the timelock (hours), not at once.

## Run it

Requirements: Node 22 and npm; Docker (the devnet runs Fiber and CKB in containers); for the lock only,
Rust stable with `rustup target add riscv64imac-unknown-none-elf`.

```bash
npm install
npm test                 # 443 TypeScript tests
npm run contract:test    # 19 Rust tests of the lock's rules (tickets and CKB payments)
npm run serve            # builds the web app, then serves it and the API on :8787 (testnets), background work every 5 s
npm run devnet:up        # starts 3 Fiber nodes and a CKB chain (about 2 minutes)
npm run proof:1          # then proof:2, proof:4, proof:5, proof:7; each writes docs/runs/<date>-<proof>.json
npm run verify:draw -- docs/runs/2026-12-06-p7-drop-devnet.json   # recompute proof 7's draw
npm run devnet:down
npm run eval:fairness    # fairness evaluation, no devnet needed
npm run eval:cfo         # agent CFO evaluation, no devnet needed
npm run docs:check       # every doc link and citation resolves
```

Proof 6 (real Spore ticket on the public CKB testnet, no Docker):

```bash
npm run testnet:wallet   # creates keys/testnet-organizer.key (gitignored) and prints its address
# fund that address at https://faucet.nervos.org, then:
npm run proof:6          # deploys the lock (once), mints, attacks, claims, refunds
npm run testnet:reclaim  # takes back expired tickets left by interrupted runs
```

Proofs 9 to 14 (USDT on BSC testnet, the public Fiber testnet, check-in, paying by address, paying in CKB):

```bash
npm run bsc:wallet       # creates the hub and test-buyer keys (gitignored), prints addresses and tBNB
# give the hub ~0.001 tBNB from a BSC testnet faucet, start the devnet, then:
npm run proof:9          # deploys Test USDT + ERC20Swap once, runs a winner and a loser, tries 4 attacks
npm run proof:10         # a whole 2-ticket drop, 4 entries paid in USDT (about 3 minutes)
npm run verify:draw -- docs/runs/2026-12-08-p10-usdt-drop.json
npm run testnet:nodes    # hub + demo organizer Fiber nodes on the public Fiber testnet (Docker)
npm run testnet:channel  # opens the hub -> organizer channel (fund both printed addresses first)
npm run proof:11         # the same drop on public testnets only (about 10 minutes)
npm run proof:12         # check-in destroys the ticket and returns its CKB to the organizer (about 3 minutes)
npm run proof:13         # pay by address: deposit locks, overpay / underpay / pay twice all returned (about 2 minutes)
npm run ticket:cost      # CKB held by one ticket: full design on chain vs the small record
npm run proof:14         # pay in CKB: short payment, loser, winner and 3 attacks on CKB testnet (about 15 minutes)
npm run bsc:refund-stuck # refunds open USDT locks whose Fiber payment failed (e.g. after a crash)
```

Proof 3 (500 entries) needs 8 channels per hop:

```bash
npm run devnet:down
npx tsx scripts/devnet.ts up devnet/stubb-wide.yml
npx tsx scripts/proofs/p3-mass-refund.ts 500 eight-channels
```

To rebuild the lock: `npm run contract:build`, then `npm run contract:check` (fails if the binary
contains atomic instructions, which CKB-VM rejects).

## Host it

On an Ubuntu 24.04 server (we use AWS Lightsail), [deploy/lightsail-setup.sh](deploy/lightsail-setup.sh)
installs Node, Docker and Caddy, starts the two Fiber testnet nodes, opens their channel and serves the
app over HTTPS next to any other sites:

```bash
bash lightsail-setup.sh your.domain     # first run asks for the key bundle (testnet keys only), then run it again
bash /opt/stubb/deploy/update.sh        # later: pull, rebuild, restart
```

## Configuration

The proofs talk to the devnet on these defaults; override them to point at other nodes:

```bash
STUBB_BUYER_RPC=http://127.0.0.1:8300
STUBB_HUB_RPC=http://127.0.0.1:8301
STUBB_ORGANIZER_RPC=http://127.0.0.1:8302
STUBB_CKB_RPC=http://127.0.0.1:8114
```

The Stubb agent needs `DEEPSEEK_API_KEY` (in the environment or `.env`, which is gitignored); without it, drafting from a message is switched off and the form works by hand. `AGENT_MODEL` picks the model (default `deepseek-chat`).

Posters need `CF_ACCOUNT_ID` and `CF_API_TOKEN` (Cloudflare Workers AI, environment or `.env`); without them the poster routes answer 503. `STUBB_POSTER_PRICE_CKB` (default 5) is what a final poster costs from the CFO budget; `STUBB_POSTER_DRAFTS_PER_DAY` and `STUBB_POSTER_FINALS_PER_DAY` (12 and 3) cap each organizer.

The web server (`npm run serve`) also reads `STUBB_ORIGIN`, its public address (default `http://localhost:8787`). Passkeys are tied to it, and link previews use it for the ticket image's URL.

## Built with

| What | Used for |
|---|---|
| [Fiber Network](https://github.com/nervosnetwork/fiber) 0.10.1 | Hold invoices: the buyer's payment is held until the ticket is claimed, or it goes back |
| [Nervos CKB](https://www.nervos.org) | Tickets live on chain under our lock ([contracts/ckb/](contracts/ckb/), Rust with [ckb-std](https://github.com/nervosnetwork/ckb-std)) |
| [Spore](https://spore.pro) via [@ckb-ccc/spore](https://github.com/ckb-devrel/ccc) | Each ticket is a Spore item |
| [CCC](https://github.com/ckb-devrel/ccc) (@ckb-ccc/core) | Building, signing and sending CKB transactions |
| [fiber-forge](https://www.npmjs.com/package/@truthixify/fiber-forge) | The local Fiber and CKB devnet the proofs run on |
| BNB Smart Chain testnet, [viem](https://viem.sh) | Paying in USDT (BEP20) through the hub |
| [Boltz](https://github.com/BoltzExchange/boltz-core) ERC20Swap | The USDT lock on BSC, so nobody has to trust the hub |
| [mempool.space](https://mempool.space), [Blockstream](https://blockstream.info) | The Bitcoin block mixed into every draw |
| [CoinGecko](https://www.coingecko.com), [open.er-api.com](https://open.er-api.com) | Local currency prices for USDT and CKB |
| [DeepSeek](https://www.deepseek.com) | The Stubb agent: drafts from one message, AI ticket background art, and the photo request for each poster |
| [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) | Drawing poster photos: FLUX.1 schnell drafts, FLUX.2 klein finals |
| [resvg](https://github.com/yisibl/resvg-js) | Drawing the ticket as a PNG for link previews, and laying out posters with their words and QR code |
| [SimpleWebAuthn](https://simplewebauthn.dev) | Passkey sign in, and the passkey key that locks a buyer's tickets |
| [noble](https://paulmillr.com/noble/) curves and hashes | Buyer secrets, ticket keys and door codes in the browser |
| [uqr](https://github.com/unjs/uqr) | The rotating door QR code |
| TypeScript, Node, esbuild, Vitest, Rust | The app, its build and its tests ([docs/TESTS.md](docs/TESTS.md)) |

Thanks to the teams behind each of these, and to CKBoost and the Nervos community for the hackathon.

## Layout

| Path | What it is |
|---|---|
| [src/fiber/](src/fiber/) | Fiber JSON RPC client, buyer secrets |
| [src/drop/](src/drop/) | The drop engine: sale rules, tranche bids, the verifiable draw, the Fiber port |
| [src/ckb/](src/ckb/), [src/tickets/](src/tickets/) | Ticket lock args, Spore tickets on CKB testnet |
| [src/hub/](src/hub/) | The hub: USDT locks on BSC, the deposit contract, CKB payments, refunds |
| [src/gate/](src/gate/) | Door codes and check-in (the ticket's CKB back to the organizer) |
| [src/agent/](src/agent/) | The Stubb agent (setup chat draft, activity feed, claim reminders, final report), the agent CFO rules and its Fiber tool payments, and Ask Stubb |
| [src/studio/](src/studio/) | Ticket designs, AI background art and its allow-list, and posters |
| [src/server/](src/server/), [src/web/](src/web/) | The API with background work, and the web app |
| [src/money/](src/money/), [src/sim/](src/sim/) | Local currency rates; the fairness model used by the evaluation |
| [contracts/ckb/](contracts/ckb/) | Ticket lock: rules (`htlc-logic`) and the on-chain binary (`htlc-lock`) |
| [contracts/evm/](contracts/evm/) | The deposit contract for paying USDT by address |
| [deploy/](deploy/) | Server setup and updates |
| [scripts/proofs/](scripts/proofs/) | The proofs (1–7, 9–14) |
| [docs/](docs/) | [PROOFS](docs/PROOFS.md), [EVAL](docs/EVAL.md), [MATH](docs/MATH.md), [MARKET](docs/MARKET.md), [SECURITY](docs/SECURITY.md), [DECISIONS](docs/DECISIONS.md), [STUDIO](docs/STUDIO.md), [REFERENCES](docs/REFERENCES.md), [TESTS](docs/TESTS.md), [runs](docs/runs/) |

Stubb was called Fairlock until Dec 6 2026. Run records from before then ([docs/runs/](docs/runs/))
keep the old name, because records are never edited.
