/**
 * Proof 6: a real Stubb ticket on CKB TESTNET. A Spore whose content is the Stubb ticket design (SVG),
 * locked under the ticket HTLC lock, so only the buyer's secret can claim it.
 *
 * 1. Deploy the ticket lock (contracts/ckb/build/htlc-lock) to testnet, or reuse our earlier deployment.
 * 2. Buyer makes secret S. Organizer mints ticket #1 as a Spore under HTLC(H = sha256(S), buyer, organizer, timeout).
 * 3. Attacks that must be refused: wrong secret; right secret but ticket sent elsewhere; refund too early.
 * 4. Buyer claims ticket #1, revealing S in the witness; we read S back from the chain and check sha256(S) = H.
 * 5. Ticket #2 is never claimed: after the timeout the organizer takes it back.
 *
 * Not in this run: the Fiber payment. Our Fiber testnet node comes later (PLAN.md); proof 5 showed on
 * devnet that the same revealed S settles the Fiber hold invoice.
 *
 * Keys (gitignored, never printed): keys/testnet-organizer.key (funded from the faucet) and
 * keys/testnet-buyer.key (made here, so the claimed ticket can be viewed or recovered later).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { ccc } from "@ckb-ccc/core";
import { createSpore, getSporeScriptInfo } from "@ckb-ccc/spore";
import { assembleTransferSporeAction, injectCobuild } from "@ckb-ccc/spore/advanced";
import { encodeHtlcArgs, HtlcError, relativeBlocks, scriptErrorCode } from "../../src/ckb/htlc.js";
import { ckb } from "../../src/fiber/hex.js";
import { newBuyerSecret, sha256Hex, verifyPreimage } from "../../src/fiber/secret.js";
import { SAMPLE_TEXT } from "../../src/studio/samples.js";
import { renderTicket } from "../../src/studio/ticket.js";
import { reclaimExpiredTickets } from "../testnet-reclaim.js";
import { saveRun, today } from "./lib.js";

const TIMEOUT_BLOCKS = 10;
const TIMEOUT = relativeBlocks(TIMEOUT_BLOCKS);
const FEE = 100_000n; // shannons taken from the ticket cell when it moves
const EXPLORER = "https://testnet.explorer.nervos.org";
const link = (tx: string) => `${EXPLORER}/transaction/${tx}`;

function key(path: string, create: boolean): string {
  if (!existsSync(path)) {
    if (!create) throw new Error(`${path} missing: run npm run testnet:wallet and fund it from the faucet`);
    writeFileSync(path, `0x${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
  }
  return readFileSync(path, "utf8").trim();
}

/** Sends a transaction expected to be refused (the node verifies before broadcasting, so it costs nothing). */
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
  const client = new ccc.ClientPublicTestnet();
  const organizer = new ccc.SignerCkbPrivateKey(client, key("keys/testnet-organizer.key", false));
  const buyer = new ccc.SignerCkbPrivateKey(client, key("keys/testnet-buyer.key", true));
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  const buyerLock = (await buyer.getRecommendedAddressObj()).script;
  const attackerLock = (await new ccc.SignerCkbPrivateKey(client, ccc.hexFrom(randomBytes(32))).getRecommendedAddressObj()).script;
  // Leftovers from interrupted runs (their secrets are gone) go back to the organizer first.
  await reclaimExpiredTickets(client, organizer);
  const startBalance = await organizer.getBalance();
  console.log(`organizer balance ${ccc.fixedPointToString(startBalance)} CKB`);

  // 1. The lock: reuse a cell of ours that already holds this exact binary, or deploy it.
  const binary = readFileSync("contracts/ckb/build/htlc-lock");
  const codeHash = ccc.hashCkb(binary);
  let deployOutPoint: ccc.OutPoint | undefined;
  for await (const cell of client.findCellsByLock(organizerLock, null, true)) {
    if (cell.outputData.length > 2 && ccc.hashCkb(cell.outputData) === codeHash) {
      deployOutPoint = cell.outPoint;
      break;
    }
  }
  let deployedNow = false;
  if (!deployOutPoint) {
    const deploy = ccc.Transaction.from({ outputs: [{ lock: organizerLock }], outputsData: [ccc.hexFrom(binary)] });
    await deploy.completeInputsByCapacity(organizer);
    await deploy.completeFeeBy(organizer, 1000);
    const hash = await organizer.sendTransaction(deploy);
    console.log(`deploying lock: ${link(hash)}`);
    await client.waitTransaction(hash, 0, 180_000);
    deployOutPoint = ccc.OutPoint.from({ txHash: hash, index: 0 });
    deployedNow = true;
  }
  const htlcDep = ccc.CellDep.from({ outPoint: deployOutPoint, depType: "code" });
  const sporeInfo = getSporeScriptInfo(client);

  async function mintTicket(n: number, paymentHash: string) {
    const lock = ccc.Script.from({
      codeHash,
      hashType: "data1",
      args: encodeHtlcArgs({ paymentHash, claimLockHash: buyerLock.hash(), refundLockHash: organizerLock.hash(), timeoutSince: TIMEOUT }),
    });
    const design = renderTicket({ kind: "party", text: SAMPLE_TEXT.party, ticketNo: n, dropId: paymentHash.slice(2, 18) });
    const { tx, id } = await createSpore({
      signer: organizer,
      data: { contentType: "image/svg+xml", content: ccc.bytesFrom(design, "utf8") },
      to: lock,
    });
    // One extra CKB in the ticket cell pays the fee when it moves; the buyer needs no CKB of their own.
    const out = tx.outputs.findIndex((o) => o.type?.codeHash === sporeInfo.codeHash);
    tx.outputs[out]!.capacity += ckb(1);
    await tx.completeInputsByCapacity(organizer);
    await tx.completeFeeBy(organizer, 1000);
    const hash = await organizer.sendTransaction(tx);
    console.log(`minting ticket #${n} (spore ${id}): ${link(hash)}`);
    const res = await client.waitTransaction(hash, 0, 180_000);
    const cell = await client.getCell({ txHash: hash, index: out });
    if (!cell) throw new Error("minted ticket cell not found");
    return { sporeId: id, outPoint: cell.outPoint, cell, lock, block: Number(res?.blockNumber ?? 0n), designBytes: design.length, mintTx: hash };
  }

  /** A transaction moving a ticket to `to`, with `secret` in the witness (or none for a refund). */
  async function spend(t: Awaited<ReturnType<typeof mintTicket>>, to: ccc.Script, secret: string | undefined, since = 0n) {
    const tx = ccc.Transaction.from({
      cellDeps: [htlcDep],
      inputs: [{ previousOutput: t.outPoint, since }],
      outputs: [{ lock: to, type: t.cell.cellOutput.type, capacity: t.cell.cellOutput.capacity - FEE }],
      outputsData: [t.cell.outputData],
      witnesses: [ccc.hexFrom(ccc.WitnessArgs.from(secret ? { lock: secret } : {}).toBytes())],
    });
    await tx.addCellDepInfos(client, sporeInfo.cellDeps);
    // The testnet Spore script uses cobuild: a transfer must declare a TransferSpore action. It goes in
    // a second witness; the ticket lock reads only the first (the secret).
    injectCobuild(tx, [assembleTransferSporeAction(t.cell.cellOutput, tx.outputs[0]!)]);
    return tx;
  }

  // 2. Ticket #1 under H1.
  const s1 = newBuyerSecret();
  const t1 = await mintTicket(1, s1.paymentHash);

  // 3. Attacks.
  const attacks = {
    wrong_secret: await expectRefused(client, await spend(t1, buyerLock, newBuyerSecret().preimage)),
    right_secret_ticket_sent_to_attacker: await expectRefused(client, await spend(t1, attackerLock, s1.preimage)),
    refund_before_timeout: await expectRefused(client, await spend(t1, organizerLock, undefined, TIMEOUT)),
  };
  const expected: Record<keyof typeof attacks, number | null> = {
    wrong_secret: HtlcError.WrongSecret,
    right_secret_ticket_sent_to_attacker: HtlcError.WrongRecipient,
    refund_before_timeout: null, // refused by consensus (immature since) before the script runs
  };
  const attacksOk = (Object.keys(attacks) as (keyof typeof attacks)[]).every(
    (k) => attacks[k].refused && (expected[k] === null || ("script_error_code" in attacks[k] && attacks[k].script_error_code === expected[k])),
  );

  // 4. The buyer claims; the secret is read back from the chain.
  const claimHash = await client.sendTransaction(await spend(t1, buyerLock, s1.preimage));
  console.log(`buyer claims ticket #1: ${link(claimHash)}`);
  await client.waitTransaction(claimHash, 0, 180_000);
  const claimTx = await client.getTransaction(claimHash);
  const revealed = ccc.hexFrom(ccc.WitnessArgs.fromBytes(claimTx!.transaction.witnesses[0]!).lock ?? "0x");
  const revealedMatches = verifyPreimage(revealed, s1.paymentHash);
  const claimed = await client.getCell({ txHash: claimHash, index: 0 });
  const buyerOwns = claimed?.cellOutput.lock.hash() === buyerLock.hash() && claimed?.cellOutput.type?.hash() === t1.cell.cellOutput.type?.hash();
  const designKept = claimed?.outputData === t1.cell.outputData;

  // 5. Ticket #2 is never claimed; the organizer takes it back after the timeout.
  const s2 = newBuyerSecret();
  const t2 = await mintTicket(2, s2.paymentHash);
  const early = await expectRefused(client, await spend(t2, organizerLock, undefined, TIMEOUT));
  console.log(`waiting for ${TIMEOUT_BLOCKS} blocks after block ${t2.block}...`);
  while ((await client.getTip()) < BigInt(t2.block + TIMEOUT_BLOCKS + 1)) await new Promise((r) => setTimeout(r, 5_000));
  const refundHash = await client.sendTransaction(await spend(t2, organizerLock, undefined, TIMEOUT));
  console.log(`organizer takes ticket #2 back: ${link(refundHash)}`);
  const refundRes = await client.waitTransaction(refundHash, 0, 180_000);
  const returned = await client.getCell({ txHash: refundHash, index: 0 });
  const backWithOrganizer = returned?.cellOutput.lock.hash() === organizerLock.hash() && returned?.cellOutput.type?.hash() === t2.cell.cellOutput.type?.hash();

  const pass = attacksOk && revealedMatches && buyerOwns && designKept && early.refused && backWithOrganizer;
  const record = {
    proof: "p6-testnet-spore",
    question: "Does a real Spore ticket with the Stubb design, under the ticket lock on CKB testnet, go to the buyer only with the secret, and back to the organizer only after the timeout?",
    date: today(),
    network: { fiber: "not in this run (see proof 5)", topology: "CKB public testnet (Pudge)" },
    result: (pass ? "pass" : "fail") as "pass" | "fail",
    explorer: EXPLORER,
    lock: {
      binary: "contracts/ckb/build/htlc-lock",
      bytes: binary.length,
      sha256: sha256Hex(binary),
      code_hash_blake2b: codeHash,
      deploy_out_point: { tx_hash: deployOutPoint.txHash, index: Number(deployOutPoint.index) },
      deploy_link: link(deployOutPoint.txHash),
      deployed_in_this_run: deployedNow,
      timeout_since: `0x${TIMEOUT.toString(16)} (relative, ${TIMEOUT_BLOCKS} blocks)`,
    },
    spore: { code_hash: sporeInfo.codeHash, content_type: "image/svg+xml", design: "src/studio party theme, rendered by renderTicket()" },
    ticket_1: {
      spore_id: t1.sporeId,
      payment_hash: s1.paymentHash,
      design_bytes: t1.designBytes,
      cell_capacity_ckb: ccc.fixedPointToString(t1.cell.cellOutput.capacity),
      mint_tx: t1.mintTx,
      mint_link: link(t1.mintTx),
      attacks,
      attacks_all_refused_as_expected: attacksOk,
      claim_tx: claimHash,
      claim_link: link(claimHash),
      secret_read_from_claim_witness_matches_hash: revealedMatches,
      ticket_now_owned_by_buyer: buyerOwns,
      design_unchanged: designKept,
    },
    ticket_2: {
      spore_id: t2.sporeId,
      mint_tx: t2.mintTx,
      mint_link: link(t2.mintTx),
      mint_block: t2.block,
      refund_before_timeout: early,
      refund_tx: refundHash,
      refund_link: link(refundHash),
      refund_block: Number(refundRes?.blockNumber ?? 0n),
      ticket_back_with_organizer: backWithOrganizer,
    },
    organizer_plain_ckb_spent_this_run_tickets_included: ccc.fixedPointToString(startBalance - (await organizer.getBalance())),
  };
  console.log(JSON.stringify(record, null, 2));
  console.log(`\nsaved ${saveRun("p6-testnet-spore", record)}`);
  if (!pass) process.exit(1);
}

main().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(e);
    process.exit(1);
  },
);
