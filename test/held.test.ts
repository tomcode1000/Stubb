import { describe, expect, it } from "vitest";
import { heldAmount } from "../src/web/lib.js";

describe("heldAmount", () => {
  it("speaks dollars for a dollar payment", () => {
    expect(heldAmount("2.06")).toBe("$2.06");
  });

  it("puts the CKB beside the dollars for a CKB payment, never CKB as dollars", () => {
    expect(heldAmount("2.06", "1616")).toBe("$2.06 (1,616 CKB)");
    expect(heldAmount("2.06", "1616")).not.toContain("$1,616");
  });
});
