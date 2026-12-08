/**
 * Proof 10: the whole Stubb flow in one run, with buyers paying in USDT.
 *
 * A 2-ticket drop gets 4 entries. Each entry is paid in USDT on the public BSC testnet: the buyer locks
 * 25 Test USDT under the hash of their own secret, the hub checks the lock, then pays the organizer's
 * Fiber hold invoice for that hash (local devnet, Fiber 0.10.1, in CKB as the stand-in for RUSD).
 * The drop engine runs the sale:
 * - close, then a verifiable draw (committed seed + a Bitcoin block fetched after close);
 * - 2 losers: their holds are cancelled, the hub's Fiber payments fail, and the hub signs an
 *   instant USDT refund for each;
 * - 2 winners get a ticket minted under the ticket lock on the devnet CKB chain;
 * - 1 winner claims the ticket, which reveals their secret on chain. The engine reads it and settles
 *   the Fiber payment; the hub's payment returns the same secret, and the hub claims the USDT with it;
 * - 1 winner never claims: the engine takes the ticket back, the hold is cancelled, the USDT is refunded.
 * Checks: the organizer was paid exactly 1 price, the buyer spent exactly 1 price of USDT, the hub
 * gained exactly 1 price, no USDT is left locked, and the drop ends in phase "done".
 * One BSC test wallet makes all four USDT payments (each entry still has its own secret and CKB key).
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { ccc } from "@ckb-ccc/core";
import { formatEther, formatUnits, parseEther } from "viem";
import { commitSeed } from "../../src/drop/draw.js";
import { DropEngine } from "../../src/drop/engine.js";
import { fiberPort, INVOICE_EXPIRY_SECONDS } from "../../src/drop/fiber-port.js";
import { ckb, type Hex } from "../../src/fiber/hex.js";
import { waitFor } from "../../src/fiber/rpc.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { minTimelock, type LockPolicy, type UsdtLock } from "../../src/hub/usdt-leg.js";
import { balanceOf, blockTimeSec, buyerAccount, buyerLocks, chain, contracts, fundBuyer, hubAccount, hubClaims, isLocked, refundNow, tx, USDT } from "./bsc.js";
import { committed, DEVNET_TREASURY_KEY, devClient, mine } from "./ckb-devnet.js";
import { DevnetTickets } from "./devnet-tickets.js";
import { balances, balancesWhen, bitcoinTip, nodes, paymentStatus, runProof, saveRun, today } from "./lib.js";

const ENTRIES = 4;
const TICKETS = 2;
const PRICE_FIBER = ckb(10);
const PRICE_USDT = 25n * USDT;
const MARGIN_SEC = 1_800;
const MIN = 60_000;
const DROP = "usdt-drop-1";


async function main() {
  // USDT side: contracts (reused from proof 9) and a funded test buyer.
  const { token, swap } = await contracts();
  const hub = hubAccount.address;
  const buyer = buyerAccount.address;
  const setupTxs = await fundBuyer(token, swap, BigInt(ENTRIES) * PRICE_USDT, parseEther("0.0001"));
  const usdtStart = { buyer: await balanceOf(token, buyer), hub: await balanceOf(token, hub) };
  const bt = await blockTimeSec();

  // CKB side: deploy the ticket lock on the devnet chain; the organizer is the devnet's public treasury key.
  const { client, udtDep } = await devClient();
  const organizer = new ccc.SignerCkbPrivateKey(client, DEVNET_TREASURY_KEY);
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  const binary = readFileSync("contracts/ckb/build/htlc-lock");
  const deploy = ccc.Transaction.from({ outputs: [{ lock: organizerLock }], outputsData: [ccc.hexFrom(binary)] });
  await deploy.completeInputsByCapacity(organizer);
  await deploy.completeFeeBy(organizer, 1000);
  const deployHash = await organizer.sendTransaction(deploy);
  await committed(deployHash);
  const tickets = new DevnetTickets(client, organizer, organizerLock, ccc.hashCkb(binary), ccc.CellDep.from({ outPoint: { txHash: deployHash, index: 0 }, depType: "code" }), udtDep, 4);

  const engine = new DropEngine(fiberPort(nodes.organizer), tickets);
  const seed = ccc.hexFrom(randomBytes(32)) as Hex;
  const organizerStart = await balances(nodes.organizer);
  engine.create({
    id: DROP,
    name: "Detty Beach Night (USDT, devnet)",
    price: PRICE_FIBER,
    tickets: TICKETS,
    timing: { entryWindowMs: 120_000, drawBufferMs: 10 * MIN, claimWindowMs: 10 * MIN, settleMarginMs: 10 * MIN },
    channels: 1,
    seedCommitment: commitSeed(seed),
  });
  const holdSec = engine.get(DROP).holdMs / 1000;

  // Entries: each buyer has their own secret and CKB key; they pay in USDT, the hub pays the Fiber hold.
  const entries: Array<{ secret: ReturnType<typeof newBuyerSecret>; ckbLock: ccc.Script; usdt: UsdtLock; lockTx: Hex }> = [];
  for (let i = 0; i < ENTRIES; i++) {
    const secret = newBuyerSecret();
    const ckbLock = (await new ccc.SignerCkbPrivateKey(client, ccc.hexFrom(randomBytes(32))).getRecommendedAddressObj()).script;
    const invoice = await engine.enter(DROP, { paymentHash: secret.paymentHash, buyerLockHash: ckbLock.hash() as Hex });
    const policy: LockPolicy = { token, hub, amount: PRICE_USDT, currentBlock: await chain.getBlockNumber(), blockTimeSec: bt, fiberHoldSec: holdSec + INVOICE_EXPIRY_SECONDS, marginSec: MARGIN_SEC };
    const usdt: UsdtLock = { preimageHash: secret.paymentHash, amount: PRICE_USDT, token, claimAddress: hub, refundAddress: buyer, timelock: minTimelock(policy) + 20n };
    const lockTx = await buyerLocks(swap, usdt, policy); // the hub checks the lock before paying
    await nodes.hub.sendPayment(invoice);
    entries.push({ secret, ckbLock, usdt, lockTx });
  }
  await waitFor(async () => {
    await engine.refresh(DROP);
    return engine.get(DROP).entries.every((e) => e.state === "held") || undefined;
  }, 30_000, 250);

  // Close, then draw with the newest Bitcoin block.
  await new Promise((r) => setTimeout(r, Math.max(0, engine.get(DROP).closesAt - Date.now() + 100)));
  const listHash = await engine.close(DROP);
  const btc = await bitcoinTip();
  const winners = await engine.draw(DROP, seed, btc.hash);
  const byHash = (h: Hex) => entries.find((e) => e.secret.paymentHash === h)!;

  // Losers: Fiber refunds the hub, and the hub refunds the buyer's USDT at once.
  const losers = entries.filter((e) => !winners.includes(e.secret.paymentHash));
  const loserRefunds = [];
  for (const l of losers) {
    const fiber = await paymentStatus(nodes.hub, l.secret.paymentHash, ["Failed"]);
    loserRefunds.push({ paymentHash: l.secret.paymentHash, fiber: fiber.status, usdtRefundTx: tx(await refundNow(swap, l.usdt)) });
  }

  // Winners get tickets.
  await engine.advance(DROP);
  const won = engine.get(DROP).entries.filter((e) => e.state === "ticket").sort((a, b) => a.ticketNo! - b.ticketNo!);
  const [claimer, noShow] = won.map((e) => ({ entry: e, buyer: byHash(e.paymentHash) }));

  // The claimer takes their ticket, revealing the secret on CKB; the engine settles; the hub learns it from Fiber.
  const claimTx = await client.sendTransaction(tickets.spend(claimer!.entry.ticketRef!, claimer!.buyer.ckbLock, claimer!.buyer.secret.preimage));
  await committed(claimTx);
  await engine.advance(DROP);
  const hubPayment = await paymentStatus(nodes.hub, claimer!.buyer.secret.paymentHash, ["Success", "Failed"]);
  const learned = hubPayment.payment_preimage;
  if (hubPayment.status !== "Success" || learned !== claimer!.buyer.secret.preimage) throw new Error("the hub's Fiber payment did not return the winner's secret");
  const usdtClaimTx = await hubClaims(swap, claimer!.buyer.usdt, learned);

  // The no-show: the ticket comes back, the hold is cancelled, the USDT is refunded.
  await mine(tickets.timeoutBlocks + 2);
  const final = await engine.advance(DROP);
  const noShowFiber = await paymentStatus(nodes.hub, noShow!.buyer.secret.paymentHash, ["Failed"]);
  const noShowRefundTx = await refundNow(swap, noShow!.buyer.usdt);

  const organizerEnd = await balancesWhen(nodes.organizer, (b) => b.local === organizerStart.local + PRICE_FIBER);
  const usdtEnd = { buyer: await balanceOf(token, buyer), hub: await balanceOf(token, hub) };
  const stillLocked = (await Promise.all(entries.map((e) => isLocked(swap, e.usdt)))).filter(Boolean).length;
  const checks = {
    dropDone: final.phase === "done" && final.entries.every((e) => !e.error),
    twoWinners: winners.length === TICKETS,
    organizerPaidOnePrice: organizerEnd.local - organizerStart.local === PRICE_FIBER,
    buyerSpentOnePriceOfUsdt: usdtStart.buyer - usdtEnd.buyer === PRICE_USDT,
    hubGainedOnePriceOfUsdt: usdtEnd.hub - usdtStart.hub === PRICE_USDT,
    noUsdtLeftLocked: stillLocked === 0,
    hubLearnedSecretFromFiber: learned === claimer!.buyer.secret.preimage,
  };
  const pass = Object.values(checks).every(Boolean);

  const record = {
    proof: "10",
    question: "Does a whole drop work when every buyer pays in USDT: held, drawn, losers refunded in USDT, the winner's ticket claim paying the organizer and releasing their USDT to the hub, and a no-show refunded?",
    date: today(),
    network: { fiber: `${(await nodes.organizer.nodeInfo()).version} devnet (hub -> organizer, CKB as the RUSD stand-in)`, topology: "USDT on the public BSC testnet; Fiber and the ticket chain on the local devnet" },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    contracts: { testUsdt: token, erc20Swap: swap },
    drop: { id: final.id, tickets: TICKETS, entries: ENTRIES, price: { usdt: formatUnits(PRICE_USDT, 18), fiberCkb: 10 }, hold_ms: final.holdMs },
    measuredBlockTimeSec: bt,
    setupTxs,
    entries: entries.map((e) => ({ paymentHash: e.secret.paymentHash, usdtLockTx: tx(e.lockTx), blocksLocked: Number(e.usdt.timelock) })),
    draw: {
      seed_commitment: final.seedCommitment,
      revealed_seed: seed,
      entry_list_hash: listHash,
      entries: final.entries.filter((e) => e.state !== "unpaid").map((e) => e.paymentHash).sort(),
      tickets: TICKETS,
      bitcoin_block: { height: btc.height, hash: btc.hash, source: `${btc.source}, fetched after close` },
      draw_seed: final.draw?.drawSeed,
      winners: final.draw?.winners,
    },
    losers: loserRefunds,
    winner_claimed: { ticketNo: claimer!.entry.ticketNo, paymentHash: claimer!.entry.paymentHash, ticketClaimTxCkbDevnet: claimTx, hubFiberPayment: hubPayment.status, usdtClaimTx: tx(usdtClaimTx) },
    no_show: { ticketNo: noShow!.entry.ticketNo, paymentHash: noShow!.entry.paymentHash, ticketTakenBack: true, hubFiberPayment: noShowFiber.status, usdtRefundTx: tx(noShowRefundTx) },
    usdt: { buyerStart: formatUnits(usdtStart.buyer, 18), buyerEnd: formatUnits(usdtEnd.buyer, 18), hubGained: formatUnits(usdtEnd.hub - usdtStart.hub, 18) },
    organizer_channel_change_shannons: (organizerEnd.local - organizerStart.local).toString(),
    hubGasLeftTbnb: formatEther(await chain.getBalance({ address: hub })),
    checks,
    entry_states: final.entries.map((e) => ({ ticket_no: e.ticketNo ?? null, state: e.state })),
    audit_log: final.log,
  };
  console.log(JSON.stringify({ checks, losers: loserRefunds, winner: record.winner_claimed, no_show: record.no_show, usdt: record.usdt }, null, 2));
  console.log(`\nsaved ${saveRun("p10-usdt-drop", record)}`);
  if (!pass) process.exit(1);
}

runProof(main);
