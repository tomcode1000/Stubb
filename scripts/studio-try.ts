/**
 * Live test of AI ticket design: sends real briefs to DeepSeek, checks each template, fills it with
 * event text, and saves the SVGs plus a run record. Needs DEEPSEEK_API_KEY in .env (gitignored).
 * It checks: does the model produce valid templates, in how many attempts, how big, how fast.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { designTicket, openAiChat, SYSTEM_PROMPT } from "../src/studio/design.js";
import { addStub, fillTicket, type TicketText } from "../src/studio/svg.js";
import { saveRun, today } from "./proofs/lib.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const key = process.env.DEEPSEEK_API_KEY;
if (!key) throw new Error("Put DEEPSEEK_API_KEY=... in fairlock/.env (it is gitignored)");
const model = process.env.STUDIO_MODEL ?? "deepseek-chat";
const chat = openAiChat({ url: "https://api.deepseek.com/chat/completions", key, model });

const CASES: { slug: string; brief: string; text: TicketText }[] = [
  { slug: "afrobeats", brief: "Afrobeats beach party at night, gold and deep black, palm silhouettes",
    text: { EVENT: "Detty Beach Night", DATE: "Sat 27 Dec 2026, 9pm", VENUE: "Landmark Beach, Lagos", PRICE: "$25" } },
  { slug: "owambe", brief: "Owambe celebration, aso-ebi colours: royal purple and gold, geometric adire pattern",
    text: { EVENT: "Owambe Royale", DATE: "Fri 19 Dec 2026, 4pm", VENUE: "Eko Hotel, Victoria Island", PRICE: "₦20,000" } },
  { slug: "rave", brief: "Underground techno rave, neon green on black, glitchy grid",
    text: { EVENT: "Low Frequency 004", DATE: "Sun 28 Dec 2026, 11pm", VENUE: "The Warehouse, Yaba", PRICE: "$15" } },
  { slug: "jazz", brief: "Quiet jazz evening, cream paper and navy, art deco lines",
    text: { EVENT: "Blue Notes on the Island", DATE: "Thu 18 Dec 2026, 7pm", VENUE: "Terra Kulture, Lagos", PRICE: "$30" } },
  { slug: "conference", brief: "Clean tech conference badge-style ticket, white and electric blue",
    text: { EVENT: "Build on CKB Lagos", DATE: "Sat 13 Dec 2026, 10am", VENUE: "Co-Creation Hub, Yaba", PRICE: "Free entry" } },
];

const out = "docs/studio/samples";
mkdirSync(out, { recursive: true });
const results = [];
for (const c of CASES) {
  const started = Date.now();
  try {
    const r = await designTicket(c.brief, chat);
    const ms = Date.now() - started;
    if (r.check.ok) {
      writeFileSync(`${out}/${c.slug}.template.svg`, r.template + "\n");
      writeFileSync(`${out}/${c.slug}.svg`, addStub(fillTicket(r.template, c.text), CASES.indexOf(c) + 1, "a1b2c3d4e5f60718") + "\n");
    }
    results.push({ slug: c.slug, brief: c.brief, ok: r.check.ok, attempts: r.attempts, bytes: r.check.bytes, ms, errors: r.check.errors });
    console.log(`${c.slug}: ${r.check.ok ? "valid" : "REJECTED"} after ${r.attempts} attempt(s), ${r.check.bytes} bytes, ${ms} ms`);
  } catch (e) {
    results.push({ slug: c.slug, brief: c.brief, ok: false, error: String(e) });
    console.log(`${c.slug}: error ${String(e).slice(0, 120)}`);
  }
}

const valid = results.filter((r) => r.ok);
const path = saveRun("studio-design", {
  proof: "studio",
  question: "Can a chat model write ticket SVG that passes our checks, and how small is it?",
  date: today(),
  network: { fiber: "n/a", topology: "n/a" },
  result: valid.length === results.length ? "pass" : "fail",
  how: "DeepSeek writes an SVG template; src/studio/svg.ts checks it; code fills in the event text",
  model,
  system_prompt: SYSTEM_PROMPT,
  summary: {
    cases: results.length,
    valid: valid.length,
    first_try: valid.filter((r) => r.attempts === 1).length,
    max_bytes: Math.max(0, ...valid.map((r) => r.bytes ?? 0)),
  },
  results,
});
console.log(`saved ${path}`);
