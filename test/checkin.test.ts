import { describe, expect, it } from "vitest";
import type { Hex } from "../src/fiber/hex.js";
import { admit, CHECKIN_MAX_FEE, checkinProblems, type CheckinRule, type TxView } from "../src/gate/checkin.js";

const h = (b: string) => `0x${b.repeat(32)}` as Hex;
const rule: CheckinRule = {
  ticket: { txHash: h("aa"), index: 0 },
  ticketTypeHash: h("bb"),
  ticketCapacity: 36_300_000_000n,
  organizerLockHash: h("cc"),
  maxFee: CHECKIN_MAX_FEE,
};
const honest = (): TxView => ({
  inputs: [{ txHash: h("aa"), index: 0 }],
  outputs: [{ lockHash: h("cc"), capacity: 36_300_000_000n - 2_000n }],
});

describe("check-in: the ticket is destroyed and its CKB goes back to the organizer", () => {
  it("accepts a melt that returns the ticket's CKB, less a small fee", () => {
    expect(checkinProblems(honest(), rule)).toEqual([]);
    expect(admit(honest(), rule, new Set())).toEqual({ ok: true });
  });
  it("refuses a transaction that uses a different ticket", () => {
    const tx = { ...honest(), inputs: [{ txHash: h("aa"), index: 1 }] };
    expect(checkinProblems(tx, rule)).toContain("does not use this ticket");
  });
  it("refuses a transfer: the ticket survives, so it could be used again", () => {
    const tx = { ...honest(), outputs: [...honest().outputs, { lockHash: h("dd"), typeHash: h("bb"), capacity: 1n }] };
    expect(checkinProblems(tx, rule).join()).toMatch(/not destroyed/);
  });
  it("refuses a melt that keeps the CKB, or takes more than the fee allowance", () => {
    const keeps = { ...honest(), outputs: [{ lockHash: h("dd"), capacity: 36_300_000_000n }] };
    expect(checkinProblems(keeps, rule).join()).toMatch(/returns 0 shannons/);
    const greedy = { ...honest(), outputs: [{ lockHash: h("cc"), capacity: 36_300_000_000n - CHECKIN_MAX_FEE - 1n }] };
    expect(checkinProblems(greedy, rule).join()).toMatch(/at least/);
  });
  it("counts every output to the organizer", () => {
    const split = { ...honest(), outputs: [{ lockHash: h("cc"), capacity: 20_000_000_000n }, { lockHash: h("cc"), capacity: 16_299_999_000n }] };
    expect(checkinProblems(split, rule)).toEqual([]);
  });
  it("turns away a ticket that was already used to enter, even with a valid transaction", () => {
    expect(admit(honest(), rule, new Set([`${h("aa")}:0`]))).toEqual({ ok: false, reason: "this ticket was already used to enter" });
  });
  it("gives every problem as the reason", () => {
    const bad = { inputs: [], outputs: [{ lockHash: h("dd"), typeHash: h("bb"), capacity: 1n }] };
    const r = admit(bad, rule, new Set());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason.split("; ")).toHaveLength(3);
  });
});
