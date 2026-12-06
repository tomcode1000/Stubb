/**
 * Live test of AI ticket art: sends real briefs to DeepSeek, checks each background, and draws the
 * ticket with our fixed layout on top. Saves the art, the tickets and a run record.
 * Needs DEEPSEEK_API_KEY in .env (gitignored). Measures: valid art, attempts, size, time.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { artPrompt, designArt, openAiChat } from "../src/studio/design.js";
import { SAMPLE_TEXT } from "../src/studio/samples.js";
import { THEMES, type EventKind } from "../src/studio/themes.js";
import { renderTicket } from "../src/studio/ticket.js";
import { saveRun, today } from "./proofs/lib.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const key = process.env.DEEPSEEK_API_KEY;
if (!key) throw new Error("Put DEEPSEEK_API_KEY=... in fairlock/.env (it is gitignored)");
const model = process.env.STUDIO_MODEL ?? "deepseek-chat";
const chat = openAiChat({ url: "https://api.deepseek.com/chat/completions", key, model });

const CASES: { kind: EventKind; brief: string }[] = [
  { kind: "party", brief: "Afrobeats beach party at night, palm silhouettes, warm gold glow" },
  { kind: "owambe", brief: "Owambe celebration, aso-ebi fabric folds, geometric adire pattern" },
  { kind: "rave", brief: "Underground techno rave, glitchy grid, sound waves" },
  { kind: "concert", brief: "Big arena concert, stage lights and smoke" },
  { kind: "jazz", brief: "Quiet jazz evening, art deco lines, a saxophone curve" },
  { kind: "conference", brief: "Developer conference, blockchain cells linked together, clean" },
];

const out = "docs/studio/ai";
mkdirSync(out, { recursive: true });
const results = [];
for (const [i, c] of CASES.entries()) {
  const started = Date.now();
  try {
    const r = await designArt(c.brief, THEMES[c.kind], chat);
    const ms = Date.now() - started;
    if (r.check.ok) {
      writeFileSync(`${out}/${c.kind}.art.svg`, `${r.art}\n`);
      const svg = renderTicket({ kind: c.kind, text: SAMPLE_TEXT[c.kind], ticketNo: i + 1, dropId: "a1b2c3d4e5f60718", art: r.art });
      writeFileSync(`${out}/${c.kind}.svg`, `${svg}\n`);
    }
    results.push({ kind: c.kind, brief: c.brief, ok: r.check.ok, attempts: r.attempts, bytes: r.check.bytes, ms, errors: r.check.errors });
    console.log(`${c.kind}: ${r.check.ok ? "valid" : "REJECTED"} after ${r.attempts} attempt(s), ${r.check.bytes} bytes, ${ms} ms`);
  } catch (e) {
    results.push({ kind: c.kind, brief: c.brief, ok: false, error: String(e) });
    console.log(`${c.kind}: error ${String(e).slice(0, 120)}`);
  }
}

const valid = results.filter((r) => r.ok);
const path = saveRun("studio-design", {
  proof: "studio",
  question: "Can a chat model paint ticket background art that passes our checks, and how small is it?",
  date: today(),
  network: { fiber: "n/a", topology: "n/a" },
  result: valid.length === results.length ? "pass" : "fail",
  how: "DeepSeek paints the main panel's background only; src/studio/svg.ts checks it; src/studio/ticket.ts draws the text, stub, barcode and stamp",
  model,
  prompt_example: artPrompt(THEMES.party),
  summary: {
    cases: results.length,
    valid: valid.length,
    first_try: valid.filter((r) => r.attempts === 1).length,
    max_bytes: Math.max(0, ...valid.map((r) => r.bytes ?? 0)),
  },
  results,
});
console.log(`saved ${path}`);
