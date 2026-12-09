/**
 * Proof 14: paying in CKB, on the public CKB and Fiber testnets. A buyer who holds CKB (bought on an
 * exchange such as Binance and withdrawn to their own wallet) sends it to their entry's lock address;
 * the hub pays the organizer over Fiber; the hub can take the CKB only with the buyer's secret.
 *
 * A 1-ticket drop gets 3 entries paid in CKB, priced in USDT at the live CKB rate:
 *   - one entry pays short: the hub never pays the organizer for it and sends the CKB straight back;
 *   - the loser's CKB comes back at once (the hub consents to the early refund);
 *   - the winner claims the ticket, which pays the organizer and hands the hub the secret to claim the CKB.
 * Three attacks on the lock are sent to the chain and must be refused:
 *   - someone who knows the secret claims for the hub but keeps most of the CKB (route nodes learn the secret);
 *   - the buyer takes the CKB back early, without the hub's consent, while the organizer is being paid;
 *   - the hub consents to a refund but sends it somewhere other than the buyer.
 * One CKB test wallet stands in for the buyers (each entry has its own secret and its own lock).
 * Usage: npm run proof:14 (needs the testnet Fiber nodes: npm run testnet:nodes; about 15 minutes)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { ccc } from "@ckb-ccc/core";
import { HTLC_MAX_FEE, HtlcError, scriptErrorCode } from "../../src/ckb/htlc.js";
import { commitSeed } from "../../src/drop/draw.js";
import { DropEngine, guaranteeFor } from "../../src/drop/engine.js";
import { fiberPort, INVOICE_EXPIRY_SECONDS } from "../../src/drop/fiber-port.js";
import { ckb, type Hex } from "../../src/fiber/hex.js";
import { FiberClient, waitFor } from "../../src/fiber/rpc.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { ckbChainPort, payAddress, payLock, type CkbChain } from "../../src/hub/ckb-chain.js";
import { ckbPayTerms, quoteCkb, SHANNONS, type CkbPayTerms } from "../../src/hub/ckb-leg.js";
import { fiberHub, Hub, type HubEntry, type UsdtPort } from "../../src/hub/hub.js";
import { usdPerCkb } from "../../src/money/rates.js";
import { SAMPLE_TEXT } from "../../src/studio/samples.js";
import { explorerTx, testnetLockDep, TestnetTickets } from "../../src/tickets/ckb-testnet.js";
import { balances, balancesWhen, bitcoinTip, saveRun, today } from "./lib.js";

const DROP = "ckb-pay-testnet-1";
const PRICE_USDT = 2n * 10n ** 18n;
const TOTAL_USDT = PRICE_USDT + guaranteeFor(PRICE_USDT, 10n ** 16n); // ticket + 3% guarantee
const PRICE_FIBER = ckb(1); // what the organizer receives over Fiber (CKB standing in for RUSD)
const MARGIN_SEC = 1_800;
const MIN = 60_000;
const HUB_KEY = "keys/testnet-hub.key";

const hubNode = new FiberClient(process.env.STUBB_TESTNET_HUB_RPC ?? "http://127.0.0.1:8401");
const organizerNode = new FiberClient(process.env.STUBB_TESTNET_ORGANIZER_RPC ?? "http://127.0.0.1:8402");
const noUsdt: UsdtPort = new Proxy({} as UsdtPort, { get: () => async () => { throw new Error("no USDT in this proof"); } });

async function ckbBlockSec(client: ccc.Client): Promise<number> {
  const tip = await client.getTipHeader();
  const earlier = await client.getHeaderByNumber(tip.number - 1000n);
  return Number(tip.timestamp - earlier!.timestamp) / 1000 / 1000;
}

/** Sends a transaction that must be refused and returns the lock's exit code. */
async function refusedCode(client: ccc.Client, tx: ccc.Transaction): Promise<number | undefined> {
  try {
    await client.sendTransaction(tx);
  } catch (e) {
    return scriptErrorCode(e instanceof Error ? e.message : String(e));
  }
  throw new Error("the chain accepted a transaction the lock should refuse");
}

async function main() {
  const client = new ccc.ClientPublicTestnet();
  const organizer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  const buyer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-buyer.key", "utf8").trim());
  const buyerLock = (await buyer.getRecommendedAddressObj()).script;
  if (!existsSync(HUB_KEY)) writeFileSync(HUB_KEY, ccc.hexFrom(randomBytes(32)), { mode: 0o600 });
  const hubSigner = new ccc.SignerCkbPrivateKey(client, readFileSync(HUB_KEY, "utf8").trim());
  const hubLock = (await hubSigner.getRecommendedAddressObj()).script;

  const rate = await usdPerCkb();
  const amount = quoteCkb(TOTAL_USDT, rate.price);
  // Testnet setup: the organizer's wallet funds the hub's and the test buyer's (3 entries at the live quote).
  const setupTxs: string[] = [];
  for (const [lock, want] of [[hubLock, 1_000n], [buyerLock, (3n * amount) / SHANNONS + 200n]] as const) {
    const have = await client.getBalance([lock]);
    if (have >= want * SHANNONS) continue;
    const tx = ccc.Transaction.from({ outputs: [{ lock, capacity: want * SHANNONS - have + 100n * SHANNONS }] });
    await tx.completeInputsByCapacity(organizer);
    await tx.completeFeeBy(organizer, 1000);
    const h = await organizer.sendTransaction(tx);
    await client.waitTransaction(h, 0, 180_000);
    setupTxs.push(explorerTx(h));
  }
  const { codeHash, dep } = await testnetLockDep(client, organizer); // deploys the lock once if this binary is new
  const chain: CkbChain = { client, hub: hubSigner, hubLock, codeHash, dep };
  const port = ckbChainPort(chain);
  const bt = await ckbBlockSec(client);
  console.log(`CKB at $${rate.price}: ${TOTAL_USDT / 10n ** 16n} US cents = ${amount / SHANNONS} CKB per entry`);

  const tickets = new TestnetTickets(client, organizer, organizerLock, codeHash, dep, { kind: "party", text: SAMPLE_TEXT.party, timeoutBlocks: 10 });
  const engine = new DropEngine(fiberPort(organizerNode, "Fibt"), tickets);
  const hub = new Hub(noUsdt, fiberHub(hubNode), { token: "0x0000000000000000000000000000000000000000", hub: "0x0000000000000000000000000000000000000000", blockTimeSec: 1, marginSec: MARGIN_SEC, ckbBlockTimeSec: bt }, port);
  const seed = ccc.hexFrom(randomBytes(32)) as Hex;
  const organizerStart = await balances(organizerNode);
  engine.create({
    id: DROP, name: "Detty Beach Night (CKB)", price: PRICE_FIBER, tickets: 1,
    timing: { entryWindowMs: 4 * MIN, drawBufferMs: 20 * MIN, claimWindowMs: 20 * MIN, settleMarginMs: 20 * MIN },
    channels: 1, seedCommitment: commitSeed(seed),
  });
  const fiberHoldSec = engine.get(DROP).holdMs / 1000 + INVOICE_EXPIRY_SECONDS;

  // Three entries, each paid by a plain transfer to its lock address; the third pays 10 CKB short.
  const entries: Array<{ secret: ReturnType<typeof newBuyerSecret>; terms: CkbPayTerms; hub: HubEntry; payTx: Hex; paid: bigint }> = [];
  for (let i = 0; i < 3; i++) {
    const secret = newBuyerSecret();
    const invoice = await engine.enter(DROP, { paymentHash: secret.paymentHash, buyerLockHash: buyerLock.hash() as Hex });
    const terms = ckbPayTerms({ paymentHash: secret.paymentHash, amount, hubLockHash: hubLock.hash() as Hex, refundLock: { codeHash: buyerLock.codeHash as Hex, hashType: buyerLock.hashType as "type", args: buyerLock.args as Hex }, refundLockHash: buyerLock.hash() as Hex, tipBlock: await client.getTip(), blockTimeSec: bt, payWindowSec: 900, fiberHoldSec, marginSec: MARGIN_SEC });
    const paid = i === 2 ? amount - 10n * SHANNONS : amount;
    const pay = ccc.Transaction.from({ outputs: [{ lock: (await ccc.Address.fromString(payAddress(chain, terms), client)).script, capacity: paid }] });
    await pay.completeInputsByCapacity(buyer);
    await pay.completeFeeBy(buyer, 1000);
    const payTx = (await buyer.sendTransaction(pay)) as Hex;
    await client.waitTransaction(payTx, 0, 180_000);
    entries.push({ secret, terms, paid, payTx, hub: { dropId: DROP, paymentHash: secret.paymentHash, invoice, method: "ckb", ckb: terms, fiberHoldSec, stage: "awaiting", txs: {} } });
    console.log(`entry ${i + 1}: paid ${paid / SHANNONS} CKB to ${payAddress(chain, terms).slice(0, 24)}... ${explorerTx(payTx)}`);
  }
  await hub.tick(entries.map((e) => e.hub));
  const [e1, e2, short] = entries as [typeof entries[0], typeof entries[0], typeof entries[0]];
  console.log(`hub: entry 1 ${e1.hub.stage}, entry 2 ${e2.hub.stage}, short entry ${short.hub.stage} (${short.hub.note})`);

  // Attacks, on entry 1's cell while the organizer is being paid.
  const live1 = await port.find(e1.terms);
  if (!live1) throw new Error("entry 1's CKB not found");
  const input = { previousOutput: live1.outPoint, since: 0n };
  // 1. Skim: claim for the hub with the secret, but send the hub only 61 CKB and keep the rest.
  const skim = ccc.Transaction.from({ cellDeps: [dep], inputs: [input], outputs: [{ lock: hubLock, capacity: 61n * SHANNONS }, { lock: buyerLock, capacity: live1.capacity - 61n * SHANNONS - HTLC_MAX_FEE }], outputsData: ["0x", "0x"], witnesses: [ccc.hexFrom(ccc.WitnessArgs.from({ lock: e1.secret.preimage }).toBytes())] });
  const skimCode = await refusedCode(client, skim);
  // 2. The buyer takes the CKB back early, without the hub's consent.
  const early = ccc.Transaction.from({ cellDeps: [dep], inputs: [input], outputs: [{ lock: buyerLock, capacity: live1.capacity - HTLC_MAX_FEE }], outputsData: ["0x"], witnesses: [ccc.hexFrom(ccc.WitnessArgs.from({}).toBytes())] });
  const earlyCode = await refusedCode(client, early);
  // 3. The hub consents to a refund but sends it to the organizer instead of the buyer.
  const redirect = ccc.Transaction.from({ cellDeps: [dep], inputs: [input], outputs: [{ lock: organizerLock, capacity: live1.capacity }], outputsData: ["0x"], witnesses: [ccc.hexFrom(ccc.WitnessArgs.from({}).toBytes())] });
  await redirect.completeInputsAtLeastOne(hubSigner);
  await redirect.completeFeeBy(hubSigner, 1000);
  const redirectCode = await refusedCode(client, await hubSigner.signTransaction(redirect));
  console.log(`attacks refused: skim ${skimCode}, early refund ${earlyCode}, redirected refund ${redirectCode}`);

  await waitFor(async () => {
    await engine.refresh(DROP);
    return engine.get(DROP).entries.filter((e) => e.state === "held").length === 2 || undefined;
  }, 120_000, 2_000);
  console.log("waiting for the entry window to close...");
  await new Promise((r) => setTimeout(r, Math.max(0, engine.get(DROP).closesAt - Date.now() + 500)));
  const listHash = await engine.close(DROP);
  const btc = await bitcoinTip();
  const winners = await engine.draw(DROP, seed, btc.hash);
  const winner = entries.find((e) => e.secret.paymentHash === winners[0])!;
  const loser = [e1, e2].find((e) => e !== winner)!;
  console.log(`drawn with Bitcoin block ${btc.height}`);

  const open = () => entries.map((e) => e.hub).filter((h) => h.stage === "awaiting" || h.stage === "fiber-paid");
  await waitFor(async () => {
    await hub.tick(open());
    return loser.hub.stage === "refunded" || undefined;
  }, 180_000, 3_000);
  await client.waitTransaction(loser.hub.txs.refund!, 0, 180_000);
  console.log(`loser's CKB back at once: ${explorerTx(loser.hub.txs.refund!)}`);

  await engine.advance(DROP);
  const won = engine.get(DROP).entries.find((e) => e.paymentHash === winner.secret.paymentHash)!;
  const claimTicket = await client.sendTransaction(await tickets.spend(won.ticketRef!, buyerLock, winner.secret.preimage));
  await client.waitTransaction(claimTicket, 0, 180_000);
  console.log(`winner claims ticket: ${explorerTx(claimTicket)}`);
  await waitFor(async () => {
    await engine.advance(DROP);
    await hub.tick(open());
    return winner.hub.stage === "claimed" || undefined;
  }, 300_000, 5_000);
  await client.waitTransaction(winner.hub.txs.claim!, 0, 180_000);
  console.log(`hub claims the winner's CKB with the secret: ${explorerTx(winner.hub.txs.claim!)}`);

  const organizerEnd = await balancesWhen(organizerNode, (b) => b.local === organizerStart.local + PRICE_FIBER, 60_000);
  const outOf = async (hash: Hex, i = 0) => (await client.getTransaction(hash))!.transaction.outputs[i]!;
  const loserOut = await outOf(loser.hub.txs.refund!);
  const shortOut = await outOf(short.hub.txs.refund!);
  const claimOut = await outOf(winner.hub.txs.claim!);
  const stillLocked = (await Promise.all(entries.map((e) => port.find(e.terms)))).filter(Boolean).length;
  const checks = {
    hubPaidOrganizerOnlyForFullPayments: e1.hub.stage !== "awaiting" && e2.hub.stage !== "awaiting" && short.hub.txs.refund !== undefined,
    shortPaymentReturnedInFull: shortOut.lock.hash() === buyerLock.hash() && shortOut.capacity === short.paid,
    loserRefundedAtOnceInFull: loserOut.lock.hash() === buyerLock.hash() && loserOut.capacity === loser.paid,
    hubClaimedWholeWinnerCell: claimOut.lock.hash() === hubLock.hash() && claimOut.capacity >= winner.paid - HTLC_MAX_FEE,
    organizerPaidOnePrice: organizerEnd.local - organizerStart.local === PRICE_FIBER,
    skimRefused: skimCode === HtlcError.CapacityTaken,
    earlyRefundWithoutConsentRefused: earlyCode === HtlcError.WrongSince,
    redirectedRefundRefused: redirectCode === HtlcError.WrongRecipient,
    noCkbLeftLocked: stillLocked === 0,
  };
  const pass = Object.values(checks).every(Boolean);
  const record = {
    proof: "14",
    question: "Can a buyer pay in CKB, with the same guarantees as USDT: the organizer is paid over Fiber, losers get their CKB back at once, and nobody can take it without the buyer's secret?",
    date: today(),
    network: { fiber: `${(await organizerNode.nodeInfo()).version}, public Fiber testnet (Stubb hub node -> Stubb organizer node)`, topology: "CKB payments and tickets: public CKB testnet. Fiber: public testnet. No devnet." },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    lock: { codeHash, binary: "contracts/ckb/build/htlc-lock", rules: "claim with the secret to the claimer in full; refund to the buyer in full, at once with the claimer's consent or after the timeout" },
    price: { ticketUsdt: "2", guaranteeUsdt: "0.06", usdPerCkb: rate.price, rateAsOf: rate.asOf, ckbPerEntry: (amount / SHANNONS).toString(), source: "CoinGecko nervos-network" },
    setupTxs,
    entries: entries.map((e, i) => ({ entry: i + 1, paymentHash: e.secret.paymentHash, paidCkb: (e.paid / SHANNONS).toString(), payTx: explorerTx(e.payTx), lockAddress: payAddress(chain, e.terms), timeoutBlocks: e.terms.timeoutBlocks })),
    shortPayment: { refundTx: explorerTx(short.hub.txs.refund!), note: short.hub.note },
    attacks: { skimBySecretHolder: { exitCode: skimCode, expected: "12 CapacityTaken" }, earlyRefundWithoutHub: { exitCode: earlyCode, expected: "11 WrongSince" }, hubRedirectsRefund: { exitCode: redirectCode, expected: "9 WrongRecipient" } },
    draw: { seed_commitment: engine.get(DROP).seedCommitment, revealed_seed: seed, entry_list_hash: listHash, bitcoin_block: { height: btc.height, hash: btc.hash, source: `${btc.source}, fetched after close` }, winners },
    loser: { paymentHash: loser.secret.paymentHash, refundTx: explorerTx(loser.hub.txs.refund!) },
    winner: { paymentHash: winner.secret.paymentHash, ticketClaimTx: explorerTx(claimTicket), hubCkbClaimTx: explorerTx(winner.hub.txs.claim!) },
    organizer_channel_change_shannons: (organizerEnd.local - organizerStart.local).toString(),
    checks,
    audit_log: engine.get(DROP).log,
  };
  console.log(JSON.stringify({ checks }, null, 2));
  console.log(`\nsaved ${saveRun("p14-ckb-pay-testnet", record)}`);
  process.exit(pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
