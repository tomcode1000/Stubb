/**
 * Fails if the ticket lock binary contains RISC-V atomic (AMO, opcode 0x2F) instructions.
 * CKB-VM does not implement the "A" extension; a binary with them dies with InvalidInstruction
 * on chain (proof 5 hit this). contracts/ckb/.cargo/config.toml builds with target-feature=-a.
 *
 *   tsx scripts/check-lock-binary.ts [path]
 */
import { readFileSync } from "node:fs";

export function countAtomics(elf: Buffer): number {
  if (elf.readUInt32BE(0) !== 0x7f454c46) throw new Error("not an ELF file");
  if (elf[4] !== 2 || elf.readUInt16LE(18) !== 243) throw new Error("not a 64-bit RISC-V ELF");
  const shoff = Number(elf.readBigUInt64LE(0x28));
  const shentsize = elf.readUInt16LE(0x3a);
  const shnum = elf.readUInt16LE(0x3c);
  let atomics = 0;
  for (let i = 0; i < shnum; i++) {
    const base = shoff + i * shentsize;
    const flags = Number(elf.readBigUInt64LE(base + 8));
    if ((flags & 0x4) === 0) continue; // only executable sections
    const off = Number(elf.readBigUInt64LE(base + 24));
    const size = Number(elf.readBigUInt64LE(base + 32));
    for (let p = off; p + 2 <= off + size; ) {
      const half = elf.readUInt16LE(p);
      if ((half & 3) === 3 && p + 4 <= off + size) {
        if ((elf.readUInt32LE(p) & 0x7f) === 0x2f) atomics++;
        p += 4;
      } else p += 2;
    }
  }
  return atomics;
}

if (process.argv[1]?.endsWith("check-lock-binary.ts")) {
  const path = process.argv[2] ?? "contracts/ckb/build/htlc-lock";
  const n = countAtomics(readFileSync(path));
  if (n > 0) {
    console.error(`${path}: ${n} atomic instructions; CKB-VM will reject this binary. Rebuild with target-feature=-a.`);
    process.exit(1);
  }
  console.log(`${path}: no atomic instructions`);
}
