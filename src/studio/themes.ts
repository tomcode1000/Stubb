/**
 * One hand-made design per kind of event. A theme fixes the colours, fonts and the background art of
 * the main panel (650 × 320). The layout on top of it is the same for every theme (ticket.ts), so
 * text, stub, barcode and stamp never move. An organizer can swap the art for AI art; colours stay.
 */

export const EVENT_KINDS = ["party", "owambe", "rave", "concert", "jazz", "conference"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface Theme {
  label: string; // shown in the pill, top left
  bg: string; // main panel
  stub: string; // right panel
  ink: string; // event name
  muted: string; // date and venue
  accent: string; // pill, price, dashed line
  pillText: string;
  stubInk: string; // ticket number on the stub
  titleFont: string;
  art: string; // SVG content for the main panel; our ids start with "fl-"
}

const SERIF = "Georgia, serif";
const SANS = "Helvetica, Arial, sans-serif";

/** A row of heads and shoulders along the bottom edge, for the concert theme. */
function crowd(): string {
  let d = "M0 320V298";
  for (let x = 0; x < 650; x += 22) {
    const h = 14 + ((x * 7) % 11);
    d += `q11 -${h} 22 0`;
  }
  return `<path d="${d}V320Z" fill="#000" opacity="0.85"/>`;
}

export const THEMES: Record<EventKind, Theme> = {
  party: {
    label: "PARTY", bg: "#0d0b08", stub: "#17120a", ink: "#f6d27a", muted: "#e9dfc8", accent: "#e8b84a",
    pillText: "#0d0b08", stubInk: "#f6d27a", titleFont: SERIF,
    art: `<defs><radialGradient id="fl-glow"><stop offset="0" stop-color="#f6c453" stop-opacity="0.35"/><stop offset="1" stop-color="#f6c453" stop-opacity="0"/></radialGradient></defs>
<circle cx="560" cy="80" r="120" fill="url(#fl-glow)"/><path d="M560 40A40 40 0 1 0 560 120A46 46 0 0 1 560 40Z" fill="#f2c14e"/>
<path d="M0 262Q160 240 325 262T650 258V320H0Z" fill="#1a140a"/><path d="M0 288Q170 270 330 288T650 284V320H0Z" fill="#241a0c"/>
<g fill="#000"><path d="M528 300C530 250 538 212 556 178L562 180C546 214 540 252 540 300Z"/>
<path d="M558 178C528 162 502 168 484 184C508 174 532 174 558 182Z"/><path d="M558 178C568 150 594 138 620 142C598 150 578 162 560 182Z"/>
<path d="M558 178C594 170 624 184 638 206C614 190 588 184 560 182Z"/><path d="M558 178C538 152 512 142 488 148C512 152 534 164 556 182Z"/>
<path d="M606 300C607 270 612 248 622 230L626 231C617 250 613 272 613 300Z"/><path d="M624 230C608 220 594 224 584 232C598 227 610 227 624 233Z"/>
<path d="M624 230C630 214 644 208 650 210V216C640 216 632 222 626 233Z"/></g>`,
  },
  owambe: {
    label: "OWAMBE", bg: "#3a1166", stub: "#2a0b4c", ink: "#f8d77a", muted: "#efe4ff", accent: "#f2c14e",
    pillText: "#3a1166", stubInk: "#f8d77a", titleFont: SERIF,
    art: `<defs><pattern id="fl-adire" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<rect x="9" y="9" width="10" height="10" fill="none" stroke="#f2c14e" stroke-opacity="0.25"/><circle cx="0" cy="0" r="2" fill="#f2c14e" fill-opacity="0.3"/></pattern>
<linearGradient id="fl-fade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a1166" stop-opacity="0.95"/><stop offset="0.55" stop-color="#3a1166" stop-opacity="0.6"/><stop offset="1" stop-color="#3a1166" stop-opacity="0"/></linearGradient></defs>
<rect width="650" height="320" fill="url(#fl-adire)"/><rect width="650" height="320" fill="url(#fl-fade)"/>
<g fill="none" stroke="#f2c14e" stroke-width="2"><path d="M560 320A90 90 0 0 1 650 230" opacity="0.9"/><path d="M530 320A120 120 0 0 1 650 200" opacity="0.7"/>
<path d="M500 320A150 150 0 0 1 650 170" opacity="0.5"/><path d="M470 320A180 180 0 0 1 650 140" opacity="0.3"/></g>
<g fill="none" stroke="#f2c14e" stroke-width="3"><path d="M600 24H626V50"/><path d="M24 296V270"/></g>`,
  },
  rave: {
    label: "RAVE", bg: "#050805", stub: "#0b120b", ink: "#b6ffc8", muted: "#cfe9d4", accent: "#39ff6a",
    pillText: "#050805", stubInk: "#39ff6a", titleFont: SANS,
    art: `<defs><pattern id="fl-grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#39ff6a" stroke-opacity="0.12"/></pattern></defs>
<rect width="650" height="320" fill="url(#fl-grid)"/>
<g fill="#39ff6a"><rect x="470" y="34" width="150" height="6"/><rect x="510" y="48" width="110" height="3" opacity="0.6"/><rect x="430" y="286" width="190" height="2" opacity="0.5"/>
<rect x="452" y="280" width="40" height="2" opacity="0.8"/></g>
<polyline points="430,170 445,140 458,196 472,112 486,226 500,150 514,186 528,96 542,240 556,136 570,196 584,120 598,176 612,156 626,166" fill="none" stroke="#39ff6a" stroke-width="2" opacity="0.4"/>`,
  },
  concert: {
    label: "CONCERT", bg: "#14061f", stub: "#1d0a2c", ink: "#ffffff", muted: "#e6d6f2", accent: "#ff4d8d",
    pillText: "#14061f", stubInk: "#ff8db5", titleFont: SANS,
    art: `<defs><linearGradient id="fl-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4d8d" stop-opacity="0.5"/><stop offset="1" stop-color="#ff4d8d" stop-opacity="0"/></linearGradient>
<linearGradient id="fl-beam2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7b5cff" stop-opacity="0.5"/><stop offset="1" stop-color="#7b5cff" stop-opacity="0"/></linearGradient></defs>
<polygon points="480,0 506,0 640,320 530,320" fill="url(#fl-beam)"/><polygon points="566,0 590,0 470,320 380,320" fill="url(#fl-beam2)"/>
<polygon points="624,0 644,0 650,120 650,320 600,320" fill="url(#fl-beam)" opacity="0.6"/>
<g fill="#fff"><circle cx="493" cy="6" r="5"/><circle cx="578" cy="6" r="5"/><circle cx="634" cy="6" r="5"/></g>${crowd()}`,
  },
  jazz: {
    label: "JAZZ", bg: "#f3ead8", stub: "#14213d", ink: "#14213d", muted: "#3d4a66", accent: "#b08d3c",
    pillText: "#f3ead8", stubInk: "#f3ead8", titleFont: SERIF,
    art: `<rect x="12" y="12" width="626" height="296" fill="none" stroke="#14213d" stroke-width="1.5"/><rect x="18" y="18" width="614" height="284" fill="none" stroke="#b08d3c"/>
<g fill="none" stroke="#b08d3c"><path d="M500 18A80 80 0 0 0 640 18"/><path d="M520 18A60 60 0 0 0 620 18"/><path d="M540 18A40 40 0 0 0 600 18"/>
<path d="M570 18L520 88M570 18L548 96M570 18V100M570 18L592 96M570 18L620 88"/></g>
<g fill="none" stroke="#14213d" stroke-opacity="0.35"><path d="M470 300C500 270 540 290 570 260S620 250 638 236"/><path d="M470 290C500 260 540 280 570 250S620 240 638 226"/></g>`,
  },
  conference: {
    label: "CONFERENCE", bg: "#f6f8fc", stub: "#0b1b3f", ink: "#0b1b3f", muted: "#4a5878", accent: "#1f5cff",
    pillText: "#ffffff", stubInk: "#ffffff", titleFont: SANS,
    art: `<defs><pattern id="fl-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="#1f5cff" fill-opacity="0.2"/></pattern></defs>
<rect x="400" width="250" height="320" fill="url(#fl-dots)"/><rect width="8" height="320" fill="#1f5cff"/>
<path d="M480 64L540 40L604 92L560 146ZM540 40L560 146" fill="none" stroke="#1f5cff" stroke-opacity="0.5"/>
<g fill="#1f5cff"><circle cx="480" cy="64" r="5"/><circle cx="540" cy="40" r="4"/><circle cx="604" cy="92" r="6"/><circle cx="560" cy="146" r="4"/></g>`,
  },
};
