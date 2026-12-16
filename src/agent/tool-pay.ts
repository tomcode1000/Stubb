/**
 * Paying for Stubb's tools over Fiber. Stubb's node (the hub) makes a hold invoice for the tool; the
 * organizer's node pays it. The payment stays held until Stubb settles it with the invoice's secret
 * (the organizer kept the poster) or cancels it (discarded, failed, not kept): then the CKB goes back.
 * The server and Proof 15 both use this one function, so the proof runs the code that runs live.
 */
import type { Currency, FiberClient } from "../fiber/rpc.js";
import type { Hex } from "../fiber/hex.js";
import { MIN_HOLD_MS } from "../drop/rules.js";

/** How long a tool payment may stay held before Fiber gives it back on its own. */
export const TOOL_HOLD_MS = MIN_HOLD_MS; // the shortest hold the node issues (proof 4); shorter is refused

export function fiberToolPay(
  stubb: Pick<FiberClient, "newHoldInvoice" | "getInvoice" | "settleInvoice" | "cancelInvoice">,
  organizer: Pick<FiberClient, "sendPayment">,
  opts: { priceCkb: number; currency?: Currency },
) {
  return {
    priceCkb: opts.priceCkb,
    hold: async (paymentHash: Hex, amount: bigint, description: string) =>
      (await stubb.newHoldInvoice({ amount, paymentHash, description, currency: opts.currency ?? "Fibt", expirySeconds: 600, finalExpiryDeltaMs: TOOL_HOLD_MS })).invoice_address,
    pay: async (invoice: string) => {
      await organizer.sendPayment(invoice);
    },
    status: async (paymentHash: Hex) => (await stubb.getInvoice(paymentHash)).status ?? "Open",
    settle: async (paymentHash: Hex, preimage: Hex) => {
      await stubb.settleInvoice(paymentHash, preimage);
    },
    cancel: async (paymentHash: Hex) => {
      await stubb.cancelInvoice(paymentHash);
    },
  };
}
