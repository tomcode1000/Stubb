/**
 * Event posters. DeepSeek is the brain: it reads the event and writes the picture request (scene,
 * framing, mood). An image model draws the photo; it never writes words. Stubb then lays the real
 * event text and a QR code to the event page on top, so names, dates and prices are always right.
 * The image model is injected (`DrawImage`) so tests run without a network or a paid call.
 */
import { createHash } from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import { encode } from "uqr";
import type { Chat } from "./design.js";

export const FRAMINGS = ["wide", "medium", "close"] as const;
export type Framing = (typeof FRAMINGS)[number];
/** draft: quick and cheap, to choose a look. final: full size and detail, the one that gets printed. */
export type Quality = "draft" | "final";
export const SIZES = { story: { w: 1080, h: 1920 }, square: { w: 1080, h: 1080 } } as const;
export type PosterSize = keyof typeof SIZES;

export interface PosterEvent {
  name: string;
  kind: string;
  date?: string;
  venue?: string;
  /** Free text from the organizer: "gold and purple, aso-ebi, night", "neon rave". */
  look?: string;
}

const FRAME_WORDS: Record<Framing, string> = {
  wide: "a wide shot of the whole venue and crowd, people small in the frame, the room and lights tell the story",
  medium: "a medium shot of a small group from the waist up, the venue visible behind them",
  close: "a close-up portrait of one or two guests, shallow depth of field, the event blurred behind",
};
const CAMERA = "Professional event photography, shot on a full-frame camera, natural skin texture, true-to-life skin tones, sharp focus, high detail, editorial quality.";
export const NO_TEXT = "No text, no letters, no numbers, no logos, no watermark.";
export const MAX_PROMPT = 900;

export function posterSystemPrompt(): string {
  return `You write one photo request for an image model that will make the background of an event poster.
Reply with the request only: one paragraph of plain English, under 90 words, no quotes, no lists, no markdown.
Describe a real photograph: who is there, what they wear, what they are doing, the place, the light and the mood.
Match the event's culture and city when the details say them (an owambe in Lagos: aso-ebi and gele; a tech meetup in Nairobi: laptops, a stage).
Use the framing you are given. Leave calm space in the lower third, because the event's words go there.
Never ask for text, signs, letters, numbers, logos, brand names or real famous people.`;
}

/** The plain request used when the brain can't be reached: still a good photo, just less tailored. */
export function templatePrompt(ev: PosterEvent, framing: Framing): string {
  const where = ev.venue ? ` at ${ev.venue}` : "";
  const look = ev.look ? `, ${ev.look}` : "";
  return `A lively ${ev.kind} event${where}${look}: ${FRAME_WORDS[framing]}. Warm, inviting light.`;
}

/** Keeps the request plain and short, and always ends it with the camera style and the no-text rule. */
export function finishPrompt(raw: string): string {
  const body = raw.replace(/[`"*#<>{}[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_PROMPT - CAMERA.length - NO_TEXT.length - 2);
  return `${body} ${CAMERA} ${NO_TEXT}`;
}

const field = (s: string | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
/** Shortens a line to `max` characters, ending with "…" when cut. */
export const fit = (s: string | undefined, max: number) => { const t = field(s, 400); return t.length <= max ? t : t.slice(0, max - 1).replace(/[\s,]+\S*$/, "") + "…"; };

/** Asks the brain for the photo request. Falls back to the template if it fails or replies with nothing usable. */
export async function writePosterPrompt(ev: PosterEvent, framing: Framing, chat?: Chat): Promise<{ prompt: string; by: "agent" | "template" }> {
  if (chat) {
    try {
      const reply = await chat([
        { role: "system", content: posterSystemPrompt() },
        { role: "user", content: `Event: ${field(ev.name, 80)}\nKind: ${ev.kind}\nVenue: ${field(ev.venue, 80) || "not given"}\nDate: ${field(ev.date, 40) || "not given"}\nLook: ${field(ev.look, 160) || "not given"}\nFraming: ${FRAME_WORDS[framing]}` },
      ]);
      const text = reply.trim();
      if (text.length >= 40) return { prompt: finishPrompt(text), by: "agent" };
    } catch {
      /* fall back */
    }
  }
  return { prompt: finishPrompt(templatePrompt(ev, framing)), by: "template" };
}

export interface DrawRequest { prompt: string; quality: Quality; seed: number }
export interface DrawnImage { bytes: Buffer; mime: "image/jpeg" | "image/png"; model: string }
export type DrawImage = (r: DrawRequest) => Promise<DrawnImage>;

export class ImageError extends Error {
  constructor(message: string, readonly outOfQuota = false) {
    super(message);
  }
}

export const DRAFT_MODEL = "@cf/black-forest-labs/flux-1-schnell";
export const FINAL_MODEL = "@cf/black-forest-labs/flux-2-klein-9b";

const mimeOf = (b: Buffer): DrawnImage["mime"] => (b[0] === 0x89 && b[1] === 0x50 ? "image/png" : "image/jpeg");

/** Cloudflare Workers AI. Drafts: FLUX.1 schnell (square, fast). Finals: FLUX.2 klein at 1152x2048. */
export function cloudflareImages(opts: { accountId: string; token: string; fetch?: typeof fetch; draftModel?: string; finalModel?: string }): DrawImage {
  const doFetch = opts.fetch ?? fetch;
  const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(opts.accountId)}/ai/run/`;
  const auth = { authorization: `Bearer ${opts.token}` };
  return async ({ prompt, quality, seed }) => {
    const model = quality === "draft" ? (opts.draftModel ?? DRAFT_MODEL) : (opts.finalModel ?? FINAL_MODEL);
    let res: Response;
    if (model.includes("flux-2")) {
      const f = new FormData();
      f.append("prompt", prompt);
      f.append("width", "1152");
      f.append("height", "2048");
      f.append("seed", String(seed));
      res = await doFetch(base + model, { method: "POST", headers: auth, body: f });
    } else {
      res = await doFetch(base + model, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ prompt, steps: 8, seed }) });
    }
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok) {
      // Never pass the provider's message on: it can echo request details. Only the kind of failure.
      const text = await res.text().catch(() => "");
      throw new ImageError(`image model ${res.status}`, res.status === 429 || /"code":\s*4006/.test(text));
    }
    let bytes: Buffer;
    if (type.includes("json")) {
      const b = (await res.json()) as { result?: { image?: string } };
      if (!b.result?.image) throw new ImageError("image model sent no image");
      bytes = Buffer.from(b.result.image, "base64");
    } else bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < 100) throw new ImageError("image model sent no image");
    return { bytes, mime: mimeOf(bytes), model };
  };
}

export interface PosterText { name: string; date?: string; venue?: string; price?: string; url: string }

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Splits a title into at most `lines` lines of about `width` characters. */
export function wrap(text: string, width: number, lines: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if ((line + " " + word).length <= width) line += " " + word;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = (kept[lines - 1] ?? "").replace(/\s+\S*$/, "") + "…";
    return kept;
  }
  return out;
}

/** The QR code as SVG squares, drawn by Stubb (so it always scans to the real event page). */
export function qrSquares(url: string, x: number, y: number, size: number): string {
  const { data } = encode(url, { ecc: "M", border: 0 });
  const n = data.length, cell = size / n;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (data[r]?.[c]) d += `M${(x + c * cell).toFixed(2)} ${(y + r * cell).toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`;
  return `<path d="${d}" fill="#14120E"/>`;
}

/** The poster as SVG: the photo filling the frame, a dark fade at the bottom, the event's words and the QR. */
export function posterSvg(image: DrawnImage, t: PosterText, size: PosterSize): string {
  const { w, h } = SIZES[size];
  const story = size === "story";
  const pad = 72, qr = story ? 220 : 170, boxW = qr + 36, boxH = qr + 78;
  const titleSize = story ? 92 : 72;
  const title = wrap(t.name, story ? 17 : 21, story ? 3 : 2);
  const details = [t.date, t.venue].filter(Boolean).map((s) => fit(s, 36));
  const bottom = h - pad;
  const qrTop = bottom - boxH;
  // Left column, bottom up: price, then date and venue. The title sits above both the column and the QR.
  const priceY = bottom - 4;
  const detailY = (i: number) => (t.price ? priceY - 70 : bottom) - (details.length - 1 - i) * 46;
  const leftTop = details.length ? detailY(0) - 36 : t.price ? priceY - 44 : bottom;
  const titleBase = Math.min(qrTop, leftTop) - 44;
  const titleY = (i: number) => titleBase - (title.length - 1 - i) * titleSize * 1.05;
  const fadeTop = Math.max(0, titleY(0) - titleSize - 220);
  const font = `font-family="Arial, Helvetica, sans-serif"`;
  const src = `data:${image.mime};base64,${image.bytes.toString("base64")}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0906" stop-opacity="0"/><stop offset="0.4" stop-color="#0b0906" stop-opacity="0.72"/><stop offset="1" stop-color="#0b0906" stop-opacity="0.94"/></linearGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="#14120E"/>` +
    `<image href="${src}" xlink:href="${src}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"/>` +
    `<rect x="0" y="${fadeTop}" width="${w}" height="${h - fadeTop}" fill="url(#fade)"/>` +
    `<rect x="${pad}" y="${pad}" width="150" height="52" rx="26" fill="#FFC928"/><text x="${pad + 75}" y="${pad + 36}" text-anchor="middle" ${font} font-size="30" font-weight="700" fill="#14120E">stubb</text>` +
    title.map((line, i) => `<text x="${pad}" y="${titleY(i).toFixed(1)}" ${font} font-size="${titleSize}" font-weight="700" fill="#FFFFFF">${xml(line)}</text>`).join("") +
    details.map((line, i) => `<text x="${pad}" y="${detailY(i)}" ${font} font-size="36" fill="#F3EEE4">${xml(line)}</text>`).join("") +
    (t.price ? `<text x="${pad}" y="${priceY}" ${font} font-size="48" font-weight="700" fill="#FFC928">${xml(fit(t.price, 24))}</text>` : "") +
    `<rect x="${w - pad - boxW}" y="${qrTop}" width="${boxW}" height="${boxH}" rx="18" fill="#FFFFFF"/>` +
    qrSquares(t.url, w - pad - boxW + 18, qrTop + 18, qr) +
    `<text x="${w - pad - boxW / 2}" y="${qrTop + qr + 60}" text-anchor="middle" ${font} font-size="26" font-weight="700" fill="#14120E">Scan for tickets</text>` +
    `</svg>`;
}

/** The finished poster as a PNG. */
export function renderPoster(image: DrawnImage, t: PosterText, size: PosterSize): Buffer {
  const svg = posterSvg(image, t, size);
  return new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: "Arial" }, fitTo: { mode: "width", value: SIZES[size].w } }).render().asPng();
}

/** The poster's fingerprint: the SHA-256 of its exact PNG bytes. The same file always gives the same one. */
export const fingerprint = (png: Buffer) => `0x${createHash("sha256").update(png).digest("hex")}`;
