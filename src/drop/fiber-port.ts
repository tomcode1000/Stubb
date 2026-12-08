/** The drop engine's Fiber port, backed by the organizer's own Fiber node. */
import type { Currency, FiberClient } from "../fiber/rpc.js";
import type { FiberPort } from "./engine.js";

/** How long an unpaid entry invoice stays payable. */
export const INVOICE_EXPIRY_SECONDS = 3600;

/** `currency`: "Fibd" on a devnet (the default), "Fibt" on the public testnet, "Fibb" on mainnet. */
export function fiberPort(client: Pick<FiberClient, "newHoldInvoice" | "getInvoice" | "settleInvoice" | "cancelInvoice">, currency?: Currency): FiberPort {
  return {
    async holdInvoice({ paymentHash, amount, holdMs, description }) {
      const r = await client.newHoldInvoice({ amount, paymentHash, description, currency, expirySeconds: INVOICE_EXPIRY_SECONDS, finalExpiryDeltaMs: holdMs });
      return r.invoice_address;
    },
    async invoiceStatus(paymentHash) {
      const r = await client.getInvoice(paymentHash);
      if (!r.status) throw new Error(`no status for invoice ${paymentHash}`);
      return r.status;
    },
    async settle(paymentHash, preimage) {
      await client.settleInvoice(paymentHash, preimage);
    },
    async cancel(paymentHash) {
      await client.cancelInvoice(paymentHash);
    },
  };
}
