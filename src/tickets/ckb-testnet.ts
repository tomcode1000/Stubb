/**
 * The drop engine's ticket port on the PUBLIC CKB testnet: each ticket is a real Spore carrying the
 * Stubb ticket, under the ticket lock (contracts/ckb/build/htlc-lock), as in proof 6. By default the
 * Spore holds the small ticket record (drop, number, design sha256: 363 CKB of capacity); `onChain:
 * "svg"` stores the whole design instead, as proofs 6 and 11 did (about 5,300 CKB a ticket).
 * The engine learns a buyer's secret by reading it off the transaction that spent the ticket.
 *
 * Restart-safe: a ticket's ref is its mint outpoint, and everything else (lock, mint block, timeout)
 * is read back from the chain when it is not in memory. Each drop gets its own design and timeout.
 */
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { createSpore, getSporeScriptInfo, meltSpore } from "@ckb-ccc/spore";
import { assembleTransferSporeAction, injectCobuild } from "@ckb-ccc/spore/advanced";
import { encodeHtlcArgs, relativeBlocks } from "../ckb/htlc.js";
import type { TicketPort } from "../drop/engine.js";
import { CHECKIN_MAX_FEE, type CheckinRule, type TxView } from "../gate/checkin.js";
import { ckb, type Hex } from "../fiber/hex.js";
import type { EventKind } from "../studio/themes.js";
import { renderTicket, type TicketText } from "../studio/ticket.js";
import { encodeRecord, RECORD_CONTENT_TYPE, ticketRecord } from "../studio/ticket-record.js";

const FEE = 100_000n; // shannons taken from the ticket cell when it moves
export const explorerTx = (hash: string) => `https://testnet.explorer.nervos.org/transaction/${hash}`;

interface Minted {
  cell: ccc.Cell;
  lock: ccc.Script;
  block: number;
  mintTx: Hex;
  sporeId: Hex;
  /** Relative `since` after which the organizer may take the ticket back. */
  timeout: bigint;
  /** The design, served off chain when only the record is on chain. Absent for a ticket read back after a restart. */
  svg?: string;
}

/** A drop's ticket: its design and how many CKB blocks the winner has to claim it. */
export interface TicketSpec {
  kind: EventKind;
  text: TicketText;
  timeoutBlocks: number;
  /** The drop's checked AI background, if it has one: part of the design the record hashes. */
  art?: string;
}

/** Finds our earlier deployment of the ticket lock on testnet, or deploys it. */
export async function testnetLockDep(client: ccc.Client, organizer: ccc.Signer): Promise<{ codeHash: Hex; dep: ccc.CellDep }> {
  const binary = readFileSync("contracts/ckb/build/htlc-lock");
  const codeHash = ccc.hashCkb(binary) as Hex;
  const lock = (await organizer.getRecommendedAddressObj()).script;
  for await (const cell of client.findCellsByLock(lock, null, true)) {
    if (cell.outputData.length > 2 && ccc.hashCkb(cell.outputData) === codeHash) return { codeHash, dep: ccc.CellDep.from({ outPoint: cell.outPoint, depType: "code" }) };
  }
  const deploy = ccc.Transaction.from({ outputs: [{ lock }], outputsData: [ccc.hexFrom(binary)] });
  await deploy.completeInputsByCapacity(organizer);
  await deploy.completeFeeBy(organizer, 1000);
  const hash = await organizer.sendTransaction(deploy);
  await client.waitTransaction(hash, 0, 180_000);
  return { codeHash, dep: ccc.CellDep.from({ outPoint: { txHash: hash, index: 0 }, depType: "code" }) };
}

export class TestnetTickets implements TicketPort {
  readonly minted = new Map<string, Minted>();
  private readonly sporeInfo;
  private readonly spec: (dropId: string) => TicketSpec;

  constructor(
    private readonly client: ccc.Client,
    private readonly organizer: ccc.Signer,
    private readonly organizerLock: ccc.Script,
    private readonly codeHash: Hex,
    private readonly htlcDep: ccc.CellDep,
    spec: TicketSpec | ((dropId: string) => TicketSpec),
    readonly onChain: "record" | "svg" = "record",
  ) {
    this.spec = typeof spec === "function" ? spec : () => spec;
    this.sporeInfo = getSporeScriptInfo(client);
  }

  async mint(t: { dropId: string; ticketNo: number; paymentHash: Hex; buyerLockHash: Hex }): Promise<string> {
    const spec = this.spec(t.dropId);
    const timeout = relativeBlocks(spec.timeoutBlocks);
    const lock = ccc.Script.from({
      codeHash: this.codeHash,
      hashType: "data1",
      args: encodeHtlcArgs({ paymentHash: t.paymentHash, claimLockHash: t.buyerLockHash, refundLockHash: this.organizerLock.hash(), timeoutSince: timeout }),
    });
    const svg = renderTicket({ kind: spec.kind, text: spec.text, ticketNo: t.ticketNo, dropId: t.paymentHash.slice(2, 18), ...(spec.art ? { art: spec.art } : {}) });
    const data = this.onChain === "svg"
      ? { contentType: "image/svg+xml", content: ccc.bytesFrom(svg, "utf8") }
      : { contentType: RECORD_CONTENT_TYPE, content: ccc.bytesFrom(encodeRecord(ticketRecord({ dropId: t.dropId, ticketNo: t.ticketNo, svg })), "utf8") };
    const { tx, id } = await createSpore({ signer: this.organizer, data, to: lock });
    // One extra CKB in the ticket cell pays the fee when it moves; the buyer needs no CKB of their own.
    const out = tx.outputs.findIndex((o) => o.type?.codeHash === this.sporeInfo.codeHash);
    tx.outputs[out]!.capacity += ckb(1);
    await tx.completeInputsByCapacity(this.organizer);
    await tx.completeFeeBy(this.organizer, 1000);
    const hash = (await this.organizer.sendTransaction(tx)) as Hex;
    const res = await this.client.waitTransaction(hash, 0, 180_000);
    const cell = await this.client.getCell({ txHash: hash, index: out });
    if (!cell) throw new Error("minted ticket cell not found");
    const ref = `${hash}:${out}`;
    this.minted.set(ref, { cell, lock, block: Number(res?.blockNumber ?? 0n), mintTx: hash, sporeId: id as Hex, timeout, svg });
    return ref;
  }

  /** The transaction that moves a ticket to `to`; a buyer claims with their secret, the organizer refunds with none. */
  async spend(ref: string, to: ccc.Script, secret?: Hex): Promise<ccc.Transaction> {
    const m = await this.load(ref);
    const tx = ccc.Transaction.from({
      cellDeps: [this.htlcDep],
      inputs: [{ previousOutput: m.cell.outPoint, since: secret ? 0n : m.timeout }],
      outputs: [{ lock: to, type: m.cell.cellOutput.type, capacity: m.cell.cellOutput.capacity - FEE }],
      outputsData: [m.cell.outputData],
      witnesses: [ccc.hexFrom(ccc.WitnessArgs.from(secret ? { lock: secret } : {}).toBytes())],
    });
    await tx.addCellDepInfos(this.client, this.sporeInfo.cellDeps);
    // The testnet Spore script uses cobuild: a transfer declares a TransferSpore action in a second
    // witness; the ticket lock reads only the first (the secret).
    injectCobuild(tx, [assembleTransferSporeAction(m.cell.cellOutput, tx.outputs[0]!)]);
    return tx;
  }

  /**
   * Check-in: a transaction that destroys (melts) a claimed ticket and sends its CKB back to the
   * organizer. The ticket's holder signs it (their app does, at the gate); the fee comes out of the
   * ticket's own CKB, so the holder needs none. Returns the signed transaction for the gate to check.
   */
  async checkinTx(sporeId: Hex, holder: ccc.Signer): Promise<ccc.Transaction> {
    const { tx } = await meltSpore({ signer: holder, id: sporeId, tx: { outputs: [{ lock: this.organizerLock, capacity: ckb(62) }], outputsData: ["0x"] } });
    await tx.completeFeeChangeToOutput(holder, 0, 1000); // everything but the fee goes to the organizer
    return holder.signTransaction(tx);
  }

  async claimedSecret(ref: string): Promise<Hex | undefined> {
    const m = await this.load(ref);
    if (await this.client.getCellLive(m.cell.outPoint, false)) return undefined;
    for await (const t of this.client.findTransactions({ script: m.lock, scriptType: "lock", scriptSearchMode: "exact" }, "asc", 10)) {
      if (!t.isInput) continue;
      const tx = await this.client.getTransaction(t.txHash);
      const witness = tx?.transaction.witnesses[Number(t.cellIndex)];
      const secret = witness ? ccc.WitnessArgs.fromBytes(witness).lock : undefined;
      return secret ? (ccc.hexFrom(secret) as Hex) : undefined;
    }
    return undefined;
  }

  async expired(ref: string): Promise<boolean> {
    const m = await this.load(ref);
    return (await this.client.getTip()) >= BigInt(m.block) + (m.timeout & 0xffffffffffffffn) + 1n;
  }

  async takeBack(ref: string): Promise<void> {
    const hash = await this.client.sendTransaction(await this.spend(ref, this.organizerLock));
    await this.client.waitTransaction(hash, 0, 180_000);
  }

  get(ref: string): Minted {
    const m = this.minted.get(ref);
    if (!m) throw new Error(`unknown ticket ${ref}`);
    return m;
  }

  /** The minted ticket, from memory or read back from the chain (after a restart). */
  async load(ref: string): Promise<Minted> {
    const known = this.minted.get(ref);
    if (known) return known;
    const [txHash, index] = ref.split(":");
    if (!txHash || !index) throw new Error(`bad ticket ref ${ref}`);
    const res = await this.client.getTransaction(txHash);
    const cell = await this.client.getCell({ txHash, index: Number(index) });
    const type = cell?.cellOutput.type;
    if (!res || !cell || !type || type.codeHash !== this.sporeInfo.codeHash || cell.cellOutput.lock.codeHash !== this.codeHash) throw new Error(`unknown ticket ${ref}`);
    const args = ccc.bytesFrom(cell.cellOutput.lock.args);
    const timeout = Buffer.from(args.slice(96, 104)).readBigUInt64LE();
    const m: Minted = { cell, lock: cell.cellOutput.lock, block: Number(res.blockNumber ?? 0n), mintTx: txHash as Hex, sporeId: type.args as Hex, timeout };
    this.minted.set(ref, m);
    return m;
  }

  /**
   * What the gate checks a check-in against: where the ticket is now (after the buyer claimed it) and
   * what melting it must return to the organizer. Undefined if the ticket no longer exists.
   */
  async checkinRule(ref: string, maxFee = CHECKIN_MAX_FEE): Promise<CheckinRule | undefined> {
    const type = (await this.load(ref)).cell.cellOutput.type!;
    let now: ccc.Cell | undefined;
    // The client's cache still lists cells it saw before they were spent by someone else (the buyer's
    // claim): ask the node whether each is live, and drop spent ones from the cache.
    for (let i = 0; i < 5; i++) {
      now = await this.client.findSingletonCellByType(type, false);
      if (!now || (await this.client.getCellLive(now.outPoint, false))) break;
      await this.client.cache.markUnusable(now.outPoint);
      now = undefined;
    }
    if (!now) return undefined;
    return { ticket: { txHash: now.outPoint.txHash as Hex, index: Number(now.outPoint.index) }, ticketTypeHash: type.hash() as Hex, ticketCapacity: now.cellOutput.capacity, organizerLockHash: this.organizerLock.hash() as Hex, maxFee };
  }

  /** Sends a check-in transaction the gate has accepted. */
  async submit(tx: ccc.Transaction): Promise<Hex> {
    return (await this.client.sendTransaction(tx)) as Hex;
  }
}

/** The plain view of a transaction that the gate's rules read (src/gate/checkin.ts). */
export function txView(tx: ccc.Transaction): TxView {
  return {
    inputs: tx.inputs.map((i) => ({ txHash: i.previousOutput.txHash as Hex, index: Number(i.previousOutput.index) })),
    outputs: tx.outputs.map((o) => ({ lockHash: o.lock.hash() as Hex, ...(o.type ? { typeHash: o.type.hash() as Hex } : {}), capacity: o.capacity })),
  };
}
