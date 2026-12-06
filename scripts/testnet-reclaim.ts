/**
 * Takes back, on CKB testnet, every ticket still under our ticket lock whose refund goes to our
 * organizer and whose timeout has passed: leftovers from interrupted runs, whose buyer secret is gone.
 * Uses the lock's refund path (empty witness, since = timeout), exactly as a real organizer would.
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

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/testnet-reclaim.ts")) {
  const client = new ccc.ClientPublicTestnet();
  const organizer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
  reclaimExpiredTickets(client, organizer).then(
    (h) => {
      console.log(`${h.length} ticket(s) reclaimed`);
      process.exit(0);
    },
    (e: unknown) => {
      console.error(e);
      process.exit(1);
    },
  );
}
