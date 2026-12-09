# Security, risks and regulation

## 1. Who could cheat, and what stops them

| Who | Attack | What stops it | Evidence |
|---|---|---|---|
| Organizer | Take the buyer's money without giving a ticket | Settling needs the buyer's secret, which the buyer only reveals by claiming the ticket | Proof 5 [M5] |
| Organizer | Settle a payment without handing over the ticket | The engine settles only with a secret read off the buyer's claim transaction, and checks it against the payment hash | Engine tests; proof 7 [M9] |
| Organizer | Never mint the ticket | The buyer never reveals the secret; the hold expires and the money returns | Proof 4 (hold limits) [M4] |
| Anyone who learns the secret (organizer, route nodes) | Use it to claim the ticket themselves | The lock only lets the ticket go to the buyer's address | Lock exit 9, refused on chain [M5] |
| Anyone | Claim with a wrong secret, change the ticket's type, refund early | Lock exits 7, 10, 11; consensus refuses an early refund unless the claimer signs beside it | Proof 5 [M5], proof 14 |
| Anyone who learns the secret (route nodes see it when the payment settles) | Claim for the rightful recipient but keep most of the cell's CKB | The lock makes the recipient get the whole cell, less 0.001 CKB fee (exit 12). Found while adding CKB payments; the ticket path had the same gap | Proof 14, refused on chain |
| Buyer paying in CKB | Take the CKB back while the organizer is being paid | Before the timeout, a refund needs the hub's consent (exit 11); the timeout outlasts the Fiber hold | Proof 14, refused on chain |
| Stubb's hub | Keep a CKB buyer's money, or send a refund elsewhere | It can claim only with the buyer's secret, which it learns only once the organizer is paid; a refund it consents to must go to the buyer in full (exit 9) | Proof 14, refused on chain |
| Organizer | Sell more tickets than exist, or the same ticket twice | Each ticket is one CKB cell with one owner | Proof 5 [M5] |
| Organizer | Rig the draw | Seed committed before entries, entry list frozen at close, Bitcoin block added after; anyone can recompute with `npm run verify:draw` | [MATH.md](MATH.md) §4, 14 tests; proof 7 [M9] |
| Bots | Win tickets by speed | Draw: bots win only their share of entries | [EVAL.md](EVAL.md) [M6] |
| Bots / scalpers | Resell won tickets at a profit | **Not stopped by the draw.** Auction mode (after the core) removes most of the margin | [EVAL.md](EVAL.md), [R7] |
| Fake-alert fraudsters | Show a forged bank alert | Payment is confirmed by the organizer's own Fiber node, not by a message | Proof 1 [M1] |
| Our server goes down | Buyers' money stuck | Money sits in a Fiber hold, ERC20Swap or the CKB lock, never with us; each times out back to the buyer | Proofs 1, 4, 9, 14 [M1, M4] |
| Ticket holder | Show a screenshot of someone else's ticket at the gate | The door code is signed by the key on the holder's phone and expires after 90 seconds; a ticket is admitted once | [Server tests](../test/server.test.ts) ("admits a holder once") |
| Anyone | Manage someone else's drop | Organizers sign in with a passkey (WebAuthn: the server keeps only the public key and a use counter; each challenge is answered once within 5 minutes). Only the owner's session, or the drop's backup key, opens it | [Server tests](../test/server.test.ts) ("passkey sign in for buyers and organizers") |
| Stubb, or anyone who steals its database | Read a signed-in buyer's secrets and claim their tickets | The ticket vault is encrypted in the browser (AES-GCM) with a key made from the passkey's PRF output; that output is stripped before anything is sent, so the server holds only the sealed box | [Server tests](../test/server.test.ts) ("passkey sign in for buyers and organizers", vault test) |
| Door staff | Close entries, run the draw or read the books | Staff get a gate-only link: it admits tickets and shows the count, nothing else, and opens only its own drop. The key sits after "#" in the link, so it isn't sent in server logs or referrers | Server tests ("the gate-only key") |
| A malicious website | Post to the API from a signed-in organizer's browser | Session cookie is HttpOnly and SameSite=Strict, and every write must be JSON (415 otherwise) | Server tests |
| Injected script | Read the buyer's secrets or organizer keys from browser storage | Content-Security-Policy allows scripts only from this site; all page text is escaped; no framing (clickjacking) | Server tests ("safety headers") |
| Flooders | Exhaust the server | Each address is limited per minute (600 requests, 60 writes) | Server tests ("rate limits") |

## 2. Known gaps (we say these out loud)

- Buyers' entry secrets and ticket key are made in their browser. Signed in with a passkey that supports the PRF extension (most current phones and Windows Hello), they are kept in the account, encrypted in the browser with a key derived from the passkey; the server stores only the sealed box. Without PRF support, or not signed in, they live only in that browser: refunds still come back on their own, but a won ticket can't be claimed after clearing it, so My tickets offers a backup file.
- A lost passkey falls back to each drop's backup key; there is no account recovery yet.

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
- **Not audited.** The lock is 19 rule tests plus on-chain attacks, not a professional audit.
- **CKB price risk.** A CKB payment is quoted at the live rate when the buyer enters. Losers get back the same CKB, but
  the hub turns a winner's CKB into the organizer's payout only after the claim, so it carries the price move
  for up to the hold (a few days). Priced in [MARKET.md](MARKET.md) §6.2.
- **Paying from an exchange in CKB.** The lock address is CKB's full address format. We have not confirmed that
  exchanges such as Binance withdraw to it, so buyers withdraw to their own CKB wallet first and pay from there.

## 3. Regulation: questions for a lawyer

We are not lawyers; these are the questions we would take to one before a real launch.

| Question | Why it matters | Where |
|---|---|---|
| Is a paid draw where losers are refunded in full a lottery? | If it is, a draw may need a licence | Nigeria first, then each country we launch in |
| Can a Nigerian business accept stablecoin or crypto payments for tickets, and under what registration? | Rules on crypto payments change; we need a current answer | Nigeria |
| What refund and cancellation duties apply to a ticket platform? | Lagos' consumer agency is already active on event fraud [R4] | Lagos |
| Does running allocation for a token sale make us part of a securities offering? | The token-sale mode would come later, and each sale's issuer needs its own counsel | Per sale |
| What personal data rules apply if we add email or phone sign-up? | Today we store no personal data: entries are payment hashes | Nigeria, plus buyers' home countries |
