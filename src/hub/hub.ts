/**
 * Stubb's hub as a service: it turns a buyer's USDT into the organizer's Fiber payment, one entry at a
 * time, and never holds anyone's money outright (the USDT stays in ERC20Swap under the buyer's hash).
 *
 * For each entry, `tick` moves it one step:
 *   awaiting   → the buyer's USDT arrives. Pay by address: the hub creates the deposit once it is paid
 *                in full. Then, if the lock passes `lockProblems`, the hub pays the organizer's Fiber hold.
 *   fiber-paid → the Fiber payment ends. Success hands the hub the buyer's secret, which claims the USDT.
 *                Failure (the organizer cancelled: lost, no-show or cancelled drop) refunds the USDT.
 *   lapsed     → the pay window closed without a full payment. Anything sent to a deposit address goes back.
 * Paying in CKB (src/hub/ckb-leg.ts) takes the same steps against a CKB lock instead of ERC20Swap; a CKB
 * payment that is short or late goes straight back to the buyer.
 * Chains are behind ports so every rule is testable without a network.
 */
import type { Address, Hex } from "viem";
import { FiberRpcError, type FiberClient, type PaymentStatus } from "../fiber/rpc.js";
import { ckbLockProblems, type CkbPayTerms, type LockedCell } from "./ckb-leg.js";
import type { DepositTerms } from "./deposit.js";
import { lockProblems, type LockPolicy } from "./usdt-leg.js";

export interface UsdtPort {
  currentBlock(): Promise<bigint>;
  isLocked(t: DepositTerms): Promise<boolean>;
  balanceOf(address: Address): Promise<bigint>;
  /** Creates the entry's deposit: it locks if paid in full before the deadline, else returns the money. */
  createDeposit(t: DepositTerms): Promise<Hex>;
  claim(t: DepositTerms, preimage: Hex): Promise<Hex>;
  /** Hub-signed refund, submitted by the hub, so the buyer signs nothing. */
  refund(t: DepositTerms): Promise<Hex>;
}

/** The hub's side of a CKB payment, on CKB L1. */
export interface CkbPort {
  tipBlock(): Promise<bigint>;
  /** The buyer's live cell under this entry's lock, if they have paid. */
  find(t: CkbPayTerms): Promise<(LockedCell & { outPoint: { txHash: Hex; index: number } }) | undefined>;
  /** Claims the cell with the secret; the whole cell goes to the hub. Any overpayment goes back to the buyer. */
  claim(t: CkbPayTerms, preimage: Hex): Promise<Hex>;
  /** Hub-consented refund: the whole cell back to the buyer at once. */
  refund(t: CkbPayTerms): Promise<Hex>;
}

export interface HubFiberPort {
  pay(invoice: string): Promise<void>;
  payment(paymentHash: Hex): Promise<{ status: PaymentStatus; preimage?: Hex } | undefined>;
}

/** The hub's own Fiber node. A payment the node has never seen reads as undefined. */
export function fiberHub(node: Pick<FiberClient, "sendPayment" | "getPayment">): HubFiberPort {
  return {
    async pay(invoice) {
      await node.sendPayment(invoice);
    },
    async payment(paymentHash) {
      try {
        const p = await node.getPayment(paymentHash);
        return { status: p.status, ...(p.payment_preimage ? { preimage: p.payment_preimage } : {}) };
      } catch (e) {
        if (e instanceof FiberRpcError && /not ?found/i.test(e.message)) return undefined;
        throw e;
      }
    },
  };
}

export type Stage = "awaiting" | "fiber-paid" | "claimed" | "refunded" | "lapsed";

export interface HubEntry {
  dropId: string;
  paymentHash: Hex;
  invoice: string;
  method: "wallet" | "address" | "ckb";
  /** USDT (wallet, address): the lock the entry must make. For pay by address, also where the buyer sends the money. */
  terms?: DepositTerms;
  /** CKB: the lock the buyer's CKB must sit under. */
  ckb?: CkbPayTerms;
  depositAddress?: Address;
  /** The Fiber hold's length from when the hub pays it; the terms' timelock was set from this same number. */
  fiberHoldSec: number;
  stage: Stage;
  txs: Partial<Record<"deposit" | "claim" | "refund", Hex>>;
  /** Why a payment was sent back, for the buyer's screen. */
  note?: string;
  error?: string;
}

export interface HubConfig {
  token: Address;
  hub: Address;
  blockTimeSec: number;
  marginSec: number;
  /** Seconds per CKB block, for CKB payments. */
  ckbBlockTimeSec?: number;
}

export class Hub {
  constructor(
    private readonly usdt: UsdtPort,
    private readonly fiber: HubFiberPort,
    private readonly cfg: HubConfig,
    private readonly ckb?: CkbPort,
  ) {}

  /** Moves every entry one step; returns the entries that changed. Errors are kept on the entry and retried. */
  async tick(entries: HubEntry[]): Promise<HubEntry[]> {
    const changed: HubEntry[] = [];
    const block = entries.some((e) => e.terms) ? await this.usdt.currentBlock() : 0n;
    const ckbTip = this.ckb && entries.some((e) => e.ckb) ? await this.ckb.tipBlock() : 0n;
    for (const e of entries) {
      const before = `${e.stage}|${e.error ?? ""}|${Object.keys(e.txs).length}`;
      try {
        if (e.method === "ckb") await this.stepCkb(e, ckbTip);
        else await this.step(e, block);
        delete e.error;
      } catch (err) {
        e.error = err instanceof Error ? err.message : String(err);
      }
      if (`${e.stage}|${e.error ?? ""}|${Object.keys(e.txs).length}` !== before) changed.push(e);
    }
    return changed;
  }

  private policy(e: HubEntry, block: bigint): LockPolicy {
    return { token: this.cfg.token, hub: this.cfg.hub, amount: e.terms!.amount, currentBlock: block, blockTimeSec: this.cfg.blockTimeSec, fiberHoldSec: e.fiberHoldSec, marginSec: this.cfg.marginSec };
  }

  /** Pays the organizer's hold, unless an earlier run already did (a crash between paying and saving). */
  private async payOnce(e: HubEntry): Promise<void> {
    if (!(await this.fiber.payment(e.paymentHash))) await this.fiber.pay(e.invoice);
    e.stage = "fiber-paid";
  }

  private async stepCkb(e: HubEntry, tip: bigint): Promise<void> {
    if (!this.ckb || !e.ckb || !this.cfg.ckbBlockTimeSec) throw new Error("CKB payments are not connected");
    const t = e.ckb;
    if (e.stage === "awaiting") {
      const cell = await this.ckb.find(t);
      if (!cell) {
        if (tip > t.payBeforeBlock) e.stage = "lapsed";
        return;
      }
      const problems = ckbLockProblems(cell, t, { tipBlock: tip, blockTimeSec: this.cfg.ckbBlockTimeSec, fiberHoldSec: e.fiberHoldSec, marginSec: this.cfg.marginSec });
      if (problems.length) {
        // Short, late or nearly expired: never pay against it; send it all back now.
        e.txs.refund = await this.ckb.refund(t);
        e.stage = "refunded";
        e.note = `payment returned: ${problems.join("; ")}`;
        return;
      }
      await this.payOnce(e);
      return;
    }
    if (e.stage === "fiber-paid") {
      const p = await this.fiber.payment(e.paymentHash);
      if (p?.status === "Success") {
        if (!p.preimage) throw new Error("Fiber payment succeeded without a preimage");
        e.txs.claim = await this.ckb.claim(t, p.preimage);
        e.stage = "claimed";
      } else if (p?.status === "Failed") {
        e.txs.refund = await this.ckb.refund(t);
        e.stage = "refunded";
      }
    }
  }

  private async step(e: HubEntry, block: bigint): Promise<void> {
    if (!e.terms) throw new Error("USDT entry without terms");
    if (e.stage === "awaiting") {
      if (await this.usdt.isLocked(e.terms)) {
        const problems = lockProblems(e.terms, this.policy(e, block));
        if (problems.length) throw new Error(`lock refused: ${problems.join("; ")}`);
        await this.payOnce(e);
        return;
      }
      if (e.method === "address" && !e.txs.deposit && (await this.usdt.balanceOf(e.depositAddress!)) >= e.terms.amount && block < e.terms.lockDeadline) {
        e.txs.deposit = await this.usdt.createDeposit(e.terms); // locks; the next tick pays Fiber
        return;
      }
      if (block >= e.terms.lockDeadline) {
        // Too late to lock: a deposit created now sends whatever arrived back to the buyer.
        if (e.method === "address" && !e.txs.deposit && (await this.usdt.balanceOf(e.depositAddress!)) > 0n) e.txs.deposit = await this.usdt.createDeposit(e.terms);
        e.stage = "lapsed";
      }
      return;
    }
    if (e.stage === "fiber-paid") {
      const p = await this.fiber.payment(e.paymentHash);
      if (p?.status === "Success") {
        if (!p.preimage) throw new Error("Fiber payment succeeded without a preimage");
        e.txs.claim = await this.usdt.claim(e.terms, p.preimage);
        e.stage = "claimed";
      } else if (p?.status === "Failed") {
        e.txs.refund = await this.usdt.refund(e.terms);
        e.stage = "refunded";
      }
    }
  }
}
