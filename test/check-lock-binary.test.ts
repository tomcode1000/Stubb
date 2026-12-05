import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countAtomics } from "../scripts/check-lock-binary.js";

describe("lock binary check", () => {
  it("the committed lock binary has no atomic instructions", () => {
    expect(countAtomics(readFileSync("contracts/ckb/build/htlc-lock"))).toBe(0);
  });
  it("refuses files that are not 64-bit RISC-V ELF", () => {
    expect(() => countAtomics(Buffer.from("hello world, not an elf at all......"))).toThrow("not an ELF");
    const elf = Buffer.alloc(64);
    elf.writeUInt32BE(0x7f454c46, 0);
    elf[4] = 2;
    elf.writeUInt16LE(62, 18); // x86-64
    expect(() => countAtomics(elf)).toThrow("RISC-V");
  });
});
