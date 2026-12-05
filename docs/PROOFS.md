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
| 2 | Tranches: settle 4 of 10, cancel 6 | to do | |
| 3 | 500 concurrent holds, then mass refund | to do | |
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
  Fairlock depends on this, so this proof runs in CI against the devnet before each release.
- Channel balances update a moment *after* the payment reports its final status. Anything that shows
  a buyer their balance must wait for the commitment, not trust the first read (see `balancesWhen`).
