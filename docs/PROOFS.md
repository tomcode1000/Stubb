# Proofs

Before building the product, each thing Stubb depends on is tested on a real Fiber network.
A proof is a script in [scripts/proofs/](../scripts/proofs/), run against the local devnet
([devnet/stubb.yml](../devnet/stubb.yml): buyer -> hub -> organizer, Fiber **0.10.1**).
Every run is saved as dated JSON in [docs/runs/](runs/). Nothing in a run record is edited by hand,
so runs from before Dec 6 2026 still say Fairlock (the product's earlier name) and
`devnet/fairlock.yml` (now [devnet/stubb.yml](../devnet/stubb.yml), unchanged otherwise).

Rerun any proof yourself:

```bash
npm install
npm run devnet:up      # needs Docker; about 2 minutes
npm run proof:1        # or proof:2 ... proof:5, proof:7
```

Proof 6 runs on the public CKB testnet instead (no Docker): `npm run testnet:wallet`, fund the
printed address from https://faucet.nervos.org, then `npm run proof:6`.

| # | Question | Answer | Run |
|---|---|---|---|
| 1 | Can a buyer-held-secret hold invoice be locked, then cancelled *while held*, or settled? | **Yes, both.** Refund in ~0.2 s, settle in ~0.13 s | [2026-12-05-p1-hold-lock.json](runs/2026-12-05-p1-hold-lock.json) |
| 2 | Can one buyer bid for 10, win 4, and pay for exactly 4? | **Yes.** 10 held in 0.95 s; settle 4 + cancel 6 in 0.64 s; paid exactly 4 x price + fees | [2026-12-05-p2-tranches.json](runs/2026-12-05-p2-tranches.json) |
| 3 | Can 500 entries be held at once and all refunded together? | **Yes, with 8 channels.** One channel path holds 64. 500 held in 25 s; all 500 refunded in 40 s, every shannon back | [default](runs/2026-12-05-p3-mass-refund-default-channels.json), [8 channels](runs/2026-12-05-p3-mass-refund-eight-channels.json) |
| 4 | How short and how long can a hold be? | **2 h 40 min to 13.7 days** through one hub (not the documented 16 h to 14 d) | [2026-12-05-p4-hold-length.json](runs/2026-12-05-p4-hold-length.json) |
| 5 | Can one secret both claim the ticket on CKB L1 and settle the Fiber payment, with no way to steal either? | **Yes.** 6 attacks refused on chain; claim reveals the secret; organizer settles Fiber with it; unclaimed ticket returns after timeout | [2026-12-05-p5-ticket-htlc.json](runs/2026-12-05-p5-ticket-htlc.json) |
| 6 | Does a real Spore ticket with the Stubb design work under the ticket lock on the public CKB testnet? | **Yes.** Attacks refused; buyer claims with the secret; unclaimed ticket returns after 10 blocks. Every step has an explorer link | [2026-12-06-p6-testnet-spore.json](runs/2026-12-06-p6-testnet-spore.json) |
| 7 | Does the drop engine run a whole drop: entries held, verifiable draw, losers refunded, tickets minted, claims settled, a no-show refunded? | **Yes.** 6 entries, 3 tickets: 2 claimed and paid, 4 refunded; the organizer received exactly 2 x price. `npm run verify:draw` recomputes the draw | [2026-12-06-p7-drop-devnet.json](runs/2026-12-06-p7-drop-devnet.json) |
| 9 | Can a buyer pay with USDT without trusting Stubb's hub? | **Yes.** USDT locked on BSC testnet on the buyer's hash; the hub can only claim it with the secret Fiber hands back; 4 attacks refused | [2026-12-08-p9-usdt-swap.json](runs/2026-12-08-p9-usdt-swap.json) |
| 10 | Does a whole drop work with buyers paying in USDT (Fiber on devnet)? | **Yes.** 4 entries, 2 tickets: losers refunded in USDT, winner's claim releases the USDT to the hub, no-show refunded | [2026-12-08-p10-usdt-drop.json](runs/2026-12-08-p10-usdt-drop.json) |
| 11 | Does the same drop work on public testnets only (USDT on BSC, Fiber testnet, Spore tickets on CKB)? | **Yes.** All 8 checks pass; every step has an explorer link | [2026-12-08-p11-usdt-drop-testnet.json](runs/2026-12-08-p11-usdt-drop-testnet.json) |
| 12 | Does check-in destroy the ticket and give its CKB back to the organizer? | **Yes.** 368 CKB locked at mint, all but 0.001 CKB returned at check-in; the organizer can't destroy a buyer's ticket; a used ticket can't enter twice | [2026-12-08-p12-checkin-testnet.json](runs/2026-12-08-p12-checkin-testnet.json) |
| 13 | Can a buyer pay by sending USDT to an address, with no wallet connected, and keep every guarantee? | **Yes.** 8 of 8: the deposit locks only for that entry, refunds reach an address that never signs, overpayment, underpayment and double payment all come back | [2026-12-08-p13-pay-by-address.json](runs/2026-12-08-p13-pay-by-address.json) |
| 14 | Can a buyer pay in CKB with the same guarantees as USDT? | **Yes.** 9 of 9: a short payment returned at once, the loser's CKB back at once, the hub claimed the winner's whole cell with the secret, and 3 attacks refused on chain | [2026-12-09-p14-ckb-pay-testnet.json](runs/2026-12-09-p14-ckb-pay-testnet.json) |
| API | Does the back end run a drop on the public testnets through its API alone? | **Yes.** 9 of 9: USDT lock -> Fiber hold -> Bitcoin-block draw -> ticket claimed -> USDT paid out -> admitted at the gate once; a short-changed check-in refused | [2026-12-08-backend-testnet.json](runs/2026-12-08-backend-testnet.json) |

---

## Proof 1: lock, then cancel or settle

**Why it matters.** This is the core of a fair drop. Every entry pays at once, but nobody's
money is *taken* until the draw. Losers must get their money back by the organizer cancelling,
and winners must pay by revealing the secret only they hold.

**What the script does** ([p1-hold-lock.ts](../scripts/proofs/p1-hold-lock.ts)):

1. The buyer makes a 32-byte secret. The organizer gets only its sha256 and issues a hold invoice
   on that hash (`new_invoice` with `payment_hash`, `hash_algorithm: sha256`).
2. The buyer pays the invoice through the hub.
3. **Path A, a losing entry:** once the organizer's invoice shows `Received`, the organizer calls
   `cancel_invoice`. The buyer's payment must end `Failed`, and the buyer's balance must return in full.
4. **Path B, a winning entry:** once `Received`, the organizer first tries a wrong preimage (must be
   refused), then settles with the buyer's secret. The buyer's payment must end `Success` with that
   same preimage, and the buyer must have paid exactly price + routing fee.

**Result (2026-12-05, Fiber 0.10.1): pass.**

| Measure | Value |
|---|---|
| Pay -> money held at the organizer | 158 ms (path A), 100 ms (path B) |
| Held amount while the entry is open | 10.01 CKB in the buyer's *offered TLC*, not spent |
| Organizer status while held / buyer status | `Received` / `Inflight` |
| Cancel -> buyer's payment `Failed` and refunded | **217 ms**, refunded in full |
| Settle with the wrong preimage | refused: `Hash mismatch` |
| Settle -> buyer's payment `Success` | **132 ms**, invoice `Paid` |
| Buyer paid | 10.01 CKB = 10 CKB price + 0.01 CKB routing fee (exactly) |

**What we learned.**
- The Fiber 0.10.1 RPC docs say `cancel_invoice` works "only when invoice is in status `Open`".
  In practice it also cancels a **held** (`Received`) invoice and the TLC is failed back to the payer.
  Stubb depends on this, so it is the first thing to rerun after any Fiber upgrade.
- Channel balances update a moment *after* the payment reports its final status. Anything that shows
  a buyer their balance must wait for the commitment, not trust the first read (see `balancesWhen`).

---

## Proof 2: tranches (bid 10, win 4)

**Why it matters.** Real buyers want more than one ticket: a promoter's table, a family, a fund's
allocation in a token sale. If a buyer asks for 10 and the draw gives them 4, the usual answer is
"take all 10, refund 6 later", which is exactly the float organizers keep and buyers chase.
Stubb splits a bid into **tranches**: one hold payment per ticket, each with its own secret.
After the draw the organizer settles the tranches won and cancels the rest. The 6 never leave the buyer.

**What the script does** ([p2-tranches.ts](../scripts/proofs/p2-tranches.ts), planner in
[src/drop/tranche.ts](../src/drop/tranche.ts)):

1. `planTranches(10, 10 CKB)` makes 10 secrets; the organizer issues 10 hold invoices at once.
2. The buyer pays all 10 in parallel. Wait until all 10 are `Received`.
3. `splitTranches(tranches, 4)`: settle tranches 0-3, cancel 4-9, **all in parallel**.
4. Check that 4 payments end `Success` and 6 end `Failed`, and that the buyer paid exactly
   `4 x 10 CKB + routing fees`.

**Result (2026-12-05, Fiber 0.10.1): pass.**

| Measure | Value |
|---|---|
| Issue 10 hold invoices | 149 ms |
| Pay -> all 10 held | 946 ms |
| Held while waiting for the draw | 100.1 CKB in offered TLCs (10 x (10 CKB + 0.01 fee)) |
| Settle 4 + cancel 6, until every payment is final | **642 ms** |
| Buyer paid | 40.04 CKB = 4 x 10 CKB + 4 x 0.01 CKB fees, **exactly** |

**What we learned.** Settles and cancels can be sent together. Partial allocation costs nothing
extra: no refund transaction, no float, and the buyer can check the 6 losing tranches simply failed.

---

## Proof 3: 500 entries held at once, then a mass refund

**Why it matters.** A drop that sells out has hundreds of losing entries, all held at the same
moment and all refunded at the same moment. This is the shape of the load, not an edge case.

**What the script does** ([p3-mass-refund.ts](../scripts/proofs/p3-mass-refund.ts)): makes 500
buyer secrets and 500 hold invoices (2 CKB each), pays all 500 in parallel, waits until each is
either held or failed, then cancels every held entry at once and waits for every refund. It was run
twice: on the normal devnet, then on [stubb-wide.yml](../devnet/stubb-wide.yml), which has
8 parallel channels on each hop.

**Result (2026-12-05, Fiber 0.10.1).**

| Measure | 1 channel per hop | 8 channels per hop |
|---|---|---|
| Entries held at once | **64** of 500 | **500** of 500 |
| Why the rest failed | `no path found` (436): a channel full of held TLCs drops out of routing | none |
| Pay -> held (p50 / p95 / all) | 5.1 s / 5.2 s / 5.2 s | 15.8 s / 24.5 s / 24.9 s |
| Held in TLCs | 128.1 CKB | 1,001 CKB |
| Cancel all -> every payment `Failed` (p50 / p95 / all) | 8.5 s / 8.7 s / 8.7 s | 32.2 s / 40.0 s / **40.4 s** |
| Buyer balance restored exactly | yes | **yes** |

**What we learned.**
- **Capacity is per channel, not per node.** One channel path held 64 entries at once. (The RPC docs give
  125 as the default in-flight limit a node *accepts*; we measured 64 end to end and have not yet pinned
  down which side sets it.) So an organizer needs about **one channel per 64 open entries**, or an LSP
  that opens channels with a higher limit. Stubb's hosted organizer accounts get this from the LSP;
  the drop page will refuse to open more entries than the organizer's channels can hold (planned).
- **Refunds are fast, but not free at scale.** One refund takes ~0.2 s (proof 1). 500 at once took
  40 s here, where **one** laptop node plays all 500 buyers through one hub. In a real drop each buyer
  has their own channel, so the load spreads, but we only claim what we measured: *a 500-entry drop's
  losers were all refunded within 41 s, to the shannon.*
- **The organizer's own server is a bottleneck before Fiber is.** At 500 parallel calls the node's RPC
  answered `Too many connections`; the client now caps calls in flight and retries
  ([rpc.ts](../src/fiber/rpc.ts), 6 tests).

---

## Proof 4: how short and how long a hold can be

**Why it matters.** An entry is held from the moment the buyer pays until the draw. If the organizer
vanishes, the buyer's money comes back only when the hold expires. So the hold should be *just*
longer than the entry window plus the draw: long enough for a two-week presale, short enough that a
flash drop never locks a buyer's money for a day.

**What the script does** ([p4-hold-length.ts](../scripts/proofs/p4-hold-length.ts)):
1. Issues hold invoices with `final_expiry_delta` from 1 h to 15 days and records which the node accepts,
   and which short ones can actually be paid.
2. Binary-searches, to the hour, the longest hold a buyer can pay **through one hub**: first with the
   payer's default `tlc_expiry_limit`, then with the largest limit Fiber accepts.
3. Pays that longest hold, reads the held TLC's `expiry` straight off the organizer's channel, then refunds it.

**Result (2026-12-05, Fiber 0.10.1): pass.**

| Measure | Documented | Measured |
|---|---|---|
| Shortest hold the node issues | 16 h | **2 h 40 min** (`must be greater than or equal to 9600000`); 1 h and 2 h 39 min refused, 2 h 40 min paid and held |
| Longest invoice the node issues | 14 days | 14 days (15 days refused: `must be less than or equal to 1209600000`) |
| Longest hold **payable through one hub** (default payer limit) | not stated | **328 h = 13.7 days** (329 h: `no path found`) |
| Same, payer limit at the maximum Fiber accepts (14 d - 1 ms) | not stated | 327 h |
| The hub's own expiry delta per hop | not stated | 4 h |
| The 327 h hold, as read off the organizer's channel | | expires **331 h** after payment |

**What we learned.**
- A payment's whole route must fit in 14 days, and every hop takes its own delta (4 h here) out of that
  budget. So the longest hold a buyer can pay is **14 days minus the hops**, about 13.7 days through one hub.
  An invoice for a full 14 days can be *issued* but not *paid* through a hub.
- The documented 16 h minimum is not what the node enforces: **2 h 40 min** is. That makes flash drops
  practical: a drop that closes in an hour can hold entries for under 3 hours, not 16.
- **Product rule:** the hold Stubb asks for is `entry window + draw buffer + hops`, clamped to
  `[2 h 40 min, 14 d - 4 h x hops]`. A presale longer than ~13 days must close and reopen; the drop
  designer refuses windows that don't fit. This also fixes the order of the three timeouts in the
  USDT swap (proof 9): the ticket claim (T1) must expire before the Fiber hold (T2), and the hold
  before the USDT refund (T3).

---

## Proof 5: one secret settles the payment and claims the ticket

**Why it matters.** This is what makes a Stubb ticket impossible to fake or double-sell. The ticket
lives on CKB L1 under a lock that opens only with the buyer's secret, the *same* secret that settles
the buyer's Fiber payment. The buyer cannot get the ticket without paying, and the organizer cannot
take the money without handing over the ticket.

**The lock** ([contracts/ckb/htlc-logic/src/lib.rs](../contracts/ckb/htlc-logic/src/lib.rs), 13 rule
tests; on-chain wrapper [htlc-lock/src/main.rs](../contracts/ckb/htlc-lock/src/main.rs)). Args are
`payment_hash | buyer lock hash | organizer lock hash | timeout since` (104 bytes).
- **Claim:** the witness carries the 32-byte secret, `sha256(secret) == payment_hash`, and the ticket must
  go to the **buyer's** lock at the same output index, **keeping its type**. Binding the recipient matters:
  once the secret is used on Fiber, the organizer and route nodes know it, and must not be able to use it
  to take the ticket.
- **Refund:** no secret, the input's `since` equals the timeout (so consensus refuses it early), and the
  ticket goes back to the organizer.

**What the script does** ([p5-ticket-htlc.ts](../scripts/proofs/p5-ticket-htlc.ts)): deploys the lock to
the devnet chain, holds a Fiber payment on `H`, mints ticket #1 under `HTLC(H, buyer, organizer, 4 blocks)`,
tries six attacks, lets the buyer claim, then has the organizer **read the secret off the buyer's claim
transaction** and settle the Fiber invoice with it. Ticket #2's Fiber hold is cancelled, and the ticket
is taken back after the timeout.

**Result (2026-12-05, Fiber 0.10.1 + devnet CKB): pass.**

| Step | Outcome |
|---|---|
| Lock deployed | 35,296 bytes, code hash `0x2b6922bc5f5429e7...`, tx `0x3c7cf741388a28f4...` |
| Wrong secret | refused, lock exit **7** (`WrongSecret`) |
| Right secret, ticket sent to an attacker | refused, exit **9** (`WrongRecipient`) |
| Right secret, ticket sent to the organizer | refused, exit **9** |
| Right secret, ticket's type dropped | refused, exit **10** (`TypeChanged`) |
| Refund with the wrong `since` | refused, exit **11** (`WrongSince`) |
| Refund before the timeout | refused by consensus: `Immature ... since requirement` |
| Buyer claims with the secret | committed in block 374; the ticket is now the buyer's |
| Organizer reads the secret from the claim witness | matches `H`; **Fiber invoice settled with it: `Success`** |
| Ticket #2: Fiber hold cancelled | buyer refunded on Fiber |
| Ticket #2: refund after 4 blocks | committed in block 387; the ticket is back with the organizer, type intact |

**What we learned.**
- **CKB-VM has no atomic instructions.** The first build crashed on chain with `InvalidInstruction`
  (opcode `0x2F`, a RISC-V atomic). The lock is now built with `target-feature=-a`
  ([contracts/ckb/.cargo/config.toml](../contracts/ckb/.cargo/config.toml)), and
  [scripts/check-lock-binary.ts](../scripts/check-lock-binary.ts) fails the build if an atomic ever
  comes back (`npm run contract:check`, also run as a test).
  The first CI run then caught a second trap: cargo reads that config only when run *inside*
  `contracts/ckb`, so a build from the repo root silently had 9 atomics again. Builds now go through
  [scripts/build-lock.mjs](../scripts/build-lock.mjs), which always runs cargo there.
- The organizer never needs the buyer to cooperate after the claim: the secret is public on chain the
  moment the ticket moves, so settlement can't be withheld by the buyer either.
- The ticket here is a cell typed by the devnet's genesis `simple_udt`, standing in for a Spore, because
  Spore isn't deployed on this devnet. Proof 6 repeats the ticket side with a **real Spore on testnet**.

## Proof 6: a real Spore ticket on the public CKB testnet

**Why it matters.** Proof 5 used a stand-in ticket on a private devnet. This is the same lock on the
public testnet, with a real Spore (the NFT standard on CKB) whose content is the Stubb ticket design.
Anyone can open the transactions below and check them.

**What the script does** ([p6-testnet-spore.ts](../scripts/proofs/p6-testnet-spore.ts)): deploys the
lock (or reuses our deployment), mints ticket #1 as a Spore under `HTLC(H, buyer, organizer, 10 blocks)`
with the party design as its content, tries three attacks, lets the buyer claim, reads the secret back
from the chain, then mints ticket #2 and takes it back after the timeout. Not in this run: the Fiber
payment (our Fiber testnet node comes later; proof 5 showed the revealed secret settles it).

**Result (2026-12-06, CKB public testnet): pass.**

| Step | Outcome | On the explorer |
|---|---|---|
| Lock deployed | 35,296 bytes, the same binary as proof 5 (sha256 `0x33e1c9ca…`) | [deploy](https://testnet.explorer.nervos.org/transaction/0x070557f245343cea1ab8d26d22fa7828e72dc0f6e5f058974c0bec2f8b44168e) |
| Ticket #1 minted | Spore `0x3cfde29e…`, content `image/svg+xml`, the 5,044-byte party design | [mint](https://testnet.explorer.nervos.org/transaction/0x6972022202c295e94a2342ca9af5a60b91d6b906b8915b63d0fd1b4171235661) |
| Wrong secret | refused, lock exit **7** (`WrongSecret`) | refused before broadcast |
| Right secret, ticket sent to an attacker | refused, exit **9** (`WrongRecipient`) | refused before broadcast |
| Refund before the timeout | refused by consensus (immature `since`) | refused before broadcast |
| Buyer claims with the secret | the Spore is now the buyer's, design unchanged; the secret read back from the witness matches `H` | [claim](https://testnet.explorer.nervos.org/transaction/0xa934e96ef55d1cfa37978230470e617e457650d731447cc07468d794272f87e5) |
| Ticket #2 minted, never claimed | Spore `0xf7732838…` | [mint](https://testnet.explorer.nervos.org/transaction/0x72ad74808e47c9d0a6768b3b86c9cd1dc2a581d6121be6ccb9baee44a41d1b54) |
| Ticket #2 taken back after 10 blocks | back with the organizer, type intact (block 23,299,072) | [refund](https://testnet.explorer.nervos.org/transaction/0xb4819726e8cf22d5b6238952c226b91aa5d3ba13f54de4bcc0b5e953e5a52291) |

**What we learned.**
- **The testnet Spore script uses cobuild.** Our first claim was refused by the Spore type script
  (exit 8): a transfer must declare a `TransferSpore` action. It goes in a second witness; our lock
  reads only the first (the secret), so the two don't clash. The interrupted run left a ticket whose
  secret was gone; [scripts/testnet-reclaim.ts](../scripts/testnet-reclaim.ts) took it back through the
  lock's refund path ([tx](https://testnet.explorer.nervos.org/transaction/0x80b8304c994fed5b29de01dc72c6740dc9648f841c4b0539ec7aa5c3fd0d1bfb)),
  and proof 6 now runs that first.
- **A full design in every ticket is too expensive.** Each ticket cell locked **5,292 CKB** (5,044-byte
  design plus Spore and lock overhead, plus 1 CKB for the move fee). That is recoverable, but for 500
  tickets it would be 2.6M CKB. The drop stores the design once, in a Spore cluster, and each ticket
  carries only its number and a reference ([MATH.md](MATH.md#7-what-a-ticket-costs-on-chain)).

## Proof 7: a whole drop through the drop engine

**Why it matters.** Proofs 1–6 test each mechanism alone. This runs them together the way the product
will: the drop engine ([src/drop/engine.ts](../src/drop/engine.ts), 28 unit and rule tests) drives the
organizer's Fiber node and the CKB chain from creation to the last refund.

**What the script does** ([p7-drop-devnet.ts](../scripts/proofs/p7-drop-devnet.ts)): 6 buyers, each with
their own secret and CKB address, enter a 3-ticket drop at 10 CKB and pay through the hub. After the
entry window the engine freezes the list, fetches the newest Bitcoin block, and runs the draw with the
seed committed at creation. Then it refunds the 3 losers, mints the 3 winners' tickets, settles the
2 winners who claim (with the secret it reads off their claim transaction), and, after the timeout,
takes back the third ticket and refunds that buyer.

**Result (2026-12-06, Fiber 0.10.1 + devnet CKB): pass.**

| Step | Outcome |
|---|---|
| Entries | 6 held; hold length 2 h 40 min (the node's minimum); cap 64 entries for 1 channel |
| Close | entry list frozen, hash `0x170fef6b…` |
| Draw | Bitcoin block [979,026](https://mempool.space/block/000000000000000000018a6c24e9e583a54bc29215a0190a3d8a3ac0754b6aa0), fetched after close; seed matched its commitment; 3 winners |
| Losers | 3 holds cancelled; the buyer node sees all 3 payments `Failed` (refunded) |
| Winners | 3 tickets minted under the ticket lock, each bound to its buyer |
| Two claims | the engine read each secret off the claim transaction and settled: payments `Success` |
| No-show | after 4 blocks the ticket was taken back and the hold cancelled: payment `Failed` (refunded) |
| Money | the organizer's channel balance rose by exactly 2,000,000,000 shannons (2 x 10 CKB) |
| Engine | phase `done`, no step left in error; full audit log in the run record |

**Check the draw yourself:** `npm run verify:draw -- docs/runs/2026-12-06-p7-drop-devnet.json`
recomputes it from the record ([scripts/verify-draw.ts](../scripts/verify-draw.ts)): the seed matches
the commitment, the entry list matches the frozen hash, and the winners come out the same.

**What we learned.**
- **The CKB indexer lags a claim by a moment.** Right after both claims were committed, the engine's
  next pass didn't see them yet; the pass after did. This is why `advance()` is a retryable pass rather
  than a one-shot step: nothing is lost, it is picked up on the next call.
- Proof 5 was rerun on the same devnet after its chain helpers moved to a shared module: still passes
  ([run](runs/2026-12-06-p5-ticket-htlc.json)).


## Proof 9: a buyer pays with USDT, and nobody has to trust the hub

**Question.** Can a buyer who holds USDT pay into a Fiber hold, so that the organizer is paid only when the
ticket is claimed, a losing buyer gets their USDT back, and the hub can't take anything without delivering?

**Setup.** USDT leg on the **public BSC testnet**:
- Boltz's `ERC20Swap`, unmodified (boltz-core 5.0.0, MIT): [0x79a0…85f1](https://testnet.bscscan.com/address/0x79a08e2cc79163fadbee7f1ec8a2195214b685f1)
- "Test USDT", 18 decimals like BEP-20 USDT, since there is no official testnet USDT: [0x81be…a69b](https://testnet.bscscan.com/address/0x81beaa457636c9dadcfc646030e778fcd874a69b)

Fiber leg on the local devnet (hub → organizer, Fiber 0.10.1), in CKB, because testnet RUSD is blocked ([record](runs/2026-12-08-rusd-testnet-blocked.json)).
Script: [scripts/proofs/p9-usdt-swap.ts](../scripts/proofs/p9-usdt-swap.ts). The hub's rules: [src/hub/usdt-leg.ts](../src/hub/usdt-leg.ts), with 11 tests.

**Result (2026-12-08): pass.** [Run record](runs/2026-12-08-p9-usdt-swap.json)

| Step | Outcome |
|---|---|
| Winner locks 25 USDT under H = sha256(R) | [lock tx](https://testnet.bscscan.com/tx/0x36ee558f5326688e069eebb245cacce2932ab5d5b62c8e28cf2c68b4e9022724). The hub checked the lock on chain (amount, token, claimer, timelock), then paid the organizer's Fiber hold for H: `Received` (held) |
| R revealed, organizer settles | The hub's Fiber payment returned `Success` **with R**, so the hub learned the secret from Fiber itself |
| Hub claims the USDT with R | [claim tx](https://testnet.bscscan.com/tx/0x6273a41457bd642a945d71e2b7014dc4710518ecafc41ff03f06f5212c0e3e0e) |
| Loser locks 25 USDT; the hub pays the hold; the draw says no | The organizer cancelled the hold, and the hub's payment `Failed` (Fiber refunded the hub) |
| Loser refunded at once | The hub signed an EIP-712 refund, and the buyer took the USDT back: [refund tx](https://testnet.bscscan.com/tx/0x0ac836ddfd85d933313651fbda5edb8a34ce1b30d4c605b899055431d0f340a0) |
| Money | Buyer 1,000 → 975 USDT (exactly one price); hub +25 USDT |

**Refused by the contract** (simulated, so they cost no gas):

| Attempt | Contract's answer |
|---|---|
| Hub claims with a wrong secret | `SwapNotFound` |
| Buyer refunds alone before the timelock (taking the USDT back while the Fiber payment can still go through) | `SwapNotTimedOut` |
| A refund signed by the buyer instead of the hub | `InvalidSignature` |
| Hub claims the same lock twice | `SwapNotFound` |

**What we learned.**
- **BSC testnet makes a block every 0.45 s** (measured, not the 3 s the docs often quote). The USDT timelock is in blocks, so the hub converts the Fiber hold time using the measured rate: 26,687 blocks here, which covers a 2 h 40 min hold, the invoice expiry and a 30 min margin.
- **The hub never needs the buyer's secret up front.** Fiber hands it R in the payment result at the same moment the organizer is paid. So the USDT claim can't come before the payment, and it can't be missed.
- **What isn't covered yet:** in this run the organizer was given R directly. In Stubb, R comes from the buyer's CKB ticket claim, which proofs 6 and 7 cover. Joining the three ledgers in one run is next, on the hosted testnet node (Dec 12).

## Proof 10: the whole flow, with buyers paying in USDT

**Question.** Does a whole drop work when every buyer pays in USDT? That covers:
- payments held, then a verifiable draw;
- losers refunded in USDT;
- the winner's ticket claim paying the organizer and releasing their USDT to the hub;
- a no-show refunded.

**Setup.**
- **USDT:** the public BSC testnet, on the same contracts as proof 9.
- **Fiber and the ticket chain:** the local devnet. Fiber pays in CKB, as the stand-in for RUSD.
- **The drop:** 2 tickets, 4 entries, run by the drop engine.
- **Buyers:** each entry has its own secret and CKB key, but one BSC test wallet makes all four USDT payments.

Script: [scripts/proofs/p10-usdt-drop.ts](../scripts/proofs/p10-usdt-drop.ts).

**Result (2026-12-08): pass.** [Run record](runs/2026-12-08-p10-usdt-drop.json). Check the draw yourself: `npm run verify:draw -- docs/runs/2026-12-08-p10-usdt-drop.json`.

| Step | Outcome |
|---|---|
| 4 entries | Each buyer locked 25 Test USDT. The hub checked each lock on chain, then paid the organizer's Fiber hold. All 4 were held. |
| Draw | Committed seed + a Bitcoin block fetched after close: 2 winners. Recomputed by `verify:draw`: 3 of 3 checks OK. |
| 2 losers | Holds cancelled, so the hub's Fiber payments failed. The hub signed an instant refund for each: [refund 1](https://testnet.bscscan.com/tx/0x32d35726d3c473fdb8e423ce783d42bc6e4fe0bbeddeb5850cd84e97bb037e15), [refund 2](https://testnet.bscscan.com/tx/0x9c5ca78043b8ab515c8116537733b10efe74139622e01df9c13416ea1dc835a2). |
| Winner claims | Claiming the ticket on CKB revealed the secret. The engine settled the Fiber payment. The hub's payment returned the same secret, and the hub claimed the USDT: [claim](https://testnet.bscscan.com/tx/0x78a53c0ab08730a7f130e0cec50cc0d7bfc6752cce96dbba4a108aa07ba5ca47). |
| No-show | The ticket came back after its timeout, the hold was cancelled, and the USDT was refunded: [refund](https://testnet.bscscan.com/tx/0xda34d9b1a4d1b95572e2f99934cea38cf5eface982ab16fdf86cb65a3d34db81). |
| Money | Organizer +1 price (10 CKB). Buyer wallet 975 → 950 USDT (exactly 1 of 4 prices). Hub +25 USDT. No USDT left locked. Drop phase `done`. |

**What we learned: a crash can't trap a buyer's money.**
- The first run crashed after all four USDT payments, because the Bitcoin block lookup dropped its connection.
- The crash handler cancelled the Fiber holds. The four USDT locks stayed in the contract.
- `npm run bsc:refund-stuck` found them from the contract's own `Lockup` events. It checked that each of the hub's Fiber payments had failed, then refunded all four: [1](https://testnet.bscscan.com/tx/0x63a726ed8ba6ad02603728b728c6cc48ea00c1c72d85a1264eb8eea1ec48ae5e), [2](https://testnet.bscscan.com/tx/0xd547fd23ca85f4c17a684ff6a8a3da21adaef3da0e6f886f7e679727a152c7b9), [3](https://testnet.bscscan.com/tx/0xa8fff764aef534cf6ef83774a0611353ffb8665eb7ffebff47933f1b12db8a0e), [4](https://testnet.bscscan.com/tx/0xe0fbf77c131bfad7fc88e368e3502d8eb542f2bf10016efb23d5bf596c82e0b5).
- Even without the hub, the buyer could take each lock back after its timelock.
- The Bitcoin lookup now retries and falls back to blockstream.info.
- BNB Chain's own public node refuses log queries, so the BSC scripts now use publicnode.com first and fall back to it.

**Next.** The same flow with Fiber on the public testnet: proof 11.

## Proof 11: the whole USDT flow on public testnets only

**Question.** Does proof 10's drop still work when nothing runs on a local devnet? That means:
- USDT on the public BSC testnet;
- Fiber on the public Fiber testnet;
- tickets as real Spores on the public CKB testnet.

**Setup.**
- **Fiber:** two Fiber 0.10.1 nodes on the public Fiber testnet, in Docker (`npm run testnet:nodes`):
  - Stubb's hub;
  - the demo organizer node, which Stubb runs for the demo.
- **Channel:** one channel from the hub to the organizer, funded with 1,500 CKB on CKB testnet (`npm run testnet:channel`).
- **Invoices:** testnet invoices (`Fibt`). Organizers are paid in CKB, because testnet RUSD is blocked ([evidence](runs/2026-12-08-rusd-testnet-blocked.json)).
- **Tickets:** each one is a Spore carrying the Stubb ticket SVG, under the ticket lock, with a 10-block timeout.
- **The drop:** 2 tickets, 4 entries, 25 Test USDT each.

Script: [scripts/proofs/p11-usdt-drop-testnet.ts](../scripts/proofs/p11-usdt-drop-testnet.ts), with [src/tickets/ckb-testnet.ts](../src/tickets/ckb-testnet.ts).

**Result (2026-12-08): pass, 8 of 8 checks.** [Run record](runs/2026-12-08-p11-usdt-drop-testnet.json). Check the draw yourself: `npm run verify:draw -- docs/runs/2026-12-08-p11-usdt-drop-testnet.json` (3 of 3 OK).

| Step | Outcome |
|---|---|
| 4 entries | Each buyer locked 25 Test USDT ([1](https://testnet.bscscan.com/tx/0xee6f76984f07a9aa3966a9656fdbd35652462471f85020d9c65bfe6fe6dc4393), [2](https://testnet.bscscan.com/tx/0x8e280c81a42202ea1de300798929d8af228be89fb8e839a1ba9b3a8f4eed0a05), [3](https://testnet.bscscan.com/tx/0x1a8281038dc5f4fa3adb81a9d1e20fcc9cdb5e0b0ee86959f2893f0235c75ba6), [4](https://testnet.bscscan.com/tx/0x5fdc433f0b03fc3b1133d2f7e15f248f104c1729845e3a08c8cb14983fc06a64)). The hub checked each lock, then paid the organizer's hold invoice over the testnet channel. |
| Draw | Committed seed + Bitcoin block 979300, fetched after close: 2 winners. |
| 2 losers | Holds cancelled, so the hub's Fiber payments failed. USDT refunded: [1](https://testnet.bscscan.com/tx/0xb18a862df6c29ec3bda730a3f4c6bc1ede71a2a81348adca2fe76e4b41ff1da8), [2](https://testnet.bscscan.com/tx/0x7f43efed5bd7283f4b2f838d4a78a03d86d74fbc4b2cd2867abaeb02c5cac6e8). |
| Tickets | Two Spore tickets minted on CKB testnet: [#1](https://testnet.explorer.nervos.org/transaction/0xee7d2ba6f749381293e5005b0bd6ea1b38371c60be04260f434eca235fd19457), [#2](https://testnet.explorer.nervos.org/transaction/0x9ea3cb2302c374b2ab7c6778953d3550f090c2564e5c4f39dc575fe443f9135f). |
| Winner claims | The buyer claimed ticket #1 with their secret ([claim](https://testnet.explorer.nervos.org/transaction/0x1b7ec0eaa34cf0661a287cf200100965181d12031a8152c7dde733baa76d5c49)). The engine read the secret off that transaction and settled the Fiber hold. The hub got the same secret back from its Fiber payment and claimed the USDT ([claim](https://testnet.bscscan.com/tx/0x7ac16f6116e506f9f9021060491116517b54b9dfe3e3e120a1ca4672917b81ea)). The buyer's key now owns Spore `0xee1406fb…`. |
| No-show | Ticket #2 came back to the organizer after 10 blocks, the hold was cancelled, and the USDT was refunded ([refund](https://testnet.bscscan.com/tx/0x6cbb29ced0f726087a703e73491a955507c2715a88d885c667a509aec4d92fec)). |
| Money | Organizer channel +10 CKB (one price). Buyer wallet 950 → 925 USDT (exactly 1 of 4 prices). Hub +25 USDT. No USDT left locked. |

**Cost note, and the fix.**
- A Spore ticket that carries the full SVG design holds 5,299 CKB of cell capacity. That is about $7.70 at $0.00145 per CKB.
- The capacity moves to the buyer with the ticket, so the organizer pays it for every ticket sold. On a 14.77 USDT ticket, that is half the price.
- Tickets now store a small record by default: the drop, the ticket number and the sha256 of the design. That costs 363 CKB (about $0.53, 93% less). The design is served off chain, and anyone can check it against the hash.
- Measured with `npm run ticket:cost`: [record](runs/2026-12-08-ticket-cost.json). Code: [src/studio/ticket-record.ts](../src/studio/ticket-record.ts).
- `npm run proof:11 -- svg` reruns the proof with the full design on chain, as in the run above.

## Proof 12: check-in gives the ticket's CKB back to the organizer

**Question.** Every ticket locks CKB on chain, paid by the organizer. Can the gate give that CKB back, so an attended ticket costs only fees?

**How.**
- The organizer mints one ticket as the small record, on the public CKB testnet.
- The buyer claims it with their secret.
- At the gate, the buyer's app signs a check-in. It destroys (melts) the ticket and sends its CKB to the organizer.
- The gate checks it against the rules in [src/gate/checkin.ts](../src/gate/checkin.ts), then submits it:
  - it uses this ticket;
  - the ticket does not survive;
  - at least the ticket's CKB, less 0.001 CKB, goes to the organizer.

Script: [scripts/proofs/p12-checkin-testnet.ts](../scripts/proofs/p12-checkin-testnet.ts).

**Result (2026-12-08): pass, 8 of 8 checks.** [Run record](runs/2026-12-08-p12-checkin-testnet.json).

| Step | Outcome |
|---|---|
| Mint | The organizer locked 368 CKB in the ticket ([mint](https://testnet.explorer.nervos.org/transaction/0xd914736a79702c37aab7a911ffb8f0ee822fdb68970e54f66bfd16350e29d4d3)) |
| Claim | The buyer claimed it with their secret ([claim](https://testnet.explorer.nervos.org/transaction/0x160a8b0b0d2bb8185856fdd95df4ce0d1f1ce70122d6fef8aac806a269228062)) |
| Attack | The organizer tried to destroy the buyer's ticket. Refused by the chain: the buyer's lock failed validation (`Inputs[0].Lock`, error -2). Only the holder can check in |
| Check-in | The gate's rules passed. The ticket was destroyed and 367.999 CKB went to the organizer ([check-in](https://testnet.explorer.nervos.org/transaction/0x6d968f835acd365b24fee8a5ccbf62afa5e7ff5fbde1002fc025ad851fda2e15)) |
| Twice? | The ticket no longer exists on chain, and the gate turns away a ticket it has already admitted |
| Net cost | Organizer wallet: 99867.99728469 → 99499.99727217 after mint → 99867.99626572 after check-in. **Net cost 0.001 CKB** |

**What we learned.** The first run's attack was refused, but for the wrong reason: the forged transaction was missing the code for the buyer's lock, so the lock never ran. The script now adds that code, so the refusal comes from the lock itself.

## Proof 13: paying by address, with no wallet connected

**Question.** Many buyers keep USDT on an exchange and can't connect a wallet. Can they pay by sending USDT to an
address, and keep every guarantee?

**How.**
- Each entry gets its own deposit address, computed before anything exists there (CREATE2, [src/hub/deposit.ts](../src/hub/deposit.ts)).
- The buyer sends the price there with a plain transfer, as an exchange withdrawal would.
- Once it is paid in full, the hub creates the deposit ([contracts/evm/Deposit.sol](../contracts/evm/Deposit.sol)). It can only do two things:
  - lock exactly the price in ERC20Swap, for this entry, with refunds to the buyer's address;
  - after the pay window, send everything back.
- In this run, refunds go to a fresh address whose key was thrown away. It stands in for an exchange deposit
  address: it never signs anything.

Script: [scripts/proofs/p13-pay-by-address.ts](../scripts/proofs/p13-pay-by-address.ts).

**Result (2026-12-08): pass, 8 of 8 checks.** [Run record](runs/2026-12-08-p13-pay-by-address.json).

| Case | Outcome |
|---|---|
| Paid exactly | The deposit locked the 25 USDT ([create](https://testnet.bscscan.com/tx/0x305b644b6ca27a3bcb7bb4583cb22105553e8a0b271d7c2f5e60e7c437729ebd)). The hub's checks passed, the same checks as for a connected wallet. The hub then claimed with the secret ([claim](https://testnet.bscscan.com/tx/0x615ddd3fabbf68d52435215ddc9afa21149cd4309540e039aeafc1ea795a8a69)) |
| Paid too much, then lost | The lock took 25 USDT and the extra 1 USDT went straight back. After the draw, the hub refunded the 25 USDT to the buyer's address ([refund](https://testnet.bscscan.com/tx/0xa1f8a675b490103891848cfc24211160bf98a2462a1c9389eb53c5e8bd7cdf53)). The buyer signed nothing |
| Paid too little | The deposit refused to lock ("deposit: not paid in full"). After the pay window, all 24 USDT went back ([return](https://testnet.bscscan.com/tx/0x5b4210227c2b3af9e7356dce8c6e0c061d994653496c0ea249f33a7e5bd203d0)) |
| Paid twice | A second 1 USDT sent to a used deposit address was swept back ([sweep](https://testnet.bscscan.com/tx/0x482a21641ae6f7781ddf166e8e54ce61e67ac4fa0eafb1291edbc239b24b1705)) |
| Left behind | 0 USDT at any deposit address |

**What we learned.** The first run reported the underpayment refusal as just "Error". Solidity's `require` message
comes back as `Error(string)`, so the BSC helper now returns the message itself.

## Proof 14: paying in CKB

**Question.** A buyer who holds CKB (for example, bought on Binance and withdrawn to their own wallet) pays in CKB.
Do they keep every guarantee a USDT buyer has?

**How.** The buyer sends CKB to their entry's own address. That address is Stubb's HTLC lock
([contracts/ckb](../contracts/ckb/)) with the roles of a ticket reversed: the hub may claim it only with the
buyer's secret, and it goes back to the buyer otherwise. The hub checks the cell, then pays the organizer's
Fiber hold ([src/hub/ckb-leg.ts](../src/hub/ckb-leg.ts), [src/hub/ckb-chain.ts](../src/hub/ckb-chain.ts)).
The amount is the ticket and the 3% guarantee in USDT, at the live CKB price, rounded up to a whole CKB.
A 1-ticket drop, 3 entries; one pays 10 CKB short. Script: [scripts/proofs/p14-ckb-pay-testnet.ts](../scripts/proofs/p14-ckb-pay-testnet.ts).

**Result (2026-12-09): pass, 9 of 9 checks.** [Run record](runs/2026-12-09-p14-ckb-pay-testnet.json).
CKB was $0.00131876, so 2.06 USDT was 1563 CKB.

| Step | Outcome |
|---|---|
| Entries | Three plain transfers ([1](https://testnet.explorer.nervos.org/transaction/0xd811f57e11342fa47299cc189bd12705c88465675c1c46465e21c0c82bd06d44), [2](https://testnet.explorer.nervos.org/transaction/0x2754e424c2bda934027126572249a48c2b6542a3eecd87179ebb52f125a1b25e), [3, 10 CKB short](https://testnet.explorer.nervos.org/transaction/0x30281597b0151761fa2de2b5df9fe7783574a5098a8bc36ab7ac7904edf3b55c)) |
| Short payment | The hub never paid the organizer for it and sent all of it back at once ([refund](https://testnet.explorer.nervos.org/transaction/0x15ff6202439d3484a46e8f836576a0f753582d1db96b9b208c7da3666cfa7643)) |
| Attacks, refused on chain | Someone with the secret claims for the hub but keeps most of the CKB: exit 12. The buyer takes the CKB back early, without the hub: exit 11. The hub consents to a refund but sends it to the organizer: exit 9 |
| Loser | CKB back in full at once, with the hub's consent ([refund](https://testnet.explorer.nervos.org/transaction/0x5225f6aa6791a2040e2c64561a349411d5a666289bb7dd303dc4707c19cf2e06)) |
| Winner | Claimed the ticket ([claim](https://testnet.explorer.nervos.org/transaction/0x31c75f228666c89ac41f46667eeb4473e64d76c57391028f3545fcdfffe02ca9)); the organizer was paid over Fiber; the hub claimed the whole cell with the secret ([claim](https://testnet.explorer.nervos.org/transaction/0xdb6a7cf19f0418f803ff373e76390e24848bdad174c179d9dbc2a7e9e1545d65)) |

**What we learned.**
- The lock checked who receives a claim, not how much. Anyone who learned the secret (route nodes see it
  when the Fiber payment settles) could send the recipient a minimal cell and keep the rest. For a ticket that
  was a few hundred CKB; for a payment it is the whole price. The lock now requires the recipient to get the
  whole cell, less at most 0.001 CKB of fee, and 6 new rule tests cover it (19 in all).
- Losers must get their CKB back in seconds, not after the timeout. The lock now accepts an early refund when
  the claimer spends a cell of its own in the same transaction; even then the refund must go to the buyer in full.
- The first run stopped after one entry because CKB's price had fallen and the test buyer was short. Proofs now
  fund from the live quote; `npm run testnet:reclaim` returns CKB left by an interrupted run to the buyer.
- Exchanges: we have not confirmed that Binance withdraws to CKB's full address format, so the flow is: withdraw
  to your own CKB wallet, then pay.

## The back end on the public testnets

**Question.** Proofs 1–13 drive each part from a script. Does the back end itself (`npm run serve`,
[src/server/](../src/server/)) run a drop with nothing but its HTTP API and background work?

**How.** One 1-ticket drop at 2 USDT, one entry paid from a wallet. Every Stubb step went through the API:
create, enter, close, draw, entry status, organizer report, check-in. The buyer's side (locking USDT, claiming the
ticket, signing the check-in) used the test wallets, as the app will. The drop had a 30-minute entry window; to
save time its close was moved to one minute ahead in the test database and the server restarted on it, which also
showed a restart picking up a held entry. Not a script in the repo: a hand run, recorded below.

**Result (2026-12-08): pass, 9 of 9 checks.** [Run record](runs/2026-12-08-backend-testnet.json).

| Step | Outcome |
|---|---|
| Entry | Buyer locked 2 USDT ([lock](https://testnet.bscscan.com/tx/0x13aace927f1fc524feae064e7792726933f2ef2a052aa0d235b3eb70f629e130)); the hub checked it, then paid the organizer's Fiber hold; the entry showed as held within ~10 s |
| Draw | Organizer closed and drew through the API, with a Bitcoin block fetched after the close |
| Ticket | Minted by the background work ([mint](https://testnet.explorer.nervos.org/transaction/0x32463dce53a07e017b7adfc7b8626505c9ba2e9db9605ccd81008634a8e82329)), claimed by the buyer with their secret ([claim](https://testnet.explorer.nervos.org/transaction/0xe7320a67e83bc99a497ca1f2bf62da41011c7a6354c5d16dab3f458c21130135)) |
| Payout | The organizer's hold settled; the hub learned the secret from Fiber and claimed the USDT ([claim](https://testnet.bscscan.com/tx/0x9ea97f85bc629f6f8f5fcc94677077a672ddf975fbf6eb8a0a4ac01fa4f970b7)). Report: gross 0.8 CKB, Stubb's 2% fee 0.016, organizer net 0.784 |
| Gate | A check-in returning 100 CKB too little was refused; the real one was admitted and melted the ticket ([check-in](https://testnet.explorer.nervos.org/transaction/0x9f90208d8c09b9998d49745ceac8879347a6175b6b361e5e43bda645c4a3ea4a)); a second scan was refused |

**What we learned.** The first check-in was refused: the gate built its rule from the ticket's mint cell, because
the CKB client's cache still listed it after the buyer's claim spent it. The gate now asks the node whether each
cell is live and drops spent ones from the cache ([src/tickets/ckb-testnet.ts](../src/tickets/ckb-testnet.ts)).
