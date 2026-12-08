// Compiles contracts/evm/Deposit.sol with solc 0.8.33 (the version boltz-core uses) and writes
// contracts/evm/out/Deposit.json: ABI and bytecode for Deposit and DepositFactory.
// `npm run evm:build` writes it; test/deposit.test.ts checks the committed file matches the source.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import solc from "solc";

export function compileDeposit() {
  const input = {
    language: "Solidity",
    sources: { "Deposit.sol": { content: readFileSync("contracts/evm/Deposit.sol", "utf8") } },
    settings: { optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors ?? []).filter((e) => e.severity === "error");
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join("\n"));
  const pick = (name) => ({ abi: out.contracts["Deposit.sol"][name].abi, bytecode: `0x${out.contracts["Deposit.sol"][name].evm.bytecode.object}` });
  return { compiler: solc.version(), Deposit: pick("Deposit"), DepositFactory: pick("DepositFactory") };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/build-evm.mjs")) {
  mkdirSync("contracts/evm/out", { recursive: true });
  writeFileSync("contracts/evm/out/Deposit.json", `${JSON.stringify(compileDeposit(), null, 2)}\n`);
  console.log("wrote contracts/evm/out/Deposit.json");
}
