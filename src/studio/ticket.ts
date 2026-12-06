/**
 * Draws a ticket (800 × 320): the main panel (theme art or checked AI art, then the event's text) and
 * the stub on the right (a long vertical Code 128 barcode in a white slot, the ticket number under it).
 * A stamp sits across the main panel's bottom-right corner. Every position here is fixed by us; the AI
 * can only change the background art, and long names shrink to fit.
 */
import { barcodePath, code128Widths } from "./barcode.js";
import { ART_HEIGHT, ART_VIEWBOX, ART_WIDTH, checkArt, escapeXml } from "./svg.js";
import { THEMES, type EventKind } from "./themes.js";

export const TICKET_WIDTH = 800;
export const TICKET_HEIGHT = 320;
export const STUB_X = ART_WIDTH; // the stub is x 650–800

export const FIELDS = ["EVENT", "DATE", "VENUE", "PRICE"] as const;
export type Field = (typeof FIELDS)[number];
export type TicketText = Record<Field, string>;
export const MAX_FIELD_LENGTH: Record<Field, number> = { EVENT: 40, DATE: 32, VENUE: 40, PRICE: 16 };

export const BARCODE_SLOT = { x: 691, y: 22, width: 68, height: 214 } as const;
export const STAMP = { cx: 590, cy: 246, r: 42 } as const;
const SANS = "Helvetica, Arial, sans-serif";

export interface TicketInput {
  kind: EventKind;
  text: TicketText;
  ticketNo: number;
  dropId: string;
  /** AI background art for the main panel; checked again here. Omit for the theme's own art. */
  art?: string;
}

export function ticketId(ticketNo: number, dropId: string): string {
  if (!Number.isInteger(ticketNo) || ticketNo < 1 || ticketNo > 99_999) throw new Error("ticket number must be 1–99999");
  const id = dropId.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{8,}$/.test(id)) throw new Error("drop id must be hex, at least 8 characters");
  return `FL-${id.slice(0, 8)}-${String(ticketNo).padStart(3, "0")}`;
}

/** Largest font size (max → min) at which `text` fits `width`, estimating glyphs at `em` of the size. */
export function fitFontSize(text: string, max: number, min: number, width: number, em = 0.56): number {
  return Math.max(min, Math.min(max, Math.floor(width / (text.length * em))));
}

function checkText(text: TicketText): TicketText {
  const out = {} as TicketText;
  for (const field of FIELDS) {
    const value = text[field].trim();
    if (!value) throw new Error(`${field} is empty`);
    if (value.length > MAX_FIELD_LENGTH[field]) throw new Error(`${field} is longer than ${MAX_FIELD_LENGTH[field]}`);
    out[field] = value;
  }
  return out;
}

/** Puts checked AI art in the main panel as a nested <svg>, which clips it to 650 × 320. */
function embedArt(art: string): string {
  const check = checkArt(art);
  if (!check.ok) throw new Error(`art rejected: ${check.errors.join("; ")}`);
  const inner = art.slice(art.indexOf(">") + 1, art.lastIndexOf("</svg>"));
  return `<svg x="0" y="0" width="${ART_WIDTH}" height="${ART_HEIGHT}" viewBox="${ART_VIEWBOX}" preserveAspectRatio="xMidYMid slice">${inner}</svg>`;
}

function barcode(id: string): string {
  const s = BARCODE_SLOT;
  const length = s.height - 20;
  const height = s.width - 20;
  const modules = code128Widths(id).reduce((a, b) => a + b, 0);
  const { d, width } = barcodePath(id, +(length / modules).toFixed(3), height);
  const offset = +((length - width) / 2).toFixed(2);
  // Rotated 90°: the bars' length runs down the slot.
  return `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" rx="4" fill="#fff"/>` +
    `<g transform="translate(${s.x + s.width - 10} ${s.y + 10}) rotate(90)"><path transform="translate(${offset} 0)" d="${d}" fill="#000"/></g>`;
}

function stamp(): string {
  const { cx, cy, r } = STAMP;
  const ink = "#c0392b";
  return `<g transform="rotate(-14 ${cx} ${cy})" opacity="0.95">` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f4efe6"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r - 4}" fill="none" stroke="${ink}" stroke-width="2.5"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r - 9}" fill="none" stroke="${ink}" stroke-dasharray="2 3"/>` +
    `<text x="${cx}" y="${cy - 12}" text-anchor="middle" font-family="${SANS}" font-size="7" font-weight="700" letter-spacing="2" fill="${ink}">FAIRLOCK</text>` +
    `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-family="Georgia, serif" font-size="9" font-weight="700" fill="${ink}">FAIR DROP</text>` +
    `<text x="${cx}" y="${cy + 18}" text-anchor="middle" font-family="${SANS}" font-size="7" letter-spacing="2" fill="${ink}">ON CKB</text></g>`;
}

export function renderTicket(input: TicketInput): string {
  const t = THEMES[input.kind];
  if (!t) throw new Error(`unknown event kind: ${input.kind}`);
  const text = checkText(input.text);
  const id = ticketId(input.ticketNo, input.dropId);
  const e = Object.fromEntries(FIELDS.map((f) => [f, escapeXml(text[f])])) as TicketText;

  const art = input.art
    ? embedArt(input.art) + `<rect width="${ART_WIDTH}" height="${ART_HEIGHT}" fill="url(#fl-scrim)"/>`
    : `<svg x="0" y="0" width="${ART_WIDTH}" height="${ART_HEIGHT}" viewBox="${ART_VIEWBOX}">${t.art}</svg>`;
  const pillWidth = Math.round(t.label.length * 8.6 + 28);
  const titleSize = fitFontSize(text.EVENT, 46, 20, 560);
  const venueSize = fitFontSize(text.VENUE, 18, 13, 480, 0.52);
  const priceWidth = Math.max(80, Math.round(text.PRICE.length * 12.5 + 32));
  const [, shortId, no] = id.split("-") as [string, string, string];

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TICKET_WIDTH} ${TICKET_HEIGHT}">`,
    `<defs><clipPath id="fl-card"><rect width="${TICKET_WIDTH}" height="${TICKET_HEIGHT}" rx="18"/></clipPath>`,
    `<linearGradient id="fl-scrim" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.bg}" stop-opacity="0.9"/>`,
    `<stop offset="0.7" stop-color="${t.bg}" stop-opacity="0.55"/><stop offset="1" stop-color="${t.bg}" stop-opacity="0"/></linearGradient></defs>`,
    `<g clip-path="url(#fl-card)">`,
    `<rect width="${TICKET_WIDTH}" height="${TICKET_HEIGHT}" fill="${t.bg}"/>`,
    art,
    `<rect x="40" y="34" width="${pillWidth}" height="26" rx="13" fill="${t.accent}"/>`,
    `<text x="${40 + pillWidth / 2}" y="51.5" text-anchor="middle" font-family="${SANS}" font-size="11" font-weight="700" letter-spacing="2" fill="${t.pillText}">${t.label}</text>`,
    `<text x="40" y="126" font-family="${t.titleFont}" font-size="${titleSize}" font-weight="700" fill="${t.ink}">${e.EVENT}</text>`,
    `<text x="40" y="176" font-family="${SANS}" font-size="18" fill="${t.muted}">${e.DATE}</text>`,
    `<text x="40" y="204" font-family="${SANS}" font-size="${venueSize}" fill="${t.muted}">${e.VENUE}</text>`,
    `<rect x="40" y="228" width="${priceWidth}" height="40" rx="8" fill="none" stroke="${t.accent}" stroke-width="1.5"/>`,
    `<text x="56" y="254.5" font-family="${SANS}" font-size="20" font-weight="700" fill="${t.accent}">${e.PRICE}</text>`,
    `<rect x="${STUB_X}" width="${TICKET_WIDTH - STUB_X}" height="${TICKET_HEIGHT}" fill="${t.stub}"/>`,
    `<line x1="${STUB_X}" y1="0" x2="${STUB_X}" y2="${TICKET_HEIGHT}" stroke="${t.accent}" stroke-width="2" stroke-dasharray="7 6"/>`,
    barcode(id),
    `<text x="725" y="268" text-anchor="middle" font-family="Georgia, serif" font-size="20" font-weight="700" fill="${t.stubInk}">No. ${no}</text>`,
    `<text x="725" y="289" text-anchor="middle" font-family="${SANS}" font-size="10" letter-spacing="1.5" fill="${t.stubInk}" opacity="0.75">${shortId}</text>`,
    stamp(),
    `</g></svg>`,
  ].join("\n");
}
