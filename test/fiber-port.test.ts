import { describe, expect, it } from "vitest";
import type { Hex } from "../src/fiber/hex.js";
import { fiberPort, INVOICE_EXPIRY_SECONDS } from "../src/drop/fiber-port.js";

const H = `0x${"ab".repeat(32)}` as Hex;
const P = `0x${"cd".repeat(32)}` as Hex;

function stub() {
  const calls: { method: string; args: unknown[] }[] = [];
  const client = {
    newHoldInvoice: async (...args: unknown[]) => (calls.push({ method: "newHoldInvoice", args }), { invoice_address: "fibd1qq", invoice: { data: { payment_hash: H } } }),
    getInvoice: async (...args: unknown[]) => (calls.push({ method: "getInvoice", args }), { invoice_address: "fibd1qq", invoice: { data: { payment_hash: H } }, status: "Received" as const }),
    settleInvoice: async (...args: unknown[]) => (calls.push({ method: "settleInvoice", args }), null),
    cancelInvoice: async (...args: unknown[]) => (calls.push({ method: "cancelInvoice", args }), { invoice_address: "fibd1qq", invoice: { data: { payment_hash: H } } }),
  };
  return { client, calls };
}

describe("fiberPort", () => {
  it("issues a hold invoice on the buyer's hash, held for the drop's hold length", async () => {
    const { client, calls } = stub();
    expect(await fiberPort(client).holdInvoice({ paymentHash: H, amount: 25n, holdMs: 9_600_000, description: "entry" })).toBe("fibd1qq");
    expect(calls[0]).toEqual({ method: "newHoldInvoice", args: [{ amount: 25n, paymentHash: H, description: "entry", expirySeconds: INVOICE_EXPIRY_SECONDS, finalExpiryDeltaMs: 9_600_000 }] });
  });
  it("issues testnet invoices when asked (Fibt), devnet ones by default", async () => {
    const { client, calls } = stub();
    await fiberPort(client, "Fibt").holdInvoice({ paymentHash: H, amount: 25n, holdMs: 9_600_000, description: "entry" });
    expect((calls[0]!.args[0] as { currency?: string }).currency).toBe("Fibt");
  });
  it("reads the invoice status, and fails loudly if the node gives none", async () => {
    const { client } = stub();
    expect(await fiberPort(client).invoiceStatus(H)).toBe("Received");
    const noStatus = { ...client, getInvoice: async () => ({ invoice_address: "x", invoice: { data: { payment_hash: H } } }) };
    await expect(fiberPort(noStatus).invoiceStatus(H)).rejects.toThrow(/no status/);
  });
  it("settles with the preimage and cancels by hash", async () => {
    const { client, calls } = stub();
    await fiberPort(client).settle(H, P);
    await fiberPort(client).cancel(H);
    expect(calls).toEqual([{ method: "settleInvoice", args: [H, P] }, { method: "cancelInvoice", args: [H] }]);
  });
});
