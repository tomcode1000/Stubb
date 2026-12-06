# Security, risks and regulation

## 1. Who could cheat, and what stops them

| Who | Attack | What stops it | Evidence |
|---|---|---|---|
| Organizer | Take the buyer's money without giving a ticket | Settling needs the buyer's secret, which the buyer only reveals by claiming the ticket | Proof 5 [M5] |
| Organizer | Settle a payment without handing over the ticket | The engine settles only with a secret read off the buyer's claim transaction, and checks it against the payment hash | Engine tests; proof 7 [M9] |
| Organizer | Never mint the ticket | The buyer never reveals the secret; the hold expires and the money returns | Proof 4 (hold limits) [M4] |
| Anyone who learns the secret (organizer, route nodes) | Use it to claim the ticket themselves | The lock only lets the ticket go to the buyer's address | Lock exit 9, refused on chain [M5] |
| Anyone | Claim with a wrong secret, change the ticket's type, refund early | Lock exits 7, 10, 11; consensus refuses an early refund | Proof 5 [M5] |
| Organizer | Sell more tickets than exist, or the same ticket twice | Each ticket is one CKB cell with one owner | Proof 5 [M5] |
| Organizer | Rig the draw | Seed committed before entries, entry list frozen at close, Bitcoin block added after; anyone can recompute with `npm run verify:draw` | [MATH.md](MATH.md) §4, 14 tests; proof 7 [M9] |
| Bots | Win tickets by speed | Draw: bots win only their share of entries | [EVAL.md](EVAL.md) [M6] |
| Bots / scalpers | Resell won tickets at a profit | **Not stopped by the draw.** Auction mode (after the core) removes most of the margin | [EVAL.md](EVAL.md), [R7] |
| Fake-alert fraudsters | Show a forged bank alert | Payment is confirmed by the organizer's own Fiber node, not by a message | Proof 1 [M1] |
| Our server goes down | Buyers' money stuck | Money sits in a Fiber hold or the CKB lock, never with us; holds expire back to the buyer | Proofs 1, 4 [M1, M4] |
| Ticket holder | Show a screenshot of someone else's ticket at the gate | Gate challenge signed by the ticket owner's key | **Planned** (core, not built) |

## 2. Known gaps (we say these out loud)

- **Fake events.** Stubb guarantees ticket-or-refund, not that the show happens. Mitigations on the
  roadmap: organizer history and a verified badge.
- **Undocumented behaviour.** Cancelling a *held* invoice works on Fiber 0.10.1, but the docs say it
  shouldn't [R17]. Proof 1 is rerun after any Fiber upgrade.
- **Capacity.** A channel holds 64 open entries [M3]; the drop designer must cap entries to the
  organizer's channels.
- **Devnet keys.** The proofs use fiber-forge's public devnet key for the CKB chain. It is a test key
  and never touches testnet or mainnet.
- **Node exposure.** The devnet maps each Fiber RPC port to the host. On the hosted server, the Fiber
  and CKB RPC must listen on localhost only, behind our backend; an open Fiber RPC can spend the node's funds.
- **Not audited.** The lock is 13 rule tests plus on-chain attacks, not a professional audit.

## 3. Regulation: questions for a lawyer

We are not lawyers; these are the questions we would take to one before a real launch.

| Question | Why it matters | Where |
|---|---|---|
| Is a paid draw where losers are refunded in full a lottery? | If it is, a draw may need a licence | Nigeria first, then each country we launch in |
| Can a Nigerian business accept stablecoin or crypto payments for tickets, and under what registration? | Rules on crypto payments change; we need a current answer | Nigeria |
| What refund and cancellation duties apply to a ticket platform? | Lagos' consumer agency is already active on event fraud [R4] | Lagos |
| Does running allocation for a token sale make us part of a securities offering? | The token-sale mode would come later, and each sale's issuer needs its own counsel | Per sale |
| What personal data rules apply if we add email or phone sign-up? | Today we store no personal data: entries are payment hashes | Nigeria, plus buyers' home countries |
