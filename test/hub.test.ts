import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import { hexToBytes, sha256Hex } from "../src/fiber/secret.js";
import { depositTerms, type DepositTerms } from "../src/hub/deposit.js";
import { fiberHub, Hub, type CkbPort, type HubEntry, type HubFiberPort, type UsdtPort } from "../src/hub/hub.js";
import { swapKey } from "../src/hub/usdt-leg.js";
import { ckbPayTerms, SHANNONS, type CkbPayTerms } from "../src/hub/ckb-leg.js";
import { FiberRpcError, type PaymentStatus } from "../src/fiber/rpc.js";

const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
const hub = a(1), token = a(2), buyer = a(5), deposit = a(9);
const PRICE = 25n * 10n ** 18n;
const preimage = `0x${"11".repeat(32)}` as Hex;

class FakeUsdt implements UsdtPort {
  block = 1_000n;
  locked = new Set<string>();
  balances = new Map<string, bigint>();
  calls: string[] = [];
  failClaim = false;
  async currentBlock() { return this.block; }
  async isLocked(t: DepositTerms) { return this.locked.has(swapKey(t)); }
  async balanceOf(x: Address) { return this.balances.get(x) ?? 0n; }
  async createDeposit(t: DepositTerms) {
    this.calls.push("createDeposit");
    const bal = this.balances.get(deposit) ?? 0n;
    if (this.block < t.lockDeadline && bal >= t.amount) this.locked.add(swapKey(t));
    this.balances.set(deposit, 0n);
    return "0xd0" as Hex;
  }
  async claim(t: DepositTerms, p: Hex) {
    if (this.failClaim) throw new Error("rpc down");
    if (sha256Hex(hexToBytes(p)) !== t.preimageHash) throw new Error("wrong preimage");
    this.calls.push("claim");
    this.locked.delete(swapKey(t));
    return "0xc1" as Hex;
  }
  async refund(t: DepositTerms) {
    this.calls.push("refund");
    this.locked.delete(swapKey(t));
    return "0xf1" as Hex;
  }
}

class FakeFiber implements HubFiberPort {
  paid: string[] = [];
  result?: { status: PaymentStatus; preimage?: Hex };
  async pay(invoice: string) { this.paid.push(invoice); this.result ??= { status: "Inflight" }; }
  async payment() { return this.result; }
}

function setup(method: "wallet" | "address", over: Partial<DepositTerms> = {}) {
  const usdt = new FakeUsdt();
  const fiber = new FakeFiber();
  const terms = { ...depositTerms({ preimageHash: sha256Hex(hexToBytes(preimage)), amount: PRICE, token, hub, refundAddress: buyer, currentBlock: 1_000n, blockTimeSec: 0.45, payWindowSec: 900, fiberHoldSec: 9_600, marginSec: 1_800 }), ...over };
  const entry: HubEntry = { dropId: "d1", paymentHash: terms.preimageHash, invoice: "fibt1-inv", method, terms, fiberHoldSec: 9_600, ...(method === "address" ? { depositAddress: deposit } : {}), stage: "awaiting", txs: {} };
  const h = new Hub(usdt, fiber, { token, hub, blockTimeSec: 0.45, marginSec: 1_800 });
  return { usdt, fiber, entry, h };
}

describe("hub: connected wallet", () => {
  it("waits until the USDT is locked, then pays the organizer's Fiber hold once", async () => {
    const { usdt, fiber, entry, h } = setup("wallet");
    await h.tick([entry]);
    expect(fiber.paid).toEqual([]);
    usdt.locked.add(swapKey(entry.terms!));
    await h.tick([entry]);
    await h.tick([entry]);
    expect(fiber.paid).toEqual(["fibt1-inv"]);
    expect(entry.stage).toBe("fiber-paid");
  });
  it("refuses a lock whose timelock is too short for the hold, and does not pay", async () => {
    const { usdt, fiber, entry, h } = setup("wallet");
    entry.terms = { ...entry.terms!, timelock: entry.terms!.timelock - 25_000n };
    usdt.locked.add(swapKey(entry.terms!));
    await h.tick([entry]);
    expect(fiber.paid).toEqual([]);
    expect(entry.error).toMatch(/timelock/);
  });
  it("claims the USDT with the secret Fiber returns when the ticket is claimed", async () => {
    const { usdt, fiber, entry, h } = setup("wallet");
    usdt.locked.add(swapKey(entry.terms!));
    await h.tick([entry]);
    fiber.result = { status: "Success", preimage };
    await h.tick([entry]);
    expect(entry).toMatchObject({ stage: "claimed", txs: { claim: "0xc1" } });
  });
  it("refunds the USDT when the Fiber payment fails (lost, no-show or cancelled)", async () => {
    const { usdt, fiber, entry, h } = setup("wallet");
    usdt.locked.add(swapKey(entry.terms!));
    await h.tick([entry]);
    fiber.result = { status: "Failed" };
    await h.tick([entry]);
    expect(entry).toMatchObject({ stage: "refunded", txs: { refund: "0xf1" } });
    expect(usdt.locked.size).toBe(0);
  });
  it("keeps the error and retries a failed claim on the next tick", async () => {
    const { usdt, fiber, entry, h } = setup("wallet");
    usdt.locked.add(swapKey(entry.terms!));
    await h.tick([entry]);
    fiber.result = { status: "Success", preimage };
    usdt.failClaim = true;
    await h.tick([entry]);
    expect(entry).toMatchObject({ stage: "fiber-paid", error: "rpc down" });
    usdt.failClaim = false;
    await h.tick([entry]);
    expect(entry.stage).toBe("claimed");
    expect(entry.error).toBeUndefined();
  });
  it("lapses an entry that never paid within the pay window", async () => {
    const { usdt, fiber, entry, h } = setup("wallet");
    usdt.block = entry.terms!.lockDeadline;
    await h.tick([entry]);
    expect(entry.stage).toBe("lapsed");
    expect(fiber.paid).toEqual([]);
  });
});

describe("hub: pay by address", () => {
  it("does nothing until the full price has arrived", async () => {
    const { usdt, fiber, entry, h } = setup("address");
    usdt.balances.set(deposit, PRICE - 1n);
    await h.tick([entry]);
    expect(usdt.calls).toEqual([]);
    expect(fiber.paid).toEqual([]);
  });
  it("creates the deposit once paid in full, then pays Fiber on the next tick", async () => {
    const { usdt, fiber, entry, h } = setup("address");
    usdt.balances.set(deposit, PRICE);
    await h.tick([entry]);
    expect(entry.txs.deposit).toBe("0xd0");
    expect(fiber.paid).toEqual([]);
    await h.tick([entry]);
    expect(fiber.paid).toEqual(["fibt1-inv"]);
  });
  it("returns a partial payment once the pay window closes", async () => {
    const { usdt, fiber, entry, h } = setup("address");
    usdt.balances.set(deposit, PRICE - 1n);
    usdt.block = entry.terms!.lockDeadline;
    await h.tick([entry]);
    expect(usdt.calls).toEqual(["createDeposit"]);
    expect(usdt.balances.get(deposit)).toBe(0n);
    expect(entry.stage).toBe("lapsed");
    expect(fiber.paid).toEqual([]);
  });
  it("lapses quietly when nothing was sent", async () => {
    const { usdt, entry, h } = setup("address");
    usdt.block = entry.terms!.lockDeadline + 5n;
    await h.tick([entry]);
    expect(usdt.calls).toEqual([]);
    expect(entry.stage).toBe("lapsed");
  });
});

describe("hub: tick reporting", () => {
  it("returns only the entries that changed", async () => {
    const one = setup("wallet");
    const two = setup("wallet", { preimageHash: `0x${"22".repeat(32)}` });
    one.usdt.locked.add(swapKey(one.entry.terms!));
    const h = one.h;
    const changed = await h.tick([one.entry, two.entry]);
    expect(changed).toEqual([one.entry]);
  });
});

describe("hub: restarts and its Fiber node", () => {
  it("never pays twice: after a crash between paying and saving, the existing payment is kept", async () => {
    const { usdt, fiber, entry, h } = setup("wallet");
    usdt.locked.add(swapKey(entry.terms!));
    fiber.result = { status: "Inflight" }; // paid before the crash, but the stage was not saved
    await h.tick([entry]);
    expect(fiber.paid).toEqual([]);
    expect(entry.stage).toBe("fiber-paid");
  });
  it("reads the hub node: a payment it never saw is undefined; the secret comes back on success", async () => {
    const node = {
      sendPayment: async () => ({}) as never,
      getPayment: async (h: Hex) => {
        if (h === preimage) throw new FiberRpcError("get_payment", -32000, "Payment session not found");
        return { payment_hash: h, status: "Success" as const, payment_preimage: preimage, fee: "0x0" as Hex, created_at: "0x0" as Hex, last_updated_at: "0x0" as Hex };
      },
    };
    const f = fiberHub(node);
    expect(await f.payment(preimage)).toBeUndefined();
    expect(await f.payment(`0x${"22".repeat(32)}`)).toEqual({ status: "Success", preimage });
  });
  it("passes other node errors on, so the entry keeps the error and retries", async () => {
    const f = fiberHub({ sendPayment: async () => ({}) as never, getPayment: async () => { throw new FiberRpcError("get_payment", -1, "node is syncing"); } });
    await expect(f.payment(preimage)).rejects.toThrow(/syncing/);
  });
});

describe("hub: paying in CKB", () => {
  type Cell = { capacity: bigint; blockNumber: bigint; outPoint: { txHash: Hex; index: number } };
  class FakeCkb implements CkbPort {
    tip = 2_000n;
    cell?: Cell;
    calls: string[] = [];
    async tipBlock() { return this.tip; }
    async find() { return this.cell; }
    async claim(_t: CkbPayTerms, p: Hex) {
      if (sha256Hex(hexToBytes(p)) !== _t.paymentHash) throw new Error("wrong preimage");
      this.calls.push("claim"); this.cell = undefined; return "0xc2" as Hex;
    }
    async refund() { this.calls.push("refund"); this.cell = undefined; return "0xf2" as Hex; }
  }
  const lock = { codeHash: `0x${"9b".repeat(32)}` as Hex, hashType: "type" as const, args: "0x12" as Hex };
  function ckbSetup() {
    const ckb = new FakeCkb();
    const fiber = new FakeFiber();
    const t = ckbPayTerms({ paymentHash: sha256Hex(hexToBytes(preimage)), amount: 3_400n * SHANNONS, hubLockHash: `0x${"4b".repeat(32)}`, refundLock: lock, refundLockHash: `0x${"b0".repeat(32)}`, tipBlock: 2_000n, blockTimeSec: 8, payWindowSec: 900, fiberHoldSec: 9_600, marginSec: 1_800 });
    const entry: HubEntry = { dropId: "d1", paymentHash: t.paymentHash, invoice: "fibt1-ckb", method: "ckb", ckb: t, fiberHoldSec: 9_600, stage: "awaiting", txs: {} };
    const h = new Hub(new FakeUsdt(), fiber, { token, hub, blockTimeSec: 0.45, marginSec: 1_800, ckbBlockTimeSec: 8 }, ckb);
    return { ckb, fiber, entry, h, t };
  }
  const at = (capacity: bigint, blockNumber = 2_001n): Cell => ({ capacity, blockNumber, outPoint: { txHash: `0x${"cc".repeat(32)}`, index: 0 } });

  it("waits for the CKB, then pays the organizer's Fiber hold once", async () => {
    const { ckb, fiber, entry, h, t } = ckbSetup();
    await h.tick([entry]);
    expect(fiber.paid).toEqual([]);
    ckb.cell = at(t.amount);
    await h.tick([entry]);
    await h.tick([entry]);
    expect(fiber.paid).toEqual(["fibt1-ckb"]);
    expect(entry.stage).toBe("fiber-paid");
  });
  it("claims the CKB with the secret Fiber returns when the ticket is claimed", async () => {
    const { ckb, fiber, entry, h, t } = ckbSetup();
    ckb.cell = at(t.amount);
    await h.tick([entry]);
    fiber.result = { status: "Success", preimage };
    await h.tick([entry]);
    expect(ckb.calls).toEqual(["claim"]);
    expect(entry).toMatchObject({ stage: "claimed", txs: { claim: "0xc2" } });
  });
  it("refunds a losing entry's CKB at once when the organizer cancels", async () => {
    const { ckb, fiber, entry, h, t } = ckbSetup();
    ckb.cell = at(t.amount);
    await h.tick([entry]);
    fiber.result = { status: "Failed" };
    await h.tick([entry]);
    expect(ckb.calls).toEqual(["refund"]);
    expect(entry.stage).toBe("refunded");
  });
  it("sends a short payment straight back and never pays the organizer", async () => {
    const { ckb, fiber, entry, h, t } = ckbSetup();
    ckb.cell = at(t.amount - SHANNONS);
    await h.tick([entry]);
    expect(fiber.paid).toEqual([]);
    expect(ckb.calls).toEqual(["refund"]);
    expect(entry.stage).toBe("refunded");
    expect(entry.note).toMatch(/payment returned/);
  });
  it("sends a late payment straight back", async () => {
    const { ckb, fiber, entry, h, t } = ckbSetup();
    ckb.tip = t.payBeforeBlock + 5n;
    ckb.cell = at(t.amount, t.payBeforeBlock + 3n);
    await h.tick([entry]);
    expect(fiber.paid).toEqual([]);
    expect(entry.stage).toBe("refunded");
  });
  it("lapses when nothing arrives before the pay window closes", async () => {
    const { ckb, entry, h, t } = ckbSetup();
    ckb.tip = t.payBeforeBlock + 1n;
    await h.tick([entry]);
    expect(entry.stage).toBe("lapsed");
  });
});
