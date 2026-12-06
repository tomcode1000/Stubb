/** Renders one sample ticket per event kind with the static theme art (no AI) to docs/studio/static/. */
import { mkdirSync, writeFileSync } from "node:fs";
import { SAMPLE_TEXT } from "../src/studio/samples.js";
import { EVENT_KINDS } from "../src/studio/themes.js";
import { renderTicket } from "../src/studio/ticket.js";

mkdirSync("docs/studio/static", { recursive: true });
EVENT_KINDS.forEach((kind, i) => {
  const svg = renderTicket({ kind, text: SAMPLE_TEXT[kind], ticketNo: i + 1, dropId: "a1b2c3d4e5f60718" });
  writeFileSync(`docs/studio/static/${kind}.svg`, `${svg}\n`);
});
console.log(`rendered ${EVENT_KINDS.length} static tickets`);
