/**
 * Optional AI art: a chat model paints the background of the ticket's main panel from the
 * organizer's brief, in the theme's colours. It writes no text and never touches the layout or the
 * stub. The art is checked; on failure the errors go back to the model (up to 3 attempts). `chat` is
 * injected so tests run without a network.
 */
import { ART_VIEWBOX, checkArt, MAX_ART_BYTES, type CheckResult } from "./svg.js";
import type { Theme } from "./themes.js";

export function artPrompt(theme: Theme): string {
  return `You paint decorative background art for an event ticket, as SVG code.
Reply with one <svg> element and nothing else: no markdown, no comments, no XML declaration.
Rules (the SVG is rejected if any is broken):
- Root: <svg xmlns="http://www.w3.org/2000/svg" viewBox="${ART_VIEWBOX}">. Fill the whole panel.
- No text of any kind: no <text>, no letters, numbers or logos. We add the words ourselves.
- Use only shapes, paths, gradients, patterns, clip paths and simple filters.
  No <image>, <use>, <style>, <script>, <a>, <foreignObject>, no style or href attributes, no CSS.
- Attribute values in double quotes. url() only as url(#someId). Ids must not start with "st-". No & anywhere.
- Colours: background ${theme.bg}, accent ${theme.accent}, light ${theme.muted}. Stay close to these.
- The event's name and details sit on the left 60% of the panel: keep that area calm (large soft
  shapes, low contrast). Put the bold motifs in the right third.
- Keep it under ${MAX_ART_BYTES} bytes: few, simple shapes; whole-pixel numbers.`;
}

export type Chat = (messages: { role: "system" | "user" | "assistant"; content: string }[]) => Promise<string>;

/** Takes the <svg>…</svg> out of a reply, dropping code fences, comments and an XML declaration. */
export function extractSvg(reply: string): string {
  const start = reply.indexOf("<svg");
  const end = reply.lastIndexOf("</svg>");
  if (start === -1 || end === -1) return "";
  let svg = reply.slice(start, end + "</svg>".length);
  // Repeat until stable: one pass can leave a comment behind when comments are nested ("<!<!-- -->--").
  for (let prev = ""; prev !== svg; ) {
    prev = svg;
    svg = svg.replace(/<!--[\s\S]*?-->/g, "");
  }
  return svg.replace(/\n\s*\n/g, "\n").trim();
}

export interface ArtResult {
  art: string;
  check: CheckResult;
  attempts: number;
}

export async function designArt(brief: string, theme: Theme, chat: Chat, maxAttempts = 3): Promise<ArtResult> {
  const messages: Parameters<Chat>[0] = [
    { role: "system", content: artPrompt(theme) },
    { role: "user", content: `Event style: ${brief}` },
  ];
  let art = "";
  let check: CheckResult = { ok: false, errors: ["no attempt"], bytes: 0 };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const reply = await chat(messages);
    art = extractSvg(reply);
    check = art ? checkArt(art) : { ok: false, errors: ["reply had no <svg> element"], bytes: 0 };
    if (check.ok) return { art, check, attempts: attempt };
    messages.push({ role: "assistant", content: reply });
    messages.push({ role: "user", content: `Rejected. Fix these and reply with the whole SVG again:\n- ${check.errors.join("\n- ")}` });
  }
  return { art, check, attempts: maxAttempts };
}

/** A Chat for any OpenAI-compatible endpoint. */
export function openAiChat(opts: { url: string; key: string; model: string; fetch?: typeof fetch; temperature?: number; maxTokens?: number }): Chat {
  const doFetch = opts.fetch ?? fetch;
  return async (messages) => {
    const res = await doFetch(opts.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${opts.key}` },
      body: JSON.stringify({ model: opts.model, messages, temperature: opts.temperature ?? 0.9, max_tokens: opts.maxTokens ?? 4000 }),
    });
    if (!res.ok) throw new Error(`chat API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return body.choices?.[0]?.message?.content ?? "";
  };
}
