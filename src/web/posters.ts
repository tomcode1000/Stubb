/** Posters: the organizer's poster studio for a drop, and the public page that checks a poster file. */
import { api, esc, keyFor, when, type PublicDrop } from "./lib.js";
import { root } from "./router.js";
import { appPage, backLink, chip, copy, failed, icon, loading, publicPage, toast } from "./ui.js";

interface Poster {
  id: string; dropId: string; framing: "wide" | "medium" | "close"; look: string; quality: "draft" | "final";
  prompt: string; promptBy: "agent" | "template"; createdAt: number; story: string; square: string;
  kept?: { at: number; story: string; square: string };
  by: "agent" | "organizer"; discardedAt?: number;
  charge?: Charge;
}
interface Charge { id: string; at: number; ckb: number; by: "agent" | "organizer"; why: string; state: "held" | "settled" | "refunded" | "failed"; posterId?: string; note?: string }
interface Cfo {
  settings: { budgetCkb: number; dailyCkb: number; auto: boolean; paused: boolean; slowSalesPct: number; warnBelowCkb: number };
  report: { budget: { total: number; spent: number; left: number; today: number; dailyLimit: number; held: number; refunded: number }; warn?: string };
  log: Charge[]; priceCkb: number; connected: boolean;
  tickets: { sold: number; total: number; phase: string; ticketsPaid: number; paidToYouCkb: number };
}
const CHARGE: Record<Charge["state"], [string, "yellow" | "green" | "gray" | "red"]> = { held: ["Payment held", "yellow"], settled: ["Paid", "green"], refunded: ["Refunded", "gray"], failed: ["Not paid", "red"] };
const payChip = (c?: Charge) => (c ? chip(`${CHARGE[c.state][0]} · ${c.ckb} CKB`, CHARGE[c.state][1]) : "");
const FRAMES: [Poster["framing"], string][] = [["wide", "Wide"], ["medium", "Medium"], ["close", "Close-up"]];

export async function posterStudio([id]: string[]) {
  root().innerHTML = appPage("/app/drops", loading());
  const key = keyFor(id!);
  let d: PublicDrop, list: { posters: Poster[]; connected: boolean }, cfo: Cfo;
  try {
    [d, list, cfo] = await Promise.all([api<PublicDrop>(`/drops/${encodeURIComponent(id!)}`), api(`/drops/${encodeURIComponent(id!)}/posters`, { key }), api<Cfo>(`/drops/${encodeURIComponent(id!)}/cfo`, { key })]);
  } catch (e) {
    root().innerHTML = appPage("/app/drops", failed((e as Error).message));
    return;
  }
  let framing: Poster["framing"] = "medium";
  let busy = false;
  const card = (p: Poster) => `<div class="card poster-card" data-id="${esc(p.id)}">
      <a href="${esc(p.story)}" target="_blank" rel="noopener"><img src="${esc(p.story)}" alt="Poster for ${esc(d.name)}" loading="lazy"></a>
      <div class="poster-meta">
        <div class="row-between"><span class="chips-inline">${p.kept ? chip("Kept", "green", true) : p.discardedAt ? chip("Discarded", "gray") : p.quality === "final" ? chip("Final", "yellow") : chip("Draft", "gray")}${p.by === "agent" ? chip("By the agent", "blue") : ""}${payChip(p.charge)}</span><span class="muted small">${esc(FRAMES.find((f) => f[0] === p.framing)?.[1] ?? p.framing)} · ${esc(when(p.createdAt))}</span></div>
        ${p.by === "agent" && p.charge ? `<p class="small">${icon("sparkle", 14)} ${esc(p.charge.why)}</p>` : ""}
        ${p.look ? `<p class="small">${esc(p.look)}</p>` : ""}
        ${p.charge?.note ? `<p class="muted small">${esc(p.charge.note)}</p>` : ""}
        <details class="small"><summary>What the ${p.promptBy === "agent" ? "Stubb agent" : "template"} asked the image model for</summary><p class="muted">${esc(p.prompt)}</p></details>
        <div class="row-btns">
          ${p.quality === "draft" ? `<button class="btn yellow sm" data-final="${esc(p.id)}">Make the final poster</button>` : ""}
          ${p.quality === "final" && !p.kept && !p.discardedAt ? `<button class="btn yellow sm" data-keep="${esc(p.id)}">${icon("check", 14)} Keep this poster</button><button class="btn outline sm" data-discard="${esc(p.id)}">Discard${p.charge?.state === "held" ? ", money back" : ""}</button>` : ""}
          <a class="btn outline sm" href="${esc(p.story)}" download="${esc(d.name)} story.png">Story</a>
          <a class="btn outline sm" href="${esc(p.square)}" download="${esc(d.name)} square.png">Square</a>
        </div>
        ${p.kept ? `<div class="kv fp"><span>Fingerprint</span><code>${esc(p.kept.story.slice(0, 18))}…</code><button class="icon-btn" data-copy="${esc(p.kept.story)}" aria-label="Copy fingerprint">${icon("copy")}</button></div>
          <p class="muted small">Anyone can check a copy of this poster at <a class="ul" href="/posters/check">stubb/posters/check</a>. Change one pixel and it no longer matches.</p>` : ""}
      </div></div>`;
  const show = () => {
    const scroll = (document.querySelector(".app-main") as HTMLElement | null)?.scrollTop ?? 0;
    root().innerHTML = appPage("/app/drops", `
      <div class="mg-head">${backLink(`/app/drops/${esc(d.id)}`)}<div class="mg-title"><h1>Posters</h1>${chip(d.name, "yellow")}</div>
        <p class="meta">The Stubb agent writes the photo request from your event. The image model draws the photo. Stubb prints your event's real name, date, venue, price and a QR code to your ticket page.</p></div>
      ${list.connected ? "" : `<div class="notice soft">${icon("info")} <span>Posters aren't connected on this server.</span></div>`}
      <div class="card pad poster-form">
        <label for="look"><b>Describe the look</b> <span class="muted small">Optional. Colours, dress code, mood.</span></label>
        <input id="look" maxlength="160" placeholder="Gold and purple aso-ebi, chandeliers, confetti, night">
        <div class="row-between wrap-row"><div class="seg" role="group" aria-label="Framing">${FRAMES.map(([f, label]) => `<button type="button" data-frame="${f}" class="${f === framing ? "on" : ""}">${label}</button>`).join("")}</div>
          <div class="row-btns"><button class="btn outline" id="draft" ${list.connected ? "" : "disabled"}>Quick draft, free</button><button class="btn yellow" id="final" ${list.connected ? "" : "disabled"}>Final poster${cfo.connected ? ` · ${cfo.priceCkb} CKB` : ""}</button></div></div>
        <p class="muted small">Drafts are free, quick and rough, for choosing a look. A final is full size and sharp${cfo.connected ? `, paid over Fiber from your <a class="ul" href="/app/drops/${esc(d.id)}/cfo">CFO budget</a> (${cfo.report.budget.left} CKB left). The payment is held: keep the poster and it settles, discard it and the CKB goes back` : ""}. Each day: 12 drafts and 3 finals.</p>
      </div>
      <div id="work"></div>
      ${list.posters.length ? `<div class="poster-grid">${list.posters.map(card).join("")}</div>` : `<p class="muted center">No posters yet. Start with a quick draft.</p>`}`);
    (document.querySelector(".app-main") as HTMLElement | null)?.scrollTo(0, scroll);
    document.querySelectorAll<HTMLButtonElement>("[data-frame]").forEach((b) => (b.onclick = () => {
      framing = b.dataset.frame as Poster["framing"];
      document.querySelectorAll("[data-frame]").forEach((x) => x.classList.toggle("on", x === b));
    }));
    document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!, "Fingerprint copied")));
    const look = () => (document.getElementById("look") as HTMLInputElement).value.trim();
    document.getElementById("draft")!.onclick = () => void make({ quality: "draft", framing, look: look() });
    document.getElementById("final")!.onclick = () => void make({ quality: "final", framing, look: look() });
    document.querySelectorAll<HTMLElement>("[data-final]").forEach((b) => (b.onclick = () => {
      const p = list.posters.find((x) => x.id === b.dataset.final)!;
      void make({ quality: "final", framing: p.framing, look: p.look });
    }));
    document.querySelectorAll<HTMLButtonElement>("[data-discard]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try {
        const p = await api<Poster>(`/posters/${encodeURIComponent(b.dataset.discard!)}/discard`, { body: {}, key });
        list.posters = list.posters.map((x) => (x.id === p.id ? p : x));
        toast(p.charge?.state === "refunded" ? "Discarded. The payment was cancelled and the CKB went back." : "Discarded");
      } catch (e) {
        toast((e as Error).message, "err");
      }
      show();
    }));
    document.querySelectorAll<HTMLButtonElement>("[data-keep]").forEach((b) => (b.onclick = () => {
      b.disabled = true;
      b.textContent = "Keeping…";
      void keep(b.dataset.keep!);
    }));
  };
  const make = async (body: { quality: Poster["quality"]; framing: Poster["framing"]; look: string }) => {
    if (busy) return;
    busy = true;
    document.querySelectorAll<HTMLButtonElement>("#draft, #final, [data-final]").forEach((b) => (b.disabled = true));
    document.getElementById("work")!.innerHTML = `<div class="card pad poster-wait"><div class="spinner"></div><div><b>${body.quality === "final" ? "Paying over Fiber, then drawing your final poster…" : "Drawing a quick draft…"}</b><p class="muted small">${body.quality === "final" && cfo.connected ? "The CFO checks your rules and holds the payment. " : ""}The Stubb agent is writing the photo request, then the image model draws it. ${body.quality === "final" ? "This takes about 30 seconds." : "This takes a few seconds."}</p></div></div>`;
    try {
      const p = await api<Poster>(`/drops/${encodeURIComponent(d.id)}/posters`, { body, key });
      list.posters.unshift(p);
      if (p.charge) cfo.report.budget.left -= p.charge.ckb;
      toast(body.quality === "final" ? "Final poster ready. Keep it to fingerprint it." : "Draft ready");
    } catch (e) {
      toast((e as Error).message, "err");
    }
    busy = false;
    show();
  };
  const keep = async (pid: string) => {
    try {
      const p = await api<Poster>(`/posters/${encodeURIComponent(pid)}/keep`, { body: {}, key });
      list.posters = list.posters.map((x) => (x.id === pid ? p : x));
      toast("Kept. The poster's fingerprint is saved.");
    } catch (e) {
      toast((e as Error).message, "err");
    }
    show();
  };
  show();
}

/** SHA-256 of a file in the browser: the file never leaves the device, only its fingerprint is looked up. */
async function sha256(file: File): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return `0x${Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function checkPosterPage() {
  root().innerHTML = publicPage("", `<section class="wrap narrow check-poster">
    <h1>Check a poster</h1>
    <p class="lead">Is this the real poster for the event? Pick the image file. Your device works out its fingerprint and Stubb looks it up. The file itself is never uploaded.</p>
    <label class="card pad drop-zone" for="file">${icon("scan", 28)}<b>Choose a poster image</b><span class="muted small">PNG, as downloaded from Stubb</span><input id="file" type="file" accept="image/png,image/*" hidden></label>
    <div id="result"></div>
    <p class="muted small">A poster matches only if it is the exact file the organizer kept. Changing one pixel, cropping or re-saving gives a different fingerprint.</p>
  </section>`);
  const input = document.getElementById("file") as HTMLInputElement;
  input.onchange = async () => {
    const file = input.files?.[0];
    const out = document.getElementById("result")!;
    if (!file) return;
    out.innerHTML = loading("Checking…");
    try {
      const fp = await sha256(file);
      const r = await api<{ match: boolean; fingerprint: string; event?: string; keptAt?: number; page?: string; size?: string }>(`/posters/check/${fp}`);
      out.innerHTML = r.match
        ? `<div class="card pad check-result ok">${icon("shieldCheck", 34)}<div><b>Real poster: ${esc(r.event ?? "")}</b><p class="muted small">Kept by the event's organizer on Stubb, ${esc(when(r.keptAt!))} (${esc(r.size ?? "")} size).</p><a class="btn yellow sm" href="${esc(r.page ?? "/")}">Go to the event page ${icon("arrow", 14)}</a></div></div>`
        : `<div class="card pad check-result no">${icon("alert", 34)}<div><b>No match</b><p class="muted small">This file isn't a poster an organizer kept on Stubb, or it was changed after. Buy tickets only from the event's Stubb page.</p></div></div>`;
      out.insertAdjacentHTML("beforeend", `<p class="muted small">Fingerprint: <code>${esc(fp)}</code></p>`);
    } catch (e) {
      out.innerHTML = failed((e as Error).message);
    }
  };
}

/** The agent CFO: the organizer's rules for what the agent may spend, the money report, and every payment. */
export async function cfoPage([id]: string[]) {
  root().innerHTML = appPage("/app/drops", loading());
  const key = keyFor(id!);
  const path = `/drops/${encodeURIComponent(id!)}/cfo`;
  let d: PublicDrop, c: Cfo;
  try {
    [d, c] = await Promise.all([api<PublicDrop>(`/drops/${encodeURIComponent(id!)}`), api<Cfo>(path, { key })]);
  } catch (e) {
    root().innerHTML = appPage("/app/drops", failed((e as Error).message));
    return;
  }
  const save = async (b: Partial<Cfo["settings"]>, done: string) => {
    try {
      c = await api<Cfo>(path, { body: b, key });
      toast(done);
    } catch (e) {
      toast((e as Error).message, "err");
    }
    show();
  };
  const show = () => {
    const s = c.settings, b = c.report.budget;
    const pct = b.total ? Math.min(100, Math.round((b.spent / b.total) * 100)) : 0;
    const num = (k: keyof Cfo["settings"], label: string, unit: string, note: string) => `<label class="cfo-field"><span><b>${label}</b><small class="muted">${note}</small></span><span class="cfo-in"><input type="number" min="0" step="1" data-k="${k}" value="${s[k]}"><i>${unit}</i></span></label>`;
    root().innerHTML = appPage("/app/drops", `
      <div class="mg-head">${backLink(`/app/drops/${esc(d.id)}`)}<div class="mg-title"><h1>Agent CFO</h1>${chip(d.name, "yellow")}${s.paused ? chip("Paused", "red", true) : s.auto ? chip("Agent on", "green", true) : chip("Agent off", "gray", true)}</div>
        <p class="meta">Your rules for what the Stubb agent may spend on marketing. They are checked in code before every payment; the AI never sees them and can't change them.</p></div>
      ${c.report.warn ? `<div class="notice soft">${icon("alert")} <span>${esc(c.report.warn)}</span></div>` : ""}
      ${c.connected ? "" : `<div class="notice soft">${icon("info")} <span>Fiber payments for tools aren't connected on this server, so posters are free here.</span></div>`}
      <div class="cfo-grid">
        <div class="card pad"><div class="row-between"><h3>Money report</h3><span class="muted small">Today ${b.today} of ${b.dailyLimit} CKB</span></div>
          <div class="bar"><i style="width:${pct}%"></i></div>
          <div class="tiles three cfo-tiles"><div class="tile"><b>${b.spent}</b><span>CKB spent</span></div><div class="tile"><b>${b.left}</b><span>CKB left</span></div><div class="tile"><b>${b.held}</b><span>CKB held</span></div></div>
          <h3 class="mt">Ticket money</h3><p class="muted small">Out of the agent's reach: each buyer's payment is a Fiber hold that only their ticket's secret settles.</p>
          <div class="kv"><span>Tickets paid</span><b>${c.tickets.ticketsPaid} / ${c.tickets.total}</b></div>
          <div class="kv"><span>Paid to you so far</span><b>${c.tickets.paidToYouCkb.toLocaleString(undefined, { maximumFractionDigits: 2 })} CKB</b></div>
          <div class="kv"><span>Refunded to budget</span><b>${b.refunded} CKB</b></div></div>
        <div class="card pad"><div class="row-between"><h3>Rules</h3>
            <button class="btn ${s.paused ? "yellow" : "outline"} sm" id="pause">${s.paused ? "Resume spending" : "Pause all spending"}</button></div>
          <label class="cfo-toggle"><input type="checkbox" id="auto" ${s.auto ? "checked" : ""}><span><b>Let the agent run my marketing</b><small class="muted">It makes your first poster when sales open, and a fresh look when sales are slow. Each poster is ${c.priceCkb} CKB.</small></span></label>
          ${num("budgetCkb", "Marketing budget", "CKB", "The most it can ever spend on this event")}
          ${num("dailyCkb", "Most per day", "CKB", "Resets at 00:00 UTC")}
          ${num("slowSalesPct", "Slow sales means under", "%", "Sold, with half the sale's time gone")}
          ${num("warnBelowCkb", "Warn me when left is under", "CKB", "Shown here and on your drop")}
          <div class="kv"><span>What it may pay for</span><b>Stubb posters only</b></div>
          <button class="btn yellow block" id="save">Save rules</button></div>
      </div>
      <div class="card pad"><h3>Spending log</h3>
        ${c.log.length ? `<ul class="tx-list">${c.log.map((x) => `<li><span class="tx-ic">${icon(x.by === "agent" ? "sparkle" : "user", 16)}</span><div><b>${esc(x.why)}</b><span class="muted small">${x.by === "agent" ? "The agent" : "You"} · poster · ${esc(when(x.at))}${x.note ? ` · ${esc(x.note)}` : ""}</span></div>${chip(`${CHARGE[x.state][0]} · ${x.ckb} CKB`, CHARGE[x.state][1])}</li>`).join("")}</ul>` : `<p class="muted small">No payments yet. Every payment the agent or you make for a tool shows here, with why it was made.</p>`}
        <a class="btn outline sm" href="/app/drops/${esc(d.id)}/posters">${icon("sparkle", 14)} Open posters</a></div>
      <div class="card pad"><h3>What the agent can never do</h3><ul class="ticks no">${["Touch ticket money", "Pay anyone but Stubb's own tools", "Spend past your budget or daily limit", "Change these rules"].map((t) => `<li>${icon("x", 16)}<span>${t}</span></li>`).join("")}</ul></div>`);
    document.getElementById("pause")!.onclick = () => void save({ paused: !s.paused }, s.paused ? "Spending resumed" : "All spending paused");
    document.getElementById("auto")!.onchange = (ev) => void save({ auto: (ev.target as HTMLInputElement).checked }, (ev.target as HTMLInputElement).checked ? "The agent will run your marketing within these rules" : "The agent won't spend on its own");
    document.getElementById("save")!.onclick = () => {
      const b: Record<string, number> = {};
      document.querySelectorAll<HTMLInputElement>("[data-k]").forEach((i) => (b[i.dataset.k!] = Number(i.value)));
      void save(b, "Rules saved");
    };
  };
  show();
}
