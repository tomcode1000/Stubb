import { describe, expect, it } from "vitest";
import { recentCharges } from "../src/web/lib.js";

// The CFO route sends the spending log newest first (app.ts cfoView: log.slice().reverse()).
const log = [
  { id: "c5", state: "refunded", at: 5 },
  { id: "c4", state: "failed", at: 4 },
  { id: "c3", state: "held", at: 3 },
  { id: "c2", state: "failed", at: 2 },
  { id: "c1", state: "settled", at: 1 },
  { id: "c0", state: "settled", at: 0 },
];

describe("recentCharges (agent activity rail)", () => {
  it("keeps the server's newest-first order", () => {
    expect(recentCharges(log).map((x) => x.id)).toEqual(["c5", "c3", "c1", "c0"]);
  });
  it("leaves out tries that never paid", () => {
    expect(recentCharges(log).some((x) => x.state === "failed")).toBe(false);
  });
  it("shows at most n payments", () => {
    expect(recentCharges(log, 2).map((x) => x.id)).toEqual(["c5", "c3"]);
  });
  it("is empty when every try failed", () => {
    expect(recentCharges([{ state: "failed" }, { state: "failed" }])).toEqual([]);
  });
});
