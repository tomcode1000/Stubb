import { describe, expect, it } from "vitest";
import { HOLD_KEEP_MS } from "../src/agent/cfo.js";
import { fiberToolPay, TOOL_HOLD_MS } from "../src/agent/tool-pay.js";
import { MIN_HOLD_MS } from "../src/drop/rules.js";

describe("paying for a poster over Fiber", () => {
  it("asks for a hold the node will issue (2 h 40 min or more; shorter is refused)", async () => {
    let asked: { finalExpiryDeltaMs?: number } = {};
    const pay = fiberToolPay(
      { newHoldInvoice: async (r: { finalExpiryDeltaMs?: number }) => ((asked = r), { invoice_address: "fibt1x" }) } as never,
      { sendPayment: async () => undefined } as never,
      { priceCkb: 5 },
    );
    expect(await pay.hold("0x01" as never, 500_000_000n, "poster")).toBe("fibt1x");
    expect(asked.finalExpiryDeltaMs).toBeGreaterThanOrEqual(MIN_HOLD_MS);
  });

  it("decides keep or give back well before Fiber would give it back on its own", () => {
    expect(HOLD_KEEP_MS).toBeLessThan(TOOL_HOLD_MS);
  });
});
