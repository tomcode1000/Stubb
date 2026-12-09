/** Recomputes a drop's draw from its public record. Runs in Node (npm run verify:draw) and in the browser (the verify page). */
import { commitSeed, draw, entryListHash } from "./draw.js";
import type { Hex } from "../fiber/hex.js";

export interface DrawRecord {
  seed_commitment: Hex;
  revealed_seed: Hex;
  entry_list_hash: Hex;
  entries: Hex[];
  tickets: number;
  bitcoin_block: { height: number; hash: Hex };
  winners: Hex[];
  waitlist?: Hex[];
}

export function verifyDraw(r: DrawRecord): { check: string; ok: boolean }[] {
  const waitlist = r.waitlist ?? [];
  const recomputed = draw({ seed: r.revealed_seed, commitment: r.seed_commitment, blockHash: r.bitcoin_block.hash, entries: r.entries, winners: r.tickets + waitlist.length });
  const checks = [
    { check: "seed matches the commitment published at creation", ok: commitSeed(r.revealed_seed) === r.seed_commitment },
    { check: "entry list matches the hash frozen at close", ok: entryListHash(r.entries) === r.entry_list_hash },
    { check: "recomputed winners equal the published winners", ok: JSON.stringify(recomputed.winners.slice(0, r.tickets)) === JSON.stringify(r.winners) },
  ];
  if (waitlist.length) checks.push({ check: "recomputed waitlist equals the published waitlist, in order", ok: JSON.stringify(recomputed.winners.slice(r.tickets)) === JSON.stringify(waitlist) });
  return checks;
}
