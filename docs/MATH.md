# The maths behind Stubb

Each section is a rule the product follows, how we got it, and what it rests on: our measurements
[M] or outside sources [R] (see [REFERENCES.md](REFERENCES.md)).

## 1. Why the buyer's secret is safe

The secret `S` is 32 random bytes; Fiber and the ticket lock only ever see `H = sha256(S)`.

- Guessing `S` from `H` takes about 2^256 tries. A quantum computer running Grover's algorithm needs about
  2^128, still out of reach. This is why the money path does not depend on signatures being quantum-safe
  ([DECISIONS.md](DECISIONS.md) §5).
- Two buyers picking the same secret by chance: with a million entries the odds are about
  (10^6)^2 / 2^257, effectively zero. The draw also rejects duplicate entries outright.

## 2. How long an entry can be held

Measured on Fiber 0.10.1 [M4]: the node accepts holds from **2 h 40 min** (9,600,000 ms) upward, and
through one hub the longest payable hold is **328 h**. The hub's per-hop delta is 4 h, and
336 h − 2 × 4 h = 328 h, so the budget appears to be 14 days minus 4 h for each hop including the last.
We have only measured one hub, so we use the measured number, not the formula, for anything beyond it.

**Rule.** `hold = entry window + draw buffer + 4 h × (hops + 1)`, refused if it falls outside
`[2 h 40 min, 328 h]` for a one-hub route.

*Example:* a party presale open 48 h, drawn within 2 h, through one hub: 48 + 2 + 8 = **58 h**. Fits.
A 15-day presale does not: it must close and reopen.

## 3. How many channels a drop needs

Measured [M3]: one channel path held **64** entries at once; the 65th found "no path". With 8 parallel
channels, 500 entries were held.

**Rule.** `channels = ceil(open entries / 64)` and inbound liquidity `≥ open entries × (price + routing fee)`.

*Example:* 500 open entries at 2 CKB: ceil(500 / 64) = **8 channels**, and 500 × 2.002 = **1,001 CKB**
inbound, which is exactly what proof 3 held. The routing fee is 0.1% of the amount (0.01 CKB on 10 CKB [M1]).

## 4. The draw is fair, and the organizer can't steer it

Code: [src/drop/draw.ts](../src/drop/draw.ts) (14 tests).

- **Each entry wins with probability k / n** (k tickets, n entries). Winners are a partial Fisher–Yates
  shuffle driven by `sha256(drawSeed | counter)`. To pick a number below `n` without bias, values at or
  above `2^64 − (2^64 mod n)` are thrown away and redrawn; the chance of a redraw is below n / 2^64,
  so it almost never happens. Test: over 4,000 draws, 10 entries each win close to 30% of 3-of-10 draws
  (chi-square below the 1% critical value, 21.67).
- **The organizer can't choose the seed after seeing entries**, because `sha256(seed)` is published first.
- **They can't grind seeds or entries**, because the entry list is frozen and hashed at close and the
  Bitcoin block hash it is mixed with doesn't exist yet.
- **They can't profit by hiding a bad result**: if the seed isn't revealed, the drop is cancelled and
  every entry refunded.

*Example:* 500 tickets, 5,556 entries: each entry has a 500 / 5,556 = **9.0%** chance.

## 5. Bots and scalpers: what a draw can and can't do

Let `k` = tickets, `h` = human entries, `b` = bot entries, `m` = resale margin per ticket,
`p` = price, `r` = bots' cost of capital per year, `t` = hold time.

| Quantity | Formula | 500 tickets, 5,000 humans, b = 556 (10%), m = $135.85, p = $25, 24 h, r = 10% |
|---|---|---|
| Expected bot tickets under the draw | `k × b / (h + b)` | 50.0 (simulated: 50.4 [M6]) |
| Expected scalper profit | `that × m` | about $6,800 |
| Bots' cost of keeping all entries held | `b × p × r × t / 8760` | **$3.81** |
| Non-refundable entry fee where botting breaks even | `k / (h + b) × m` | **$12.23** |
| Uniform-price auction clearing price | `p + m` when enough fans value it that high | $160.85, scalper margin about 0 |

So the hold makes bots *visible* (each entry is a locked payment) but not *expensive*, and an entry fee
big enough to stop them would cost fans half the ticket price. Only pricing removes the margin. That is
why the core targets trust, not bots, and the auction mode comes after it. Real auctions cut the margin
from $135.85 to $19.49 rather than to zero [R7]. Full results: [EVAL.md](EVAL.md).

## 6. Order of the three timeouts (pay with USDT, after the core)

One secret, three ledgers ([PLAN.md](../PLAN.md) §4a): the ticket claim deadline `T1` on CKB, the Fiber
hold expiry `T2`, and the USDT refund time `T3` on BSC.

**Rule.** `T1 + margin1 ≤ T2` and `T2 + margin2 ≤ T3`.

- If the buyer claims the ticket at the last moment before `T1`, `S` becomes public on CKB; the organizer
  needs `margin1` to see it and settle on Fiber before `T2` (settling took 132 ms [M1]; seeing the claim is
  bounded by CKB block time and our polling).
- Once the organizer settles, the hub learns `S` and needs `margin2` to claim the USDT before the buyer's
  refund opens at `T3`.
- `T2` itself is capped by section 2 (328 h through one hub).

## 7. What a ticket costs on chain

A CKB cell must hold at least as many CKB as its size in bytes, and that CKB comes back when the cell is
destroyed. Our devnet ticket [M5]:

| Part | Bytes |
|---|---|
| Capacity field | 8 |
| Lock (code hash 32, hash type 1, args 104) | 137 |
| Type (code hash 32, hash type 1, args 32) | 65 |
| Data (16-byte amount + 48-byte label) | 64 |
| **Total** | **274 → at least 274 CKB locked per ticket** |

That CKB is locked, not spent: it is recoverable after the event.

**Measured on testnet with a real Spore [M8]:** a ticket carrying the full 5,044-byte design locked
**5,292 CKB** (data 5,081 bytes: the design plus 37 bytes of Spore fields; lock 137; type 65; capacity 8;
plus 1 CKB we add so the ticket can pay its own move fee). For a 500-ticket drop that is about 2.6M CKB,
so the design is stored **once per drop** in a Spore cluster, and each ticket holds only its number and a
reference: a few hundred CKB per ticket, to be measured when the cluster version is built.

## 8. Unit economics per ticket (assumptions marked)

| Item | Value | Basis |
|---|---|---|
| Stubb fee | 2% of settled tickets only; losing entries pay nothing | **Assumption**, set below Tix Africa's 8% + ₦100 [R11] |
| On a $25 ticket | $0.50 to Stubb | Arithmetic |
| Routing fee | 0.1%, $0.025, paid by the buyer, goes to route nodes | Measured [M1] |
| Refunds | Free to everyone; a cancelled hold moves no money | Measured [M1, M3] |
| CKB locked per ticket | at least 274 CKB, recoverable | Section 7 |
| Organizer liquidity | inbound ≥ open entries × price | Section 3 |

Revenue and market size are in [MARKET.md](MARKET.md).
