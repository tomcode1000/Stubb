import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("explorer links on the site", () => {
  it("every transaction link carries a whole 32-byte hash, so it opens the real transaction", () => {
    const src = readFileSync("src/web/docs.ts", "utf8") + readFileSync("README.md", "utf8") + readFileSync("docs/PROOFS.md", "utf8");
    const hashes = [...src.matchAll(/(?:\$\{(?:CKB|BSC)\w*\}|\/(?:transaction|tx)\/)(0x[0-9a-fA-F]+)/g)].map((m) => m[1]!);
    expect(hashes.length).toBeGreaterThan(10);
    for (const h of hashes) expect(h, h).toMatch(/^0x[0-9a-fA-F]{64}$/);
  });
});
