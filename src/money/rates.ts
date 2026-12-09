/**
 * Prices for people: USDT first, the buyer's own currency beside it, with the time of the rate.
 *
 * - The USDT amount is what is held and refunded, so it is exact. The local amount is a guide.
 * - Rates come from CoinGecko's live USDT price, falling back to open.er-api.com's daily USD rate
 *   (USDT counted as $1). They are cached for a few minutes, and every amount carries its rate's time.
 * - Organizers price in their own currency; at publish that price becomes a fixed USDT price,
 *   rounded UP to the cent, so the organizer never gets less than they asked for.
 */

/** USDT amounts are kept in cents (2 decimals) everywhere in the app. */
export type UsdtCents = bigint;

export interface Rate {
  currency: string;
  /** Units of `currency` per 1 USDT. */
  perUsdt: number;
  /** When the source last updated this rate. */
  asOf: Date;
  source: "coingecko" | "er-api";
}

export type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Currencies the switcher offers. The first match for the visitor wins; USD is the fallback. */
export const CURRENCIES = ["NGN", "GHS", "KES", "ZAR", "GBP", "EUR", "USD", "CAD"] as const;
export type Currency = (typeof CURRENCIES)[number];

const BY_TIME_ZONE: Record<string, Currency> = {
  "Africa/Lagos": "NGN",
  "Africa/Accra": "GHS",
  "Africa/Nairobi": "KES",
  "Africa/Johannesburg": "ZAR",
  "Europe/London": "GBP",
  "America/Toronto": "CAD",
  "America/Vancouver": "CAD",
};
const BY_REGION: Record<string, Currency> = { NG: "NGN", GH: "GHS", KE: "KES", ZA: "ZAR", GB: "GBP", CA: "CAD", US: "USD" };
const EURO = new Set(["DE", "FR", "ES", "IT", "NL", "IE", "BE", "PT", "AT", "FI"]);

/** The visitor's likely currency from the browser's time zone, then its language region. No location prompt. */
export function currencyFor(timeZone: string | undefined, locale: string | undefined): Currency {
  if (timeZone && BY_TIME_ZONE[timeZone]) return BY_TIME_ZONE[timeZone];
  const region = locale?.split(/[-_]/)[1]?.toUpperCase();
  if (region && BY_REGION[region]) return BY_REGION[region];
  if (region && EURO.has(region)) return "EUR";
  if (timeZone?.startsWith("Europe/")) return "EUR";
  return "USD";
}

const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

async function fromCoinGecko(fetchImpl: Fetch, currency: Currency, now: Date): Promise<Rate> {
  const code = currency.toLowerCase();
  const res = await fetchImpl(`https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=${code}&include_last_updated_at=true`);
  if (!res.ok) throw new Error("coingecko: bad response");
  const body = (await res.json()) as { tether?: Record<string, number> };
  const perUsdt = body.tether?.[code];
  const at = body.tether?.last_updated_at;
  if (!positive(perUsdt)) throw new Error(`coingecko: no ${currency} rate`);
  return { currency, perUsdt, asOf: positive(at) ? new Date(at * 1000) : now, source: "coingecko" };
}

async function fromErApi(fetchImpl: Fetch, currency: Currency): Promise<Rate> {
  const res = await fetchImpl("https://open.er-api.com/v6/latest/USD");
  if (!res.ok) throw new Error("er-api: bad response");
  const body = (await res.json()) as { result?: string; rates?: Record<string, number>; time_last_update_unix?: number };
  const perUsdt = body.rates?.[currency];
  if (body.result !== "success" || !positive(perUsdt) || !positive(body.time_last_update_unix)) throw new Error(`er-api: no ${currency} rate`);
  return { currency, perUsdt, asOf: new Date(body.time_last_update_unix * 1000), source: "er-api" };
}

/** Fetches rates on demand and keeps each for `ttlMs`. Fails only if every source fails and nothing is cached. */
export class RateBook {
  private readonly cache = new Map<Currency, { rate: Rate; fetchedAt: number }>();

  constructor(
    private readonly fetchImpl: Fetch = fetch as unknown as Fetch,
    private readonly ttlMs = 5 * 60_000,
    private readonly clock: () => number = Date.now,
  ) {}

  async get(currency: Currency): Promise<Rate> {
    if (currency === "USD") return { currency, perUsdt: 1, asOf: new Date(this.clock()), source: "coingecko" };
    const hit = this.cache.get(currency);
    if (hit && this.clock() - hit.fetchedAt < this.ttlMs) return hit.rate;
    const now = new Date(this.clock());
    try {
      const rate = await fromCoinGecko(this.fetchImpl, currency, now).catch(() => fromErApi(this.fetchImpl, currency));
      this.cache.set(currency, { rate, fetchedAt: this.clock() });
      return rate;
    } catch (e) {
      if (hit) return hit.rate; // stale but stamped with its own time, so the page stays honest
      throw e;
    }
  }
}

/** "13.50 USDT" from cents. */
export function formatUsdt(cents: UsdtCents): string {
  if (cents < 0n) throw new RangeError("negative amount");
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")} USDT`;
}

/** "≈ ₦20,316": the local guide amount, whole units, in the reader's locale. */
export function formatLocal(cents: UsdtCents, rate: Rate, locale = "en"): string {
  const local = (Number(cents) / 100) * rate.perUsdt;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: rate.currency, maximumFractionDigits: rate.currency === "USD" ? 2 : 0 }).format(local);
  return `≈ ${money}`;
}

/** "rate 14:05", in the reader's time zone. */
export function formatRateTime(rate: Rate, timeZone?: string, locale = "en"): string {
  return `rate ${new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(rate.asOf)}`;
}

/** At publish: the organizer's local price becomes a fixed USDT price, rounded up to the cent. */
export function toUsdtCents(localAmount: number, rate: Rate): UsdtCents {
  if (!positive(localAmount)) throw new RangeError("price must be positive");
  // Round away float noise first (1,354.42 x 14.77 is not exact), then round up to the cent.
  const cents = Math.ceil(Number(((localAmount / rate.perUsdt) * 100).toFixed(6)));
  return BigInt(cents);
}

/** Dollars per CKB from CoinGecko, for quoting a CKB payment. Fixed per entry at the moment the buyer enters. */
export async function usdPerCkb(fetchImpl: Fetch = fetch as unknown as Fetch): Promise<{ price: number; asOf: number }> {
  const res = await fetchImpl("https://api.coingecko.com/api/v3/simple/price?ids=nervos-network&vs_currencies=usd&include_last_updated_at=true");
  if (!res.ok) throw new Error("coingecko: bad response");
  const body = (await res.json()) as { "nervos-network"?: { usd?: number; last_updated_at?: number } };
  const price = body["nervos-network"]?.usd;
  const at = body["nervos-network"]?.last_updated_at;
  if (!positive(price) || !positive(at)) throw new Error("coingecko: no CKB price");
  return { price, asOf: at };
}
