/**
 * Renders one sample ticket per event kind with the static theme art (no AI) to docs/studio/static/,
 * and redraws the AI tickets in docs/studio/ai/ from their saved art (no new AI calls).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { SAMPLE_TEXT } from "../src/studio/samples.js";
import { EVENT_KINDS } from "../src/studio/themes.js";
import { renderTicket } from "../src/studio/ticket.js";

mkdirSync("docs/studio/static", { recursive: true });
EVENT_KINDS.forEach((kind, i) => {
  const svg = renderTicket({ kind, text: SAMPLE_TEXT[kind], ticketNo: i + 1, dropId: "a1b2c3d4e5f60718" });
  writeFileSync(`docs/studio/static/${kind}.svg`, `${svg}\n`);
  const artFile = `docs/studio/ai/${kind}.art.svg`;
  if (existsSync(artFile)) {
    const art = readFileSync(artFile, "utf8").trim();
    const ai = renderTicket({ kind, text: SAMPLE_TEXT[kind], ticketNo: i + 1, dropId: "a1b2c3d4e5f60718", art });
    writeFileSync(`docs/studio/ai/${kind}.svg`, `${ai}\n`);
  }
});
console.log(`rendered ${EVENT_KINDS.length} static tickets`);
