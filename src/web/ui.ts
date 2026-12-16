/** Shared pieces: the logo, icons, the public header and footer, the organizer sidebar, chips and system states. */
import { CURRENCIES, currency, esc, knownMe, organizerKeys, when, type PublicDrop } from "./lib.js";

// ---------- brand ----------

/** The mark: a tilted yellow ticket with a four-point star. */
export const mark = (size = 34) => `<svg class="mark" width="${size}" height="${Math.round(size * 0.78)}" viewBox="0 0 64 50" aria-hidden="true">
  <g transform="rotate(-16 32 25)"><path d="M11 11h42a5 5 0 0 1 5 5v5a4 4 0 0 0 0 8v5a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5v-5a4 4 0 0 0 0-8v-5a5 5 0 0 1 5-5z" fill="var(--yellow)"/>
  <path d="M32 15.5c.9 5.6 3 7.7 8.6 8.6-5.6.9-7.7 3-8.6 8.6-.9-5.6-3-7.7-8.6-8.6 5.6-.9 7.7-3 8.6-8.6z" fill="var(--ink)"/></g></svg>`;
export const logo = (href = "/") => `<a class="logo" href="${href}" aria-label="stubb home">${mark()}<span>stubb</span></a>`;
const star = (cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1c1.2 7.4 3.6 9.8 11 11-7.4 1.2-9.8 3.6-11 11-1.2-7.4-3.6-9.8-11-11 7.4-1.2 9.8-3.6 11-11z" fill="currentColor"/></svg>`;
export { star };

/** The mascot, full body: the same ticket stub in a pose. Original art, drawn in code. */
export type Pose = "wave" | "shield" | "megaphone" | "coin" | "think" | "sleep";
export function mascot(pose: Pose, size = 140, cls = ""): string {
  const ink = "#141414", sw = 3.2;
  const eyes = pose === "sleep"
    ? `<path d="M41 58q5 4 10 0M63 58q5 4 10 0" fill="none" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>`
    : `<g class="m-eyes"><ellipse cx="46" cy="56" rx="4.2" ry="5" fill="${ink}"/><ellipse cx="68" cy="56" rx="4.2" ry="5" fill="${ink}"/><circle cx="47.5" cy="54" r="1.5" fill="#fff"/><circle cx="69.5" cy="54" r="1.5" fill="#fff"/></g>`;
  const mouth = pose === "sleep" ? `<ellipse cx="57" cy="70" rx="3" ry="2.4" fill="${ink}"/>`
    : pose === "think" ? `<path d="M51 70q6-3 12 0" fill="none" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>`
    : `<path d="M48 66c4.5 6 13.5 6 18 0" fill="#FF6B5E" stroke="${ink}" stroke-width="2.8" stroke-linejoin="round"/>`;
  const arm = (d: string, cls2 = "") => `<path class="${cls2}" d="${d}" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>`;
  const hand = (x: number, y: number, cls2 = "") => `<circle class="${cls2}" cx="${x}" cy="${y}" r="5" fill="#FFC21A" stroke="${ink}" stroke-width="2.6"/>`;
  const props: Record<Pose, string> = {
    wave: `${arm("M24 72q-10 6-12 16")}${hand(12, 89)}<g class="m-wave">${arm("M92 62q12-6 14-20")}${hand(106, 40)}</g>`,
    shield: `${arm("M24 72q-10 6-12 16")}${hand(12, 89)}${arm("M92 70q8 4 10 10")}<g transform="translate(92 66)"><path d="M14 0l14 5v11c0 10-7 16-14 19C7 32 0 26 0 16V5z" fill="#22A45D" stroke="${ink}" stroke-width="2.6" stroke-linejoin="round"/><path d="M7 16l5 5 9-10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>`,
    megaphone: `${arm("M24 72q-10 6-12 16")}${hand(12, 89)}${arm("M92 70q6 0 10-4")}<g transform="translate(98 48) rotate(-14)"><path d="M0 10l22-10v30L0 20z" fill="#fff" stroke="${ink}" stroke-width="2.6" stroke-linejoin="round"/><rect x="-6" y="9" width="7" height="12" rx="2" fill="#FFC21A" stroke="${ink}" stroke-width="2.6"/><g class="m-sound" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"><path d="M28 6l6-4M30 15h8M28 24l6 4"/></g></g>`,
    coin: `${arm("M24 72q-10 6-12 16")}${hand(12, 89)}${arm("M92 70q8 0 12-8")}<g class="m-coin" transform="translate(104 50)"><circle r="12" fill="#F7B30C" stroke="${ink}" stroke-width="2.6"/><circle r="7.5" fill="none" stroke="${ink}" stroke-width="1.6" opacity=".6"/><path d="M-2.5-4h4a3 3 0 0 1 0 6h-4m0-6v10" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/></g>`,
    think: `${arm("M24 72q-10 6-12 16")}${hand(12, 89)}${arm("M92 74q-6 4-26 2")}${hand(66, 76)}<g class="m-q"><circle cx="104" cy="22" r="13" fill="#fff" stroke="${ink}" stroke-width="2.4"/><path d="M100 18a4 4 0 1 1 5 4v3" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/><circle cx="105" cy="30" r="1.6" fill="${ink}"/><circle cx="92" cy="38" r="3" fill="#fff" stroke="${ink}" stroke-width="2"/></g>`,
    sleep: `${arm("M24 72q-10 6-12 16")}${hand(12, 89)}${arm("M92 72q10 6 12 16")}${hand(104, 89)}<g class="m-z" fill="${ink}" font-family="inherit" font-weight="800"><text x="96" y="30" font-size="14">z</text><text x="106" y="18" font-size="10">z</text></g>`,
  };
  return `<svg class="mascot m-${pose} ${cls}" width="${size}" height="${Math.round(size * 1.12)}" viewBox="0 0 125 140" role="img" aria-label="Stubb's mascot">
  <ellipse cx="58" cy="133" rx="30" ry="5" fill="#141414" opacity=".12"/>
  <g class="m-body">
    <path d="M57 26v-10" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>
    <path class="m-spark" d="M57 1c.9 5.2 2.6 6.9 7.7 7.7-5.1.9-6.8 2.6-7.7 7.7-.9-5.1-2.6-6.8-7.7-7.7 5.1-.8 6.8-2.5 7.7-7.7z" fill="#F7B30C" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M44 106v16M70 106v16" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
    <path d="M36 125h12a3 3 0 0 0 0-6h-9a4 4 0 0 0-3 6zM66 119h9a4 4 0 0 1 3 6H66a3 3 0 0 1 0-6z" fill="${ink}"/>
    ${props[pose]}
    <path d="M30 26h54a6 6 0 0 1 6 6v14a9 9 0 0 0 0 18v14a6 6 0 0 1-6 6H30a6 6 0 0 1-6-6V64a9 9 0 0 0 0-18V32a6 6 0 0 1 6-6z" fill="#FFC21A" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round" transform="translate(0 12)"/>
    <path d="M80 41v44" stroke="${ink}" stroke-width="2" stroke-dasharray="3 4" opacity=".5"/>
    ${eyes}
    <circle cx="38" cy="66" r="4" fill="#FF8A80" opacity=".7"/><circle cx="76" cy="66" r="4" fill="#FF8A80" opacity=".7"/>
    ${mouth}
  </g>
</svg>`;
}

/** Stubb's agent: a cartoon ticket stub with a face and a sparkle antenna. */
export const agentFace = (size = 40) => `<svg class="agent-face" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
  <circle cx="32" cy="32" r="32" fill="#FFF3CC"/>
  <path d="M33 13.5V8" stroke="#141414" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M33 1.5c.6 3.4 1.7 4.5 5 5-3.3.6-4.4 1.7-5 5-.6-3.3-1.7-4.4-5-5 3.3-.5 4.4-1.6 5-5z" fill="#F7B30C" stroke="#141414" stroke-width="1.4" stroke-linejoin="round"/>
  <g transform="rotate(-6 32 36)">
    <path d="M14 16h36a4 4 0 0 1 4 4v8a5 5 0 0 0 0 10v8a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4v-8a5 5 0 0 0 0-10v-8a4 4 0 0 1 4-4z" fill="#FFC21A" stroke="#141414" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M44 19v26" stroke="#141414" stroke-width="1.6" stroke-dasharray="2.6 3" opacity=".55"/>
    <ellipse cx="22.5" cy="30" rx="3.2" ry="3.8" fill="#141414"/><ellipse cx="34.5" cy="30" rx="3.2" ry="3.8" fill="#141414"/>
    <circle cx="23.6" cy="28.6" r="1.1" fill="#fff"/><circle cx="35.6" cy="28.6" r="1.1" fill="#fff"/>
    <circle cx="18" cy="37" r="2.6" fill="#FF8A80" opacity=".75"/><circle cx="39" cy="37" r="2.6" fill="#FF8A80" opacity=".75"/>
    <path d="M24 37c2.6 3.4 6.8 3.4 9.4 0" fill="none" stroke="#141414" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="49" cy="25" r="1.3" fill="#141414" opacity=".55"/><circle cx="49" cy="39" r="1.3" fill="#141414" opacity=".55"/>
  </g>
</svg>`;

/** The hero ticket from the landing design: scalloped yellow ticket, "REAL TICKET. OR MONEY BACK.", star stub, barcode. */
export function heroTicket(): string {
  const W = 560, H = 250, r = 7, n = 11;
  const step = H / n;
  let right = "", leftSide = "";
  for (let i = 0; i < n; i++) right += `a${r} ${r} 0 0 0 0 ${step}`.replace(/(\d+\.\d{3})\d+/g, "$1");
  for (let i = 0; i < n; i++) leftSide += `a${r} ${r} 0 0 0 0 -${step}`.replace(/(\d+\.\d{3})\d+/g, "$1");
  const bars = Array.from({ length: 30 }, (_, i) => {
    const w = [2, 1, 3, 1, 2, 4, 1, 2][i % 8]!;
    return `<rect x="${i * 5}" y="0" width="${w}" height="20" />`;
  }).join("");
  return `<svg class="hero-ticket" viewBox="-10 -10 ${W + 20} ${H + 20}" role="img" aria-label="A Stubb ticket: real ticket, or your money back">
  <defs><linearGradient id="tg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD84D"/><stop offset="1" stop-color="#FFB703"/></linearGradient></defs>
  <path d="M0 0H${W}${right}H0${leftSide}Z" fill="url(#tg)"/>
  <rect x="22" y="18" width="${W - 44}" height="${H - 36}" rx="10" fill="none" stroke="#8a5a00" stroke-opacity=".35" stroke-dasharray="5 5"/>
  <line x1="${W * 0.66}" y1="18" x2="${W * 0.66}" y2="${H - 18}" stroke="#8a5a00" stroke-opacity=".45" stroke-dasharray="7 6" stroke-width="2"/>
  <g transform="translate(46 62)">
    <g transform="scale(1.25)"><path d="M3 4h28a3 3 0 0 1 3 3v3a3 3 0 0 0 0 6v3a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3v-3a3 3 0 0 0 0-6V7a3 3 0 0 1 3-3z" fill="#141414" transform="rotate(-12 17 13)"/>
    <path d="M17 7.5c.6 3.8 2 5.2 5.8 5.8-3.8.6-5.2 2-5.8 5.8-.6-3.8-2-5.2-5.8-5.8 3.8-.6 5.2-2 5.8-5.8z" fill="#FFC21A"/></g>
    <text x="54" y="28" font-size="38" font-weight="800" fill="#141414" letter-spacing="-1">stubb</text>
    <text x="0" y="98" font-size="30" font-weight="900" fill="#141414" letter-spacing=".5">REAL TICKET.</text>
    <text x="0" y="134" font-size="30" font-weight="900" fill="#141414" letter-spacing=".5">OR MONEY BACK.</text>
  </g>
  <path transform="translate(${W * 0.78} ${H / 2}) scale(2.6) translate(-12 -12)" d="M12 1c1.2 7.4 3.6 9.8 11 11-7.4 1.2-9.8 3.6-11 11-1.2-7.4-3.6-9.8-11-11 7.4-1.2 9.8-3.6 11-11z" fill="#141414"/>
  <g transform="translate(${W - 34} 34) rotate(90)" fill="#141414">${bars}</g>
</svg>`;
}

/** Scroll effects for a page: sections fade up as they come into view, numbers count up once.
 *  Without JS, or with "reduce motion" on, everything simply shows. */
export function motion(scope: ParentNode = document) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const els = Array.from(scope.querySelectorAll<HTMLElement>("[data-reveal], [data-count], [data-anim], .deck, [data-stagger]"));
  if (reduce || !("IntersectionObserver" in window)) return els.forEach((e) => e.classList.add("in"));
  const io = new IntersectionObserver((seen) => {
    for (const s of seen) {
      if (!s.isIntersecting) continue;
      const el = s.target as HTMLElement;
      el.classList.add("in");
      io.unobserve(el);
      el.querySelectorAll<HTMLElement>("[data-type]").forEach((t) => {
        const full = t.dataset.type!;
        let n = 0;
        const step = () => { t.textContent = full.slice(0, ++n); if (n < full.length) setTimeout(step, 28); };
        t.textContent = "";
        step();
      });
      const to = Number(el.dataset.count);
      if (el.dataset.count && Number.isFinite(to)) {
        const t0 = performance.now(), suffix = el.dataset.suffix ?? "";
        const tick = (t: number) => {
          const k = Math.min(1, (t - t0) / 1200), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
          el.textContent = `${v.toLocaleString()}${suffix}`;
          if (k < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    }
  }, { threshold: 0.18 });
  document.documentElement.classList.add("motion");
  els.forEach((e) => io.observe(e));
}

// ---------- icons (24px stroke icons) ----------

const P: Record<string, string> = {
  arrow: "M5 12h14M13 6l6 6-6 6",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  send: "M4 12l16-8-6 16-3-7z",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  back: "M19 12H5M11 18l-6-6 6-6",
  down: "M6 9l6 6 6-6",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  ticket: "M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4zM14 6v12",
  plus: "M12 5v14M5 12h14",
  wallet: "M3 7a2 2 0 0 1 2-2h13v4M3 7v10a2 2 0 0 0 2 2h15v-4M3 7h17v4M20 11h-4a2 2 0 0 0 0 4h4z",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  doc: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  shieldCheck: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4",
  check: "M5 12l5 5L20 7",
  checkCircle: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6",
  x: "M18 6L6 18M6 6l12 12",
  alert: "M12 3L2 20h20zM12 10v4M12 17h.01",
  refresh: "M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5",
  zap: "M13 2L4 14h7l-1 8 9-12h-7z",
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3",
  pin: "M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  calendar: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 2v4M16 2v4",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  megaphone: "M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10",
  rocket: "M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1zM12 15l-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2zM9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5",
  key: "M15 7a4 4 0 1 1-3.9 5H3v3h3v3h3v-3h2.1A4 4 0 0 1 15 7zM16 10h.01",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01",
  wifiOff: "M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.7M19 12.9a10 10 0 0 0-2.2-1.6M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 10.7 5M12 20h.01",
  upload: "M12 16V4M7 9l5-5 5 5M4 20h16",
  download: "M12 4v12M7 11l5 5 5-5M4 20h16",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  sparkle: "M12 3v4M12 17v4M3 12h4M17 12h4",
  faceScan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 10h.01M15 10h.01M9.5 15a3.5 3.5 0 0 0 5 0",
  fingerprint: "M12 11v4M8 13c0-2.2 1.8-4 4-4s4 1.8 4 4v1M5 12a7 7 0 0 1 14 0v2M9 17c.5 1.5 1 2.6 2 4M15 15c0 2-.4 3.8-1 5",
  phone: "M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2",
  user: "M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  home: "M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  pause: "M8 5v14M16 5v14",
  zoom: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3M11 8v6M8 11h6",
  bot: "M6 9h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM12 5v4M12 4h.01M9 14h.01M15 14h.01",
  square: "M5 5h14v14H5z",
  ticketOff: "M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4zM4 4l16 16",
  dice: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01",
  folder: "M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
};
export const icon = (name: keyof typeof P, size = 18) =>
  `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name]}"/></svg>`;

// ---------- public header and footer ----------

const currencyPicker = () => `<label class="cur-pill">${icon("globe")}<select id="cur" aria-label="Currency">${CURRENCIES.map((c) => `<option ${c === currency() ? "selected" : ""}>${c}</option>`).join("")}</select>${icon("down", 14)}</label>`;

/** "Sign in", or the signed-in account's menu. */
function account(): string {
  const m = knownMe();
  if (!m) return `<a class="head-signin" href="/signin">Sign in</a>`;
  const initials = m.account.name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase();
  return `<div class="dd right"><button class="acct-pill"><span class="av">${esc(initials)}</span><span class="nm">${esc(m.account.name.split(/\s+/)[0] ?? "")}</span>${icon("down", 14)}</button>
    <div class="dd-menu"><a href="/tickets">My tickets</a><a href="/app">Dashboard</a><button data-signout>Sign out</button></div></div>`;
}

/** The night mode switch: a moon in day mode, a sun at night (web/theme.js sets the mode before paint). */
export const themeToggle = () => `<button type="button" class="icon-btn theme-btn" data-theme-toggle aria-label="Switch night mode" title="Night mode">${icon("moon", 18)}${icon("sun", 18)}</button>`;

/** Flips day and night mode, and remembers the choice on this device. */
export function flipTheme(): void {
  const dark = document.documentElement.dataset.theme !== "dark";
  if (dark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem("stubb.theme", dark ? "dark" : "light"); } catch { /* private mode: the switch still works for this page */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#141310" : "#FAF7F1");
}

export function header(active = ""): string {
  const a = (href: string, label: string) => `<a href="${href}" class="${active === href ? "on" : ""}">${label}</a>`;
  return `<div class="test-bar">Running on public test networks: payments use test CKB, not real money. <a href="/docs">Learn more</a></div><header class="site-head"><div class="wrap head-row">
    ${logo()}
    <span class="vr"></span>
    <nav class="main-nav">
      ${a("/how-it-works", "How it works")}
      <div class="dd"><button class="${active === "/organizers" ? "on" : ""}">For organizers ${icon("down", 16)}</button>
        <div class="dd-menu"><a href="/organizers">Pricing and fees</a><a href="/app">Dashboard</a><a href="/app/create">Create a drop</a></div></div>
      <div class="dd"><button class="${active === "/explore" ? "on" : ""}">Explore ${icon("down", 16)}</button>
        <div class="dd-menu"><a href="/explore">All drops</a><a href="/tickets">My tickets</a><a href="/verify">Verify a draw</a></div></div>
      ${a("/docs", "Docs")}
    </nav>
    <div class="head-end">${currencyPicker()}<span class="vr"></span>${account()}${themeToggle()}<a class="btn yellow" href="/app/create">Create a drop</a>
      <details class="m-menu"><summary aria-label="Menu"><i></i><i></i><i></i></summary>
        <nav><a href="/how-it-works">How it works</a><a href="/explore">Explore drops</a><a href="/tickets">My tickets</a><a href="/verify">Verify a draw</a><a href="/organizers">For organizers</a><a href="/app">Dashboard</a><a href="/docs">Docs</a><a class="btn yellow" href="/app/create">Create a drop</a></nav></details></div>
  </div></header>`;
}

export const footer = () => `<footer class="site-foot"><div class="wrap foot-row">
  <div>${logo()}<p class="muted">Everything for your event, in one place. Your ticket or your money back.</p><p class="built small muted">Built with <a href="https://github.com/nervosnetwork/fiber" target="_blank" rel="noopener">Fiber</a>, <a href="https://www.nervos.org" target="_blank" rel="noopener">CKB</a>, <a href="https://spore.pro" target="_blank" rel="noopener">Spore</a> and <a href="https://www.bnbchain.org" target="_blank" rel="noopener">BNB Smart Chain</a>.</p></div>
  <nav><a href="/how-it-works">How it works</a><a href="/organizers">For organizers</a><a href="/explore">Explore</a><a href="/docs">Docs</a></nav>
  <nav><a href="/verify">Verify a draw</a><a href="/tickets">My tickets</a><a href="/docs/security">Security</a><a href="/docs/proofs">Proofs</a></nav>
</div></footer>`;

export const publicPage = (active: string, body: string) => `${header(active)}<main class="public">${body}</main>${footer()}`;

// ---------- organizer app ----------

/** The organizer workspace: the sidebar, the work, and (when given) the agent rail on the right. */
export function appPage(active: string, body: string, o: { rail?: string; event?: { id: string; name: string; date?: string } } = {}): string {
  const item = (href: string, ic: keyof typeof P, label: string) => `<a href="${href}" class="side-item ${active === href ? "on" : ""}">${icon(ic)}<span>${label}</span></a>`;
  return `<div class="app-shell">
    <aside class="side"><div class="side-top">${logo()}${themeToggle()}</div>
      <nav>
        ${item("/app", "home", "Home")}
        ${item("/app/drops", "calendar", "Events")}
        ${item("/app/create", "plus", "Create")}
        ${item("/app/marketing", "megaphone", "Marketing")}
        ${item("/app/agent", "bot", "Agent")}
        ${item("/app/payouts", "wallet", "Payouts")}
        ${item("/app/settings", "gear", "Settings")}
      </nav>
      ${o.event ? `<a class="side-event" href="/app/drops/${esc(o.event.id)}"><img class="tix" src="/api/drops/${encodeURIComponent(o.event.id)}/ticket.svg" alt=""><span><b>${esc(o.event.name)}</b>${o.event.date ? `<small>${esc(o.event.date)}</small>` : ""}</span></a>` : ""}
      <a class="help" href="/docs/organizer-guide"><span><b>Need help?</b> ${star("help-star")}<br>Read the organizer guide.<br><u>Learn more ${icon("arrow", 12)}</u></span></a>
    </aside>
    <main class="app-main">${o.rail ? `<div class="ws"><div class="ws-main">${body}</div>${o.rail}</div>` : body}</main></div>`;
}

/** The agent rail: what the Stubb agent and the fixed rules did, newest first, and what comes next. */
export type RailItem = { tone: "blue" | "green" | "gray" | "red"; title: string; text?: string };
export function rail(items: RailItem[], extra = "", title = "Agent Activity"): string {
  const ic = (t: RailItem["tone"]) => (t === "green" ? icon("check", 12) : t === "red" ? icon("x", 12) : "");
  return `<aside class="rail"><h3 class="rail-h">${star("rail-star")} ${esc(title)}</h3>
    <ul class="rail-list">${items.map((x) => `<li class="${x.tone}"><i>${ic(x.tone)}</i><div><b>${esc(x.title)}</b>${x.text ? `<span>${esc(x.text)}</span>` : ""}</div></li>`).join("")}</ul>${extra}</aside>`;
}
/** A soft blue card in the rail: a note, or the next step with a button. */
export const railCard = (ic: keyof typeof P, title: string, text: string, link?: [string, string]) =>
  `<div class="rail-card">${icon(ic, 16)}<div><b>${esc(title)}</b><p>${esc(text)}</p>${link ? `<a class="btn outline sm block" href="${link[0]}">${esc(link[1])} ${icon("arrow", 14)}</a>` : ""}</div></div>`;

/** A big centred state: a coloured blob with an icon, a title, a line, and buttons. */
export const bigState = (tone: "green" | "red" | "yellow", ic: keyof typeof P, title: string, text: string, actions = "") =>
  `<div class="big-state"><div class="blob ${tone}"><span>${icon(ic, 40)}</span><em></em></div><h2>${esc(title)}</h2><p class="muted">${text}</p>${actions}</div>`;

export const backLink = (href: string) => `<a class="back" href="${href}">${icon("back", 16)} Back</a>`;

// ---------- statuses ----------

export type Tone = "green" | "yellow" | "gray" | "blue" | "purple" | "red";
export const chip = (label: string, tone: Tone, dot = false) => `<span class="chip ${tone}">${dot ? "<i></i>" : ""}${esc(label)}</span>`;

export const PHASE: Record<string, [string, Tone]> = { open: ["Selling", "green"], closed: ["Closed", "gray"], drawn: ["Claiming", "yellow"], done: ["Finished", "green"], cancelled: ["Cancelled", "red"] };
export const phaseChip = (phase: string) => chip(...(PHASE[phase] ?? [phase, "gray"]), true);

/** The buyer's view of an entry, from the payment and the drop's record of it. */
export function ticketStatus(s: { payment?: string; entry?: string; usedAt?: number }, mode?: "instant" | "draw"): { label: string; tone: Tone; icon: keyof typeof P; note: string; active: boolean } {
  if (s.usedAt) return { label: "Used", tone: "blue", icon: "ticket", note: "Checked in at the event.", active: false };
  switch (s.entry) {
    case "won":
    case "ticket": return mode === "instant" ? { label: "Bought", tone: "yellow", icon: "ticket", note: "Your ticket is ready to claim.", active: true } : { label: "Won", tone: "yellow", icon: "trophy", note: "You've been selected.", active: true };
    case "paid": return { label: "Claimed", tone: "green", icon: "checkCircle", note: "Ticket is yours.", active: true };
    case "held": return { label: "Held", tone: "yellow", icon: "clock", note: "Entry confirmed, awaiting draw.", active: true };
    case "waitlist": return { label: "Waitlist", tone: "purple", icon: "users", note: "You're in line for a ticket.", active: true };
    case "expired": return { label: "Expired", tone: "red", icon: "x", note: "Not claimed in time: money returned.", active: false };
    case "lost":
    case "refunded":
    case "unpaid": return { label: "Refunded", tone: "gray", icon: "arrow", note: "Money returned to you.", active: false };
  }
  if (s.payment === "lapsed" || s.payment === "refunded") return { label: "Refunded", tone: "gray", icon: "arrow", note: "Money returned to you.", active: false };
  return { label: "Waiting for payment", tone: "gray", icon: "clock", note: "We haven't received your payment yet.", active: true };
}

// ---------- system states ----------

export const loading = (text = "Loading…", sub = "Please wait a moment.", ic: keyof typeof P = "ticket") => `<div class="state"><div class="ring">${icon(ic, 34)}</div><b>${esc(text)}</b><p class="muted">${esc(sub)}</p></div>`;
export const empty = (title: string, text: string, action = "") => `<div class="state"><div class="state-ic">${icon("ticket", 40)}</div><b>${esc(title)}</b><p class="muted">${esc(text)}</p>${action}</div>`;
export const failed = (text: string) => `<div class="state err"><div class="state-ic red">${icon("alert", 40)}</div><b>Something went wrong</b><p class="muted">${esc(text)}</p><button class="btn outline" data-retry>Retry</button></div>`;
export const notFound = () => `<div class="state big">${mascot("think", 130)}<div class="n404">404</div><b>Page not found</b><p class="muted">The page you're looking for couldn't be found.</p><a class="btn yellow" href="/">Go back home</a></div>`;

let toastTimer = 0;
export function toast(text: string, tone: "ok" | "err" = "ok") {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.className = `toast show ${tone}`;
  el.innerHTML = `${icon(tone === "ok" ? "checkCircle" : "alert")}<span>${esc(text)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove("show"), 3200);
}

export async function copy(text: string, what = "Copied") {
  await navigator.clipboard.writeText(text);
  toast(what);
}

/** The organizer's drops on this device, for the "signed in" state. */
export const signedIn = () => organizerKeys().length > 0;

// ---------- one event's workspace: header and tabs ----------

export type WsTab = "overview" | "tickets" | "marketing" | "cfo" | "door";
/** The event's picture: its kept poster, or its ticket. */
export const eventThumb = (d: Pick<PublicDrop, "id" | "poster">, cls = "ws-thumb") => `<img class="${cls}" src="${d.poster ? esc(d.poster.square) : `/api/drops/${encodeURIComponent(d.id)}/ticket.svg`}" alt="">`;
export const sideEvent = (d: Pick<PublicDrop, "id" | "name" | "date" | "closesAt">) => ({ id: d.id, name: d.name, date: d.date ?? when(d.closesAt) });
export function wsHead(d: PublicDrop, tab: WsTab): string {
  const base = `/app/drops/${esc(d.id)}`;
  const t = (k: WsTab, href: string, label: string) => `<a href="${href}" class="${tab === k ? "on" : ""}">${label}</a>`;
  return `<a class="back" href="/app/drops">${icon("back", 16)} Back to Events</a>
  <div class="ws-head">${eventThumb(d)}
    <div class="ws-title"><div class="mg-title"><h1>${esc(d.name)}</h1>${phaseChip(d.phase)}</div>
      <p class="meta">${icon("calendar", 15)} ${esc(d.date ?? when(d.closesAt))}</p>${d.venue ? `<p class="meta">${icon("pin", 15)} ${esc(d.venue)}</p>` : ""}</div>
    <div class="ws-btns"><a class="btn outline sm" href="/d/${esc(d.id)}" target="_blank" rel="noopener">View event page</a><button class="btn yellow sm" data-share="${esc(`${location.origin}/d/${d.id}`)}">Share ${icon("external", 14)}</button></div></div>
  <nav class="tabs">${t("overview", base, "Overview")}${t("tickets", `${base}/tickets`, "Tickets")}${t("marketing", `${base}/posters`, "Marketing")}${t("cfo", `${base}/cfo`, "Agent CFO")}${t("door", `${base}/door`, "Door")}</nav>`;
}

/** Tickets paid over time, as a small area chart. `times` are when each was paid. */
export function salesChart(times: number[], since: number): string {
  if (times.length < 2) return `<p class="muted small chart-empty">${icon("chart", 16)} The chart fills in as buyers claim their tickets.</p>`;
  const t = times.slice().sort((a, b) => a - b), end = Math.max(Date.now(), t[t.length - 1]!), start = Math.min(since, t[0]!);
  const W = 600, H = 120, x = (v: number) => ((v - start) / Math.max(1, end - start)) * W, y = (n: number) => H - 8 - (n / t.length) * (H - 20);
  const pts = [[0, H - 8] as [number, number], ...t.map((v, i) => [x(v), y(i + 1)] as [number, number]), [W, y(t.length)] as [number, number]];
  const line = pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${t.length} tickets paid over time"><polygon points="0,${H} ${line} ${W},${H}" fill="rgba(255,194,26,.18)"/><polyline points="${line}" fill="none" stroke="var(--yellow-2)" stroke-width="3" vector-effect="non-scaling-stroke"/></svg>
    <div class="chart-x"><span>${esc(when(start))}</span><span>Now</span></div>`;
}
