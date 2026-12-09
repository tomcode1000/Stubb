# Decisions

How Stubb came to be what it is: the ideas we killed and why, the product calls we made,
and the ones the proofs forced on us. Newest decisions at the bottom of each section.

## 1. The rule we judged every idea by

> The product must only work *because of* Fiber: payment channels and hold invoices.
> If one ordinary on-chain payment would do the job, the idea is out.

The hackathon asks for a user-facing product, not infrastructure, and the earlier Fiber hackathons
already saturated agent pay-per-call, streaming budgets, merchant kits, payroll, escrow, session
wallets, ecash and game SDKs. So we started from what Fiber removes (the cost and delay of *holding*
money conditionally and releasing or returning it instantly), not from a category.

## 2. Ideas killed on the way

| Idea | Why it died |
|---|---|
| Piecework (micro-pay per task) | One payment per finished task works on any chain. Fiber wasn't essential. |
| TollGate (pay-per-minute WiFi) | Real, but needs hardware at a venue to demo, and streaming payments are taken. |
| Per-kill game payments | Game SDKs and pay-per-action are already done in earlier Fiber rounds. |
| Agents hiring humans | Crowded agent-payments lane; the Fiber part is a plain transfer. |
| Cross-chain BTC (CCH) | CCH only moves wrapped BTC today and is labelled a demo; a product on it would be a demo too. |
| HTTP 402 paywalls | The most crowded lane in every Fiber event. |
| Visa appointment slots | The fairness problem is real, but there is no way to integrate with an embassy. |
| **Fair drops (kept)** | Needs exactly what Fiber has: thousands of payments **held at once**, losers **returned in seconds**, winners **settled by a secret only they hold**. On an L1 that is thousands of transactions and fees for every loser. |

## 3. Product decisions

| Decision | Why |
|---|---|
| **The buyer makes the secret**, not the organizer | The organizer only sees `sha256(secret)`. Money can't be taken until the buyer reveals it, and the buyer reveals it only to claim a won ticket. Proof 1 and 5. |
| **Tickets are cells on CKB L1 under an HTLC with the same hash** | Revealing the secret to claim the ticket is the same act that lets the payment settle. No fake tickets, no double-selling, no "screenshot of a bank alert". Proof 5. |
| **Tranche bids** (one hold payment per ticket) | A partial win is exact: the organizer settles the k won and cancels the rest. No refund float. Proof 2. |
| **Everything settles in RUSD** | One stable unit for organizers; buyers paying in USDT or CKB are converted by the hub inside the same atomic swap (USDT: proofs 9–11, 13; CKB: proof 14). |
| **Self-serve and permissionless** | Any promoter can create a drop without asking us; the trust lives in the locks, not in Stubb. |
| **Fixed designs per event kind; AI paints only the background** | When the AI wrote whole tickets the layout changed every time, text overlapped and long names overflowed. Our code now owns layout, text, barcode, number and stamp; the AI adds variety where it can't break anything. SVG, not images: sharp at every size and 2–3 KB on chain ([STUDIO.md](STUDIO.md)). |
| **The ticket design is stored once per drop, not in every ticket** | Proof 6 measured 5,292 CKB locked per ticket when each Spore carries the full design; 500 tickets would lock about 2.6M CKB. Each ticket now holds a small record: drop, number and the design's sha256, with the design served off chain. 363 CKB per ticket [M11], returned to the organizer at check-in [M12]. |
| **Buyers can also pay in CKB** (decided 2026-12-09) | Many buyers can buy CKB on an exchange and hold it in a CKB wallet. The CKB sits under the same HTLC lock as tickets, with the hub as claimer and the buyer as refund, so it has USDT's guarantees: the hub pays the organizer only after checking the lock, takes the CKB only with the secret, and losers get it back at once. Adding it showed the lock let a secret holder keep most of a cell's capacity; the lock now requires the whole cell to reach the recipient (proof 14). |
| **A 3% ticket guarantee paid by the buyer** (decided 2026-12-09), next to the organizer's 2% | Refund protection already sells at checkouts for 7–10% and covers cancellations only [R16, R17]; Stubb's covers fake tickets too and costs nothing to honour, because a refund is a cancelled hold. The buyer's USDT lock is ticket + guarantee, so a losing or refunded entry gets all of it back, and the hub keeps the guarantee only when a ticket is paid. Organizers can absorb it instead (they are then paid 97% of the price). See [MARKET.md](MARKET.md) §6. |
| **Lagos parties first, token sales as the bigger market** | Detty December has fake tickets and fake bank alerts right now; oversubscribed token sales have the same "everyone pays, few win" shape at a much bigger size ([MARKET.md](MARKET.md) §1–2). |

## 4. Decisions the proofs forced

| Finding | Decision |
|---|---|
| `cancel_invoice` works on a **held** invoice, though the docs say only `Open` (proof 1) | Stubb depends on undocumented behaviour, so proof 1 is the first thing rerun after any Fiber upgrade. |
| One channel path holds **64** entries at once; 8 channels held 500 (proof 3) | Organizers need about one channel per 64 open entries. The drop designer will cap open entries at what the organizer's channels can hold. |
| 500 refunds took **40 s**, not milliseconds (proof 3) | We say "one refund in ~0.2 s; a 500-entry drop fully refunded within 41 s", which is what we measured. |
| Holds run **2 h 40 min to ~13.7 days** through one hub, not 16 h to 14 days (proof 4) | Hold = entry window + draw buffer + hops, clamped to that range. Presales over ~13 days close and reopen. Flash drops become possible. |
| The node's RPC refuses bursts (`Too many connections`) at 500 parallel calls | The client caps calls in flight and retries busy replies. |
| CKB-VM has **no atomic instructions** (proof 5) | The lock is built with `target-feature=-a`, and every binary is checked in CI. |
| The draw gives bots their share of entries, but holding money costs them only $4–34, so it doesn't deter them ([EVAL.md](EVAL.md)) | We don't claim Stubb stops bots. The core sells **trust** (no fake tickets, no fake alerts, no overselling); the auction mode, after the core, is the answer to scalping. |

## 5. Considered and deferred

### Post-quantum signatures (asked 2026-12-05)

CKB can verify post-quantum signatures (for example SPHINCS+) as an ordinary lock script, with no fork.
We decided **not** to make post-quantum part of the product now:

- **The money path can't be post-quantum yet.** Fiber channels sign with secp256k1. Calling Stubb
  "quantum-safe" while every payment rides on secp256k1 would be untrue.
- **What moves money is already a hash.** Hold invoices, the ticket lock and the swap all hinge on one
  sha256 secret. A quantum computer only weakens a hash quadratically (Grover), leaving about 128-bit
  security. That is the honest line for the security section.
- **Tickets live days, not decades.** "Harvest now, break later" matters for long-lived assets.
- **Where it fits: the tokenised-offer roadmap.** A holder of a long-lived asset could keep it under a
  post-quantum lock. The ticket lock only checks that the type is kept, so a different owner lock needs no
  new Stubb code. Before we claim it, we will confirm which post-quantum lock is deployed on CKB mainnet
  and cite it.
