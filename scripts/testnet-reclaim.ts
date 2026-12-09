/**
 * Takes back, on CKB testnet, every ticket still under our ticket lock whose refund goes to our
 * organizer and whose timeout has passed: leftovers from interrupted runs, whose buyer secret is gone.
 * Uses the lock's refund path (empty witness, since = timeout), exactly as a real organizer would.
 *
 * Also returns CKB payments left under the lock by interrupted runs of proof 14: the hub consents
 * (spends a cell of its own beside it), so the whole cell goes back to the test buyer at once.
 */
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { getSporeScriptInfo } from "@ckb-ccc/spore";
import { assembleTransferSporeAction, injectCobuild } from "@ckb-ccc/spore/advanced";

const FEE = 100_000n;

export async function reclaimExpiredTickets(client: ccc.Client, organizer: ccc.Signer, log = console.log): Promise<string[]> {
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  const codeHash = ccc.hashCkb(readFileSync("contracts/ckb/build/htlc-lock"));
  const sporeInfo = getSporeScriptInfo(client);
  let deployOutPoint: ccc.OutPoint | undefined;
  for await (const cell of client.findCellsByLock(organizerLock, null, true)) {
    if (cell.outputData.length > 2 && ccc.hashCkb(cell.outputData) === codeHash) deployOutPoint = cell.outPoint;
  }
  if (!deployOutPoint) return [];

  const tip = await client.getTip();
  const hashes: string[] = [];
  const search = { script: { codeHash, hashType: "data1" as const, args: "0x" }, scriptType: "lock" as const, scriptSearchMode: "prefix" as const, withData: true };
  for await (const cell of client.findCells(search)) {
    const args = ccc.bytesFrom(cell.cellOutput.lock.args);
    if (args.length !== 104 || ccc.hexFrom(args.slice(64, 96)) !== organizerLock.hash()) continue;
    const since = new DataView(args.buffer, args.byteOffset + 96, 8).getBigUint64(0, true);
    const blocks = since & ((1n << 56n) - 1n);
    const tx = await client.getTransaction(cell.outPoint.txHash);
    if (!tx?.blockNumber || tip < tx.blockNumber + blocks + 1n) {
      log(`ticket ${cell.outPoint.txHash} not expired yet`);
      continue;
    }
    const refund = ccc.Transaction.from({
      cellDeps: [{ outPoint: deployOutPoint, depType: "code" }],
      inputs: [{ previousOutput: cell.outPoint, since }],
      outputs: [{ lock: organizerLock, type: cell.cellOutput.type, capacity: cell.cellOutput.capacity - FEE }],
      outputsData: [cell.outputData],
      witnesses: [ccc.hexFrom(ccc.WitnessArgs.from({}).toBytes())],
    });
    if (cell.cellOutput.type?.codeHash === sporeInfo.codeHash) {
      await refund.addCellDepInfos(client, sporeInfo.cellDeps);
      injectCobuild(refund, [assembleTransferSporeAction(cell.cellOutput, refund.outputs[0]!)]);
    }
    const hash = await client.sendTransaction(refund);
    log(`reclaimed expired ticket ${cell.outPoint.txHash}: https://testnet.explorer.nervos.org/transaction/${hash}`);
    hashes.push(hash);
  }
  return hashes;
}

/** Hub-consented refunds of CKB payments (no type) whose refund goes to `buyer`, at least `minAgeBlocks` old. */
export async function returnStrayPayments(client: ccc.Client, hub: ccc.Signer, buyer: ccc.Script, minAgeBlocks = 200n, log = console.log): Promise<string[]> {
  const hubLock = (await hub.getRecommendedAddressObj()).script;
  const codeHash = ccc.hashCkb(readFileSync("contracts/ckb/build/htlc-lock"));
  let dep: ccc.OutPoint | undefined;
  const organizer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
  for await (const cell of client.findCellsByLock((await organizer.getRecommendedAddressObj()).script, null, true)) {
    if (cell.outputData.length > 2 && ccc.hashCkb(cell.outputData) === codeHash) dep = cell.outPoint;
  }
  if (!dep) return [];
  const tip = await client.getTip();
  const hashes: string[] = [];
  const search = { script: { codeHash, hashType: "data1" as const, args: "0x" }, scriptType: "lock" as const, scriptSearchMode: "prefix" as const, withData: true };
  for await (const cell of client.findCells(search)) {
    const args = ccc.bytesFrom(cell.cellOutput.lock.args);
    if (cell.cellOutput.type || args.length !== 104) continue;
    if (ccc.hexFrom(args.slice(32, 64)) !== hubLock.hash() || ccc.hexFrom(args.slice(64, 96)) !== buyer.hash()) continue;
    const tx = await client.getTransaction(cell.outPoint.txHash);
    if (!tx?.blockNumber || tip < tx.blockNumber + minAgeBlocks) continue;
    const refund = ccc.Transaction.from({
      cellDeps: [{ outPoint: dep, depType: "code" }],
      inputs: [{ previousOutput: cell.outPoint, since: 0n }],
      outputs: [{ lock: buyer, capacity: cell.cellOutput.capacity }],
      outputsData: ["0x"],
      witnesses: [ccc.hexFrom(ccc.WitnessArgs.from({}).toBytes())],
    });
    await refund.completeInputsAtLeastOne(hub);
    await refund.completeFeeBy(hub, 1000);
    const hash = await hub.sendTransaction(refund);
    log(`returned ${cell.cellOutput.capacity / 100_000_000n} CKB to the buyer: https://testnet.explorer.nervos.org/transaction/${hash}`);
    hashes.push(hash);
  }
  return hashes;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/testnet-reclaim.ts")) {
  const client = new ccc.ClientPublicTestnet();
  const organizer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
  const main = async () => {
    const tickets = await reclaimExpiredTickets(client, organizer);
    let payments: string[] = [];
    try {
      const hub = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-hub.key", "utf8").trim());
      const buyer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-buyer.key", "utf8").trim());
      // Pass a smaller minimum age (in blocks) only when no proof is running: e.g. npm run testnet:reclaim -- 10
      payments = await returnStrayPayments(client, hub, (await buyer.getRecommendedAddressObj()).script, BigInt(process.argv[2] ?? 200));
    } catch (e) {
      if (!(e instanceof Error && /ENOENT/.test(e.message))) throw e;
    }
    return [tickets, payments] as const;
  };
  main().then(
    ([h, p]) => {
      console.log(`${h.length} ticket(s) reclaimed, ${p.length} CKB payment(s) returned`);
      process.exit(0);
    },
    (e: unknown) => {
      console.error(e);
      process.exit(1);
    },
  );
}
