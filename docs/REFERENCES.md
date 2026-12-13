# References

Every fact in these docs that is not ours carries an **R** number below; every number we measured
carries an **M** number pointing to its saved run. `node scripts/check-docs.mjs` (run in CI) fails
if a doc cites an R or M that is not listed here, or if an M file is missing.
Sources were read on 2026-12-05. Where a source is a secondary report, we say so.

## Outside sources (R)

| ID | What we use it for | Source |
|---|---|---|
| R1 | Bots are about 10–50% of entries in Nike SNKRS draws, depending on the launch | Nike, "Inside SNKRS: bot protection", https://www.nike.com/launch/t/inside-snkrs-bot-protection |
| R2 | MegaETH's sale drew about $1.39B of bids for a ~$50M cap (27.8x) | The Block, "MegaETH's public token sale oversubscribed by 27.8x", Oct 2025, https://www.theblock.co/amp/post/376929/megaeths-public-token-sale-oversubscribed-by-27x-auction-officially-closes |
| R3 | A Coldplay Jakarta ticket scam suspect was linked by police to Rp5.1bn (2,268 tickets) | The Star / Asia News Network, "Indonesian police arrest suspect in Coldplay ticket scam", 22 Nov 2023, https://www.thestar.com.my/aseanplus/aseanplus-news/2023/11/22/indonesian-police-arrest-suspect-in-coldplay-ticket-scam |
| R4 | Lagos consumer agency LASCOPA warned Detty December visitors about fake event tickets and booking fraud | Business Post Nigeria (publication date not shown on the page we found), https://businesspost.ng/?p=219234 |
| R5 | Fans with tickets were turned away at BNXN's Lagos concert in December 2025 (overcrowding, not fake tickets) | NotJustOk, "BNXN breaks silence after fans were locked out of Lagos 2025 concert", https://notjustok.com/news/bnxn-breaks-silence-after-fans-were-locked-out-of-lagos-2025-concert/ |
| R6 | Fake bank alerts ("flash fund" apps) hit clubs, lounges and restaurants hardest | ThisDay, "How Not to Fall Prey to Fake Bank Alerts", 28 Jun 2025, https://www.thisdaylive.com/2025/06/28/how-not-to-fall-prey-to-fake-bank-alerts |
| R7 | Ticketmaster auctions cut resale profit from $135.85 (buying at face value) to $19.49 for experienced bidders; mean resale profit $6.07 | Bhave & Budish, "Primary-Market Auctions for Event Tickets", NBER w23770 (AEJ: Micro 2023), https://www.nber.org/papers/w23770 ; figures from the NBER Digest, https://www.nber.org/digest/dec17/performance-ticket-auctions-going-going-gone |
| R8 | NIBSS: ₦25.85bn lost to digital payment fraud in Nigeria in 2025 | Nairametrics, 25 Jul 2026 (secondary report of NIBSS data), https://nairametrics.com/2026/07/25/nigerias-digital-payment-fraud-losses-plunge-50-to-n25-8-billion-but-ai-threats-intensify/ |
| R9 | Lagos reported $71.6M of Detty December 2024 revenue (hotels $44M, short-lets $13M) and over 1.2M visitors; a government-commissioned report, not an audit | Nairametrics, 20 Jan 2025, https://nairametrics.com/2025/01/20/lagos-detty-december-revenue-hits-71-6-million-with-44-million-from-hotels-13-million-from-short-lets |
| R10 | Nigeria's *recorded* live-music ticket sales were about $1M in 2024 (South Africa: $76M): formal ticketing data misses most Lagos events | PwC Nigeria, Entertainment & Media Outlook 2025–2029 (figure as reported in coverage of the report), https://www.pwc.com/ng/en/publications/entertainment-and-media-outlook.html |
| R11 | Tix Africa charges organizers 8% + ₦100 per paid ticket on Naira events | Tix help centre, "How do ticket fees work", https://help.tix.africa/en/article/how-do-ticket-fees-work-wum7kt |
| R12 | Nigeria ranked 6th in Chainalysis' 2025 Global Crypto Adoption Index | Technext, 4 Sep 2025, https://technext24.com/2025/09/04/crypto-nigeria-slips-india-and-u-s-lead/ |
| R13 | Online event ticketing was estimated at $53.4B (Business Research Company) to $85.4B (Mordor Intelligence) in 2025; estimates vary by method | https://www.marketresearch.com/Business-Research-Company-v4006/Online-Event-Ticketing-Global-39784759 ; https://www.mordorintelligence.com/industry-reports/global-online-event-ticketing-market-industry |
| R14 | 533 public token sales in 2025, about 12% trading above issue price; the top five raised about $2.92B | Phemex News (citing Fundraising Digest), https://phemex.com/news/article/2025-sees-533-token-sales-only-12-trading-above-issue-price-50352 ; The Crypto Basic, 25 Dec 2025, https://thecryptobasic.com/2025/12/25/top-five-token-sales-capture-2-92-billion-in-2025/ |
| R15 | Runes generated over $135M in Bitcoin fees in their first week | The Block, Apr 2024, https://www.theblock.co/post/291132/runes-generate-over-135-million-in-fees-in-first-week-on-bitcoin-network |
| R16 | Booking protection sold at checkout by ticketing platforms costs buyers 7–10% of the booking total, depending on region | Easol help centre, "Understand Booking Protection" (Cover Genius), https://support.easol.com/hc/en-gb/articles/23443715512209 |
| R17 | Allianz event ticket protection is reported to cost about 10% of the ticket price (a third-party estimate; Allianz does not publish the rate) | CNBC Select, https://www.cnbc.com/select/event-ticket-insurance-worth-it/ |
| R18 | Paystack charges 1.5% + ₦100 on local Nigerian card payments, capped at ₦2,000 | Paystack pricing, https://paystack.com/pricing |
| R16 | Opening a Stable++ vault requires minting more than 100 RUSD | Stable++ docs, https://stablepp.gitbook.io/stable++/borrowing |
| R17 | Fiber 0.10.1 docs: `final_expiry_delta` "minimal 16 hours, maximal 14 days" (line 694); `cancel_invoice` "only when invoice is in status Open" (line 748) | https://github.com/nervosnetwork/fiber/blob/v0.10.1/crates/fiber-lib/src/rpc/README.md |

## Our measurements (M)

| ID | What it measured | Run record |
|---|---|---|
| M1 | Hold, cancel while held (refund 217 ms), settle (132 ms), routing fee 0.01 CKB on 10 CKB | [runs/2026-12-05-p1-hold-lock.json](runs/2026-12-05-p1-hold-lock.json) |
| M2 | Bid 10, win 4: settle 4 + cancel 6 in 642 ms, paid exactly for 4 | [runs/2026-12-05-p2-tranches.json](runs/2026-12-05-p2-tranches.json) |
| M3 | One channel path holds 64 entries; 8 channels hold 500, all refunded in 40.4 s | [runs/2026-12-05-p3-mass-refund-default-channels.json](runs/2026-12-05-p3-mass-refund-default-channels.json), [runs/2026-12-05-p3-mass-refund-eight-channels.json](runs/2026-12-05-p3-mass-refund-eight-channels.json) |
| M4 | Holds from 2 h 40 min to 328 h through one hub; hub delta 4 h | [runs/2026-12-05-p4-hold-length.json](runs/2026-12-05-p4-hold-length.json) |
| M5 | Ticket lock: six attacks refused on chain; one secret claims the ticket and settles Fiber | [runs/2026-12-05-p5-ticket-htlc.json](runs/2026-12-05-p5-ticket-htlc.json) |
| M6 | Fairness evaluation: bots' tickets and profit under FCFS, draw and auction | [runs/2026-12-05-eval-fairness.json](runs/2026-12-05-eval-fairness.json) |
| M9 | Whole drop through the engine on devnet: 6 entries, 3 tickets, 2 claimed and paid, 4 refunded, organizer +2 x price exactly; draw recomputable | [runs/2026-12-06-p7-drop-devnet.json](runs/2026-12-06-p7-drop-devnet.json) |
| M10 | Whole USDT drop on public testnets only (BSC, Fiber testnet, Spore tickets on CKB testnet): 8 of 8 checks | [runs/2026-12-08-p11-usdt-drop-testnet.json](runs/2026-12-08-p11-usdt-drop-testnet.json) |
| M11 | CKB held by one ticket on testnet: 5,299 with the full design, 363 as the small record | [runs/2026-12-08-ticket-cost.json](runs/2026-12-08-ticket-cost.json) |
| M12 | Check-in destroys the ticket and returns its CKB: 368 locked at mint, net cost 0.001 CKB | [runs/2026-12-08-p12-checkin-testnet.json](runs/2026-12-08-p12-checkin-testnet.json) |
| M14 | Agent CFO: 0 wrong payments in 5,000 worst-case requests (4,745 with no rules); a runaway agent spent 40 CKB in 7 days (no rules: 10,080) | [runs/2026-12-13-eval-cfo.json](runs/2026-12-13-eval-cfo.json) |
| M13 | Paying by address on BSC testnet: deposit locks only for its entry; overpayment, underpayment and double payment returned; refunds need no signature | [runs/2026-12-08-p13-pay-by-address.json](runs/2026-12-08-p13-pay-by-address.json) |
| M8 | Real Spore ticket under the ticket lock on CKB testnet: attacks refused, buyer claims with the secret, unclaimed ticket returns after 10 blocks; 5,292 CKB per full-design ticket | [runs/2026-12-06-p6-testnet-spore.json](runs/2026-12-06-p6-testnet-spore.json) |
| M7 | AI ticket art: 6 of 6 DeepSeek backgrounds valid on the first try, 1,590–3,080 bytes, 2.4–4.0 s | [runs/2026-12-06-studio-design.json](runs/2026-12-06-studio-design.json) |
