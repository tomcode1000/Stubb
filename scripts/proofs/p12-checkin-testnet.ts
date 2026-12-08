/**
 * Proof 12: check-in returns the ticket's CKB to the organizer, on the PUBLIC CKB testnet.
 *
 * 1. The organizer mints one ticket as the small record (363 CKB of capacity) under the ticket lock.
 * 2. The buyer claims it with their secret (as in proofs 6 and 11).
 * 3. Attack: the organizer tries to destroy the buyer's ticket. The chain must refuse: only the holder can.
 * 4. At the gate, the buyer signs a check-in that destroys the ticket and sends its CKB to the
 *    organizer. The gate checks it with src/gate/checkin.ts, then submits it.
 * 5. The ticket is gone (it can't get anyone in twice), and the organizer's wallet is back to where
 *    it started, less transaction fees.
 *
 * Keys (gitignored, never printed): keys/testnet-organizer.key and keys/testnet-buyer.key.
 * Usage: npm run proof:12 (about 3 minutes)
 */
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import type { Hex } from "../../src/fiber/hex.js";
import { newBuyerSecret } from "../../src/fiber/secret.js";
import { admit, CHECKIN_MAX_FEE, checkinProblems, type CheckinRule } from "../../src/gate/checkin.js";
import { SAMPLE_TEXT } from "../../src/studio/samples.js";
import { saveRun, today } from "./lib.js";
import { explorerTx, testnetLockDep, TestnetTickets, txView } from "../../src/tickets/ckb-testnet.js";

const shannons = (n: bigint) => Number(n) / 1e8;

async function main() {
  const client = new ccc.ClientPublicTestnet();
  const organizer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  const buyer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-buyer.key", "utf8").trim());
  const buyerLock = (await buyer.getRecommendedAddressObj()).script;
  const { codeHash, dep } = await testnetLockDep(client, organizer);
  const tickets = new TestnetTickets(client, organizer, organizerLock, codeHash, dep, { kind: "party", text: SAMPLE_TEXT.party, timeoutBlocks: 10 });

  // The indexer can trail a committed transaction by a moment: read the balance until it moves.
  const balance = () => client.getBalance([organizerLock]);
  const settledBalance = async (before: bigint) => {
    for (let i = 0; i < 30; i++) {
      const b = await balance();
      if (b !== before) return b;
      await new Promise((r) => setTimeout(r, 2_000));
    }
    return balance();
  };

  const start = await balance();
  const secret = newBuyerSecret();
  const ref = await tickets.mint({ dropId: "checkin-proof-1", ticketNo: 1, paymentHash: secret.paymentHash, buyerLockHash: buyerLock.hash() as Hex });
  const minted = tickets.get(ref);
  const afterMint = await settledBalance(start);
  console.log(`ticket minted (${shannons(minted.cell.cellOutput.capacity)} CKB): ${explorerTx(minted.mintTx)}`);

  const claimTx = await client.sendTransaction(await tickets.spend(ref, buyerLock, secret.preimage));
  await client.waitTransaction(claimTx, 0, 180_000);
  const ticket = await client.getCell({ txHash: claimTx, index: 0 });
  if (!ticket || ticket.cellOutput.lock.hash() !== buyerLock.hash()) throw new Error("claimed ticket not found in the buyer's wallet");
  console.log(`buyer claimed the ticket: ${explorerTx(claimTx)}`);

  // Attack: the organizer tries to destroy a ticket the buyer now holds.
  let organizerMeltRefused = false;
  let organizerMeltError = "";
  try {
    const forged = await tickets.checkinTx(minted.sporeId, organizer);
    // Give the chain the buyer's lock code, so the lock itself runs and judges the organizer's attempt.
    await forged.addCellDepsOfKnownScripts(client, ccc.KnownScript.Secp256k1Blake160);
    forged.outputs[0]!.capacity -= 2_000n; // cover the fee for the extra cell dep
    await client.sendTransaction(forged);
  } catch (e) {
    organizerMeltRefused = true;
    organizerMeltError = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  }
  console.log(`organizer tries to destroy the buyer's ticket: ${organizerMeltRefused ? "refused" : "ACCEPTED"}`);

  // At the gate: the buyer's app signs the check-in; the gate checks it, then submits it.
  const checkin = await tickets.checkinTx(minted.sporeId, buyer);
  const rule: CheckinRule = {
    ticket: { txHash: claimTx as Hex, index: 0 },
    ticketTypeHash: ticket.cellOutput.type!.hash() as Hex,
    ticketCapacity: ticket.cellOutput.capacity,
    organizerLockHash: organizerLock.hash() as Hex,
    maxFee: CHECKIN_MAX_FEE,
  };
  const problems = checkinProblems(txView(checkin), rule);
  if (problems.length) throw new Error(`gate refused the check-in: ${problems.join("; ")}`);
  const checkinHash = await client.sendTransaction(checkin);
  await client.waitTransaction(checkinHash, 0, 180_000);
  const end = await settledBalance(afterMint);
  console.log(`checked in, ticket destroyed, CKB back to the organizer: ${explorerTx(checkinHash)}`);

  const ticketGone = !(await client.getCellLive(ticket.outPoint, false));
  const secondEntry = admit(txView(checkin), rule, new Set([`${claimTx}:0`]));
  const returned = checkin.outputs.filter((o) => o.lock.hash() === organizerLock.hash()).reduce((s, o) => s + o.capacity, 0n);

  const checks = {
    ticketWasSmallRecord: minted.cell.cellOutput.capacity < ccc.fixedPointFrom(400),
    buyerHeldTicket: ticket.cellOutput.lock.hash() === buyerLock.hash(),
    organizerCannotDestroyBuyersTicket: organizerMeltRefused,
    gateAcceptedCheckin: problems.length === 0,
    ticketDestroyed: ticketGone,
    secondEntryTurnedAway: !secondEntry.ok,
    organizerGotTicketCkbBack: returned >= ticket.cellOutput.capacity - CHECKIN_MAX_FEE,
    netCostUnderOneCkb: start - end < ccc.fixedPointFrom(1),
  };
  const record = {
    proof: "12",
    question: "Does check-in destroy the ticket and give its CKB back to the organizer, so an attended ticket costs only fees?",
    date: today(),
    network: { fiber: "not used in this proof", topology: "Public CKB testnet: Spore ticket record under the ticket lock" },
    result: Object.values(checks).every(Boolean) ? ("pass" as const) : ("fail" as const),
    ticket: { sporeId: minted.sporeId, capacityCkb: shannons(minted.cell.cellOutput.capacity), onChain: tickets.onChain },
    txs: { mint: explorerTx(minted.mintTx), claim: explorerTx(claimTx), checkin: explorerTx(checkinHash) },
    organizerMeltAttempt: { refused: organizerMeltRefused, error: organizerMeltError },
    organizerCkb: {
      start: shannons(start),
      afterMint: shannons(afterMint),
      end: shannons(end),
      paidAtMint: shannons(start - afterMint),
      returnedAtCheckin: shannons(returned),
      netCost: shannons(start - end),
    },
    checks,
  };
  console.log(JSON.stringify({ organizerCkb: record.organizerCkb, checks }, null, 2));
  console.log(`\nsaved ${saveRun("p12-checkin-testnet", record)}`);
  process.exit(record.result === "pass" ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
