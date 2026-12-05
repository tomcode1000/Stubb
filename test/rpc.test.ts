import { describe, expect, it } from "vitest";
import { FiberClient, FiberRpcError, FiberTransportError, holdInvoiceParams, waitFor, type Fetch } from "../src/fiber/rpc.js";

const HASH = `0x${"11".repeat(32)}` as const;

function fakeFetch(reply: unknown, seen: unknown[] = []): Fetch {
  return async (_url, init) => {
    seen.push(JSON.parse(init.body));
    return { text: async () => JSON.stringify(reply) };
  };
}

describe("hold invoice params", () => {
  it("sets payment_hash and sha256, never a preimage", () => {
    const p = holdInvoiceParams({ amount: 100n, paymentHash: HASH });
    expect(p).toEqual({ amount: "0x64", currency: "Fibd", payment_hash: HASH, hash_algorithm: "sha256" });
    expect(p).not.toHaveProperty("payment_preimage");
  });
  it("encodes expiry and final expiry delta as hex", () => {
    const p = holdInvoiceParams({ amount: 1n, paymentHash: HASH, expirySeconds: 600, finalExpiryDeltaMs: 57_600_000, description: "t" });
    expect(p.expiry).toBe("0x258");
    expect(p.final_expiry_delta).toBe("0x36ee800");
    expect(p.description).toBe("t");
  });
  it("refuses a zero amount", () => {
    expect(() => holdInvoiceParams({ amount: 0n, paymentHash: HASH })).toThrow(RangeError);
  });
});

describe("FiberClient", () => {
  it("wraps params in a JSON-RPC 2.0 array and returns result", async () => {
    const seen: unknown[] = [];
    const client = new FiberClient("http://x", fakeFetch({ result: { version: "0.10.1" } }, seen));
    await expect(client.nodeInfo()).resolves.toEqual({ version: "0.10.1" });
    expect(seen[0]).toMatchObject({ jsonrpc: "2.0", method: "node_info", params: [{}] });
  });
  it("sends settle with hash and preimage", async () => {
    const seen: any[] = [];
    const client = new FiberClient("http://x", fakeFetch({ result: null }, seen));
    await client.settleInvoice(HASH, `0x${"22".repeat(32)}`);
    expect(seen[0].params[0]).toEqual({ payment_hash: HASH, payment_preimage: `0x${"22".repeat(32)}` });
  });
  it("throws FiberRpcError with method and code", async () => {
    const client = new FiberClient("http://x", fakeFetch({ error: { code: -32000, message: "nope" } }));
    const err = await client.cancelInvoice(HASH).catch((e) => e);
    expect(err).toBeInstanceOf(FiberRpcError);
    expect(err.method).toBe("cancel_invoice");
    expect(err.code).toBe(-32000);
  });
});

describe("waitFor", () => {
  it("returns once the check yields", async () => {
    let n = 0;
    await expect(waitFor(async () => (++n >= 3 ? n : undefined), 1000, 1)).resolves.toBe(3);
  });
  it("times out", async () => {
    await expect(waitFor(async () => undefined, 20, 5)).rejects.toThrow("timed out");
  });
});

describe("FiberClient under load", () => {
  it("never has more than maxConcurrent calls in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    const slow: Fetch = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      return { text: async () => '{"result":1}' };
    };
    const client = new FiberClient("http://x", slow, { maxConcurrent: 4 });
    const results = await Promise.all(Array.from({ length: 50 }, () => client.call("x")));
    expect(results).toHaveLength(50);
    expect(peak).toBe(4);
    expect(client.waiting).toBe(0);
  });

  it("retries a busy reply, then succeeds", async () => {
    let n = 0;
    const busyTwice: Fetch = async () => ({ text: async () => (++n <= 2 ? "Too many connections" : '{"result":"ok"}') });
    const client = new FiberClient("http://x", busyTwice, { retryDelayMs: 1 });
    await expect(client.call("x")).resolves.toBe("ok");
    expect(n).toBe(3);
  });

  it("gives up after busyRetries", async () => {
    const alwaysBusy: Fetch = async () => ({ text: async () => "Too many connections" });
    const client = new FiberClient("http://x", alwaysBusy, { busyRetries: 2, retryDelayMs: 1 });
    const err = (await client.call("x").catch((e: unknown) => e)) as FiberTransportError;
    expect(err).toBeInstanceOf(FiberTransportError);
    expect(err.busy).toBe(true);
  });

  it("does not retry other non-JSON replies", async () => {
    let n = 0;
    const broken: Fetch = async () => ({ text: async () => (n++, "<html>bad gateway</html>") });
    const client = new FiberClient("http://x", broken, { retryDelayMs: 1 });
    const err = (await client.call("x").catch((e: unknown) => e)) as FiberTransportError;
    expect(err).toBeInstanceOf(FiberTransportError);
    expect(err.busy).toBe(false);
    expect(n).toBe(1);
  });

  it("frees its slot when a call throws", async () => {
    const fails: Fetch = async () => ({ text: async () => '{"error":{"code":1,"message":"x"}}' });
    const client = new FiberClient("http://x", fails, { maxConcurrent: 1 });
    await Promise.all(Array.from({ length: 5 }, () => client.call("x").catch(() => 0)));
    expect(client.waiting).toBe(0);
  });

  it("refuses maxConcurrent below 1", () => {
    expect(() => new FiberClient("http://x", undefined, { maxConcurrent: 0 })).toThrow(RangeError);
  });
});
