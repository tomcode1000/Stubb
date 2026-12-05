/**
 * Proof 5: the ticket on CKB L1 and the payment on Fiber are bound by ONE secret.
 *
 * 1. Deploy the ticket HTLC lock (contracts/ckb/build/htlc-lock) to the devnet chain.
 * 2. Buyer makes secret S. Organizer issues a Fiber hold invoice on H = sha256(S); buyer pays; it is held.
 * 3. Organizer mints ticket #1 on L1 under HTLC(H, buyer, organizer, timeout).
 * 4. Attacks that must fail on chain: wrong secret; right secret but ticket sent elsewhere; right
 *    secret but the ticket's type dropped; refund with the wrong since; refund before the timeout.
 * 5. Buyer claims the ticket, revealing S in the witness.
 * 6. Organizer reads S from the buyer's claim transaction on chain and settles the Fiber invoice with it.
 * 7. Ticket #2 (a losing or abandoned entry): its Fiber hold is cancelled and, after the timeout,
 *    the organizer takes the ticket back.
 *
 * The ticket here is a cell typed by the devnet's genesis simple_udt, standing in for a Spore:
 * Spore is not deployed on this devnet. The lock does not care what the type is, only that it is
 * kept. A run with a real Spore on testnet is listed in docs/PROOFS.md.
 */
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { encodeHtlcArgs, HtlcError, relativeBlocks, scriptErrorCode } from "../../src/ckb/htlc.js";
import { ckb } from "../../src/fiber/hex.js";
import { newBuyerSecret, sha256Hex, verifyPreimage } from "../../src/fiber/secret.js";
import { invoiceStatus, nodes, paymentStatus, saveRun, today } from "./lib.js";

const CKB_RPC = process.env.FAIRLOCK_CKB_RPC ?? "http://127.0.0.1:8114";
/** fiber-forge's public devnet genesis key (it is in that package's source). Devnet only; never a real key. */
const DEVNET_TREASURY_KEY = "0xd00c06bfd800d27397002dca6fb0993d5ba6399b4238b2f29ee9deb97593d2bc";
const SIMPLE_UDT_CODE_HASH = "0xe1e354d6d643ad42724d40967e334984534e0367405c5ae42a9d7d63d77df419";
const TIMEOUT = relativeBlocks(4);
const TICKET_CAPACITY = ckb(400);
const FEE = 100_000n;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const r = await fetch(CKB_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }) });
  const body = (await r.json()) as { result?: T; error?: unknown };
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result as T;
}

async function mine(n = 1) {
  for (let i = 0; i < n; i++) await rpc("generate_block", []);
}

async function committed(txHash: string, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const t = await rpc<{ tx_status: { status: string; block_number?: string } }>("get_transaction", [txHash]);
    if (t?.tx_status.status === "committed") return Number(t.tx_status.block_number);
    if (Date.now() > end) throw new Error(`tx ${txHash} not committed: ${t?.tx_status.status}`);
    await mine();
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function devClient() {
  const client = new ccc.ClientPublicTestnet({ url: CKB_RPC });
  const genesis = await client.getBlockByNumber(0n);
  if (!genesis) throw new Error("no genesis block");
  const depGroupTx = genesis.transactions[1]!.hash();
  const cellbase = genesis.transactions[0]!;
  const udtIndex = cellbase.outputsData.findIndex((d) => ccc.hashCkb(d) === SIMPLE_UDT_CODE_HASH);
  if (udtIndex < 0) throw new Error("simple_udt not in genesis");
  const original = client.getKnownScript.bind(client);
  client.getKnownScript = async (script) => {
    const info = await original(script);
    if (script === ccc.KnownScript.Secp256k1Blake160) {
      info.cellDeps = [ccc.CellDepInfo.from({ cellDep: { outPoint: { txHash: depGroupTx, index: 0 }, depType: "depGroup" } })];
    }
    return info;
  };
  return { client, udtDep: ccc.CellDep.from({ outPoint: { txHash: cellbase.hash(), index: udtIndex }, depType: "code" }) };
}

/** Sends a transaction expected to be refused; returns the lock's exit code (or the node's reason). */
async function expectRefused(client: ccc.Client, tx: ccc.Transaction) {
  try {
    const hash = await client.sendTransaction(tx);
    return { refused: false, tx_hash: hash };
  } catch (e) {
    const message = String(e instanceof Error ? e.message : e);
    return { refused: true, script_error_code: scriptErrorCode(message) ?? null, reason: message.replace(/\s+/g, " ").slice(0, 220) };
  }
}

async function main() {
  const { client, udtDep } = await devClient();
  const organizer = new ccc.SignerCkbPrivateKey(client, DEVNET_TREASURY_KEY);
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  // The buyer's L1 key exists only for this run and is never saved.
  const buyer = new ccc.SignerCkbPrivateKey(client, ccc.hexFrom(crypto.getRandomValues(new Uint8Array(32))));
  const buyerLock = (await buyer.getRecommendedAddressObj()).script;
  const attackerLock = (await new ccc.SignerCkbPrivateKey(client, ccc.hexFrom(crypto.getRandomValues(new Uint8Array(32)))).getRecommendedAddressObj()).script;

  // 1. Deploy the lock.
  const binary = readFileSync("contracts/ckb/build/htlc-lock");
  const codeHash = ccc.hashCkb(binary);
  const deploy = ccc.Transaction.from({ outputs: [{ lock: organizerLock }], outputsData: [ccc.hexFrom(binary)] });
  await deploy.completeInputsByCapacity(organizer);
  await deploy.completeFeeBy(organizer, 1000);
  const deployHash = await organizer.sendTransaction(deploy);
  await committed(deployHash);
  const htlcDep = ccc.CellDep.from({ outPoint: { txHash: deployHash, index: 0 }, depType: "code" });

  const ticketType = ccc.Script.from({ codeHash: SIMPLE_UDT_CODE_HASH, hashType: "data1", args: organizerLock.hash() });
  const ticketData = (n: number) => {
    const amount = Buffer.alloc(16);
    amount.writeUInt8(1, 0);
    return ccc.hexFrom(Buffer.concat([amount, Buffer.from(`FAIRLOCK TICKET #${n} | Lagos Detty Dec devnet drop`)]));
  };

  async function mintTicket(n: number, paymentHash: string) {
    const lock = ccc.Script.from({
      codeHash,
      hashType: "data1",
      args: encodeHtlcArgs({ paymentHash, claimLockHash: buyerLock.hash(), refundLockHash: organizerLock.hash(), timeoutSince: TIMEOUT }),
    });
    const tx = ccc.Transaction.from({ outputs: [{ lock, type: ticketType, capacity: TICKET_CAPACITY }], outputsData: [ticketData(n)] });
    tx.addCellDeps(udtDep);
    await tx.completeInputsByCapacity(organizer);
    await tx.completeFeeBy(organizer, 1000);
    const hash = await organizer.sendTransaction(tx);
    const block = await committed(hash);
    return { outPoint: { txHash: hash, index: 0 }, lock, block, data: ticketData(n) };
  }

  /** A transaction spending a ticket to `to`, with `witnessLock` as the secret (or none). */
  function spend(ticket: Awaited<ReturnType<typeof mintTicket>>, to: ccc.Script, witnessLock: string | undefined, opts: { since?: bigint; keepType?: boolean } = {}) {
    return ccc.Transaction.from({
      cellDeps: [htlcDep, udtDep],
      inputs: [{ previousOutput: ticket.outPoint, since: opts.since ?? 0n }],
      outputs: [{ lock: to, type: opts.keepType === false ? undefined : ticketType, capacity: TICKET_CAPACITY - FEE }],
      outputsData: [ticket.data],
      witnesses: [ccc.hexFrom(ccc.WitnessArgs.from(witnessLock ? { lock: witnessLock } : {}).toBytes())],
    });
  }

  // 2. Fiber: the buyer's entry is held on H.
  const s1 = newBuyerSecret();
  const inv = await nodes.organizer.newHoldInvoice({ amount: ckb(10), paymentHash: s1.paymentHash, description: "p5 ticket #1", expirySeconds: 3600 });
  await nodes.buyer.sendPayment(inv.invoice_address);
  await invoiceStatus(nodes.organizer, s1.paymentHash, "Received");

  // 3. Mint ticket #1 under the HTLC with the same H.
  const t1 = await mintTicket(1, s1.paymentHash);

  // 4. Attacks.
  const attacks = {
    wrong_secret: await expectRefused(client, spend(t1, buyerLock, newBuyerSecret().preimage)),
    right_secret_ticket_sent_to_attacker: await expectRefused(client, spend(t1, attackerLock, s1.preimage)),
    right_secret_ticket_sent_to_organizer: await expectRefused(client, spend(t1, organizerLock, s1.preimage)),
    right_secret_type_dropped: await expectRefused(client, spend(t1, buyerLock, s1.preimage, { keepType: false })),
    refund_with_wrong_since: await expectRefused(client, spend(t1, organizerLock, undefined, { since: 0n })),
    refund_before_timeout: await expectRefused(client, spend(t1, organizerLock, undefined, { since: TIMEOUT })),
  };
  const expectedCodes: Record<keyof typeof attacks, number | null> = {
    wrong_secret: HtlcError.WrongSecret,
    right_secret_ticket_sent_to_attacker: HtlcError.WrongRecipient,
    right_secret_ticket_sent_to_organizer: HtlcError.WrongRecipient,
    right_secret_type_dropped: HtlcError.TypeChanged,
    refund_with_wrong_since: HtlcError.WrongSince,
    refund_before_timeout: null, // refused by consensus (immature since), before the script runs
  };
  const attacksAllRefusedAsExpected = (Object.keys(attacks) as Array<keyof typeof attacks>).every(
    (k) => attacks[k].refused && (expectedCodes[k] === null || ("script_error_code" in attacks[k] && attacks[k].script_error_code === expectedCodes[k])),
  );

  // 5. The buyer claims, revealing S on chain.
  const claimHash = await client.sendTransaction(spend(t1, buyerLock, s1.preimage));
  const claimBlock = await committed(claimHash);

  // 6. The organizer reads S off the chain and settles the Fiber payment with it.
  const claimTx = await rpc<{ transaction: { witnesses: string[] } }>("get_transaction", [claimHash]);
  const revealed = ccc.hexFrom(ccc.WitnessArgs.fromBytes(claimTx.transaction.witnesses[0]!).lock ?? "0x");
  const revealedMatches = verifyPreimage(revealed, s1.paymentHash);
  await nodes.organizer.settleInvoice(s1.paymentHash, revealed as `0x${string}`);
  const fiberPaid = await paymentStatus(nodes.buyer, s1.paymentHash, ["Success", "Failed"]);
  const buyerTicket = await client.getCell({ txHash: claimHash, index: 0 });

  // 7. Ticket #2: entry cancelled on Fiber; the ticket goes back to the organizer after the timeout.
  const s2 = newBuyerSecret();
  const inv2 = await nodes.organizer.newHoldInvoice({ amount: ckb(10), paymentHash: s2.paymentHash, description: "p5 ticket #2", expirySeconds: 3600 });
  await nodes.buyer.sendPayment(inv2.invoice_address);
  await invoiceStatus(nodes.organizer, s2.paymentHash, "Received");
  const t2 = await mintTicket(2, s2.paymentHash);
  await nodes.organizer.cancelInvoice(s2.paymentHash);
  const fiberRefund = await paymentStatus(nodes.buyer, s2.paymentHash, ["Failed"]);
  const early = await expectRefused(client, spend(t2, organizerLock, undefined, { since: TIMEOUT }));
  await mine(5);
  const refundHash = await client.sendTransaction(spend(t2, organizerLock, undefined, { since: TIMEOUT }));
  const refundBlock = await committed(refundHash);
  const returned = await client.getCell({ txHash: refundHash, index: 0 });
  const backWithOrganizer = returned?.cellOutput.lock.hash() === organizerLock.hash() && returned?.cellOutput.type?.hash() === ticketType.hash();

  const pass =
    attacksAllRefusedAsExpected &&
    revealedMatches &&
    fiberPaid.status === "Success" &&
    buyerTicket?.cellOutput.lock.hash() === buyerLock.hash() &&
    early.refused &&
    fiberRefund.status === "Failed" &&
    refundBlock > t2.block &&
    backWithOrganizer;

  const record = {
    proof: "p5-ticket-htlc",
    question: "Can one buyer secret both claim the ticket on CKB L1 and settle the Fiber payment, with no way to steal either?",
    date: today(),
    network: { fiber: (await nodes.organizer.nodeInfo()).version, topology: "buyer -> hub -> organizer, plus the devnet CKB chain" },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    lock: {
      binary: "contracts/ckb/build/htlc-lock",
      bytes: binary.length,
      sha256: sha256Hex(binary),
      code_hash_blake2b: codeHash,
      deploy_tx: deployHash,
      timeout_since: `0x${TIMEOUT.toString(16)} (relative, 4 blocks)`,
    },
    ticket_stand_in: "cell typed by genesis simple_udt (Spore is not deployed on this devnet)",
    ticket_1: {
      payment_hash: s1.paymentHash,
      mint_tx: t1.outPoint.txHash,
      attacks,
      attacks_all_refused_as_expected: attacksAllRefusedAsExpected,
      claim_tx: claimHash,
      claim_block: claimBlock,
      ticket_now_owned_by_buyer: buyerTicket?.cellOutput.lock.hash() === buyerLock.hash(),
      secret_read_from_claim_witness_matches_hash: revealedMatches,
      fiber_settled_with_revealed_secret: fiberPaid.status,
    },
    ticket_2: {
      payment_hash: s2.paymentHash,
      mint_tx: t2.outPoint.txHash,
      mint_block: t2.block,
      fiber_hold_cancelled_buyer_refunded: fiberRefund.status === "Failed",
      refund_before_timeout: early,
      refund_tx: refundHash,
      refund_block: refundBlock,
      ticket_back_with_organizer: backWithOrganizer,
    },
  };
  console.log(JSON.stringify(record, null, 2));
  console.log(`\nsaved ${saveRun("p5-ticket-htlc", record)}`);
  if (!pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
