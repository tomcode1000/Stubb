import { describe, expect, it } from "vitest";
import { decodeHtlcArgs, encodeHtlcArgs, HTLC_ARGS_LEN, relativeBlocks, relativeSeconds, scriptErrorCode } from "../src/ckb/htlc.js";

const A = {
  paymentHash: `0x${"11".repeat(32)}`,
  claimLockHash: `0x${"b0".repeat(32)}`,
  refundLockHash: `0x${"0c".repeat(32)}`,
  timeoutSince: relativeBlocks(3),
};

describe("HTLC args", () => {
  it("is 104 bytes in the order the Rust lock reads", () => {
    const hex = encodeHtlcArgs(A);
    expect((hex.length - 2) / 2).toBe(HTLC_ARGS_LEN);
    expect(hex.slice(2, 66)).toBe("11".repeat(32));
    expect(hex.slice(66, 130)).toBe("b0".repeat(32));
    expect(hex.slice(130, 194)).toBe("0c".repeat(32));
  });
  it("writes the since little-endian", () => {
    const hex = encodeHtlcArgs({ ...A, timeoutSince: 0x0102030405060708n });
    expect(hex.slice(194)).toBe("0807060504030201");
  });
  it("round-trips", () => {
    expect(decodeHtlcArgs(encodeHtlcArgs(A))).toEqual(A);
  });
  it("refuses bad hashes and out-of-range since", () => {
    expect(() => encodeHtlcArgs({ ...A, paymentHash: "0x12" })).toThrow(TypeError);
    expect(() => encodeHtlcArgs({ ...A, timeoutSince: -1n })).toThrow(RangeError);
    expect(() => encodeHtlcArgs({ ...A, timeoutSince: 1n << 64n })).toThrow(RangeError);
    expect(() => decodeHtlcArgs("0x00")).toThrow(RangeError);
  });
});

describe("since values", () => {
  it("relative blocks sets only the relative flag", () => {
    expect(relativeBlocks(3)).toBe(0x8000000000000003n);
  });
  it("relative seconds sets the relative flag and the timestamp metric", () => {
    expect(relativeSeconds(3600)).toBe(0xc000000000000e10n);
  });
  it("refuses negatives and fractions", () => {
    expect(() => relativeBlocks(-1)).toThrow(RangeError);
    expect(() => relativeSeconds(1.5)).toThrow(RangeError);
  });
});

describe("scriptErrorCode", () => {
  it("reads the exit code from a node rejection", () => {
    expect(scriptErrorCode("TransactionFailedToVerify: Verification failed Script(TransactionScriptError { source: Inputs[0].Lock, cause: ValidationFailure: see error code 9 on page ... })")).toBe(9);
    expect(scriptErrorCode("nothing here")).toBeUndefined();
  });
});
