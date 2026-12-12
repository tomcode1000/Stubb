import { createHash } from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";
import {
  cloudflareImages, DRAFT_MODEL, FINAL_MODEL, finishPrompt, fingerprint, fit, ImageError, MAX_PROMPT, NO_TEXT, posterSvg, posterSystemPrompt,
  qrSquares, renderPoster, SIZES, templatePrompt, wrap, writePosterPrompt, type DrawnImage,
} from "../src/studio/poster.js";

/** A small real PNG for the poster to lay out on. */
export const photo = (): DrawnImage => ({
  bytes: Buffer.from(new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="112"><rect width="64" height="112" fill="#a06"/><circle cx="32" cy="40" r="20" fill="#fc0"/></svg>`).render().asPng()),
  mime: "image/png",
  model: "fake",
});
const text = { name: "Adeyemi Golden Jubilee Owambe", date: "Sat, Dec 28", venue: "Eko Hotel, Lagos", price: "₦15,000", url: "https://stubb.example/d/abc" };
const ev = { name: "Owambe", kind: "owambe", venue: "Eko Hotel", date: "Dec 28", look: "gold and purple" };

describe("poster: the brain writes the photo request", () => {
  it("uses the agent's reply, plain and short, always ending with the camera style and the no-text rule", async () => {
    let seen = "";
    const r = await writePosterPrompt(ev, "wide", async (m) => { seen = m.map((x) => x.content).join("\n"); return "**Guests** in gold aso-ebi dancing under chandeliers at a Lagos ballroom, warm light, confetti falling."; });
    expect(r.by).toBe("agent");
    expect(r.prompt).not.toMatch(/\*/);
    expect(r.prompt.endsWith(NO_TEXT)).toBe(true);
    expect(seen).toMatch(/Venue: Eko Hotel/);
    expect(seen).toMatch(/wide shot/);
  });

  it("falls back to the template when the agent fails or replies with too little", async () => {
    expect((await writePosterPrompt(ev, "close", async () => { throw new Error("down"); })).by).toBe("template");
    expect((await writePosterPrompt(ev, "close", async () => "ok")).by).toBe("template");
    const r = await writePosterPrompt(ev, "close");
    expect(r.by).toBe("template");
    expect(r.prompt).toMatch(/close-up portrait/);
    expect(r.prompt).toMatch(/at Eko Hotel, gold and purple/);
  });

  it("caps the request's length and strips markup", () => {
    const p = finishPrompt(`<svg> "quoted" ${"word ".repeat(400)}`);
    expect(p.length).toBeLessThanOrEqual(MAX_PROMPT);
    expect(p).not.toMatch(/[<>"]/);
  });

  it("tells the brain never to ask for words, logos or famous people, and to leave room for the text", () => {
    const s = posterSystemPrompt();
    expect(s).toMatch(/Never ask for text/);
    expect(s).toMatch(/real famous people/);
    expect(s).toMatch(/lower third/);
  });

  it("each framing reads differently", () => {
    const all = (["wide", "medium", "close"] as const).map((f) => templatePrompt(ev, f));
    expect(new Set(all).size).toBe(3);
  });
});

describe("poster: Cloudflare image client", () => {
  const ok = (body: unknown, type = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200, headers: { "content-type": type } });
  const img = Buffer.alloc(200, 0xff);

  it("drafts with FLUX.1 schnell as JSON, sending the seed", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const draw = cloudflareImages({ accountId: "acct", token: "tok", fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return ok({ result: { image: img.toString("base64") } }); }) as typeof fetch });
    const r = await draw({ prompt: "p", quality: "draft", seed: 7 });
    expect(calls[0]!.url).toBe(`https://api.cloudflare.com/client/v4/accounts/acct/ai/run/${DRAFT_MODEL}`);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ prompt: "p", steps: 8, seed: 7 });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(r.model).toBe(DRAFT_MODEL);
    expect(r.bytes.length).toBe(200);
  });

  it("finals with FLUX.2 klein as a form at 1152x2048", async () => {
    let form: FormData | undefined, url = "";
    const draw = cloudflareImages({ accountId: "acct", token: "tok", fetch: (async (u: string, init: RequestInit) => { url = u; form = init.body as FormData; return ok({ result: { image: img.toString("base64") } }); }) as typeof fetch });
    await draw({ prompt: "p", quality: "final", seed: 9 });
    expect(url.endsWith(FINAL_MODEL)).toBe(true);
    expect([form!.get("width"), form!.get("height"), form!.get("seed")]).toEqual(["1152", "2048", "9"]);
  });

  it("reads a raw image reply too, and knows PNG from JPEG", async () => {
    const png = photo().bytes;
    const draw = cloudflareImages({ accountId: "a", token: "t", fetch: (async () => new Response(new Uint8Array(png), { status: 200, headers: { "content-type": "image/png" } })) as typeof fetch });
    expect((await draw({ prompt: "p", quality: "draft", seed: 1 })).mime).toBe("image/png");
  });

  it("reports the daily allowance running out, without passing the provider's message on", async () => {
    const draw = cloudflareImages({ accountId: "a", token: "secret-token", fetch: (async () => new Response(JSON.stringify({ errors: [{ code: 4006, message: "used up for secret-token" }] }), { status: 429 })) as typeof fetch });
    const e = await draw({ prompt: "p", quality: "draft", seed: 1 }).catch((x) => x);
    expect(e).toBeInstanceOf(ImageError);
    expect(e.outOfQuota).toBe(true);
    expect(e.message).not.toMatch(/secret/);
  });

  it("refuses an empty or missing image", async () => {
    const empty = cloudflareImages({ accountId: "a", token: "t", fetch: (async () => ok({ result: {} })) as typeof fetch });
    await expect(empty({ prompt: "p", quality: "draft", seed: 1 })).rejects.toThrow(/no image/);
    const tiny = cloudflareImages({ accountId: "a", token: "t", fetch: (async () => new Response("x", { status: 200, headers: { "content-type": "image/jpeg" } })) as typeof fetch });
    await expect(tiny({ prompt: "p", quality: "draft", seed: 1 })).rejects.toThrow(/no image/);
    const err = cloudflareImages({ accountId: "a", token: "t", fetch: (async () => new Response("bad", { status: 500 })) as typeof fetch });
    await expect(err({ prompt: "p", quality: "draft", seed: 1 })).rejects.toMatchObject({ outOfQuota: false });
  });
});

describe("poster: Stubb lays out the words", () => {
  it("wraps titles by words and marks a cut with …", () => {
    expect(wrap("Adeyemi Golden Jubilee Owambe", 17, 3)).toEqual(["Adeyemi Golden", "Jubilee Owambe"]);
    const cut = wrap("one two three four five six seven", 9, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1]!.endsWith("…")).toBe(true);
    expect(fit("Eko Hotel, Victoria Island, Lagos, Nigeria", 30)).toBe("Eko Hotel, Victoria Island…");
    expect(fit("Short", 30)).toBe("Short");
  });

  it("prints the real event words, escaped, and a QR code for the event page", () => {
    const svg = posterSvg(photo(), { ...text, name: "Tom & Jerry <Live>" }, "story");
    expect(svg).toMatch(/>Tom &amp; Jerry</);
    expect(svg).toMatch(/>&lt;Live&gt;</);
    expect(svg).toMatch(/Sat, Dec 28/);
    expect(svg).toMatch(/₦15,000/);
    expect(svg).toMatch(/Scan for tickets/);
    expect(svg).not.toMatch(/<script/);
    expect(qrSquares(text.url, 0, 0, 100)).toMatch(/^<path d="M/);
    expect(qrSquares(text.url, 0, 0, 100)).not.toBe(qrSquares(text.url + "x", 0, 0, 100));
  });

  it("renders both sizes at their exact pixel sizes", () => {
    for (const size of ["story", "square"] as const) {
      const png = renderPoster(photo(), text, size);
      expect(png.readUInt32BE(16)).toBe(SIZES[size].w);
      expect(png.readUInt32BE(20)).toBe(SIZES[size].h);
    }
  });

  it("works without a date, venue or price", () => {
    const svg = posterSvg(photo(), { name: "Meetup", url: text.url }, "square");
    expect(svg).toMatch(/Meetup/);
    expect(svg).not.toMatch(/FFC928" >/);
  });

  it("the fingerprint is the SHA-256 of the exact file, so one changed byte changes it", () => {
    const png = renderPoster(photo(), text, "square");
    expect(fingerprint(png)).toBe(`0x${createHash("sha256").update(png).digest("hex")}`);
    const edited = Buffer.from(png);
    edited[edited.length - 20]! ^= 1;
    expect(fingerprint(edited)).not.toBe(fingerprint(png));
  });
});
