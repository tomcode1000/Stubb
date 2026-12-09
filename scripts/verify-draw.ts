/**
 * Recomputes a drop's draw from its public record and checks every step:
 *   npm run verify:draw -- docs/runs/2026-12-06-p7-drop-devnet.json
 * 1. sha256(revealed seed) equals the commitment published when the drop opened.
 * 2. The entry list hashes to the hash frozen at close.
 * 3. Running the draw on (seed, Bitcoin block hash, entries) gives exactly the published winners.
 * 4. If the drop had a waitlist: the draw, continued past the winners, gives the published waitlist in order.
 * The Bitcoin block can be checked on any explorer, e.g. https://mempool.space/block/<hash>.
 */
import { readFileSync } from "node:fs";
import { verifyDraw, type DrawRecord } from "../src/drop/verify.js";
export { verifyDraw };

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/verify-draw.ts")) {
  const file = process.argv[2];
  if (!file) throw new Error("usage: npm run verify:draw -- <run record .json>");
  const record = JSON.parse(readFileSync(file, "utf8")) as { draw: DrawRecord };
  const results = verifyDraw(record.draw);
  for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.check}`);
  console.log(`Bitcoin block ${record.draw.bitcoin_block.height}: https://mempool.space/block/${record.draw.bitcoin_block.hash.slice(2)}`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
