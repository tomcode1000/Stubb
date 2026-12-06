/**
 * The drop engine's ticket port on the devnet CKB chain: tickets are cells under the ticket lock,
 * typed by the genesis simple_udt (Spore is not on the devnet; proof 6 shows the Spore version on
 * testnet). The engine learns a buyer's secret by reading it off the transaction that spent the ticket.
 */
import { ccc } from "@ckb-ccc/core";
import { encodeHtlcArgs, relativeBlocks } from "../../src/ckb/htlc.js";
import type { TicketPort } from "../../src/drop/engine.js";
import type { Hex } from "../../src/fiber/hex.js";
import { ckb } from "../../src/fiber/hex.js";
import { committed, rpc, SIMPLE_UDT_CODE_HASH } from "./ckb-devnet.js";

const TICKET_CAPACITY = ckb(400);
const FEE = 100_000n;

interface Minted {
  outPoint: { txHash: Hex; index: number };
  lock: ccc.Script;
  block: number;
  data: Hex;
}

export class DevnetTickets implements TicketPort {
  readonly minted = new Map<string, Minted>();
  readonly timeout: bigint;

  constructor(
    private readonly client: ccc.Client,
    private readonly organizer: ccc.Signer,
    private readonly organizerLock: ccc.Script,
    private readonly codeHash: Hex,
    private readonly htlcDep: ccc.CellDep,
    private readonly udtDep: ccc.CellDep,
    readonly timeoutBlocks: number,
  ) {
    this.timeout = relativeBlocks(timeoutBlocks);
  }

  private get ticketType() {
    return ccc.Script.from({ codeHash: SIMPLE_UDT_CODE_HASH, hashType: "data1", args: this.organizerLock.hash() });
  }

  async mint(t: { dropId: string; ticketNo: number; paymentHash: Hex; buyerLockHash: Hex }): Promise<string> {
    const lock = ccc.Script.from({
      codeHash: this.codeHash,
      hashType: "data1",
      args: encodeHtlcArgs({ paymentHash: t.paymentHash, claimLockHash: t.buyerLockHash, refundLockHash: this.organizerLock.hash(), timeoutSince: this.timeout }),
    });
    const amount = Buffer.alloc(16);
    amount.writeUInt8(1, 0);
    const data = ccc.hexFrom(Buffer.concat([amount, Buffer.from(`STUBB ${t.dropId} #${t.ticketNo}`)]));
    const tx = ccc.Transaction.from({ outputs: [{ lock, type: this.ticketType, capacity: TICKET_CAPACITY }], outputsData: [data] });
    tx.addCellDeps(this.udtDep);
    await tx.completeInputsByCapacity(this.organizer);
    await tx.completeFeeBy(this.organizer, 1000);
    const txHash = await this.organizer.sendTransaction(tx);
    const block = await committed(txHash);
    const ref = `${txHash}:0`;
    this.minted.set(ref, { outPoint: { txHash, index: 0 }, lock, block, data });
    return ref;
  }

  /** The transaction that moves a ticket to `to`; a buyer claims with their secret, the organizer refunds with none. */
  spend(ref: string, to: ccc.Script, secret?: Hex): ccc.Transaction {
    const m = this.get(ref);
    return ccc.Transaction.from({
      cellDeps: [this.htlcDep, this.udtDep],
      inputs: [{ previousOutput: m.outPoint, since: secret ? 0n : this.timeout }],
      outputs: [{ lock: to, type: this.ticketType, capacity: TICKET_CAPACITY - FEE }],
      outputsData: [m.data],
      witnesses: [ccc.hexFrom(ccc.WitnessArgs.from(secret ? { lock: secret } : {}).toBytes())],
    });
  }

  async claimedSecret(ref: string): Promise<Hex | undefined> {
    const m = this.get(ref);
    const live = await rpc<{ status: string }>("get_live_cell", [{ tx_hash: m.outPoint.txHash, index: "0x0" }, false]);
    if (live.status === "live") return undefined;
    const search = { script: { code_hash: m.lock.codeHash, hash_type: m.lock.hashType, args: m.lock.args }, script_type: "lock", script_search_mode: "exact" };
    const found = await rpc<{ objects: { tx_hash: Hex; io_type: string; io_index: string }[] }>("get_transactions", [search, "asc", "0x10"]);
    const spent = found.objects.find((o) => o.io_type === "input");
    if (!spent) return undefined;
    const tx = await rpc<{ transaction: { witnesses: Hex[] } }>("get_transaction", [spent.tx_hash]);
    const witness = tx.transaction.witnesses[Number(spent.io_index)];
    const secret = witness ? ccc.WitnessArgs.fromBytes(witness).lock : undefined;
    return secret ? (ccc.hexFrom(secret) as Hex) : undefined;
  }

  async expired(ref: string): Promise<boolean> {
    const tip = Number(await rpc<string>("get_tip_block_number", []));
    return tip >= this.get(ref).block + this.timeoutBlocks + 1;
  }

  async takeBack(ref: string): Promise<void> {
    await committed(await this.client.sendTransaction(this.spend(ref, this.organizerLock)));
  }

  private get(ref: string): Minted {
    const m = this.minted.get(ref);
    if (!m) throw new Error(`unknown ticket ${ref}`);
    return m;
  }
}
