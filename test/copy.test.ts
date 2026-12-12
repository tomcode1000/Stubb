/** The site's words: no dashes in what people read (code, URLs and ids may keep theirs). */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const files = [...readdirSync("src/web").filter((f) => f.endsWith(".ts")).map((f) => `src/web/${f}`), "web/index.html"];
/** Every line that isn't a comment or an import. */
const lines = files.flatMap((f) => readFileSync(f, "utf8").split("\n").map((text, i) => ({ at: `${f}:${i + 1}`, text })))
  .filter(({ text }) => !/^\s*(\/\/|\*|\/\*|import )/.test(text));

describe("site copy", () => {
  it("has no en or em dashes", () => {
    expect(lines.filter(({ text }) => /[–—]/.test(text)).map((l) => l.at)).toEqual([]);
  });
  it("has no hyphenated words people read", () => {
    const words = /\b(BEP-20|check-in|sign-in|sign-ins|real-time|sell-out|SHA-256|e-mail|re-enter|one-time)\b/i;
    expect(lines.filter(({ text }) => words.test(text.replace(/"[\w-]+":|\b[\w-]+="[^"]*"|subtle\.digest\("SHA-256"/g, ""))).map((l) => `${l.at} ${l.text.trim().slice(0, 80)}`)).toEqual([]);
  });
  it("server errors people see have no hyphenated words", () => {
    const errors = [...readFileSync("src/server/app.ts", "utf8").matchAll(/HttpError\(\d+, "([^"]+)"/g)].map((m) => m[1]!);
    expect(errors.length).toBeGreaterThan(10);
    expect(errors.filter((e) => /[a-z]-[a-z]/i.test(e.replace("content-type", "")))).toEqual([]);
  });
});
