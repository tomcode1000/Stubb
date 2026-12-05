# Proofs

Before building the product, each thing Fairlock depends on is tested on a real Fiber network.
A proof is a script in [scripts/proofs/](../scripts/proofs/), run against the local devnet
([devnet/fairlock.yml](../devnet/fairlock.yml): buyer -> hub -> organizer, Fiber **0.10.1**).
Every run is saved as dated JSON in [docs/runs/](runs/). Nothing in a run record is edited by hand.

Rerun any proof yourself:

```bash
npm install
npm run devnet:up      # needs Docker; about 2 minutes
npm run proof:1        # or proof:2 ... proof:5
```

| # | Question | Answer | Run |
|---|---|---|---|
| 1 | Can a buyer-held-secret hold invoice be locked, then cancelled *while held*, or settled? | **Yes, both.** Refund in ~0.2 s, settle in ~0.13 s | [2026-12-05-p1-hold-lock.json](runs/2026-12-05-p1-hold-lock.json) |
| 2 | Can one buyer bid for 10, win 4, and pay for exactly 4? | **Yes.** 10 held in 0.95 s; settle 4 + cancel 6 in 0.64 s; paid exactly 4 x price + fees | [2026-12-05-p2-tranches.json](runs/2026-12-05-p2-tranches.json) |
| 3 | Can 500 entries be held at once and all refunded together? | **Yes, with 8 channels.** One channel path holds 64. 500 held in 25 s; all 500 refunded in 40 s, every shannon back | [default](runs/2026-12-05-p3-mass-refund-default-channels.json), [8 channels](runs/2026-12-05-p3-mass-refund-eight-channels.json) |
| 4 | How long can a hold last? | to do | |
| 5 | Spore ticket under a sha256 HTLC lock on CKB, claimed by the preimage | to do | |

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
  Fairlock depends on this, so it is the first thing to rerun after any Fiber upgrade.
- Channel balances update a moment *after* the payment reports its final status. Anything that shows
  a buyer their balance must wait for the commitment, not trust the first read (see `balancesWhen`).

---

## Proof 2: tranches (bid 10, win 4)

**Why it matters.** Real buyers want more than one ticket: a promoter's table, a family, a fund's
allocation in a token sale. If a buyer asks for 10 and the draw gives them 4, the usual answer is
"take all 10, refund 6 later", which is exactly the float organizers keep and buyers chase.
Fairlock splits a bid into **tranches**: one hold payment per ticket, each with its own secret.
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
twice: on the normal devnet, then on [fairlock-wide.yml](../devnet/fairlock-wide.yml), which has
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
  that opens channels with a higher limit. Fairlock's hosted organizer accounts get this from the LSP;
  the drop page refuses to open more entries than the organizer's channels can hold.
- **Refunds are fast, but not free at scale.** One refund takes ~0.2 s (proof 1). 500 at once took
  40 s here, where **one** laptop node plays all 500 buyers through one hub. In a real drop each buyer
  has their own channel, so the load spreads, but we only claim what we measured: *a 500-entry drop's
  losers were all refunded within 41 s, to the shannon.*
- **The organizer's own server is a bottleneck before Fiber is.** At 500 parallel calls the node's RPC
  answered `Too many connections`; the client now caps calls in flight and retries
  ([rpc.ts](../src/fiber/rpc.ts), 6 tests).
