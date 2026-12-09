import { describe, expect, it } from "vitest";
import { HTLC_ARGS_LEN } from "../src/ckb/htlc.js";
import type { Hex } from "../src/fiber/hex.js";
import { ckbLockProblems, ckbPayArgs, ckbPayTerms, MIN_PAY_CAPACITY, quoteCkb, SHANNONS } from "../src/hub/ckb-leg.js";

const h = (b: string) => `0x${b.repeat(32)}` as Hex;
const refundLock = { codeHash: h("9b"), hashType: "type" as const, args: "0x1234" as Hex };
const base = { paymentHash: h("11"), amount: 3_400n * SHANNONS, hubLockHash: h("4b"), refundLock, refundLockHash: h("b0"), tipBlock: 1_000_000n, blockTimeSec: 8, payWindowSec: 900, fiberHoldSec: 108_000, marginSec: 1_800 };
const policy = { tipBlock: 1_000_000n, blockTimeSec: 8, fiberHoldSec: 108_000, marginSec: 1_800 };

describe("CKB payment terms", () => {
  it("sets a timeout that outlasts the Fiber hold plus margin, and a pay window in blocks", () => {
    const t = ckbPayTerms(base);
    expect(t.timeoutBlocks * 8).toBeGreaterThanOrEqual(108_000 + 1_800);
    expect(t.payBeforeBlock).toBe(1_000_000n + 113n); // 900 s at 8 s a block
  });
  it("refuses an amount below the smallest cell the lock can hold", () => {
    expect(() => ckbPayTerms({ ...base, amount: MIN_PAY_CAPACITY - 1n })).toThrow(/at least/);
    expect(() => ckbPayTerms({ ...base, amount: MIN_PAY_CAPACITY })).not.toThrow();
  });
  it("puts the hub as claimer and the buyer as refund in the lock args", () => {
    const args = ckbPayArgs(ckbPayTerms(base));
    expect((args.length - 2) / 2).toBe(HTLC_ARGS_LEN);
    expect(args.slice(2, 66)).toBe("11".repeat(32));
    expect(args.slice(66, 130)).toBe("4b".repeat(32));
    expect(args.slice(130, 194)).toBe("b0".repeat(32));
  });
});

describe("the hub's check of a CKB payment", () => {
  const t = ckbPayTerms(base);
  it("accepts a full payment that has just landed", () => {
    expect(ckbLockProblems({ capacity: t.amount, blockNumber: 1_000_010n }, t, { ...policy, tipBlock: 1_000_012n })).toEqual([]);
  });
  it("refuses a short payment", () => {
    expect(ckbLockProblems({ capacity: t.amount - 1n, blockNumber: 1_000_010n }, t, { ...policy, tipBlock: 1_000_012n }).join()).toMatch(/costs/);
  });
  it("refuses a cell the buyer could take back before the Fiber hold ends", () => {
    const old = 1_000_000n - BigInt(t.timeoutBlocks) + 100n;
    expect(ckbLockProblems({ capacity: t.amount, blockNumber: old }, t, policy).join()).toMatch(/before the Fiber hold ends/);
  });
  it("refuses a payment that landed after the pay window", () => {
    expect(ckbLockProblems({ capacity: t.amount, blockNumber: t.payBeforeBlock + 1n }, t, { ...policy, tipBlock: t.payBeforeBlock + 2n }).join()).toMatch(/after the pay window/);
  });
});

describe("CKB price quote", () => {
  it("converts USDT to whole CKB, rounding up", () => {
    expect(quoteCkb(15_22n * 10n ** 16n, 0.0045)).toBe(3_383n * SHANNONS); // 15.22 / 0.0045 = 3382.2
    expect(quoteCkb(10n ** 18n, 0.5)).toBe(2n * SHANNONS); // exact stays exact
  });
  it("refuses a missing or nonsense price", () => {
    for (const p of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => quoteCkb(10n ** 18n, p)).toThrow(RangeError);
  });
});
