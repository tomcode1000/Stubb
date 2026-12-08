import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Address, type Hex } from "viem";
import { compileDeposit } from "../scripts/build-evm.mjs";
import { depositAddress, depositTerms, refundAddressProblems, type DepositRequest } from "../src/hub/deposit.js";
import { lockProblems, minTimelock } from "../src/hub/usdt-leg.js";

const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
const hub = a(1), token = a(2), swap = a(3), factory = a(4), buyer = a(5);
const req: DepositRequest = {
  preimageHash: `0x${"ab".repeat(32)}` as Hex,
  amount: 25n * 10n ** 18n,
  token,
  hub,
  refundAddress: buyer,
  currentBlock: 1_000_000n,
  blockTimeSec: 0.45,
  payWindowSec: 1_800,
  fiberHoldSec: 9_600,
  marginSec: 1_800,
};

describe("pay by address: deposit terms", () => {
  it("gives the buyer the pay window, then sets a timelock that outlasts the Fiber hold from the last moment", () => {
    const t = depositTerms(req);
    expect(t.lockDeadline).toBe(1_000_000n + 4_000n); // 1,800 s / 0.45 s
    expect(t.timelock).toBe(t.lockDeadline + 25_334n); // ceil(11,400 / 0.45)
    expect(t).toMatchObject({ claimAddress: hub, refundAddress: buyer, amount: req.amount });
  });
  it("makes a lock the hub accepts even when the deposit is created at the deadline", () => {
    const t = depositTerms(req);
    const policy = { token, hub, amount: req.amount, currentBlock: t.lockDeadline, blockTimeSec: 0.45, fiberHoldSec: 9_600, marginSec: 1_800 };
    expect(lockProblems(t, policy)).toEqual([]);
    expect(t.timelock).toBe(minTimelock(policy));
  });
  it("refuses nonsense timings", () => {
    expect(() => depositTerms({ ...req, payWindowSec: 0 })).toThrow(/pay window/);
    expect(() => depositTerms({ ...req, blockTimeSec: 0 })).toThrow(/block time/);
  });
});

describe("pay by address: the deposit address", () => {
  it("is the same every time for the same entry", () => {
    const t = depositTerms(req);
    expect(depositAddress(factory, swap, t)).toBe(depositAddress(factory, swap, t));
    expect(depositAddress(factory, swap, t)).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });
  it("changes if any term changes, so a deposit can only make the lock it was made for", () => {
    const t = depositTerms(req);
    const base = depositAddress(factory, swap, t);
    const variants = [
      { ...t, refundAddress: a(6) },
      { ...t, amount: t.amount - 1n },
      { ...t, claimAddress: a(7) },
      { ...t, timelock: t.timelock - 1n },
      { ...t, lockDeadline: t.lockDeadline + 1n },
      { ...t, preimageHash: `0x${"cd".repeat(32)}` as Hex },
    ];
    for (const v of variants) expect(depositAddress(factory, swap, v)).not.toBe(base);
    expect(depositAddress(a(8), swap, t)).not.toBe(base);
  });
});

describe("pay by address: refund address checks", () => {
  const known = { hub, token, swap, factory };
  it("accepts the buyer's own address, such as an exchange deposit address", () => {
    expect(refundAddressProblems(buyer, known)).toEqual([]);
  });
  it("refuses addresses that would lose the money", () => {
    expect(refundAddressProblems("0x123" as Address, known)).toEqual(["not an address"]);
    expect(refundAddressProblems(a(0), known)).toContain("the zero address");
    expect(refundAddressProblems(hub, known)).toContain("Stubb's own address");
    for (const c of [token, swap, factory]) expect(refundAddressProblems(c, known).join()).toMatch(/contract address/);
  });
});

describe("the deposit contract", () => {
  it("the committed build matches contracts/evm/Deposit.sol", () => {
    const committed = JSON.parse(readFileSync("contracts/evm/out/Deposit.json", "utf8"));
    const fresh = compileDeposit();
    expect(fresh.Deposit.bytecode).toBe(committed.Deposit.bytecode);
    expect(fresh.DepositFactory.bytecode).toBe(committed.DepositFactory.bytecode);
  }, 60_000);
});
