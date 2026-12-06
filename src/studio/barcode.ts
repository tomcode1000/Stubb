/**
 * Code 128 (code set B) barcodes, drawn as one SVG path. Used on the ticket stub to print the ticket's
 * id, e.g. "ST-a1b2c3d4-042". Like the stamp, it is a label: a picture can be copied, so the gate
 * checks on-chain ownership with a fresh signed QR, not this barcode.
 */

// Bar/space widths (in modules) for symbol values 0–106. 104 = Start B, 106 = Stop.
const PATTERNS = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 " +
  "122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 " +
  "322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 " +
  "112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 " +
  "331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 " +
  "112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 " +
  "124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 " +
  "411311 113141 114131 311141 411131 211412 211214 211232 2331112"
).split(" ");

export const CODE128 = { PATTERNS, START_B: 104, STOP: 106 } as const;

/** Symbol values for `text`: Start B, the characters, the checksum, Stop. */
export function code128Values(text: string): number[] {
  if (!/^[\x20-\x7e]{1,40}$/.test(text)) throw new Error("barcode text must be 1–40 printable ASCII characters");
  const chars = [...text].map((c) => c.charCodeAt(0) - 32);
  const checksum = chars.reduce((sum, v, i) => sum + v * (i + 1), CODE128.START_B) % 103;
  return [CODE128.START_B, ...chars, checksum, CODE128.STOP];
}

/** Bar and space widths in modules, starting with a bar. */
export function code128Widths(text: string): number[] {
  return code128Values(text).flatMap((v) => [...PATTERNS[v]!].map(Number));
}

/** One path of bars, `height` tall, starting at x = 0, plus its total width in modules × `module`. */
export function barcodePath(text: string, module: number, height: number): { d: string; width: number } {
  let x = 0;
  const bars: string[] = [];
  code128Widths(text).forEach((w, i) => {
    if (i % 2 === 0) bars.push(`M${+(x * module).toFixed(2)} 0h${+(w * module).toFixed(2)}v${height}h-${+(w * module).toFixed(2)}z`);
    x += w;
  });
  return { d: bars.join(""), width: +(x * module).toFixed(2) };
}
