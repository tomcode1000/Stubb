import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout, startLoop } from "../src/server/watchdog.js";

afterEach(() => vi.useRealTimers());

describe("fetchWithTimeout", () => {
  it("gives a request a time limit when it has none", async () => {
    let seen: RequestInit | undefined;
    const f = fetchWithTimeout((async (_u: unknown, init?: RequestInit) => ((seen = init), new Response("ok"))) as typeof fetch, 50);
    await f("http://x", { method: "POST" });
    expect(seen?.method).toBe("POST");
    expect(seen?.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps the caller's own signal", async () => {
    const own = new AbortController().signal;
    let seen: RequestInit | undefined;
    const f = fetchWithTimeout((async (_u: unknown, init?: RequestInit) => ((seen = init), new Response("ok"))) as typeof fetch, 50);
    await f("http://x", { signal: own });
    expect(seen?.signal).toBe(own);
  });

  it("ends a request that never answers", async () => {
    const hang = ((_u: unknown, init?: RequestInit) =>
      new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;
    await expect(fetchWithTimeout(hang, 20)("http://x")).rejects.toThrow();
  });
});

describe("startLoop", () => {
  it("never starts a second run while one is going", async () => {
    vi.useFakeTimers();
    let runs = 0;
    const stop = startLoop(() => ((runs++), new Promise<void>(() => {})), { everyMs: 10, stuckMs: 1000, log: () => {} });
    await vi.advanceTimersByTimeAsync(100);
    expect(runs).toBe(1);
    stop();
  });

  it("logs a stuck run and starts the next one", async () => {
    vi.useFakeTimers();
    let runs = 0;
    const logs: string[] = [];
    const stop = startLoop(() => ((runs++), new Promise<void>(() => {})), { everyMs: 10, stuckMs: 50, log: (m) => logs.push(m) });
    await vi.advanceTimersByTimeAsync(75);
    expect(runs).toBe(2);
    expect(logs[0]).toMatch(/a run has been going/);
    stop();
  });

  it("logs a failed run and keeps going", async () => {
    vi.useFakeTimers();
    let runs = 0;
    const logs: string[] = [];
    const stop = startLoop(async () => {
      runs++;
      throw new Error("node down");
    }, { everyMs: 10, stuckMs: 1000, log: (m) => logs.push(m) });
    await vi.advanceTimersByTimeAsync(35);
    expect(runs).toBe(3);
    expect(logs[0]).toBe("tick: node down");
    stop();
  });
});
