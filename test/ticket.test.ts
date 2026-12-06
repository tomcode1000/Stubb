import { describe, expect, it } from "vitest";
import { SAMPLE_TEXT } from "../src/studio/samples.js";
import { EVENT_KINDS, THEMES } from "../src/studio/themes.js";
import { BARCODE_SLOT, fitFontSize, renderTicket, STAMP, STUB_X, ticketId, type TicketInput } from "../src/studio/ticket.js";

const BASE: TicketInput = { kind: "party", text: SAMPLE_TEXT.party, ticketNo: 42, dropId: "0xA1B2C3D4E5F6" };
const ART = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 650 320"><rect width="650" height="320" fill="#222"/></svg>`;

describe("ticketId", () => {
  it("joins the drop's short id and the padded number", () => {
    expect(ticketId(42, "0xA1B2C3D4E5F6")).toBe("ST-a1b2c3d4-042");
    expect(ticketId(12345, "deadbeef")).toBe("ST-deadbeef-12345");
  });
  it("refuses bad ticket numbers and drop ids", () => {
    for (const n of [0, 1.5, 100_000]) expect(() => ticketId(n, "deadbeef")).toThrow(/ticket number/);
    expect(() => ticketId(1, "xyz")).toThrow(/drop id/);
    expect(() => ticketId(1, "<script>")).toThrow(/drop id/);
  });
});

describe("fitFontSize", () => {
  it("keeps short names at the largest size", () => expect(fitFontSize("Owambe Royale", 46, 20, 560)).toBe(46));
  it("shrinks long names to fit the width", () => {
    const name = "x".repeat(40);
    const size = fitFontSize(name, 46, 20, 560);
    expect(size).toBeLessThan(46);
    expect(name.length * size * 0.56).toBeLessThanOrEqual(560);
  });
  it("never goes below the minimum", () => expect(fitFontSize("x".repeat(500), 46, 20, 560)).toBe(20));
});

describe("renderTicket", () => {
  it("draws every event kind with its own colours", () => {
    for (const kind of EVENT_KINDS) {
      const svg = renderTicket({ ...BASE, kind, text: SAMPLE_TEXT[kind] });
      expect(svg).toContain(THEMES[kind].bg);
      expect(svg).toContain(`>${THEMES[kind].label}<`);
    }
  });
  it("writes the organizer's exact text", () => {
    const svg = renderTicket(BASE);
    for (const value of Object.values(SAMPLE_TEXT.party)) expect(svg).toContain(value);
  });
  it("escapes markup in the organizer's text", () => {
    const svg = renderTicket({ ...BASE, text: { ...SAMPLE_TEXT.party, EVENT: "Rock & <script>x</script>" } });
    expect(svg).toContain("Rock &amp; &lt;script&gt;");
    expect(svg).not.toContain("<script>");
  });
  it("refuses empty or over-long fields", () => {
    expect(() => renderTicket({ ...BASE, text: { ...SAMPLE_TEXT.party, DATE: "  " } })).toThrow(/DATE is empty/);
    expect(() => renderTicket({ ...BASE, text: { ...SAMPLE_TEXT.party, PRICE: "x".repeat(17) } })).toThrow(/PRICE is longer/);
  });
  it("puts the barcode slot and the number on the stub, the number below the barcode", () => {
    const svg = renderTicket(BASE);
    expect(BARCODE_SLOT.x).toBeGreaterThan(STUB_X);
    expect(svg).toContain(`<rect x="${BARCODE_SLOT.x}" y="${BARCODE_SLOT.y}" width="${BARCODE_SLOT.width}" height="${BARCODE_SLOT.height}"`);
    expect(svg).toMatch(/rotate\(90\)/);
    const numberY = Number(/<text x="725" y="(\d+)"[^>]*>No\. 042</.exec(svg)?.[1]);
    expect(numberY).toBeGreaterThan(BARCODE_SLOT.y + BARCODE_SLOT.height);
  });
  it("stamps the main panel's corner, clear of the stub", () => {
    expect(STAMP.cx + STAMP.r).toBeLessThan(STUB_X);
    expect(renderTicket(BASE)).toContain("FAIR DROP");
  });
  it("uses the theme art by default and AI art when given, with a scrim behind the text", () => {
    expect(renderTicket(BASE)).toContain("st-glow");
    const withArt = renderTicket({ ...BASE, art: ART });
    expect(withArt).not.toContain("st-glow");
    expect(withArt).toContain('fill="#222"');
    expect(withArt).toContain('fill="url(#st-scrim)"');
  });
  it("re-checks AI art and refuses anything unsafe", () => {
    const bad = ART.replace("<rect", "<script></script><rect");
    expect(() => renderTicket({ ...BASE, art: bad })).toThrow(/art rejected/);
  });
  it("refuses an unknown event kind", () => {
    expect(() => renderTicket({ ...BASE, kind: "wedding" as never })).toThrow(/unknown event kind/);
  });
});
