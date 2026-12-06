/**
 * The AI only paints background art for the ticket's main panel. Nothing it writes is trusted:
 * checkArt() accepts only an allow-listed subset of SVG: shapes, gradients, patterns and simple
 * filters. No text at all, no scripts, links, images, CSS or entities. The layout, the event's
 * text, the stub, the barcode and the stamp are all ours (ticket.ts).
 */

export const ART_WIDTH = 650;
export const ART_HEIGHT = 320;
export const ART_VIEWBOX = `0 0 ${ART_WIDTH} ${ART_HEIGHT}`;
export const MAX_ART_BYTES = 6_000;

const TAGS = new Set([
  "svg", "g", "defs", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path",
  "linearGradient", "radialGradient", "stop", "clipPath", "pattern",
  "filter", "feGaussianBlur", "feOffset", "feMerge", "feMergeNode", "feDropShadow", "feTurbulence",
  "feColorMatrix", "feBlend",
]);

const ATTRS = new Set([
  "xmlns", "viewBox", "width", "height", "id", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
  "fx", "fy", "d", "points", "transform", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width",
  "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity", "clip-path",
  "clip-rule", "filter", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform",
  "patternUnits", "patternTransform", "preserveAspectRatio", "dx", "dy", "stdDeviation", "in", "in2",
  "result", "mode", "type", "values", "flood-color", "flood-opacity", "baseFrequency", "numOctaves", "seed",
]);

const SVG_NS = "http://www.w3.org/2000/svg";
// The only url() allowed points inside this document, e.g. fill="url(#gold)".
const LOCAL_URL = /^url\(#[A-Za-z][\w-]*\)$/;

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
  // Our own ids start with "fl-"; the art may not shadow them.
  if (name === "id" && /^fl-/i.test(value)) errors.push(`id "${value}" is reserved`);
}

/** Checks AI-written background art. Every rule failure is reported, not just the first. */
export function checkArt(svg: string): CheckResult {
  const errors: string[] = [];
  const bytes = Buffer.byteLength(svg, "utf8");
  if (bytes > MAX_ART_BYTES) errors.push(`art is ${bytes} bytes; the limit is ${MAX_ART_BYTES}`);

  const stack: string[] = [];
  let rootSeen = false;
  let pos = 0;
  const tagRe = /<(\/?)([A-Za-z][\w-]*)((?:\s+[A-Za-z][\w:-]*\s*=\s*"[^"]*")*)\s*(\/?)>/y;

  while (pos < svg.length) {
    const lt = svg.indexOf("<", pos);
    const text = svg.slice(pos, lt === -1 ? svg.length : lt);
    if (text.trim()) errors.push(`the art contains text: "${text.trim().slice(0, 30)}"`);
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
    if (tag === "svg" && stack.length === 0 && attrs.get("viewBox") !== ART_VIEWBOX) {
      errors.push(`svg viewBox must be "${ART_VIEWBOX}"`);
    }
    if (!selfClosing) stack.push(tag);
  }

  if (stack.length) errors.push(`unclosed elements: ${stack.join(", ")}`);
  if (!rootSeen) errors.push("no <svg> element");
  return { ok: errors.length === 0, errors, bytes };
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
