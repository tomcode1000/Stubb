/**
 * Asks a chat model for a ticket template, checks it, and asks again with the errors if it fails.
 * The model is any OpenAI-compatible chat API (DeepSeek by default); `chat` is injected so tests
 * run without a network.
 */
import { checkTemplate, FIELDS, MAX_TEMPLATE_BYTES, TICKET_VIEWBOX, type CheckResult } from "./svg.js";

export const SYSTEM_PROMPT = `You design event tickets as SVG code.
Reply with one <svg> element and nothing else: no markdown, no comments, no XML declaration.
Rules (the SVG is rejected if any is broken):
- Root: <svg xmlns="http://www.w3.org/2000/svg" viewBox="${TICKET_VIEWBOX}">.
- Use only shapes, paths, gradients, patterns, clip paths, simple filters, <text> and <tspan>.
  No <image>, <use>, <style>, <script>, <a>, <foreignObject>, no style or href attributes, no CSS.
- Attribute values in double quotes. url() only as url(#someId). No & anywhere.
- Never write the event's details. Write these placeholders as the text of <text> or <tspan>
  elements, each exactly once: ${FIELDS.map((f) => `{{${f}}}`).join(", ")}.
  Leave room: {{EVENT}} and {{VENUE}} can be 40 characters, {{DATE}} 32, {{PRICE}} 16.
- Text must stay readable: strong contrast, {{EVENT}} at least 36px, others at least 16px.
- Fonts: font-family="Georgia, serif" or "Helvetica, Arial, sans-serif" only.
- Keep it under ${MAX_TEMPLATE_BYTES} bytes: few, simple shapes; round numbers to whole pixels.
- Leave the right 180px (x 620 to 800) as a tear-off stub separated by a dashed line at x = 620.
  We draw a stamp and a barcode on the stub, so keep it empty: background colour or texture only,
  no text or shapes. Put every placeholder, including {{PRICE}}, left of x = 600.`;

export type Chat = (messages: { role: "system" | "user" | "assistant"; content: string }[]) => Promise<string>;

/** Takes the <svg>…</svg> out of a reply, dropping code fences, comments and an XML declaration. */
export function extractSvg(reply: string): string {
  const start = reply.indexOf("<svg");
  const end = reply.lastIndexOf("</svg>");
  if (start === -1 || end === -1) return "";
  return reply
    .slice(start, end + "</svg>".length)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\n\s*\n/g, "\n")
    .trim();
}

export interface DesignResult {
  template: string;
  check: CheckResult;
  attempts: number;
}

export async function designTicket(brief: string, chat: Chat, maxAttempts = 3): Promise<DesignResult> {
  const messages: Parameters<Chat>[0] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `Ticket style: ${brief}` },
  ];
  let template = "";
  let check: CheckResult = { ok: false, errors: ["no attempt"], bytes: 0 };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const reply = await chat(messages);
    template = extractSvg(reply);
    check = template ? checkTemplate(template) : { ok: false, errors: ["reply had no <svg> element"], bytes: 0 };
    if (check.ok) return { template, check, attempts: attempt };
    messages.push({ role: "assistant", content: reply });
    messages.push({ role: "user", content: `Rejected. Fix these and reply with the whole SVG again:\n- ${check.errors.join("\n- ")}` });
  }
  return { template, check, attempts: maxAttempts };
}

/** A Chat for any OpenAI-compatible endpoint. */
export function openAiChat(opts: { url: string; key: string; model: string; fetch?: typeof fetch }): Chat {
  const doFetch = opts.fetch ?? fetch;
  return async (messages) => {
    const res = await doFetch(opts.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${opts.key}` },
      body: JSON.stringify({ model: opts.model, messages, temperature: 0.9, max_tokens: 4000 }),
    });
    if (!res.ok) throw new Error(`chat API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return body.choices?.[0]?.message?.content ?? "";
  };
}
