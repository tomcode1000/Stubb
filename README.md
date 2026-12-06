# Stubb

![tests](https://img.shields.io/badge/tests-158%20passing-brightgreen)
![devnet proofs](https://img.shields.io/badge/devnet%20proofs-6%20of%206-brightgreen)
![testnet ticket](https://img.shields.io/badge/CKB%20testnet%20ticket-pass-brightgreen)
![Fiber](https://img.shields.io/badge/Fiber-0.10.1-blue)

**Ticket-or-refund checkout for events, on Fiber.** Buyers never send money to a promoter and hope:
their payment is held until they hold a real ticket, or it comes back. The ticket is an on-chain item
claimed with the same secret that pays, so it can't be faked, sold twice or oversold, and there is no
bank alert to forge. When demand beats supply, a draw nobody can rig decides who gets in.

> **Status, Dec 6 2026:** the payment and ticket mechanics are proven on a local Fiber 0.10.1
> network and CKB devnet, a real Spore ticket works under our lock on the **public CKB testnet**
> ([claim tx](https://testnet.explorer.nervos.org/transaction/0xa934e96ef55d1cfa37978230470e617e457650d731447cc07468d794272f87e5)),
> the drop engine has run a whole drop end to end on devnet
> ([proof 7](docs/PROOFS.md#proof-7-a-whole-drop-through-the-drop-engine)), and the ticket designs are built. The drop app (create, enter, gate) is
> being built now. Demo video and hosted page: not yet.
>
> **Name:** Stubb was called Fairlock until Dec 6 2026. Run records from before then
> ([docs/runs/](docs/runs/)) keep the old name, because records are never edited.

## How it uses Fiber

| Step | Fiber / CKB feature | Proven in |
|---|---|---|
| Enter | The buyer makes a secret; the organizer issues a **hold invoice** on its sha256. The money is held, not taken. | [Proof 1](docs/PROOFS.md#proof-1-lock-then-cancel-or-settle) |
| Lose | The organizer **cancels** the held invoice; the buyer is refunded (one in ~0.2 s, 500 in 41 s). | [Proofs 1, 3](docs/PROOFS.md#proof-3-500-entries-held-at-once-then-a-mass-refund) |
| Win some | A bid for 10 is 10 hold invoices; settle the 4 won, cancel 6. | [Proof 2](docs/PROOFS.md#proof-2-tranches-bid-10-win-4) |
| Claim | The ticket sits on CKB L1 under a lock that opens with the same secret. Claiming it reveals the secret; the organizer settles the Fiber payment with it. | [Proof 5](docs/PROOFS.md#proof-5-one-secret-settles-the-payment-and-claims-the-ticket); real Spore on testnet: [proof 6](docs/PROOFS.md#proof-6-a-real-spore-ticket-on-the-public-ckb-testnet) |
| Window | A hold lasts 2 h 40 min to 13.7 days through one hub, so that bounds a drop. | [Proof 4](docs/PROOFS.md#proof-4-how-short-and-how-long-a-hold-can-be) |

Every proof saves its raw results in [docs/runs/](docs/runs/).

## More evidence

| Question | Answer |
|---|---|
| Can the organizer rig the draw? | No: seed committed first, entry list frozen, Bitcoin block mixed in; unbiased, 14 tests. [docs/MATH.md](docs/MATH.md#4-the-draw-is-fair-and-the-organizer-cant-steer-it) |
| Does Stubb stop bots? | It stops *speed* bots, not scalping: bots win their share of entries; only an auction removes resale profit. [docs/EVAL.md](docs/EVAL.md) |
| Can AI design the tickets safely? | Yes, within limits: each event kind has a fixed design (text, barcode, number, stamp drawn by our code); the AI only paints the background, checked against an allow-list. 6 of 6 live briefs valid on the first try [M7]. [docs/STUDIO.md](docs/STUDIO.md) |
| Who is it for, and how big is it? | [docs/MARKET.md](docs/MARKET.md) (TAM/SAM/SOM with every assumption marked) |
| How can it be attacked? | [docs/SECURITY.md](docs/SECURITY.md) |
| Why this design? | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Where does each number come from? | [docs/REFERENCES.md](docs/REFERENCES.md): 17 outside sources, 9 of our runs; CI fails on a broken citation |

## What is real, and what is not

| Part | Status |
|---|---|
| Hold, cancel, settle, tranches, 500-entry refund | **Real**, local Fiber 0.10.1 network (buyer -> hub -> organizer) |
| Drop engine: create, enter, close, draw, mint, settle, refund | **Real**, a whole drop run on the local Fiber network and CKB devnet (proof 7) |
| Ticket lock (Rust, CKB-VM) | **Real**, deployed and attacked on a local devnet and on the **public CKB testnet** |
| The ticket | **Real Spore on CKB testnet**, carrying the Stubb design (proof 6). On the devnet (proof 5) a token-typed cell stands in |
| Drop app, hosted page, Fiber on testnet | Not built yet |

## Requirements

- Node 22 and npm
- Docker (the devnet runs Fiber and CKB in containers)
- For the lock only: Rust stable with `rustup target add riscv64imac-unknown-none-elf`

## Run it

```bash
npm install
npm test                 # 145 TypeScript tests
npm run contract:test    # 13 Rust tests of the ticket lock's rules
npm run devnet:up        # starts 3 Fiber nodes and a CKB chain (about 2 minutes)
npm run proof:1          # then proof:2, proof:4, proof:5, proof:7; each writes docs/runs/<date>-<proof>.json
npm run verify:draw -- docs/runs/2026-12-06-p7-drop-devnet.json   # recompute proof 7's draw
npm run devnet:down
npm run eval:fairness    # fairness evaluation, no devnet needed
npm run docs:check       # every doc link and citation resolves
```

Proof 6 (real Spore ticket on the public CKB testnet, no Docker):

```bash
npm run testnet:wallet   # creates keys/testnet-organizer.key (gitignored) and prints its address
# fund that address at https://faucet.nervos.org, then:
npm run proof:6          # deploys the lock (once), mints, attacks, claims, refunds
npm run testnet:reclaim  # takes back expired tickets left by interrupted runs
```

Proof 3 (500 entries) needs 8 channels per hop:

```bash
npm run devnet:down
npx tsx scripts/devnet.ts up devnet/stubb-wide.yml
npx tsx scripts/proofs/p3-mass-refund.ts 500 eight-channels
```

To rebuild the lock: `npm run contract:build`, then `npm run contract:check` (fails if the binary
contains atomic instructions, which CKB-VM rejects).

## Configuration

The proofs talk to the devnet on these defaults; override them to point at other nodes:

```bash
STUBB_BUYER_RPC=http://127.0.0.1:8300
STUBB_HUB_RPC=http://127.0.0.1:8301
STUBB_ORGANIZER_RPC=http://127.0.0.1:8302
STUBB_CKB_RPC=http://127.0.0.1:8114
```

## Known limitations

- One channel holds at most 64 open entries; bigger drops need more channels (proof 3).
- A drop's entry window must fit in a hold: at most ~13.7 days through one hub (proof 4).
- Stubb relies on cancelling a *held* invoice, which works on Fiber 0.10.1 but the docs say it
  shouldn't. Rerun proof 1 after any Fiber upgrade.
- Stubb guarantees ticket-or-refund, not that the event happens.

## Layout

| Path | What it is |
|---|---|
| [src/](src/) | Fiber client, buyer secrets, tranche bids, verifiable draw, ticket lock args |
| [contracts/ckb/](contracts/ckb/) | Ticket lock: rules (`htlc-logic`) and the on-chain binary (`htlc-lock`) |
| [scripts/proofs/](scripts/proofs/) | The five proofs |
| [src/sim/](src/sim/) | Fairness model used by the evaluation |
| [docs/](docs/) | [PROOFS](docs/PROOFS.md), [EVAL](docs/EVAL.md), [MATH](docs/MATH.md), [MARKET](docs/MARKET.md), [SECURITY](docs/SECURITY.md), [DECISIONS](docs/DECISIONS.md), [REFERENCES](docs/REFERENCES.md), [TESTS](docs/TESTS.md), [runs](docs/runs/) |
| [PLAN.md](PLAN.md) | Build plan and scope |
