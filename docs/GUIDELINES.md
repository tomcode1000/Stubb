# Organiser guidelines: how Stubb follows each one

From the Nervos Community Catalyst registration email (AI do's and don'ts, registration-week talks,
LSP note). Status: **done**, **ongoing** (a habit kept on every change), or **to do** with an owner.

## AI do's and don'ts

| Guideline | How we follow it | Status |
|---|---|---|
| Understand every change you accept | Small modules (largest source file 193 lines, largest proof script 249); every proof script states what it checks at the top. Before submitting, the founder walks through each file and can explain it (see the checklist below). | ongoing |
| Keep the scope focused: one problem, core flow first | Core = create (fixed ticket designs per event kind, optional AI background), enter, draw, claim, gate. USDT, auction and social exports wait until the core runs end to end; exchange mode is cut. | done |
| Keep the code simple; remove unused code and dependencies | Unused helpers removed (commit "Cleanup"). Ten dev dependencies, no runtime ones: TypeScript, tsx, Vitest, Node types, fiber-forge (devnet), CCC and CCC Spore (CKB transactions and tickets), viem and boltz-core (the USDT leg), solc (builds the deposit contract); each is used. One doc per subject: a new topic goes into the doc it belongs to, not a new file. | ongoing |
| Simple, elegant UI; core flow easy to find | The web app follows the founder's screen designs, built from the design brief; the core flow is drop page → pay → result → ticket → gate. | to do (Dec 9–11) |
| Demo runnable locally; full flow verified; mark anything mocked | `npm run devnet:up` + proofs run locally; README "What is real, and what is not" names the ticket stand-in. | done for proofs; repeat for the app |
| Useful README: what, how it uses Fiber, requirements, exact steps, config, limitations | README has exactly those sections, nothing else. | done; **the founder rewrites it in their own words** before submitting |
| Test what matters: main flow and failure cases | Proofs cover held/cancel/settle, partial wins, 500 refunds, hold limits, theft attempts, USDT payments and check-in; unit and rule tests (count on the README badge, list in [TESTS.md](TESTS.md)), including the draw's fairness. | ongoing |
| Run the README commands from a fresh checkout | Done 2026-12-05 for install, tests and lock tests (see below). Repeat on Dec 13 for the whole app. | done once; to do again |
| Don't submit what you can't explain | Same as the first row. | ongoing |
| Don't turn every suggestion into a feature | Core first, extras only when they serve the drop; "Considered and deferred" in DECISIONS.md (e.g. post-quantum). | ongoing |
| Don't assume generated code is correct: verify APIs, errors, security | Every Fiber/CKB behaviour we rely on was checked on a live node, and three docs claims turned out wrong (cancel while held, 16 h minimum, 14 d payable). The lock was attacked on chain. | ongoing |
| Don't stop at a build or screenshot: show it works end to end | Each proof ends in saved run records, not screenshots. The app will get a recorded end-to-end run. | ongoing |
| Don't submit an unreviewed AI-written README; no long intros, repeated claims, nonexistent features | README trimmed to the facts; unbuilt features removed from it. | **founder to rewrite** |
| Quest answers: no unedited AI content | No drafted answers in the repo; the founder writes them. | **founder** |

## Registration-week advice

| Advice | How we follow it | Status |
|---|---|---|
| Start from a real, painful, frequent problem; **talk to customers** | Problem sourced in [MARKET.md](MARKET.md) §2. Customer conversations: message 10 Lagos party promoters and 10 buyers; log every answer in docs/VALIDATION.md. | **to do (founder)** |
| Clear value proposition, benefits not tech | README's first lines say what a buyer gets, not how. | done |
| Product–market fit = users return without rewards | Signals defined in [MARKET.md](MARKET.md) §5 (repeat promoters, repeat buyers, no rebates); measured once live. | defined; measure when live |
| Market size, UX, security, regulation, funding | [MARKET.md](MARKET.md) (TAM/SAM/SOM, every assumption marked), [SECURITY.md](SECURITY.md) (attacks, gaps, questions for a lawyer). | done |
| Build, measure, learn | Proofs changed the design five times (DECISIONS.md §4). | ongoing |
| Investors want **complementary teams, not solo founders** | Add a non-developer co-founder (a Lagos promoter or event marketer) before the submission quest. | **to do (founder)** |
| Revenue model: recurring revenue, margins, CAC | [MARKET.md](MARKET.md) §6–7: revenue lines, cost per ticket, break-even, a three-year scenario, promoter-led acquisition. | done |
| Use CCC for transactions; Spore for assets | CCC builds every CKB transaction in proof 5; real Spore on testnet next. | in progress |

## Fiber LSP

| Note | How we follow it | Status |
|---|---|---|
| No shared public LSP: run your own Fiber service, locally or on a public server | Locally: the fiber-forge devnet. Hosted: our own Fiber testnet node on our server (public testnet nodes running since Dec 8, proof 11). | to do |

## Fresh-checkout test

| Date | Commands | Result |
|---|---|---|
| 2026-12-05, 1st | `git clone` · `npm ci` · `npm test` · `npm run contract:test` · `npm run contract:check` · `npm run proof:1` | Tests passed; **proof 1 hung**: holds left by earlier interrupted runs were still on the devnet. Fixed: every proof now releases leftover holds first (`npm run devnet:release` does it by hand). |
| 2026-12-05, 2nd | same, plus `proof:2`, `proof:4`, `proof:5` | **All pass** (42 + 13 tests, lock check, 4 proofs). Proofs ran against the devnet already running; `devnet:up` itself was not repeated from the clone. |

## Founder's checklist before submitting

- [ ] Can explain, without notes: the buyer's secret, a hold invoice, cancel vs settle, the ticket lock's claim and refund paths, why the lock binds the recipient.
- [ ] Rewrote README and every quest answer in my own words.
- [ ] Talked to promoters and buyers; answers logged in docs/VALIDATION.md.
- [ ] Added a teammate (name and role in README and quest 1).
- [ ] Joined the Build on CKB Telegram group.
- [ ] Ran every README command from a fresh clone.
