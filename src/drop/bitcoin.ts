/** The draw's outside randomness: the hash of the newest Bitcoin block, from two public sources. */
import type { Hex } from "../fiber/hex.js";

export async function bitcoinTip(attempts = 3): Promise<{ height: number; hash: Hex; source: string }> {
  const sources = ["https://mempool.space/api", "https://blockstream.info/api"];
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    for (const base of sources) {
      try {
        const hash = (await (await fetch(`${base}/blocks/tip/hash`)).text()).trim();
        const height = Number(await (await fetch(`${base}/blocks/tip/height`)).text());
        if (!/^[0-9a-f]{64}$/.test(hash) || !Number.isInteger(height)) throw new Error(`unexpected tip from ${base}: ${hash.slice(0, 80)}`);
        return { height, hash: `0x${hash}`, source: new URL(base).host };
      } catch (e) {
        last = e;
      }
    }
    await new Promise((r) => setTimeout(r, 1_000 * (i + 1)));
  }
  throw last;
}
