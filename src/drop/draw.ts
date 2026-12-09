/**
 * The verifiable draw: who wins a sold-out drop, computed so anyone can check it.
 *
 * Order of events (each step is published on the drop page):
 *   1. Before entries open, the organizer publishes `commitment = sha256(seed)`, plus the Bitcoin
 *      block height whose hash will be used (a block that will be mined after the drop closes).
 *   2. Entries are the buyers' payment hashes. At close, the entry list is frozen and published.
 *   3. When that Bitcoin block exists, the organizer reveals `seed`.
 *   4. drawSeed = sha256(seed | blockHash | sha256(sorted entries)); winners are a uniformly random
 *      k-subset chosen from drawSeed by a partial Fisher-Yates shuffle with unbiased sampling.
 *
 * Why each input: the commitment stops the organizer choosing the seed after seeing entries; the block
 * hash (unknown at close) stops them grinding seeds; hashing the frozen entry list ties the result to
 * exactly those entries. If the organizer never reveals, the drop is cancelled and every entry refunded,
 * so withholding a bad result gains them nothing. (docs/MATH.md, section 4.)
 */
import { sha256 as nobleSha256 } from "@noble/hashes/sha2.js";
import type { Hex } from "../fiber/hex.js";

// Plain Uint8Array and @noble/hashes, not node:crypto, so the same code recomputes a draw in a browser.

const HASH_RE = /^0x[0-9a-f]{64}$/;

function bytes(hex: string, name: string): Uint8Array {
  if (!HASH_RE.test(hex)) throw new TypeError(`${name} must be a lowercase 32-byte 0x hex string`);
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(2 + i * 2, 4 + i * 2), 16);
  return out;
}

function sha256(...parts: Uint8Array[]): Uint8Array {
  const h = nobleSha256.create();
  for (const p of parts) h.update(p);
  return h.digest();
}

const hex = (b: Uint8Array): Hex => `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;

export function commitSeed(seed: Hex): Hex {
  return hex(sha256(bytes(seed, "seed")));
}

/** sha256 over the sorted entry hashes: the "frozen entry list" fingerprint published at close. */
export function entryListHash(entries: Hex[]): Hex {
  const sorted = [...entries].sort();
  for (let i = 1; i < sorted.length; i++) if (sorted[i] === sorted[i - 1]) throw new Error(`duplicate entry ${sorted[i]}`);
  return hex(sha256(...sorted.map((e) => bytes(e, "entry"))));
}

/** A stream of unbiased random integers below n, derived from a 32-byte seed. */
export class SeedStream {
  private counter = 0n;
  constructor(private readonly seed: Uint8Array) {}

  private next64(): bigint {
    const c = new Uint8Array(8);
    new DataView(c.buffer).setBigUint64(0, this.counter++);
    const h = sha256(this.seed, c);
    return new DataView(h.buffer, h.byteOffset, 8).getBigUint64(0);
  }

  /** Rejection sampling: discard values in the top partial range so every result is equally likely. */
  below(n: number): number {
    if (!Number.isSafeInteger(n) || n < 1) throw new RangeError(`n must be a positive integer, got ${n}`);
    const N = BigInt(n);
    const limit = (1n << 64n) - ((1n << 64n) % N);
    for (;;) {
      const x = this.next64();
      if (x < limit) return Number(x % N);
    }
  }
}

export interface DrawInput {
  seed: Hex;
  commitment: Hex;
  blockHash: Hex;
  entries: Hex[];
  winners: number;
}

export interface DrawResult {
  drawSeed: Hex;
  entryListHash: Hex;
  winners: Hex[];
  losers: Hex[];
}

export function draw(input: DrawInput): DrawResult {
  if (commitSeed(input.seed) !== input.commitment) throw new Error("revealed seed does not match the commitment");
  if (!Number.isInteger(input.winners) || input.winners < 0) throw new RangeError("winners must be a non-negative integer");
  const listHash = entryListHash(input.entries);
  const drawSeed = sha256(bytes(input.seed, "seed"), bytes(input.blockHash, "blockHash"), bytes(listHash, "entryListHash"));
  const pool = [...input.entries].sort();
  const k = Math.min(input.winners, pool.length);
  const stream = new SeedStream(drawSeed);
  for (let i = 0; i < k; i++) {
    const j = i + stream.below(pool.length - i);
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return { drawSeed: hex(drawSeed), entryListHash: listHash, winners: pool.slice(0, k), losers: pool.slice(k) };
}
