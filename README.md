# Fairlock

![tests](https://img.shields.io/badge/tests-58%20passing-brightgreen)
![proofs](https://img.shields.io/badge/devnet%20proofs-5%20of%205%20pass-brightgreen)
![Fiber](https://img.shields.io/badge/Fiber-0.10.1-blue)
![CKB](https://img.shields.io/badge/CKB-L1%20ticket%20lock-blue)

**Fair drops for tickets and launches, settled on Fiber Network.** Enter with a lock, not a payment:
lose and your money comes back in a fraction of a second; win and the ticket and the payment swap
atomically, by one secret only you hold.

> Status: **proving the base (Dec 5, 2026).** The five things Fairlock depends on are tested on a real
> Fiber 0.10.1 network and a CKB devnet chain. The product (drop pages, Studio, gate) is next.
> Built for the *Show Me the Use Case: Fiber Network Product Hackathon*.

Demo video: _coming_ · Live demo: _coming_ · Plan: [PLAN.md](PLAN.md) · How we got here: [docs/DECISIONS.md](docs/DECISIONS.md)

## For judges: every claim, with its evidence

| Claim | Evidence |
|---|---|
| An entry is a Fiber hold invoice on the **buyer's** secret: held, then cancelled (refund in 217 ms) or settled (132 ms) | [Proof 1](docs/PROOFS.md#proof-1-lock-then-cancel-or-settle) · [run record](docs/runs/2026-12-05-p1-hold-lock.json) · [script](scripts/proofs/p1-hold-lock.ts) |
| Bid for 10, win 4, pay for exactly 4: settle 4 and cancel 6 together in 642 ms | [Proof 2](docs/PROOFS.md#proof-2-tranches-bid-10-win-4) · [run record](docs/runs/2026-12-05-p2-tranches.json) · [planner](src/drop/tranche.ts) |
| 500 entries held at once and all refunded to the shannon (8 channels; one channel holds 64) | [Proof 3](docs/PROOFS.md#proof-3-500-entries-held-at-once-then-a-mass-refund) · [1 channel](docs/runs/2026-12-05-p3-mass-refund-default-channels.json) · [8 channels](docs/runs/2026-12-05-p3-mass-refund-eight-channels.json) |
| A hold can last from 2 h 40 min to 13.7 days through one hub (measured, not the documented 16 h to 14 d) | [Proof 4](docs/PROOFS.md#proof-4-how-short-and-how-long-a-hold-can-be) · [run record](docs/runs/2026-12-05-p4-hold-length.json) |
| One secret claims the ticket on CKB L1 **and** settles the Fiber payment; 6 theft attempts refused on chain | [Proof 5](docs/PROOFS.md#proof-5-one-secret-settles-the-payment-and-claims-the-ticket) · [run record](docs/runs/2026-12-05-p5-ticket-htlc.json) · [lock](contracts/ckb/htlc-logic/src/lib.rs) |
| Tests: 45 TypeScript + 13 Rust lock-rule tests, each listed and linked | [docs/TESTS.md](docs/TESTS.md) · [summary](docs/assets/test-summary.json) · [CI](.github/workflows/ci.yml) |
| Pay with USDT: three-leg atomic swap (BSC -> Fiber -> CKB) | _to build (PLAN.md §4a)_ |
| The draw is publicly verifiable | _to build_ |
| Fairness: scalper profit under first-come, draw and auction | _to build (docs/EVAL.md)_ |

## What is live, and what is not

| Part | Status |
|---|---|
| Hold invoices, cancel, settle, tranches, mass refund | **Real**, on a local Fiber 0.10.1 network (3 nodes, routed through a hub) |
| Ticket HTLC lock | **Real** CKB script, deployed and exercised on a local CKB devnet chain |
| The ticket itself | **Stand-in**: a cell typed by the devnet's `simple_udt`, because Spore isn't on the devnet. Real Spore on testnet: to do |
| Testnet / mainnet | Not yet |
| Drop pages, Studio, gate, USDT and exchange payments | Not built yet |

## Run it yourself

Needs Node 22, Docker, and (for the lock) Rust with the `riscv64imac-unknown-none-elf` target.

```bash
npm install
npm test                  # 45 TypeScript tests
npm run contract:test     # 13 lock-rule tests (Rust)
npm run devnet:up         # local Fiber 0.10.1 network + CKB chain (about 2 minutes)
npm run proof:1           # ... through proof:5; each writes docs/runs/<date>-<proof>.json
```

Proof 3's 500-entry run uses the 8-channel network: `npx tsx scripts/devnet.ts up devnet/fairlock-wide.yml`.

## Layout

| Path | What it is |
|---|---|
| [src/fiber/](src/fiber/) | Typed Fiber RPC client, buyer secrets, hex helpers |
| [src/drop/](src/drop/) | Drop logic: tranche bids (the draw and auction come next) |
| [src/ckb/](src/ckb/) | Ticket lock args, `since` values |
| [contracts/ckb/](contracts/ckb/) | The ticket HTLC lock: rules (`htlc-logic`) and the on-chain binary (`htlc-lock`) |
| [scripts/proofs/](scripts/proofs/) | The five proofs |
| [devnet/](devnet/) | Devnet topologies |
| [docs/](docs/) | [PROOFS](docs/PROOFS.md), [DECISIONS](docs/DECISIONS.md), [TESTS](docs/TESTS.md), [runs](docs/runs/), [SUBMISSION](docs/SUBMISSION.md) |
