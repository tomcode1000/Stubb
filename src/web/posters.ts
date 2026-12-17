/** Marketing and money: the poster studio for an event, the agent CFO, and the public page that checks a poster file. */
import { api, ckb, esc, keyFor, recentCharges, when, type PublicDrop } from "./lib.js";
import { root } from "./router.js";
import { appPage, bigState, chip, copy, failed, icon, loading, publicPage, rail, railCard, sideEvent, star, toast, wsHead, type RailItem } from "./ui.js";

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
const CHARGE: Record<Charge["state"], [string, "yellow" | "green" | "gray" | "red"]> = { held: ["Held", "yellow"], settled: ["Paid", "green"], refunded: ["Refunded", "gray"], failed: ["Not paid", "red"] };
const FRAMES: [Poster["framing"], string][] = [["wide", "Wide"], ["medium", "Medium"], ["close", "Close-up"]];
const SIZES: ["story" | "square", string, string][] = [["story", "9:16", "Story"], ["square", "1:1", "Square"]];

/** One poster's chip in the versions strip. */
const versionChip = (p: Poster) => p.kept ? chip("Kept", "green", true) : p.discardedAt ? chip("Discarded", "gray") : p.charge?.state === "held" ? chip(`Held ${p.charge.ckb} CKB`, "yellow") : p.quality === "draft" ? chip("Draft", "purple") : chip("Final", "yellow");

/** The agent rail for marketing and money: the budget, and the latest payments with why they were made. */
function moneyRail(c: Cfo, d: PublicDrop): string {
  const b = c.report.budget, s = c.settings;
  const status: RailItem = s.paused ? { tone: "red", title: "Spending is paused.", text: "The agent can't pay for anything until you resume." }
    : s.auto ? { tone: "green", title: "The agent runs your marketing.", text: `Within your rules: ${b.left} CKB of ${b.total} CKB left.` }
    : { tone: "gray", title: "The agent is off.", text: "It won't spend on its own. You can still make posters." };
  const acts = recentCharges(c.log).map((x): RailItem => ({ tone: x.state === "settled" ? "green" : x.state === "held" ? "blue" : "gray", title: x.by === "agent" ? `Agent: ${x.why}` : x.why, text: `${x.ckb} CKB · ${CHARGE[x.state][0]} · ${when(x.at)}${x.state === "refunded" && x.note ? ` · ${x.note}` : ""}` }));
  const warn = c.report.warn ? railCard("alert", "Budget", c.report.warn, [`/app/drops/${esc(d.id)}/cfo`, "Open Agent CFO"]) : "";
  return rail([status, ...acts], `${warn}${railCard("shield", "Your money is safe", "The agent never touches ticket money. It pays only for Stubb posters, inside your budget.")}`);
}

const errStatus = (e: unknown) => (e as { status?: number }).status ?? 0;

export async function posterStudio([id]: string[]) {
  root().innerHTML = appPage("/app/marketing", loading());
  const key = keyFor(id!);
  let d: PublicDrop, list: { posters: Poster[]; connected: boolean }, cfo: Cfo;
  try {
    [d, list, cfo] = await Promise.all([api<PublicDrop>(`/drops/${encodeURIComponent(id!)}`), api(`/drops/${encodeURIComponent(id!)}/posters`, { key }), api<Cfo>(`/drops/${encodeURIComponent(id!)}/cfo`, { key })]);
  } catch (e) {
    root().innerHTML = appPage("/app/marketing", failed((e as Error).message));
    return;
  }
  let framing: Poster["framing"] = "medium", size: "story" | "square" = "story", quality: Poster["quality"] = "draft";
  let sel = list.posters.find((p) => !p.discardedAt)?.id ?? list.posters[0]?.id;
  let look = "";
  /** What the workspace shows instead of the poster: a wait or a refusal. */
  let state = "";
  let busy = false;

  const pct = () => (cfo.report.budget.total ? Math.min(100, Math.round((cfo.report.budget.left / cfo.report.budget.total) * 100)) : 0);
  const budgetCard = () => `<div class="budget-card"><span class="bc-h">${icon("wallet", 18)} CFO budget</span><b>${ckb(cfo.report.budget.left)}</b><small>Remaining of ${ckb(cfo.report.budget.total)}</small><div class="bar"><i style="width:${pct()}%"></i></div>
    <button class="btn yellow block" id="make" ${list.connected ? "" : "disabled"}>Generate poster ${icon("arrow", 16)}</button></div>`;
  const work = (p?: Poster) => {
    if (state) return state;
    if (!p) return bigState("yellow", "image", "No posters yet", "Create promotional posters for your event with the help of your agent. Start with a free quick draft.");
    const n = list.posters.length - list.posters.indexOf(p);
    const src = size === "story" ? p.story : p.square;
    return `<div class="stage"><div class="phone ${size}"><span class="ver">${star("tiny-star")} Version ${n} ${versionChip(p)}</span><img src="${esc(src)}" alt="Poster for ${esc(d.name)}"></div>
      <div class="tools"><a class="tool" href="${esc(src)}" target="_blank" rel="noopener">${icon("zoom", 18)}<span>Zoom</span></a><a class="tool" href="${esc(src)}" download="${esc(d.name)} ${size}.png">${icon("download", 18)}<span>Download</span></a></div></div>`;
  };
  const actions = (p?: Poster) => !p ? "" : `<div class="row-btns">
      ${p.quality === "draft" && !p.discardedAt ? `<button class="btn yellow" data-final="${esc(p.id)}">${star("btn-star")} Make the final poster${cfo.connected ? ` · ${cfo.priceCkb} CKB` : ""}</button>` : ""}
      ${p.quality === "final" && !p.kept && !p.discardedAt ? `<button class="btn outline" data-discard="${esc(p.id)}">${icon("trash", 16)} Discard${p.charge?.state === "held" ? ", money back" : ""}</button><button class="btn yellow" data-keep="${esc(p.id)}">Keep this version</button>` : ""}
      <a class="btn outline sm" href="${esc(p.story)}" download="${esc(d.name)} story.png">${icon("download", 14)} Download story (9:16)</a><a class="btn outline sm" href="${esc(p.square)}" download="${esc(d.name)} square.png">${icon("download", 14)} Download square (1:1)</a></div>`;
  const info = (p?: Poster) => !p ? "" : `<div class="verify-grid"><div class="card pad">
      <details class="asked" open><summary>${star("rail-star")} <b>What the ${p.promptBy === "agent" ? "agent" : "template"} asked for</b>${icon("down", 16)}</summary><p>${esc(p.prompt)}</p></details>
      ${p.by === "agent" && p.charge ? `<h4>Why this poster?</h4><p class="muted small">${esc(p.charge.why)}</p>` : p.look ? `<h4>Your look</h4><p class="muted small">${esc(p.look)}</p>` : ""}
      ${p.charge?.note ? `<p class="muted small">${esc(p.charge.note)}</p>` : ""}
      ${p.kept ? `<h4>${icon("fingerprint", 16)} Kept poster fingerprint</h4><div class="fp-row"><code>${esc(p.kept.story)}</code><button class="btn outline sm" data-copy="${esc(p.kept.story)}">${icon("copy", 14)} Copy</button></div>
        <a class="btn outline sm" href="/posters/check">${icon("search", 14)} Check a poster</a>` : `<p class="muted small">Keep a final poster to fingerprint it. Anyone can then check a copy is the real one.</p>`}</div>
      ${p.kept ? `<div class="verified">${icon("checkCircle", 54)}<b>Poster verified</b><span>Kept ${esc(when(p.kept.at))}. Change one pixel and it no longer matches.</span></div>` : ""}</div>`;

  const show = () => {
    const p = list.posters.find((x) => x.id === sel);
    const scroll = (document.querySelector(".app-main") as HTMLElement | null)?.scrollTop ?? 0;
    root().innerHTML = appPage("/app/marketing", `${wsHead(d, "marketing")}
      ${list.connected ? "" : `<div class="notice soft">${icon("info")} <span>Posters aren't connected on this server.</span></div>`}
      <div class="studio"><div class="card pad controls"><h3>Describe the look</h3><p class="muted small">Tell the agent what kind of poster you want. Stubb prints your real event name, date, venue, price and a QR code on it.</p>
          <textarea id="look" maxlength="160" rows="3" placeholder="e.g. Modern, bold, with crowd vibe">${esc(look)}</textarea>
          <div class="opt-rows"><div><span class="lbl">Framing</span><div class="opts">${FRAMES.map(([f, l]) => `<button type="button" data-frame="${f}" class="opt ${f === framing ? "on" : ""}">${icon("image", 16)} ${l}</button>`).join("")}</div></div>
            <div><span class="lbl">Size</span><div class="opts">${SIZES.map(([s, r, l]) => `<button type="button" data-size="${s}" class="opt ${s === size ? "on" : ""}">${icon(s === "story" ? "phone" : "square", 16)} <span><b>${r}</b> ${l}</span></button>`).join("")}</div></div></div>
          <div class="quality"><button type="button" data-q="draft" class="${quality === "draft" ? "on" : ""}">${icon("zap", 18)}<span><b>Quick draft</b><small>Free</small></span></button><button type="button" data-q="final" class="${quality === "final" ? "on" : ""}">${star("q-star")}<span><b>Final poster</b><small>${cfo.connected ? `${cfo.priceCkb} CKB` : "Sharp, full size"}</small></span></button></div>
          <p class="muted small">Drafts are quick and rough, for choosing a look. A final is full size and sharp${cfo.connected ? `, paid over Fiber from your CFO budget. The payment is held: keep the poster and it settles, discard it and the CKB goes back` : ""}. Each day: 12 drafts and 3 finals.</p></div>
        ${budgetCard()}</div>
      <div class="card studio-work" id="work">${work(p)}</div>
      ${list.posters.length ? `<div class="card pad"><div class="row-between"><div><h3>Your poster versions</h3><p class="muted small">Browse and choose the best design.</p></div></div>
        <div class="versions">${list.posters.map((x) => `<button class="version ${x.id === sel ? "on" : ""}" data-sel="${esc(x.id)}"><img src="${esc(x.square)}" alt="" loading="lazy">${versionChip(x)}${x.by === "agent" ? chip("By agent", "blue") : ""}</button>`).join("")}</div>
        ${actions(p)}</div>` : ""}
      ${info(p)}`, { rail: moneyRail(cfo, d), event: sideEvent(d) });
    (document.querySelector(".app-main") as HTMLElement | null)?.scrollTo(0, scroll);
    bind();
  };
  const bind = () => {
    const lookEl = document.getElementById("look") as HTMLTextAreaElement;
    lookEl.oninput = () => (look = lookEl.value);
    const pick = (attr: string, set: (v: string) => void, redraw = false) => document.querySelectorAll<HTMLButtonElement>(`[${attr}]`).forEach((b) => (b.onclick = () => {
      set(b.getAttribute(attr)!);
      document.querySelectorAll(`[${attr}]`).forEach((x) => x.classList.toggle("on", x === b));
      if (redraw) show();
    }));
    pick("data-frame", (v) => (framing = v as Poster["framing"]));
    pick("data-q", (v) => (quality = v as Poster["quality"]));
    pick("data-size", (v) => (size = v as "story" | "square"), true);
    pick("data-sel", (v) => { sel = v; state = ""; }, true);
    document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!, "Fingerprint copied")));
    document.getElementById("make")!.onclick = () => void make({ quality, framing, look: look.trim() });
    document.querySelectorAll<HTMLElement>("[data-final]").forEach((b) => (b.onclick = () => {
      const p = list.posters.find((x) => x.id === b.dataset.final)!;
      void make({ quality: "final", framing: p.framing, look: p.look ?? "" });
    }));
    document.querySelectorAll<HTMLButtonElement>("[data-discard]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try {
        const p = await api<Poster>(`/posters/${encodeURIComponent(b.dataset.discard!)}/discard`, { body: {}, key });
        list.posters = list.posters.map((x) => (x.id === p.id ? p : x));
        cfo = await api<Cfo>(`/drops/${encodeURIComponent(d.id)}/cfo`, { key }).catch(() => cfo);
        toast(p.charge?.state === "refunded" ? "Discarded. The payment was cancelled and the CKB went back." : "Discarded");
      } catch (e) {
        toast((e as Error).message, "err");
      }
      show();
    }));
    document.querySelectorAll<HTMLButtonElement>("[data-keep]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      b.textContent = "Keeping…";
      try {
        const p = await api<Poster>(`/posters/${encodeURIComponent(b.dataset.keep!)}/keep`, { body: {}, key });
        list.posters = list.posters.map((x) => (x.id === p.id ? p : x));
        cfo = await api<Cfo>(`/drops/${encodeURIComponent(d.id)}/cfo`, { key }).catch(() => cfo);
        toast("Kept. The poster's fingerprint is saved.");
      } catch (e) {
        toast((e as Error).message, "err");
      }
      show();
    }));
    document.getElementById("back-studio")?.addEventListener("click", () => { state = ""; show(); });
  };
  /** The result shows below the controls: bring it into view, so pressing Generate visibly does something. */
  const toWork = () => document.getElementById("work")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const make = async (body: { quality: Poster["quality"]; framing: Poster["framing"]; look: string }) => {
    if (busy) return;
    busy = true;
    const paid = body.quality === "final" && cfo.connected;
    state = `<div class="state"><div class="ring big">${icon("image", 40)}</div><b>Generating your poster…</b><p class="muted">${paid ? "The CFO checks your rules and holds the payment, then our agent creates your design." : "The agent is writing the photo request, then the image model draws it."}</p><p class="muted small">${icon("clock", 14)} This usually takes ${body.quality === "final" ? "about 30 seconds" : "a few seconds"}.</p></div>`;
    show();
    toWork();
    try {
      const p = await api<Poster>(`/drops/${encodeURIComponent(d.id)}/posters`, { body, key });
      list.posters.unshift(p);
      sel = p.id;
      state = "";
      if (paid) cfo = await api<Cfo>(`/drops/${encodeURIComponent(d.id)}/cfo`, { key }).catch(() => cfo);
      toast(body.quality === "final" ? "Final poster ready. Keep it to fingerprint it." : "Draft ready");
    } catch (e) {
      const msg = (e as Error).message, st = errStatus(e);
      cfo = await api<Cfo>(`/drops/${encodeURIComponent(d.id)}/cfo`, { key }).catch(() => cfo);
      const b = cfo.report.budget;
      const back = `<button class="btn yellow" id="back-studio">Back to posters ${icon("arrow", 16)}</button>`;
      state = st === 402 && /today's/.test(msg)
        ? bigState("yellow", "calendar", "Daily limit reached", "You've reached your daily spending limit for marketing.", `<div class="pair"><span>Daily limit<b>${ckb(b.dailyLimit)}</b></span><span>Spent today<b>${ckb(b.today)}</b></span></div><p class="muted small">${icon("clock", 14)} Resets at 00:00 UTC.</p>${back}`)
        : st === 402
          ? bigState("red", "x", "Poster request declined", "The spending request was refused by the CFO's rules.", `<div class="reason">${icon("info", 16)}<div><b>Reason:</b><span>${esc(msg.replace(/^The CFO said no: /, ""))}</span></div></div>${back}`)
          : st === 429
            ? bigState("yellow", "clock", "Daily limit reached", esc(msg.charAt(0).toUpperCase() + msg.slice(1)), back)
            : bigState("red", "x", "Poster generation failed", `Something went wrong while creating your poster.${paid ? ` Your ${cfo.priceCkb} CKB has been returned to your budget.` : ""}`, `${paid ? `<div class="pair"><span>CFO budget<b>${ckb(b.left)}</b></span></div>` : ""}<button class="btn yellow" id="retry-make">${icon("refresh", 16)} Try again</button>`);
    }
    busy = false;
    show();
    toWork();
    document.getElementById("retry-make")?.addEventListener("click", () => { state = ""; void make(body); });
  };
  show();
}

/** SHA-256 of a file in the browser: the file never leaves the device, only its fingerprint is looked up. */
async function sha256(file: File): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return `0x${Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function checkPosterPage() {
  const pick = `<label class="btn yellow" for="file">${icon("folder", 16)} Select image</label><input id="file" type="file" accept="image/png,image/*" hidden>`;
  root().innerHTML = publicPage("", `<section class="wrap narrow check-poster"><div class="card" id="result">
    ${bigState("yellow", "image", "Choose a poster image", "We'll check if this poster is for a Stubb event. The image is never uploaded: your device works out its fingerprint and Stubb looks it up.", pick)}</div>
    <p class="muted small center-t">A poster matches only if it is the exact file the organizer kept. Changing one pixel, cropping or re-saving gives a different fingerprint.</p></section>`);
  const out = document.getElementById("result")!;
  const bindFile = () => {
    const input = document.getElementById("file") as HTMLInputElement;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      out.innerHTML = loading("Checking poster…", "Verifying if this poster matches a Stubb event.", "search");
      try {
        const fp = await sha256(file);
        const r = await api<{ match: boolean; fingerprint: string; event?: string; keptAt?: number; page?: string; size?: string }>(`/posters/check/${fp}`);
        out.innerHTML = (r.match
          ? bigState("green", "check", "Match found!", `<b class="ink">${esc(r.event ?? "")}</b><br>${icon("calendar", 15)} Kept on ${esc(when(r.keptAt!))} (${esc(r.size ?? "")} size)`, `<a class="btn outline" href="${esc(r.page ?? "/")}">Visit event page ${icon("arrow", 16)}</a>`)
          : bigState("red", "alert", "No match found", "This poster doesn't match any poster an organizer kept on Stubb, or it was changed after.", `<p class="soft-pill">${icon("ticket", 16)} Buy tickets only from the event's Stubb page</p>`))
          + `<p class="muted small center-t fp">Fingerprint: <code>${esc(fp)}</code></p><p class="center-t">${pick.replace("Select image", "Check another")}</p>`;
      } catch (e) {
        out.innerHTML = failed((e as Error).message);
      }
      bindFile();
    };
  };
  bindFile();
}

/** The agent CFO: the organizer's rules for what the agent may spend, the money report, and every payment. */
export async function cfoPage([id]: string[]) {
  root().innerHTML = appPage("/app/agent", loading());
  const key = keyFor(id!);
  const path = `/drops/${encodeURIComponent(id!)}/cfo`;
  let d: PublicDrop, c: Cfo;
  try {
    [d, c] = await Promise.all([api<PublicDrop>(`/drops/${encodeURIComponent(id!)}`), api<Cfo>(path, { key })]);
  } catch (e) {
    root().innerHTML = appPage("/app/agent", failed((e as Error).message));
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
    const used = b.total ? Math.min(100, Math.round((b.spent / b.total) * 100)) : 0;
    const status = s.paused ? ["Paused", "yellow", "pause", "Spending is stopped for now."] : s.auto ? ["On", "green", "bot", "The agent manages your marketing."] : ["Off", "gray", "bot", "The agent is not spending."];
    const rule = (k: keyof Cfo["settings"], ic: string, label: string, note: string, unit: string, pre = "") => `<label class="rule">${icon(ic as never, 20)}<span><b>${label}</b><small class="muted">${note}</small></span><span class="rule-in">${pre}<input type="number" min="0" step="1" data-k="${k}" value="${s[k]}" aria-label="${label}"><i>${unit}</i></span></label>`;
    const low = b.total > 0 && b.left === 0 ? bigState("red", "alert", "Budget used up", "Your marketing budget has been fully used. The agent has stopped spending.", `<button class="btn outline sm" data-topup>Raise the budget</button>`)
      : c.report.warn ? bigState("yellow", "alert", "Budget low", esc(c.report.warn), `<button class="btn yellow sm" data-topup>Raise budget</button>`) : "";
    root().innerHTML = appPage("/app/agent", `${wsHead(d, "cfo")}
      ${c.connected ? "" : `<div class="notice soft">${icon("info")} <span>Fiber payments for tools aren't connected on this server, so posters are free here.</span></div>`}
      <div class="cfo-top"><div class="card pad"><div class="cfo-h">${icon("bot", 30)}<div><h2>Agent CFO</h2><p class="muted small">Let your agent manage your marketing spend, inside rules checked in code before every payment. The AI never sees them and can't change them.</p></div></div>
          <label class="toggle-row"><span><b>Let the agent run my marketing</b><small class="muted">It makes your first poster when sales open and a fresh look when sales are slow. Each poster is ${c.priceCkb} CKB.</small></span><span class="switch"><input type="checkbox" id="auto" ${s.auto ? "checked" : ""}><span></span></span></label>
          <button class="btn outline block" id="pause">${icon(s.paused ? "zap" : "pause", 16)} ${s.paused ? "Resume spending" : "Pause all spending"}</button></div>
        <div class="card pad status-card ${status[1]}"><span class="muted small">Agent status</span>${chip(status[0]!, status[1] as never, true)}<small class="muted">${status[3]}</small><hr><span class="muted small">Budget balance</span><b class="big-num">${ckb(b.left)}</b></div></div>
      ${low ? `<div class="card">${low}</div>` : ""}
      <div class="cfo-grid">
        <div class="card pad"><h3>${icon("megaphone", 18)} Marketing budget</h3>
          <div class="trio"><span>Spent<b>${ckb(b.spent)}</b></span><span>Remaining<b>${ckb(b.left)}</b></span><span>Held<b>${ckb(b.held)}</b></span></div>
          <div class="bar"><i style="width:${used}%"></i></div><p class="muted small right">${used}% used</p>
          <div class="pair"><span>${icon("calendar", 15)} Today's spending<b>${ckb(b.today)}</b></span><span>${icon("shield", 15)} Daily limit<b>${ckb(b.dailyLimit)}</b></span></div>
          <h3 class="mt">${icon("ticket", 18)} Ticket money</h3><p class="muted small">Out of the agent's reach: each buyer's payment is a Fiber hold that only their ticket's secret settles.</p>
          <div class="pair"><span>Tickets paid<b>${c.tickets.ticketsPaid.toLocaleString()} / ${c.tickets.total.toLocaleString()}</b></span><span>Paid to you<b>${ckb(c.tickets.paidToYouCkb)}</b></span></div>
          <div class="kv"><span>Refunded to your budget</span><b>${ckb(b.refunded)}</b></div></div>
        <div class="card pad"><h3>${icon("gear", 18)} Spending rules</h3><p class="muted small">Set limits and rules for your agent's marketing spend.</p>
          ${rule("budgetCkb", "wallet", "Marketing budget", "Total budget for posters and marketing", "CKB")}
          ${rule("dailyCkb", "calendar", "Maximum per day", "Resets at 00:00 UTC", "CKB")}
          ${rule("slowSalesPct", "chart", "Slow sales threshold", "Sold, with half the sale's time gone", "%", "&lt;")}
          ${rule("warnBelowCkb", "alert", "Low budget warning", "Get a warning when the budget is low", "CKB", "&lt;")}
          <div class="fixed-rule">${icon("checkCircle", 18)} Fixed rule: Stubb posters only</div>
          <button class="btn yellow block" id="save">Save rules</button></div>
      </div>
      <div class="card pad"><div class="cfo-h">${icon("clock", 26)}<div><h3>Spending log</h3><p class="muted small">Track what the agent has spent and why.</p></div></div>
        ${c.log.length ? `<div class="table-card"><table><thead><tr><th>Date & time</th><th>Actor</th><th>Reason</th><th>Amount</th><th>Status</th></tr></thead><tbody>${c.log.map((x) => `<tr><td>${esc(when(x.at))}</td><td>${x.by === "agent" ? "Agent" : "Organizer"}</td><td>${esc(x.why)}${x.note ? `<br><small class="muted">${esc(x.note)}</small>` : ""}</td><td><b>${ckb(x.ckb)}</b></td><td>${chip(CHARGE[x.state][0], CHARGE[x.state][1], true)}</td></tr>`).join("")}</tbody></table></div>`
          : bigState("yellow", "doc", "Empty log", "No spending activity yet. Every payment the agent or you make for a tool shows here, with why it was made.")}
        <a class="btn outline sm" href="/app/drops/${esc(d.id)}/posters">${star("btn-star")} Open marketing</a></div>
      <div class="card pad restrict"><div class="lock-ic">${icon("lock", 30)}</div><h2>Agent restrictions</h2><p class="muted">The agent follows strict rules to keep your funds safe. It can never:</p>
        <div class="never">${[["wallet", "Touch ticket money (ever)."], ["users", "Pay anyone except Stubb's own tools."], ["chart", "Spend beyond the budget or daily limit."], ["gear", "Change the organizer's rules."]].map(([ic, t]) => `<div>${icon(ic as never, 20)}<span>${t}</span></div>`).join("")}</div></div>`, { rail: moneyRail(c, d), event: sideEvent(d) });
    document.getElementById("pause")!.onclick = () => void save({ paused: !s.paused }, s.paused ? "Spending resumed" : "All spending paused");
    document.getElementById("auto")!.onchange = (ev) => void save({ auto: (ev.target as HTMLInputElement).checked }, (ev.target as HTMLInputElement).checked ? "The agent will run your marketing within these rules" : "The agent won't spend on its own");
    document.getElementById("save")!.onclick = () => {
      const body: Record<string, number> = {};
      document.querySelectorAll<HTMLInputElement>("[data-k]").forEach((i) => (body[i.dataset.k!] = Number(i.value)));
      void save(body, "Rules saved");
    };
    document.querySelectorAll<HTMLElement>("[data-topup]").forEach((x) => (x.onclick = () => { const i = document.querySelector<HTMLInputElement>('[data-k="budgetCkb"]')!; i.scrollIntoView({ behavior: "smooth", block: "center" }); i.focus(); i.select(); }));
  };
  show();
}
