/**
 * Link previews: when a drop's link is pasted into WhatsApp, X or Telegram, they show its ticket.
 * Those apps read Open Graph tags from the page and won't draw SVG, so the ticket is drawn as a
 * 1200x630 PNG card here, and the page shell gets the drop's own tags before it is sent.
 */
import { Resvg } from "@resvg/resvg-js";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

const cache = new Map<string, Buffer>();

/** The share card: the ticket, large, on Stubb's cream background, with the promise underneath. */
export function shareCard(ticketSvg: string): Buffer {
  const hit = cache.get(ticketSvg);
  if (hit) return hit;
  const ticket = ticketSvg.replace(/^<svg /, `<svg x="80" y="62" width="1040" height="416" `);
  const card = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">` +
    `<defs><filter id="sh" x="-10%" y="-10%" width="120%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#3a2a00" flood-opacity="0.22"/></filter></defs>` +
    `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#FAF7F1"/>` +
    `<circle cx="1130" cy="-40" r="300" fill="#FFC928" opacity="0.55"/>` +
    `<g filter="url(#sh)">${ticket}</g>` +
    `<text x="80" y="562" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="700" fill="#14120E">stubb</text>` +
    `<text x="1120" y="560" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="26" fill="#6B655A">Get a ticket or get your money back.</text>` +
    `</svg>`;
  const png = new Resvg(card, { font: { loadSystemFonts: true, defaultFontFamily: "Arial" }, fitTo: { mode: "width", value: CARD_WIDTH } }).render().asPng();
  if (cache.size > 200) cache.clear();
  cache.set(ticketSvg, png);
  return png;
}

export interface ShareInfo { title: string; description: string; image: string }

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The page shell with this page's title, description and preview image (absolute URLs, as the apps need). */
export function withShareTags(html: string, info: ShareInfo, origin: string, path: string): string {
  const image = new URL(info.image, origin).href, url = new URL(path, origin).href;
  const tags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="stubb">`,
    `<meta property="og:title" content="${attr(info.title)}">`,
    `<meta property="og:description" content="${attr(info.description)}">`,
    `<meta property="og:url" content="${attr(url)}">`,
    `<meta property="og:image" content="${attr(image)}">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:width" content="${CARD_WIDTH}">`,
    `<meta property="og:image:height" content="${CARD_HEIGHT}">`,
    `<meta property="og:image:alt" content="${attr(`Ticket for ${info.title}`)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:image" content="${attr(image)}">`,
  ].join("\n  ");
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${attr(info.title)} · stubb</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${attr(info.description)}">`)
    .replace("</head>", `  ${tags}\n</head>`);
}
