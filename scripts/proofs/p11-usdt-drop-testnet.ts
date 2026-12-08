/**
 * Proof 11: proof 10's whole flow on PUBLIC testnets only. Nothing runs on a local devnet.
 *
 * - USDT: the public BSC testnet (Test USDT + Boltz ERC20Swap, as in proofs 9 and 10).
 * - Fiber: Stubb's hub and organizer nodes on the public Fiber testnet (npm run testnet:nodes), joined
 *   by a channel funded on CKB testnet (npm run testnet:channel). Invoices are testnet ("Fibt").
 * - Tickets: real Spores carrying the Stubb ticket design, under the ticket lock on CKB testnet.
 *
 * A 2-ticket drop gets 4 entries paid in USDT. Losers get their USDT back at once; one winner claims the
 * ticket, which pays the organizer over Fiber and releases their USDT to the hub; the other winner never
 * claims, so the ticket returns to the organizer and their USDT is refunded.
 * One BSC test wallet and one CKB test wallet stand in for the four buyers (each entry has its own secret).
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { ccc } from "@ckb-ccc/core";
import { formatEther, formatUnits, parseEther } from "viem";
import { commitSeed } from "../../src/drop/draw.js";
import { DropEngine } from "../../src/drop/engine.js";
import { fiberPort, INVOICE_EXPIRY_SECONDS } from "../../src/drop/fiber-port.js";
import { ckb, type Hex } from "../../src/fiber/hex.js";
import { FiberClient, waitFor } from "../../src/fiber/rpc.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { minTimelock, type LockPolicy, type UsdtLock } from "../../src/hub/usdt-leg.js";
import { SAMPLE_TEXT } from "../../src/studio/samples.js";
import { balanceOf, blockTimeSec, buyerAccount, buyerLocks, chain, contracts, fundBuyer, hubAccount, hubClaims, isLocked, refundNow, tx, USDT } from "./bsc.js";
import { balances, balancesWhen, bitcoinTip, paymentStatus, saveRun, today } from "./lib.js";
import { explorerTx, testnetLockDep, TestnetTickets } from "../../src/tickets/ckb-testnet.js";

const ENTRIES = 4;
const TICKETS = 2;
const PRICE_FIBER = ckb(10);
const PRICE_USDT = 25n * USDT;
const MARGIN_SEC = 1_800;
const TICKET_TIMEOUT_BLOCKS = 10;
const MIN = 60_000;
const DROP = "usdt-drop-testnet-1";

const hubNode = new FiberClient(process.env.STUBB_TESTNET_HUB_RPC ?? "http://127.0.0.1:8401");
const organizerNode = new FiberClient(process.env.STUBB_TESTNET_ORGANIZER_RPC ?? "http://127.0.0.1:8402");

async function main() {
  // USDT side.
  const { token, swap } = await contracts();
  const hub = hubAccount.address;
  const buyer = buyerAccount.address;
  const setupTxs = await fundBuyer(token, swap, BigInt(ENTRIES) * PRICE_USDT, parseEther("0.0001"));
  const usdtStart = { buyer: await balanceOf(token, buyer), hub: await balanceOf(token, hub) };
  const bt = await blockTimeSec();

  // CKB testnet side: the organizer's wallet mints the tickets; the test buyer's wallet receives the claimed one.
  const client = new ccc.ClientPublicTestnet();
  const organizer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  const buyerCkb = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-buyer.key", "utf8").trim());
  const buyerLock = (await buyerCkb.getRecommendedAddressObj()).script;
  const { codeHash, dep } = await testnetLockDep(client, organizer);
  const tickets = new TestnetTickets(client, organizer, organizerLock, codeHash, dep, { kind: "party", text: SAMPLE_TEXT.party, timeoutBlocks: TICKET_TIMEOUT_BLOCKS }, process.argv[2] === "svg" ? "svg" : "record");

  const fiberVersion = (await organizerNode.nodeInfo()).version;
  const engine = new DropEngine(fiberPort(organizerNode, "Fibt"), tickets);
  const seed = ccc.hexFrom(randomBytes(32)) as Hex;
  const organizerStart = await balances(organizerNode);
  engine.create({
    id: DROP,
    name: "Detty Beach Night (testnet)",
    price: PRICE_FIBER,
    tickets: TICKETS,
    timing: { entryWindowMs: 150_000, drawBufferMs: 20 * MIN, claimWindowMs: 20 * MIN, settleMarginMs: 20 * MIN },
    channels: 1,
    seedCommitment: commitSeed(seed),
  });
  const holdSec = engine.get(DROP).holdMs / 1000;

  const entries: Array<{ secret: ReturnType<typeof newBuyerSecret>; usdt: UsdtLock; lockTx: Hex }> = [];
  for (let i = 0; i < ENTRIES; i++) {
    const secret = newBuyerSecret();
    const invoice = await engine.enter(DROP, { paymentHash: secret.paymentHash, buyerLockHash: buyerLock.hash() as Hex });
    const policy: LockPolicy = { token, hub, amount: PRICE_USDT, currentBlock: await chain.getBlockNumber(), blockTimeSec: bt, fiberHoldSec: holdSec + INVOICE_EXPIRY_SECONDS, marginSec: MARGIN_SEC };
    const usdt: UsdtLock = { preimageHash: secret.paymentHash, amount: PRICE_USDT, token, claimAddress: hub, refundAddress: buyer, timelock: minTimelock(policy) + 20n };
    const lockTx = await buyerLocks(swap, usdt, policy); // the hub checks the lock before paying
    await hubNode.sendPayment(invoice);
    entries.push({ secret, usdt, lockTx });
    console.log(`entry ${i + 1}: USDT locked ${tx(lockTx)}, Fiber hold paid by the hub`);
  }
  await waitFor(async () => {
    await engine.refresh(DROP);
    return engine.get(DROP).entries.every((e) => e.state === "held") || undefined;
  }, 120_000, 1_000);

  await new Promise((r) => setTimeout(r, Math.max(0, engine.get(DROP).closesAt - Date.now() + 100)));
  const listHash = await engine.close(DROP);
  const btc = await bitcoinTip();
  const winners = await engine.draw(DROP, seed, btc.hash);
  console.log(`drawn with Bitcoin block ${btc.height}: ${winners.length} winners`);
  const byHash = (h: Hex) => entries.find((e) => e.secret.paymentHash === h)!;

  const losers = entries.filter((e) => !winners.includes(e.secret.paymentHash));
  const loserRefunds = [];
  for (const l of losers) {
    const fiber = await paymentStatus(hubNode, l.secret.paymentHash, ["Failed"], 120_000);
    loserRefunds.push({ paymentHash: l.secret.paymentHash, fiber: fiber.status, usdtRefundTx: tx(await refundNow(swap, l.usdt)) });
  }
  console.log(`${losers.length} losers refunded in USDT`);

  await engine.advance(DROP); // mints the winners' Spore tickets on CKB testnet
  const won = engine.get(DROP).entries.filter((e) => e.state === "ticket").sort((a, b) => a.ticketNo! - b.ticketNo!);
  const [claimer, noShow] = won.map((e) => ({ entry: e, buyer: byHash(e.paymentHash), ticket: tickets.get(e.ticketRef!) }));
  console.log(`tickets minted: ${won.map((e) => explorerTx(tickets.get(e.ticketRef!).mintTx)).join(", ")}`);

  const claimTx = await client.sendTransaction(await tickets.spend(claimer!.entry.ticketRef!, buyerLock, claimer!.buyer.secret.preimage));
  await client.waitTransaction(claimTx, 0, 180_000);
  console.log(`winner claims ticket #${claimer!.entry.ticketNo}: ${explorerTx(claimTx)}`);
  await waitFor(async () => {
    await engine.advance(DROP);
    return engine.get(DROP).entries.find((e) => e.paymentHash === claimer!.entry.paymentHash)?.state === "paid" || undefined;
  }, 180_000, 5_000);
  const hubPayment = await paymentStatus(hubNode, claimer!.buyer.secret.paymentHash, ["Success", "Failed"], 120_000);
  const learned = hubPayment.payment_preimage;
  if (hubPayment.status !== "Success" || learned !== claimer!.buyer.secret.preimage) throw new Error("the hub's Fiber payment did not return the winner's secret");
  const usdtClaimTx = await hubClaims(swap, claimer!.buyer.usdt, learned);
  console.log(`hub claims the winner's USDT: ${tx(usdtClaimTx)}`);

  console.log(`waiting ${TICKET_TIMEOUT_BLOCKS} CKB blocks for the no-show's ticket to expire...`);
  const final = await waitFor(async () => {
    const d = await engine.advance(DROP);
    return d.phase === "done" ? d : undefined;
  }, 15 * MIN, 10_000);
  const noShowFiber = await paymentStatus(hubNode, noShow!.buyer.secret.paymentHash, ["Failed"], 120_000);
  const noShowRefundTx = await refundNow(swap, noShow!.buyer.usdt);

  const organizerEnd = await balancesWhen(organizerNode, (b) => b.local === organizerStart.local + PRICE_FIBER, 60_000);
  const usdtEnd = { buyer: await balanceOf(token, buyer), hub: await balanceOf(token, hub) };
  const stillLocked = (await Promise.all(entries.map((e) => isLocked(swap, e.usdt)))).filter(Boolean).length;
  const claimed = await client.getCell({ txHash: claimTx, index: 0 });
  const checks = {
    dropDone: final.phase === "done" && final.entries.every((e) => !e.error),
    twoWinners: winners.length === TICKETS,
    organizerPaidOnePrice: organizerEnd.local - organizerStart.local === PRICE_FIBER,
    buyerSpentOnePriceOfUsdt: usdtStart.buyer - usdtEnd.buyer === PRICE_USDT,
    hubGainedOnePriceOfUsdt: usdtEnd.hub - usdtStart.hub === PRICE_USDT,
    noUsdtLeftLocked: stillLocked === 0,
    hubLearnedSecretFromFiber: learned === claimer!.buyer.secret.preimage,
    buyerOwnsSporeTicket: claimed?.cellOutput.lock.hash() === buyerLock.hash() && claimed?.outputData === claimer!.ticket.cell.outputData,
  };
  const pass = Object.values(checks).every(Boolean);

  const record = {
    proof: "11",
    question: "Does the whole flow work on public testnets only: USDT on BSC testnet, Fiber testnet nodes and channel, Spore tickets on CKB testnet?",
    date: today(),
    network: { fiber: `${fiberVersion}, public Fiber testnet (Stubb hub node -> Stubb organizer node, channel funded on CKB testnet)`, topology: "USDT: BSC testnet. Fiber: public testnet. Tickets: CKB testnet (Spore). No devnet." },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    contracts: { testUsdt: token, erc20Swap: swap },
    drop: { id: final.id, tickets: TICKETS, entries: ENTRIES, price: { usdt: formatUnits(PRICE_USDT, 18), fiberCkb: 10 }, hold_ms: final.holdMs, ticket_timeout_blocks: TICKET_TIMEOUT_BLOCKS, ticket_on_chain: tickets.onChain },
    setupTxs,
    entries: entries.map((e) => ({ paymentHash: e.secret.paymentHash, usdtLockTx: tx(e.lockTx) })),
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
    winner_claimed: {
      ticketNo: claimer!.entry.ticketNo,
      paymentHash: claimer!.entry.paymentHash,
      sporeId: claimer!.ticket.sporeId,
      ticketMintTx: explorerTx(claimer!.ticket.mintTx),
      ticketClaimTx: explorerTx(claimTx),
      hubFiberPayment: hubPayment.status,
      usdtClaimTx: tx(usdtClaimTx),
    },
    no_show: {
      ticketNo: noShow!.entry.ticketNo,
      paymentHash: noShow!.entry.paymentHash,
      sporeId: noShow!.ticket.sporeId,
      ticketMintTx: explorerTx(noShow!.ticket.mintTx),
      ticketTakenBack: true,
      hubFiberPayment: noShowFiber.status,
      usdtRefundTx: tx(noShowRefundTx),
    },
    usdt: { buyerStart: formatUnits(usdtStart.buyer, 18), buyerEnd: formatUnits(usdtEnd.buyer, 18), hubGained: formatUnits(usdtEnd.hub - usdtStart.hub, 18) },
    organizer_channel_change_shannons: (organizerEnd.local - organizerStart.local).toString(),
    hubGasLeftTbnb: formatEther(await chain.getBalance({ address: hub })),
    checks,
    entry_states: final.entries.map((e) => ({ ticket_no: e.ticketNo ?? null, state: e.state })),
    audit_log: final.log,
  };
  console.log(JSON.stringify({ checks }, null, 2));
  console.log(`\nsaved ${saveRun("p11-usdt-drop-testnet", record)}`);
  if (!pass) process.exit(1);
}

main().then(
  () => process.exit(0),
  async (e: unknown) => {
    console.error(e);
    console.error("\nIf USDT is still locked, run: STUBB_HUB_RPC=http://127.0.0.1:8401 npm run bsc:refund-stuck");
    process.exit(1);
  },
);
