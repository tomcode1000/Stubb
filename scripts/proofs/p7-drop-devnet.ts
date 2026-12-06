/**
 * Proof 7: a whole drop, end to end, through the drop engine on real Fiber nodes and a CKB chain.
 *
 * 6 buyers enter a 3-ticket drop (each with their own secret and CKB address) and pay from the buyer
 * node through the hub. The entry list is frozen; the draw uses the organizer's committed seed and the
 * latest Bitcoin block hash (fetched after close). Then:
 * - the 3 losers are refunded by cancelling their holds;
 * - tickets are minted for the 3 winners under the ticket lock;
 * - 2 winners claim their ticket, and the engine settles their payment with the secret it reads off chain;
 * - 1 winner never claims: after the timeout the engine takes the ticket back and refunds them.
 * Checks: exactly 2 payments settled and 4 refunded, on both sides, and the organizer's channel balance
 * rose by exactly 2 x price.
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { ccc } from "@ckb-ccc/core";
import { commitSeed } from "../../src/drop/draw.js";
import { DropEngine } from "../../src/drop/engine.js";
import { fiberPort } from "../../src/drop/fiber-port.js";
import { ckb, type Hex } from "../../src/fiber/hex.js";
import { waitFor } from "../../src/fiber/rpc.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { committed, DEVNET_TREASURY_KEY, devClient, mine } from "./ckb-devnet.js";
import { DevnetTickets } from "./devnet-tickets.js";
import { balances, balancesWhen, nodes, paymentStatus, runProof, saveRun, today } from "./lib.js";

const ENTRIES = 6;
const TICKETS = 3;
const PRICE = ckb(10);
const MIN = 60_000;

async function bitcoinTip(): Promise<{ height: number; hash: Hex }> {
  const hash = (await (await fetch("https://mempool.space/api/blocks/tip/hash")).text()).trim();
  const height = Number(await (await fetch("https://mempool.space/api/blocks/tip/height")).text());
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`unexpected Bitcoin block hash: ${hash.slice(0, 80)}`);
  return { height, hash: `0x${hash}` };
}

async function main() {
  // CKB: deploy the ticket lock; the organizer is the devnet's public treasury key.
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
    id: "devnet-drop-1",
    name: "Detty Beach Night (devnet)",
    price: PRICE,
    tickets: TICKETS,
    timing: { entryWindowMs: 20_000, drawBufferMs: 10 * MIN, claimWindowMs: 10 * MIN, settleMarginMs: 10 * MIN },
    channels: 1,
    seedCommitment: commitSeed(seed),
  });

  // Buyers: each has a secret and a CKB key that exist only for this run.
  const buyers = await Promise.all(
    Array.from({ length: ENTRIES }, async () => {
      const signer = new ccc.SignerCkbPrivateKey(client, ccc.hexFrom(randomBytes(32)));
      return { secret: newBuyerSecret(), lock: (await signer.getRecommendedAddressObj()).script };
    }),
  );
  for (const b of buyers) {
    const invoice = await engine.enter("devnet-drop-1", { paymentHash: b.secret.paymentHash, buyerLockHash: b.lock.hash() as Hex });
    await nodes.buyer.sendPayment(invoice);
  }
  await waitFor(async () => {
    await engine.refresh("devnet-drop-1");
    return engine.get("devnet-drop-1").entries.every((e) => e.state === "held") || undefined;
  }, 30_000, 250);

  // Close, then draw with the newest Bitcoin block.
  await new Promise((r) => setTimeout(r, Math.max(0, engine.get("devnet-drop-1").closesAt - Date.now() + 100)));
  const listHash = await engine.close("devnet-drop-1");
  const btc = await bitcoinTip();
  const winners = await engine.draw("devnet-drop-1", seed, btc.hash);
  const losers = buyers.filter((b) => !winners.includes(b.secret.paymentHash));
  const loserRefunds = await Promise.all(losers.map((b) => paymentStatus(nodes.buyer, b.secret.paymentHash, ["Failed"])));

  // Mint the winners' tickets.
  await engine.advance("devnet-drop-1");
  const drop = engine.get("devnet-drop-1");
  const won = drop.entries.filter((e) => e.state === "ticket").sort((a, b) => a.ticketNo! - b.ticketNo!);
  const [claimer1, claimer2, noShow] = won.map((e) => ({ entry: e, buyer: buyers.find((b) => b.secret.paymentHash === e.paymentHash)! }));

  // Two winners claim with their secret; the engine reads it off chain and settles.
  const claims: string[] = [];
  for (const w of [claimer1!, claimer2!]) {
    const hash = await client.sendTransaction(tickets.spend(w.entry.ticketRef!, w.buyer.lock, w.buyer.secret.preimage));
    await committed(hash);
    claims.push(hash);
  }
  await engine.advance("devnet-drop-1");
  const paid = await Promise.all([claimer1!, claimer2!].map((w) => paymentStatus(nodes.buyer, w.buyer.secret.paymentHash, ["Success", "Failed"])));

  // The third never claims: time passes, the engine takes the ticket back and refunds them.
  await mine(tickets.timeoutBlocks + 2);
  const final = await engine.advance("devnet-drop-1");
  const noShowRefund = await paymentStatus(nodes.buyer, noShow!.buyer.secret.paymentHash, ["Failed"]);
  const organizerEnd = await balancesWhen(nodes.organizer, (b) => b.local === organizerStart.local + 2n * PRICE);

  const settledCount = paid.filter((p) => p.status === "Success").length;
  const refundedCount = loserRefunds.length + (noShowRefund.status === "Failed" ? 1 : 0);
  const pass =
    final.phase === "done" &&
    winners.length === TICKETS &&
    settledCount === 2 &&
    refundedCount === ENTRIES - 2 &&
    organizerEnd.local - organizerStart.local === 2n * PRICE &&
    final.entries.every((e) => !e.error);

  const record = {
    proof: "p7-drop-devnet",
    question: "Does the drop engine run a whole drop on real Fiber nodes and a CKB chain: entries held, a verifiable draw, losers refunded, winners' tickets minted, claims settled with the secret read off chain, and a no-show refunded?",
    date: today(),
    network: { fiber: (await nodes.organizer.nodeInfo()).version, topology: "buyer -> hub -> organizer (devnet/stubb.yml), plus the devnet CKB chain" },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    drop: { id: final.id, tickets: TICKETS, entries: ENTRIES, price_ckb: 10, hold_ms: final.holdMs, max_entries: final.maxEntries },
    draw: {
      seed_commitment: final.seedCommitment,
      revealed_seed: seed,
      entry_list_hash: listHash,
      entries: final.entries.filter((e) => e.state !== "unpaid").map((e) => e.paymentHash).sort(),
      tickets: TICKETS,
      bitcoin_block: { height: btc.height, hash: btc.hash, source: "mempool.space, fetched after close" },
      draw_seed: final.draw?.drawSeed,
      winners: final.draw?.winners,
    },
    losers_refunded_on_fiber: loserRefunds.map((p) => ({ payment_hash: p.payment_hash, status: p.status })),
    claims: [claimer1!, claimer2!].map((w, i) => ({ ticket_no: w.entry.ticketNo, payment_hash: w.entry.paymentHash, claim_tx: claims[i], fiber_payment: paid[i]!.status })),
    no_show: { ticket_no: noShow!.entry.ticketNo, payment_hash: noShow!.entry.paymentHash, ticket_taken_back: true, fiber_payment: noShowRefund.status },
    organizer_channel_balance_change_shannons: (organizerEnd.local - organizerStart.local).toString(),
    expected_change_shannons: (2n * PRICE).toString(),
    final_phase: final.phase,
    entry_states: final.entries.map((e) => ({ ticket_no: e.ticketNo ?? null, state: e.state })),
    audit_log: final.log,
  };
  console.log(JSON.stringify(record, null, 2));
  console.log(`\nsaved ${saveRun("p7-drop-devnet", record)}`);
  if (!pass) process.exit(1);
}

runProof(main);
