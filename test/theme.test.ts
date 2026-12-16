import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("web/index.html", "utf8");
const css = readFileSync("web/styles.css", "utf8");
const js = readFileSync("web/theme.js", "utf8");

describe("night mode", () => {
  it("sets the saved mode before the app script runs, so the page never flashes light", () => {
    expect(html.indexOf('src="/theme.js"')).toBeGreaterThan(-1);
    expect(html.indexOf('src="/theme.js"')).toBeLessThan(html.indexOf('src="/app.js"'));
    expect(js).toContain('localStorage.getItem("stubb.theme") === "dark"');
  });
  it("is a plain same-origin script, allowed by script-src 'self' with no inline code", () => {
    expect(html).not.toMatch(/<script>(?!\s*<\/script>)/);
    expect(js).not.toMatch(/\bimport\b|\bexport\b/);
  });
  it("redefines the colour tokens for the dark page", () => {
    const dark = css.slice(css.indexOf("[data-theme=dark] {"));
    for (const v of ["--bg", "--card", "--ink", "--text", "--muted", "--line"]) expect(dark).toContain(`${v}:`);
  });
});
