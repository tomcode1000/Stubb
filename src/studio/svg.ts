/**
 * Ticket art is SVG code written by an AI from the organizer's brief. Nothing it writes is trusted:
 * checkTemplate() accepts only an allow-listed subset of SVG (no scripts, links, images, CSS or
 * entities), and the event's details are never written by the AI. It leaves {{PLACEHOLDERS}} that
 * fillTicket() replaces with the organizer's exact, escaped text, so names and dates are always right.
 */

import { barcodePath, code128Widths } from "./barcode.js";

export const TICKET_VIEWBOX = "0 0 800 320";
export const MAX_TEMPLATE_BYTES = 8_000;

export const FIELDS = ["EVENT", "DATE", "VENUE", "PRICE"] as const;
export type Field = (typeof FIELDS)[number];
export type TicketText = Record<Field, string>;
export const MAX_FIELD_LENGTH: Record<Field, number> = { EVENT: 40, DATE: 32, VENUE: 40, PRICE: 16 };

const TAGS = new Set([
  "svg", "g", "defs", "title", "desc", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path",
  "text", "tspan", "linearGradient", "radialGradient", "stop", "clipPath", "pattern",
  "filter", "feGaussianBlur", "feOffset", "feMerge", "feMergeNode", "feDropShadow", "feTurbulence",
  "feColorMatrix", "feBlend",
]);
const TEXT_TAGS = new Set(["text", "tspan", "title", "desc"]);

const ATTRS = new Set([
  "xmlns", "viewBox", "width", "height", "id", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
  "fx", "fy", "d", "points", "transform", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width",
  "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity", "clip-path",
  "clip-rule", "filter", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform",
  "patternUnits", "patternTransform", "preserveAspectRatio", "font-family", "font-size", "font-weight",
  "font-style", "letter-spacing", "text-anchor", "dominant-baseline", "text-decoration", "dx", "dy",
  "stdDeviation", "in", "in2", "result", "mode", "type", "values", "flood-color", "flood-opacity",
  "baseFrequency", "numOctaves", "seed",
]);

const SVG_NS = "http://www.w3.org/2000/svg";
// The only url() allowed points inside this document, e.g. fill="url(#gold)".
const LOCAL_URL = /^url\(#[A-Za-z][\w-]*\)$/;
const PLACEHOLDER = /\{\{([A-Z]+)\}\}/g;

export interface CheckResult {
  ok: boolean;
  errors: string[];
  bytes: number;
}

function checkValue(tag: string, name: string, value: string, errors: string[]): void {
  if (name === "xmlns") {
    if (tag !== "svg" || value !== SVG_NS) errors.push(`<${tag} xmlns> is not the SVG namespace`);
    return;
  }
  if (/[<>&]/.test(value)) errors.push(`<${tag} ${name}> contains <, > or &`);
  if (/url\(/i.test(value) && !LOCAL_URL.test(value.trim())) errors.push(`<${tag} ${name}> uses a non-local url()`);
  if (/(javascript|data|https?):/i.test(value)) errors.push(`<${tag} ${name}> contains a link or script URL`);
}

/** Checks an AI-written template. Every rule failure is reported, not just the first. */
export function checkTemplate(svg: string): CheckResult {
  const errors: string[] = [];
  const bytes = Buffer.byteLength(svg, "utf8");
  if (bytes > MAX_TEMPLATE_BYTES) errors.push(`template is ${bytes} bytes; the limit is ${MAX_TEMPLATE_BYTES}`);

  const stack: string[] = [];
  const found = new Set<string>();
  let rootSeen = false;
  let pos = 0;
  const tagRe = /<(\/?)([A-Za-z][\w-]*)((?:\s+[A-Za-z][\w:-]*\s*=\s*"[^"]*")*)\s*(\/?)>/y;

  while (pos < svg.length) {
    const lt = svg.indexOf("<", pos);
    const text = svg.slice(pos, lt === -1 ? svg.length : lt);
    if (text.trim()) {
      const parent = stack[stack.length - 1];
      if (!parent || !TEXT_TAGS.has(parent)) errors.push(`text outside <text>: "${text.trim().slice(0, 30)}"`);
      if (/[&>]/.test(text)) errors.push("text contains & or >");
      for (const [, field] of text.matchAll(PLACEHOLDER)) {
        if ((FIELDS as readonly string[]).includes(field!)) found.add(field!);
        else errors.push(`unknown placeholder {{${field}}}`);
      }
    }
    if (lt === -1) break;
    tagRe.lastIndex = lt;
    const m = tagRe.exec(svg);
    if (!m) {
      errors.push(`unreadable markup at byte ${lt}: "${svg.slice(lt, lt + 30)}"`);
      break;
    }
    const [whole, closing, tag, attrText, selfClosing] = m as unknown as [string, string, string, string, string];
    pos = lt + whole.length;

    if (closing) {
      if (stack.pop() !== tag) errors.push(`</${tag}> does not close the open element`);
      continue;
    }
    if (!TAGS.has(tag)) errors.push(`<${tag}> is not allowed`);
    if (stack.length === 0) {
      if (rootSeen || tag !== "svg") errors.push("the document must be exactly one <svg> element");
      rootSeen = true;
    }
    const attrs = new Map<string, string>();
    for (const [, name, value] of attrText.matchAll(/([A-Za-z][\w:-]*)\s*=\s*"([^"]*)"/g)) {
      if (!ATTRS.has(name!)) errors.push(`<${tag} ${name}> is not an allowed attribute`);
      else checkValue(tag, name!, value!, errors);
      attrs.set(name!, value!);
    }
    if (tag === "svg" && stack.length === 0 && attrs.get("viewBox") !== TICKET_VIEWBOX) {
      errors.push(`svg viewBox must be "${TICKET_VIEWBOX}"`);
    }
    if (!selfClosing) stack.push(tag);
  }

  if (stack.length) errors.push(`unclosed elements: ${stack.join(", ")}`);
  if (!rootSeen) errors.push("no <svg> element");
  for (const field of FIELDS) if (!found.has(field)) errors.push(`missing placeholder {{${field}}}`);
  return { ok: errors.length === 0, errors, bytes };
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Puts the organizer's text into a checked template. Throws if the template or the text is invalid. */
export function fillTicket(template: string, text: TicketText): string {
  const check = checkTemplate(template);
  if (!check.ok) throw new Error(`template rejected: ${check.errors.join("; ")}`);
  for (const field of FIELDS) {
    const value = text[field].trim();
    if (!value) throw new Error(`${field} is empty`);
    if (value.length > MAX_FIELD_LENGTH[field]) throw new Error(`${field} is longer than ${MAX_FIELD_LENGTH[field]}`);
  }
  return template.replace(PLACEHOLDER, (_, field: Field) => escapeXml(text[field].trim()));
}

/**
 * The stub (x 620–800) is drawn by our code, never by the AI: a round stamp with the ticket number, and
 * a vertical Code 128 barcode of the ticket id. Same on every ticket; the prompt tells the AI to keep
 * the stub clear. Both are labels, not proof: a picture can be copied, so the gate checks on-chain
 * ownership with a fresh signed QR.
 */
export const STAMP = { cx: 690, cy: 160, r: 54 } as const;
export const BARCODE = { x: 790, y: 20, length: 280, height: 26 } as const;

export function ticketId(ticketNo: number, dropId: string): string {
  if (!Number.isInteger(ticketNo) || ticketNo < 1 || ticketNo > 99_999) throw new Error("ticket number must be 1–99999");
  const id = dropId.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{8,}$/.test(id)) throw new Error("drop id must be hex, at least 8 characters");
  return `FL-${id.slice(0, 8)}-${String(ticketNo).padStart(3, "0")}`;
}

export function stampSvg(ticketNo: number, dropId: string): string {
  const [, id, no] = ticketId(ticketNo, dropId).split("-") as [string, string, string];
  const { cx, cy, r } = STAMP;
  const ink = "#b3261e";
  const sans = "Helvetica, Arial, sans-serif";
  return [
    `<g transform="rotate(-12 ${cx} ${cy})">`,
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f4efe6"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${r - 4}" fill="none" stroke="${ink}" stroke-width="3"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${r - 10}" fill="none" stroke="${ink}" stroke-width="1" stroke-dasharray="3 3"/>`,
    `<text x="${cx}" y="${cy - 17}" text-anchor="middle" font-family="${sans}" font-size="8" font-weight="700" letter-spacing="2" fill="${ink}">FAIRLOCK</text>`,
    `<text x="${cx}" y="${cy + 7}" text-anchor="middle" font-family="Georgia, serif" font-size="17" font-weight="700" fill="${ink}">No. ${no}</text>`,
    `<text x="${cx}" y="${cy + 23}" text-anchor="middle" font-family="${sans}" font-size="8" letter-spacing="1" fill="${ink}">${id}</text>`,
    `</g>`,
  ].join("");
}

/** Vertical barcode along the stub's right edge, on a white quiet zone so it reads on any art. */
export function barcodeSvg(ticketNo: number, dropId: string): string {
  const text = ticketId(ticketNo, dropId);
  const modules = code128Widths(text).reduce((a, b) => a + b, 0);
  const module = +(BARCODE.length / modules).toFixed(3);
  const { d, width } = barcodePath(text, module, BARCODE.height);
  const offset = +((BARCODE.length - width) / 2).toFixed(2);
  return [
    `<g transform="translate(${BARCODE.x} ${BARCODE.y}) rotate(90)">`,
    `<rect x="-8" y="-4" width="${BARCODE.length + 16}" height="${BARCODE.height + 8}" rx="3" fill="#fff"/>`,
    `<path transform="translate(${offset} 0)" d="${d}" fill="#000"/>`,
    `</g>`,
  ].join("");
}

/** Adds the stamp and the barcode on top of a filled ticket. */
export function addStub(svg: string, ticketNo: number, dropId: string): string {
  const end = svg.lastIndexOf("</svg>");
  if (end === -1) throw new Error("not an SVG");
  return `${svg.slice(0, end)}${stampSvg(ticketNo, dropId)}${barcodeSvg(ticketNo, dropId)}\n${svg.slice(end)}`;
}
