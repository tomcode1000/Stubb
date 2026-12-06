import { describe, expect, it } from "vitest";
import { barcodePath, CODE128, code128Values, code128Widths } from "../src/studio/barcode.js";

describe("Code 128", () => {
  it("has 107 distinct patterns: 11 modules each, 13 for Stop", () => {
    expect(CODE128.PATTERNS).toHaveLength(107);
    expect(new Set(CODE128.PATTERNS).size).toBe(107);
    CODE128.PATTERNS.forEach((p, v) => {
      const sum = [...p].reduce((a, c) => a + Number(c), 0);
      expect(sum, `value ${v}`).toBe(v === CODE128.STOP ? 13 : 11);
    });
  });
  it("computes the checksum: PJJ123C -> (104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7) mod 103 = 55", () => {
    expect(code128Values("PJJ123C")).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  });
  it("decodes back to the same text (a scanner's view of the widths)", () => {
    const w = code128Widths("ST-a1b2c3d4-042").join("");
    const symbols: number[] = [];
    for (let i = 0; i + 6 <= w.length; i += 6) {
      const v = CODE128.PATTERNS.indexOf(w.slice(i, i + 6));
      if (v === -1) break;
      symbols.push(v);
    }
    expect(symbols[0]).toBe(104);
    const text = symbols.slice(1, -1).map((v) => String.fromCharCode(v + 32)).join("");
    expect(text).toBe("ST-a1b2c3d4-042");
  });
  it("frames the data with Start B, the checksum and Stop", () => {
    const v = code128Values("ST-a1b2c3d4-042");
    expect(v[0]).toBe(104);
    expect(v.at(-1)).toBe(106);
    expect(v).toHaveLength(15 + 3);
  });
  it("starts and ends on a bar, 11 modules per symbol plus 13 for Stop", () => {
    const w = code128Widths("ST-a1b2c3d4-042");
    expect(w.length % 2).toBe(1);
    expect(w.reduce((a, b) => a + b, 0)).toBe(17 * 11 + 13);
  });
  it("draws one rectangle per bar and reports the total width", () => {
    const { d, width } = barcodePath("AB", 2, 30);
    expect(d.match(/M/g)).toHaveLength(code128Widths("AB").filter((_, i) => i % 2 === 0).length);
    expect(width).toBe(code128Widths("AB").reduce((a, b) => a + b, 0) * 2);
  });
  it("refuses text it cannot encode", () => {
    expect(() => code128Values("")).toThrow();
    expect(() => code128Values("₦20")).toThrow();
    expect(() => code128Values("x".repeat(41))).toThrow();
  });
});
