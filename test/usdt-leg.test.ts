import { describe, expect, it } from "vitest";
import { concat, keccak256, pad, recoverTypedDataAddress, toHex, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { lockProblems, minTimelock, refundTypedData, swapKey, type LockPolicy, type UsdtLock } from "../src/hub/usdt-leg.js";

const hub = privateKeyToAccount(`0x${"11".repeat(32)}`);
const buyer = privateKeyToAccount(`0x${"22".repeat(32)}`);
const token: Address = "0x00000000000000000000000000000000000000aa";
const swap: Address = "0x00000000000000000000000000000000000000bb";

const policy: LockPolicy = {
  token,
  hub: hub.address,
  amount: 25n * 10n ** 18n,
  currentBlock: 1_000n,
  blockTimeSec: 3,
  fiberHoldSec: 3_600,
  marginSec: 600,
};
const lock: UsdtLock = {
  preimageHash: `0x${"ab".repeat(32)}`,
  amount: policy.amount,
  token,
  claimAddress: hub.address,
  refundAddress: buyer.address,
  timelock: minTimelock(policy),
};

describe("USDT leg: the swap key", () => {
  it("is keccak256 of the six values as 32-byte words, like ERC20Swap.hashValues", () => {
    const words = [lock.preimageHash, toHex(lock.amount), lock.token, lock.claimAddress, lock.refundAddress, toHex(lock.timelock)].map((v) =>
      pad(v, { size: 32 }),
    );
    expect(swapKey(lock)).toBe(keccak256(concat(words)));
  });
  it("changes when any value changes", () => {
    expect(swapKey({ ...lock, amount: lock.amount + 1n })).not.toBe(swapKey(lock));
    expect(swapKey({ ...lock, refundAddress: hub.address })).not.toBe(swapKey(lock));
  });
});

describe("USDT leg: the hub's refund signature", () => {
  it("recovers to the hub, so the contract accepts it", async () => {
    const data = refundTypedData(lock, 97, swap);
    const signature = await hub.signTypedData(data);
    expect(await recoverTypedDataAddress({ ...data, signature })).toBe(hub.address);
  });
  it("does not carry over to another chain, contract or lock", async () => {
    const signature = await hub.signTypedData(refundTypedData(lock, 97, swap));
    for (const data of [refundTypedData(lock, 56, swap), refundTypedData(lock, 97, token), refundTypedData({ ...lock, amount: 1n }, 97, swap)]) {
      expect(await recoverTypedDataAddress({ ...data, signature })).not.toBe(hub.address);
    }
  });
});

describe("USDT leg: which locks the hub accepts", () => {
  it("needs the timelock to outlast the Fiber hold plus margin, in blocks, rounded up", () => {
    expect(minTimelock(policy)).toBe(1_000n + 1_400n);
    expect(minTimelock({ ...policy, blockTimeSec: 0.75 })).toBe(1_000n + 5_600n);
    expect(minTimelock({ ...policy, fiberHoldSec: 3_601 })).toBe(1_000n + 1_401n);
  });
  it("accepts a correct lock", () => {
    expect(lockProblems(lock, policy)).toEqual([]);
  });
  it("refuses a lock that would let the buyer refund before the Fiber hold ends", () => {
    expect(lockProblems({ ...lock, timelock: lock.timelock - 1n }, policy)).toEqual(["the timelock ends before the Fiber hold does (plus margin)"]);
  });
  it("refuses the wrong amount, token or claimer", () => {
    expect(lockProblems({ ...lock, amount: lock.amount - 1n }, policy)[0]).toMatch(/amount/);
    expect(lockProblems({ ...lock, token: swap }, policy)).toEqual(["wrong token"]);
    expect(lockProblems({ ...lock, claimAddress: buyer.address }, policy)).toEqual(["the hub is not the claim address"]);
  });
  it("refuses a lock whose refunds would go to the hub", () => {
    expect(lockProblems({ ...lock, refundAddress: hub.address }, policy)).toContain("the refund address is the hub");
  });
  it("compares addresses without caring about letter case", () => {
    expect(lockProblems({ ...lock, claimAddress: hub.address.toLowerCase() as Address }, policy)).toEqual([]);
  });
  it("refuses nonsense timing", () => {
    expect(() => minTimelock({ ...policy, blockTimeSec: 0 })).toThrow(/blockTimeSec/);
    expect(() => minTimelock({ ...policy, fiberHoldSec: -1 })).toThrow(/fiberHoldSec/);
  });
});
