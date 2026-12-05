// Runs every test suite (Vitest for TypeScript, cargo test for the CKB lock rules) and writes
// docs/assets/test-summary.json plus docs/assets/test-badge.json, the shields.io endpoint the
// README badge reads. Exits non-zero if any test fails.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const tmp = "coverage/vitest.json";
mkdirSync("coverage", { recursive: true });
try {
  execSync(`npx vitest run --reporter=json --outputFile=${tmp}`, { stdio: ["ignore", "ignore", "inherit"] });
} catch {
  // failures are counted from the report below
}
const v = JSON.parse(readFileSync(tmp, "utf8"));
rmSync(tmp);
const byFile = {};
for (const f of v.testResults) byFile[`test/${basename(f.name)}`] = f.assertionResults.length;

let rust = { passed: 0, failed: 0 };
let rustOutput = "";
try {
  rustOutput = execSync("cargo test -p htlc-logic --manifest-path contracts/ckb/Cargo.toml", { stdio: ["ignore", "pipe", "pipe"] }).toString();
} catch (e) {
  rustOutput = `${e.stdout ?? ""}${e.stderr ?? ""}`;
}
for (const m of rustOutput.matchAll(/test result: \w+\. (\d+) passed; (\d+) failed/g)) {
  rust.passed += Number(m[1]);
  rust.failed += Number(m[2]);
}
if (rust.passed + rust.failed > 0) byFile["contracts/ckb/htlc-logic/src/lib.rs"] = rust.passed + rust.failed;

const passed = v.numPassedTests + rust.passed;
const failed = v.numFailedTests + rust.failed;
const summary = {
  generatedAt: new Date().toISOString(),
  tests: passed + failed,
  passing: passed,
  failing: failed,
  suites: { typescript: { passing: v.numPassedTests, failing: v.numFailedTests }, rust: rust },
  byFile,
  note: "Unit and rule tests only. The five devnet proofs are separate: see docs/PROOFS.md and docs/runs/.",
};
mkdirSync("docs/assets", { recursive: true });
writeFileSync("docs/assets/test-summary.json", `${JSON.stringify(summary, null, 2)}\n`);
writeFileSync(
  "docs/assets/test-badge.json",
  `${JSON.stringify({ schemaVersion: 1, label: "tests", message: `${passed} passing`, color: failed ? "red" : "brightgreen" })}\n`,
);
// Keep the README's test count true: rewrite its badge and the per-suite counts.
const readme = readFileSync("README.md", "utf8")
  .replace(/tests-\d+%20passing/, `tests-${passed}%20passing`)
  .replace(/npm test {17}# \d+ TypeScript tests/, `npm test                 # ${v.numPassedTests} TypeScript tests`)
  .replace(/# \d+ Rust tests/, `# ${rust.passed} Rust tests`);
writeFileSync("README.md", readme);
console.log(JSON.stringify(summary, null, 2));
if (failed || rust.passed === 0) process.exit(1);
