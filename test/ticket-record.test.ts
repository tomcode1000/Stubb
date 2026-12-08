import { describe, expect, it } from "vitest";
import { decodeRecord, designHash, designMatches, encodeRecord, ticketRecord } from "../src/studio/ticket-record.js";

const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Beach party</text></svg>';

describe("ticket record (the small on-chain ticket)", () => {
  it("keeps the drop, the ticket number and the design's sha256", () => {
    const r = ticketRecord({ dropId: "beach-27dec", ticketNo: 3, svg });
    expect(r).toEqual({ v: 1, drop: "beach-27dec", no: 3, design: designHash(svg) });
    expect(r.design).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("is small: under 150 bytes, against kilobytes for the SVG", () => {
    const bytes = Buffer.byteLength(encodeRecord(ticketRecord({ dropId: "a".repeat(40), ticketNo: 99999, svg })));
    expect(bytes).toBeLessThan(150);
  });
  it("round-trips through Spore content", () => {
    const r = ticketRecord({ dropId: "d1", ticketNo: 1, svg });
    expect(decodeRecord(encodeRecord(r))).toEqual(r);
  });
  it("matches only the exact design it was made from", () => {
    const r = ticketRecord({ dropId: "d1", ticketNo: 1, svg });
    expect(designMatches(r, svg)).toBe(true);
    expect(designMatches(r, svg.replace("Beach", "Fake"))).toBe(false);
  });
  it("refuses bad drop ids and ticket numbers", () => {
    expect(() => ticketRecord({ dropId: "", ticketNo: 1, svg })).toThrow(/drop id/);
    expect(() => ticketRecord({ dropId: "has space", ticketNo: 1, svg })).toThrow(/drop id/);
    expect(() => ticketRecord({ dropId: "d1", ticketNo: 0, svg })).toThrow(/ticket number/);
    expect(() => ticketRecord({ dropId: "d1", ticketNo: 1.5, svg })).toThrow(/ticket number/);
  });
  it("reads nothing back from content that is not a ticket record", () => {
    expect(decodeRecord("<svg/>")).toBeUndefined();
    expect(decodeRecord('{"v":2,"drop":"d","no":1,"design":"0x00"}')).toBeUndefined();
    expect(decodeRecord(JSON.stringify({ v: 1, drop: "d", no: 1, design: "0x" + "g".repeat(64) }))).toBeUndefined();
    expect(decodeRecord(JSON.stringify({ v: 1, drop: "d", no: 0, design: designHash(svg) }))).toBeUndefined();
  });
});
