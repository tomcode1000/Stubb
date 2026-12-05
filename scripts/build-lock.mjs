// Builds the ticket lock for CKB-VM and copies it to contracts/ckb/build/htlc-lock.
// Cargo reads .cargo/config.toml from the directory it runs in, NOT from --manifest-path, so this
// always runs inside contracts/ckb; otherwise target-feature=-a is skipped and the binary gets atomic
// instructions that CKB-VM rejects (CI caught exactly that).
import { execSync } from "node:child_process";
import { copyFileSync } from "node:fs";

const cwd = "contracts/ckb";
const mode = process.argv[2] ?? "build";
if (mode === "test") {
  execSync("cargo test -p htlc-logic", { cwd, stdio: "inherit" });
} else {
  execSync("cargo build --release --target riscv64imac-unknown-none-elf -p htlc-lock", { cwd, stdio: "inherit" });
  if (mode !== "--no-copy") copyFileSync(`${cwd}/target/riscv64imac-unknown-none-elf/release/htlc-lock`, `${cwd}/build/htlc-lock`);
}
