/**
 * The hub's CkbPort on a real CKB chain (CCC): finds a buyer's CKB under an entry's lock, claims it with
 * the secret, or refunds it at once by spending one of the hub's own cells beside it (the lock reads that
 * as the hub's consent). Refunds and claims move the whole cell; the lock refuses anything less.
 */
import { ccc } from "@ckb-ccc/core";
import { HTLC_MAX_FEE } from "../ckb/htlc.js";
import type { Hex } from "../fiber/hex.js";
import { ckbPayArgs, SHANNONS, type CkbPayTerms } from "./ckb-leg.js";
import type { CkbPort } from "./hub.js";

/** Smallest plain cell: 61 CKB. An overpayment below that stays with the hub (it can't be sent alone). */
const MIN_CELL = 61n * SHANNONS;

export interface CkbChain {
  client: ccc.Client;
  hub: ccc.Signer;
  hubLock: ccc.Script;
  /** The HTLC lock binary (contracts/ckb/build/htlc-lock): its data1 code hash and a cell dep on it. */
  codeHash: Hex;
  dep: ccc.CellDep;
}

export const payLock = (c: Pick<CkbChain, "codeHash">, t: CkbPayTerms) => ccc.Script.from({ codeHash: c.codeHash, hashType: "data1", args: ckbPayArgs(t) });

/** The address a buyer sends CKB to for this entry. */
export function payAddress(c: CkbChain, t: CkbPayTerms): string {
  return ccc.Address.fromScript(payLock(c, t), c.client).toString();
}

export function ckbChainPort(c: CkbChain): CkbPort {
  const live = async (t: CkbPayTerms) => {
    for await (const cell of c.client.findCellsByLock(payLock(c, t), null, true)) {
      if (cell.cellOutput.type) continue;
      // The client's cache can list a cell after someone else spent it: ask the node.
      if (!(await c.client.getCellLive(cell.outPoint, false))) {
        await c.client.cache.markUnusable(cell.outPoint);
        continue;
      }
      const tx = await c.client.getTransaction(cell.outPoint.txHash);
      return { cell, blockNumber: tx?.blockNumber ?? 0n };
    }
    return undefined;
  };
  const refundLock = (t: CkbPayTerms) => ccc.Script.from(t.refundLock);

  return {
    tipBlock: () => c.client.getTip(),
    async find(t) {
      const f = await live(t);
      return f && { capacity: f.cell.cellOutput.capacity, blockNumber: f.blockNumber, outPoint: { txHash: f.cell.outPoint.txHash as Hex, index: Number(f.cell.outPoint.index) } };
    },
    async claim(t, preimage) {
      const f = await live(t);
      if (!f) throw new Error("no CKB under this entry's lock");
      const capacity = f.cell.cellOutput.capacity;
      const tx = ccc.Transaction.from({
        cellDeps: [c.dep],
        inputs: [{ previousOutput: f.cell.outPoint, since: 0n }],
        outputs: [{ lock: c.hubLock, capacity: capacity - HTLC_MAX_FEE }],
        outputsData: ["0x"],
        witnesses: [ccc.hexFrom(ccc.WitnessArgs.from({ lock: preimage }).toBytes())],
      });
      const excess = capacity - t.amount;
      if (excess < MIN_CELL) return (await c.client.sendTransaction(tx)) as Hex;
      // Overpaid: the hub sends the extra back to the buyer from its own cells, in the same transaction.
      tx.addOutput({ lock: refundLock(t), capacity: excess });
      await tx.completeInputsByCapacity(c.hub);
      await tx.completeFeeBy(c.hub, 1000);
      return (await c.hub.sendTransaction(tx)) as Hex;
    },
    async refund(t) {
      const f = await live(t);
      if (!f) throw new Error("no CKB under this entry's lock");
      const tx = ccc.Transaction.from({
        cellDeps: [c.dep],
        inputs: [{ previousOutput: f.cell.outPoint, since: 0n }],
        outputs: [{ lock: refundLock(t), capacity: f.cell.cellOutput.capacity }],
        outputsData: ["0x"],
        witnesses: [ccc.hexFrom(ccc.WitnessArgs.from({}).toBytes())], // no secret: the refund path
      });
      await tx.completeInputsAtLeastOne(c.hub); // the hub's own cell: its consent to an early refund
      await tx.completeFeeBy(c.hub, 1000);
      return (await c.hub.sendTransaction(tx)) as Hex;
    },
  };
}
