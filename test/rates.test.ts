import { describe, expect, it } from "vitest";
import { currencyFor, formatLocal, formatRateTime, formatUsdt, RateBook, toUsdtCents, usdPerCkb, type Fetch, type Rate } from "../src/money/rates.js";

const ngn: Rate = { currency: "NGN", perUsdt: 1354.42, asOf: new Date("2026-12-08T13:05:00Z"), source: "coingecko" };

function fakeFetch(routes: Record<string, unknown>, calls: string[] = []): Fetch {
  return async (url) => {
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    const body = key ? routes[key] : undefined;
    return { ok: body !== undefined && body !== "fail", json: async () => body };
  };
}

describe("rates: the visitor's currency", () => {
  it("uses the time zone first", () => {
    expect(currencyFor("Africa/Lagos", "en-US")).toBe("NGN");
    expect(currencyFor("Africa/Nairobi", undefined)).toBe("KES");
  });
  it("falls back to the language's region, then Europe, then USD", () => {
    expect(currencyFor("UTC", "en-GH")).toBe("GHS");
    expect(currencyFor(undefined, "fr-FR")).toBe("EUR");
    expect(currencyFor("Europe/Berlin", "en")).toBe("EUR");
    expect(currencyFor(undefined, undefined)).toBe("USD");
  });
});

describe("rates: showing a price", () => {
  it("shows USDT exactly, to the cent", () => {
    expect(formatUsdt(1350n)).toBe("13.50 USDT");
    expect(formatUsdt(5n)).toBe("0.05 USDT");
    expect(() => formatUsdt(-1n)).toThrow();
  });
  it("shows the local amount as a whole-unit guide", () => {
    expect(formatLocal(1477n, ngn, "en-NG")).toBe("≈ ₦20,005");
    expect(formatLocal(1477n, { ...ngn, currency: "USD", perUsdt: 1 })).toBe("≈ $14.77");
  });
  it("stamps the rate's time in the reader's zone", () => {
    expect(formatRateTime(ngn, "Africa/Lagos")).toBe("rate 14:05");
  });
});

describe("rates: an organizer's price at publish", () => {
  it("rounds up to the cent, so the organizer never gets less", () => {
    expect(toUsdtCents(20_000, ngn)).toBe(1477n); // 14.7664... -> 14.77
    expect(toUsdtCents(1354.42, ngn)).toBe(100n); // exactly 1 USDT, not 1.01
  });
  it("refuses a zero or negative price", () => {
    expect(() => toUsdtCents(0, ngn)).toThrow(/positive/);
    expect(() => toUsdtCents(-5, ngn)).toThrow(/positive/);
  });
});

describe("rates: fetching", () => {
  const gecko = { "api.coingecko.com": { tether: { ngn: 1354.42, last_updated_at: 1796734800 } } };
  const er = { "open.er-api.com": { result: "success", rates: { NGN: 1367.46 }, time_last_update_unix: 1796688151 } };

  it("uses CoinGecko's live USDT price and its time", async () => {
    const r = await new RateBook(fakeFetch(gecko)).get("NGN");
    expect(r).toMatchObject({ perUsdt: 1354.42, source: "coingecko" });
    expect(r.asOf.getTime()).toBe(1796734800 * 1000);
  });
  it("falls back to the daily USD rate when CoinGecko fails", async () => {
    const r = await new RateBook(fakeFetch({ "api.coingecko.com": "fail", ...er })).get("NGN");
    expect(r).toMatchObject({ perUsdt: 1367.46, source: "er-api" });
  });
  it("caches for the TTL, then fetches again", async () => {
    const calls: string[] = [];
    let now = 0;
    const book = new RateBook(fakeFetch(gecko, calls), 300_000, () => now);
    await book.get("NGN");
    now = 299_999;
    await book.get("NGN");
    expect(calls).toHaveLength(1);
    now = 300_000;
    await book.get("NGN");
    expect(calls).toHaveLength(2);
  });
  it("serves the last rate, with its old time, when every source is down", async () => {
    let now = 0;
    let up = true;
    const live = fakeFetch(gecko);
    const book = new RateBook((url) => (up ? live(url) : Promise.resolve({ ok: false, json: async () => ({}) })), 1_000, () => now);
    const first = await book.get("NGN");
    up = false;
    now = 10_000;
    expect(await book.get("NGN")).toBe(first);
  });
  it("throws when every source is down and nothing is cached", async () => {
    await expect(new RateBook(fakeFetch({})).get("NGN")).rejects.toThrow();
  });
  it("needs no fetch for USD", async () => {
    const calls: string[] = [];
    expect((await new RateBook(fakeFetch({}, calls)).get("USD")).perUsdt).toBe(1);
    expect(calls).toHaveLength(0);
  });
  it("rejects a nonsense rate", async () => {
    await expect(new RateBook(fakeFetch({ "api.coingecko.com": { tether: { ngn: 0 } }, "open.er-api.com": { result: "error" } })).get("NGN")).rejects.toThrow();
  });
});

describe("rates: the CKB price for a CKB payment", () => {
  const reply = (body: unknown, ok = true): Fetch => async () => ({ ok, json: async () => body });
  it("reads dollars per CKB and when it was updated", async () => {
    expect(await usdPerCkb(reply({ "nervos-network": { usd: 0.0047, last_updated_at: 1_796_800_000 } }))).toEqual({ price: 0.0047, asOf: 1_796_800_000 });
  });
  it("refuses a bad reply rather than quote a wrong amount", async () => {
    await expect(usdPerCkb(reply({}, false))).rejects.toThrow(/bad response/);
    await expect(usdPerCkb(reply({ "nervos-network": { usd: 0 } }))).rejects.toThrow(/no CKB price/);
    await expect(usdPerCkb(reply({ "nervos-network": { usd: 0.004 } }))).rejects.toThrow(/no CKB price/);
  });
});
