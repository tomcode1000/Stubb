/** A small typed client for the Fiber 0.10.1 JSON-RPC methods Fairlock uses. */
import type { Hex } from "./hex.js";
import { toHex } from "./hex.js";

export type InvoiceStatus = "Open" | "Cancelled" | "Expired" | "Received" | "Paid";
export type PaymentStatus = "Created" | "Inflight" | "Success" | "Failed";
export type Currency = "Fibb" | "Fibt" | "Fibd";

export class FiberRpcError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    message: string,
  ) {
    super(`${method}: ${message} (code ${code})`);
    this.name = "FiberRpcError";
  }
}

export interface HoldInvoiceRequest {
  amount: bigint;
  paymentHash: Hex;
  description?: string;
  currency?: Currency;
  /** Seconds until an unpaid invoice expires. */
  expirySeconds?: number;
  /** Final-hop TLC timeout in ms. Fiber 0.10.1 allows 16 h to 14 days. */
  finalExpiryDeltaMs?: number;
}

export interface InvoiceResult {
  invoice_address: string;
  invoice: { data: { payment_hash: Hex } } & Record<string, unknown>;
  status?: InvoiceStatus;
}

export interface PaymentResult {
  payment_hash: Hex;
  status: PaymentStatus;
  payment_preimage?: Hex;
  failed_error?: string;
  fee: Hex;
  created_at: Hex;
  last_updated_at: Hex;
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ json(): Promise<unknown> }>;

export class FiberClient {
  private nextId = 1;

  constructor(
    readonly url: string,
    private readonly fetchImpl: Fetch = fetch as unknown as Fetch,
  ) {}

  async call<T>(method: string, params: unknown = {}): Promise<T> {
    const id = this.nextId++;
    const response = await this.fetchImpl(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params: [params] }),
    });
    const body = (await response.json()) as { result?: T; error?: { code: number; message: string } };
    if (body.error) throw new FiberRpcError(method, body.error.code, body.error.message);
    return body.result as T;
  }

  nodeInfo(): Promise<{ version: string; pubkey: Hex } & Record<string, unknown>> {
    return this.call("node_info");
  }

  /** A hold invoice: Fiber accepts and HOLDS the payment until someone supplies the preimage. */
  newHoldInvoice(req: HoldInvoiceRequest): Promise<InvoiceResult> {
    return this.call("new_invoice", holdInvoiceParams(req));
  }

  getInvoice(paymentHash: Hex): Promise<InvoiceResult> {
    return this.call("get_invoice", { payment_hash: paymentHash });
  }

  settleInvoice(paymentHash: Hex, preimage: Hex): Promise<null> {
    return this.call("settle_invoice", { payment_hash: paymentHash, payment_preimage: preimage });
  }

  cancelInvoice(paymentHash: Hex): Promise<InvoiceResult> {
    return this.call("cancel_invoice", { payment_hash: paymentHash });
  }

  sendPayment(invoice: string, extra: Record<string, unknown> = {}): Promise<PaymentResult> {
    return this.call("send_payment", { invoice, ...extra });
  }

  getPayment(paymentHash: Hex): Promise<PaymentResult> {
    return this.call("get_payment", { payment_hash: paymentHash });
  }

  listChannels(): Promise<{ channels: Array<Record<string, unknown>> }> {
    return this.call("list_channels", {});
  }
}

export function holdInvoiceParams(req: HoldInvoiceRequest): Record<string, unknown> {
  if (req.amount <= 0n) throw new RangeError("invoice amount must be positive");
  const params: Record<string, unknown> = {
    amount: toHex(req.amount),
    currency: req.currency ?? "Fibd",
    payment_hash: req.paymentHash,
    hash_algorithm: "sha256",
  };
  if (req.description !== undefined) params.description = req.description;
  if (req.expirySeconds !== undefined) params.expiry = toHex(req.expirySeconds);
  if (req.finalExpiryDeltaMs !== undefined) params.final_expiry_delta = toHex(req.finalExpiryDeltaMs);
  return params;
}

/** Poll until `check` returns a value, or throw after `timeoutMs`. */
export async function waitFor<T>(check: () => Promise<T | undefined>, timeoutMs = 20_000, intervalMs = 100): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value !== undefined) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
