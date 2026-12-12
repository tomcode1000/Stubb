/** The organizer app: dashboard, create a drop, drop management, payouts, settings, and the gate scanner. */
import {
  CURRENCIES, api, clock, currency, download, esc, importOrganizerKeys, keyFor, left, me, money, myDropIds, organizerKeys, rate, removeOrganizerKey, saveOrganizerKey, setCurrency, usdt, when,
  type Currency, type PublicDrop,
} from "./lib.js";
import { maxEntryWindowMs } from "../drop/rules.js";
import { kindLabel, ticketImg } from "./public.js";
import { every, go, onLeave, render, root } from "./router.js";
import { appPage, backLink, chip, copy, empty, failed, icon, loading, phaseChip, toast } from "./ui.js";
type ManageView = Omit<PublicDrop, "entries"> & {
  seedDeadline: number;
  entries: { id: string; state: string; ticketNo?: number; promoter?: string; checkedIn: boolean }[];
  log: { at: number; event: string }[];
  report: { ticketsPaid: number; gross: string; stubbFee: string; promoters: { code: string; ticketsPaid: number; commission: string }[]; organizerNet: string };
  checkedIn: number;
  gateKey: string;
  agent: {
    activity: { at: number; text: string; kind: string }[];
    reminder?: { unclaimed: number; claimBy: number; text: string };
    final?: { outcome: "finished" | "cancelled"; entries: number; sold: number; tickets: number; refunded: number; checkedIn: number; lines: string[] };
  };
};

const manage = (id: string) => api<ManageView>(`/drops/${encodeURIComponent(id)}/manage`, { key: keyFor(id) });
const HELD = new Set(["held", "won", "waitlist", "ticket"]);

/** USDT figures for one drop: held now, paid to the organizer, and kept after Stubb's 2% and promoters. */
function figures(m: ManageView) {
  const total = Number(m.checkout.total), price = Number(m.checkout.ticket);
  const perTicket = m.checkout.guaranteePaidBy === "organizer" ? price - Math.ceil(price * 3) / 100 : price;
  const held = m.entries.filter((e) => HELD.has(e.state)).length * total;
  const paid = m.report.ticketsPaid * perTicket;
  const gross = Number(m.report.gross);
  const kept = gross > 0 ? (paid * Number(m.report.organizerNet)) / gross : 0;
  return { held, paid, kept, perTicket };
}

async function moneyTile(ic: string, label: string, usdtAmount: number) {
  const cur = currency();
  let big = usdt(usdtAmount), small = "";
  try {
    if (cur !== "USD") {
      big = money(usdtAmount * (await rate(cur)).perUsdt, cur);
      small = usdt(usdtAmount);
    }
  } catch { /* USDT only */ }
  return `<div class="tile">${icon(ic as never, 20)}<span>${label}</span><b>${big}</b>${small ? `<small>${small}</small>` : ""}</div>`;
}

const needKeys = (title: string) => empty(title, "Sign in to see your drops, or create your first one.", `<div class="row-btns"><a class="btn yellow" href="/signin?next=${encodeURIComponent(location.pathname)}">Sign in</a><a class="btn outline" href="/app/create">Create a drop</a></div>`);
/** Sends visitors who aren't signed in (and hold no drop keys) to sign in first. */
async function signedInIds(): Promise<string[] | undefined> {
  const { me: m, ids } = await myDropIds();
  if (!m && !ids.length) {
    go(`/signin?next=${encodeURIComponent(location.pathname + location.search)}`, true);
    return undefined;
  }
  return ids;
}

// ---------- 9. dashboard (and the Drops list) ----------

export async function dashboard(_p: string[], _q: URLSearchParams, listOnly = false) {
  const active = listOnly ? "/app/drops" : "/app";
  root().innerHTML = appPage(active, `<div class="app-head"><h1>${listOnly ? "Drops" : "Dashboard"}</h1><a class="btn yellow" href="/app/create">${icon("plus", 16)} Create drop</a></div><div id="dash">${loading()}</div>`);
  const ids = await signedInIds();
  if (!ids) return;
  const out = document.getElementById("dash")!;
  if (!ids.length) return void (out.innerHTML = empty("No drops yet", "Create your first drop: it takes a few minutes.", `<a class="btn yellow" href="/app/create">Create a drop</a>`));
  const all = await Promise.all(ids.map(async (id) => ({ k: { dropId: id, name: organizerKeys().find((x) => x.dropId === id)?.name ?? id }, m: await manage(id).catch((e: Error) => e) })));
  const ok = all.filter((x): x is { k: { dropId: string; name: string }; m: ManageView } => !(x.m instanceof Error));
  const sum = ok.reduce((a, { m }) => { const f = figures(m); return { sold: a.sold + m.report.ticketsPaid, held: a.held + f.held, paid: a.paid + f.paid, kept: a.kept + f.kept }; }, { sold: 0, held: 0, paid: 0, kept: 0 });

  // The most urgent thing to do, if anything.
  const now = Date.now();
  const next = ok.map(({ m }) =>
    m.phase === "open" && now >= m.closesAt ? { m, text: `Stubb is closing entries for <b>${esc(m.name)}</b>` }
    : m.phase === "closed" ? { m, text: `Stubb draws <b>${esc(m.name)}</b> when the next Bitcoin block is mined, usually within 10 minutes` }
    : m.phase === "open" ? { m, text: `Entries for <b>${esc(m.name)}</b> close in ${left(m.closesAt - now)}` }
    : undefined).filter(Boolean)[0];

  const rows = await Promise.all(all.map(async ({ k, m }) => m instanceof Error
    ? `<tr><td><div class="t-cell"><b>${esc(k.name)}</b></div></td><td colspan="3" class="muted">${esc(m.message)}</td><td><a class="icon-btn" href="/app/settings" aria-label="Settings">${icon("dots")}</a></td></tr>`
    : `<tr><td><a class="t-cell" href="/app/drops/${esc(m.id)}">${ticketImg(m.id, "thumb")}<b>${esc(m.name)}</b></a></td><td>${phaseChip(m.phase)}</td><td>${m.report.ticketsPaid.toLocaleString()} / ${m.tickets.toLocaleString()}</td><td>${usdt(figures(m).held)}</td><td><a class="icon-btn" href="/app/drops/${esc(m.id)}" aria-label="Manage ${esc(m.name)}">${icon("dots")}</a></td></tr>`));
  out.innerHTML = `${listOnly ? "" : `<div class="tiles"><div class="tile">${icon("ticket", 20)}<span>Tickets sold</span><b>${sum.sold.toLocaleString()}</b></div>
      ${await moneyTile("wallet", "Money held", sum.held)}${await moneyTile("zap", "Money paid out", sum.paid)}${await moneyTile("chart", "Earned after fees", sum.kept)}</div>
    ${next ? `<div class="next">${icon("clock")}<span>${next.text}</span><a class="btn yellow sm" href="/app/drops/${esc(next.m.id)}">View drop ${icon("arrow", 14)}</a></div>` : ""}
    <h2 class="h-sec">Your drops</h2>`}
    <div class="card table-card"><table><thead><tr><th>Title</th><th>Status</th><th>Tickets sold</th><th>Money held</th><th>Actions</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

// ---------- 10–13. create a drop ----------

interface Draft {
  /** "instant": first come, first served. "draw": a fair draw when demand beats supply. */
  mode: "instant" | "draw";
  name: string; kind: string; date: string; venue: string; city: string;
  tickets: number; cur: Currency; price: number; closes: string; claimHours: number;
  waitlistOn: boolean; waitlist: number; promotersOn: boolean; promoters: { code: string; pct: number }[];
  guaranteePaidBy: "buyer" | "organizer";
  /** A look for the AI background, and the checked art once painted ("" = the theme's own art). */
  style: string; art: string;
}
const inDays = (d: number) => { const t = new Date(Date.now() + d * 86_400_000); t.setMinutes(0, 0, 0); return new Date(t.getTime() - t.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const fresh = (): Draft => ({ mode: "instant", name: "", kind: "party", date: inDays(14), venue: "", city: "", tickets: 50, cur: currency(), price: 0, closes: inDays(2), claimHours: 24, waitlistOn: false, waitlist: 5, promotersOn: false, promoters: [], guaranteePaidBy: "buyer", style: "", art: "" });
const loadDraft = (): Draft => { try { return { ...fresh(), ...JSON.parse(sessionStorage.getItem("stubb.draft") ?? "{}") }; } catch { return fresh(); } };
const saveDraft = (d: Draft) => sessionStorage.setItem("stubb.draft", JSON.stringify(d));
/** What Stubb asked the organizer to check, after it drafted from their message. */
const agentNotes = (): string[] => { try { return JSON.parse(sessionStorage.getItem("stubb.agentNotes") ?? "[]"); } catch { return []; } };
type AgentDraft = Pick<Draft, "mode" | "name" | "kind" | "date" | "venue" | "city" | "tickets" | "cur" | "price" | "closes" | "claimHours" | "guaranteePaidBy" | "style"> & { waitlist: number };
const notesCard = (title: string) => { const n = agentNotes(); return n.length ? `<div class="notice soft agent-notes">${icon("sparkle", 16)}<div><b>${title}</b><ul>${n.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div>` : ""; };
const ticketDate = (v: string) => (v ? new Date(v).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "Date");
const ticketVenue = (d: Draft) => [d.venue.trim(), d.city.trim()].filter(Boolean).join(", ");
const KINDS = ["party", "owambe", "rave", "concert", "jazz", "conference"];

async function priceUsdt(d: Draft): Promise<{ usdt: string; asOf: number } | undefined> {
  if (!(d.price > 0)) return undefined;
  const r = await rate(d.cur);
  return { usdt: (Math.ceil((d.price / r.perUsdt) * 100 - 1e-6) / 100).toFixed(2), asOf: r.asOf };
}
const previewFields = (d: Draft, price?: string) => ({ kind: d.kind, name: d.name || "Your event", date: ticketDate(d.date), venue: ticketVenue(d) || "Venue", price: price ? `$${price}` : "Price" });
const previewUrl = (d: Draft, price?: string) => `/api/preview.svg?${new URLSearchParams(previewFields(d, price))}`;
/** Shows the draft's ticket in each [data-pv] image: with its painted background when it has one. */
async function showPreviews(d: Draft) {
  const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("img[data-pv]"));
  if (!d.art) return imgs.forEach((i) => (i.src = previewUrl(d, i.dataset.price || undefined)));
  for (const i of imgs) {
    try {
      const r = await api<{ svg: string }>("/studio/preview", { body: { ...previewFields(d, i.dataset.price || undefined), art: d.art } });
      i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svg)}`;
    } catch {
      i.src = previewUrl(d, i.dataset.price || undefined);
    }
  }
}

export async function createDrop(_p: string[], q: URLSearchParams) {
  // Selling needs an account: sign in (or create one) first, then come straight back here.
  if (!(await me())) return go(`/signin?mode=create&next=${encodeURIComponent(location.pathname + location.search)}`, true);
  const step = Math.min(4, Math.max(1, Number(q.get("step") ?? 1)));
  const d = loadDraft();
  const bar = `<div class="stepbar">${[1, 2, 3, 4].map((i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}<span>Step ${step} of 4</span></div>`;
  const head = (title: string, sub: string) => `${backLink(step === 1 ? "/app" : `/app/create?step=${step - 1}`)}<h1>${title}</h1><p class="muted">${sub}</p>${bar}`;
  const count = (name: keyof Draft, max: number) => `<small class="count" data-for="${name}">${String(d[name] ?? "").length}/${max}</small>`;
  const next = (label = "Next step") => `<div class="wiz-foot"><button class="btn yellow" id="next">${label} ${icon("arrow", 16)}</button></div>`;
  const preview = (price?: string) => `<div class="preview-panel"><span class="muted small">Live preview</span><img id="pv" class="tix" data-pv data-price="${price ?? ""}" src="${previewUrl(d, price)}" alt="Ticket preview"></div>`;
  let body = "";

  if (step === 1) {
    const ask = `<div class="card pad agent-ask"><div class="agent-head">${icon("sparkle", 20)}<div><b>Ask the Stubb agent</b><p class="muted small">Tell the Stubb agent about your event in one message. It sets up the sale for you to check. It never publishes or touches money.</p></div></div>
      <textarea id="ask" maxlength="600" rows="2" aria-label="Your event in one message" placeholder="Owambe at Eko Hotel, Dec 28, 300 tickets at ₦15,000"></textarea>
      <div class="row-btns"><button class="btn dark sm" id="ask-go">${icon("sparkle", 14)} Draft it</button><small class="muted" id="ask-state"></small></div></div>`;
    body = `${head("Event details", "Tell us about your event.")}${ask}${notesCard("The Stubb agent filled this in. Please check:")}<div class="wiz"><form class="wiz-form" id="f">
      <label>Event name *<input name="name" maxlength="40" required value="${esc(d.name)}" placeholder="Detty Beach Night">${count("name", 40)}</label>
      <div class="row3"><label>Category *<select name="kind">${KINDS.map((k) => `<option value="${k}" ${k === d.kind ? "selected" : ""}>${kindLabel(k)}</option>`).join("")}</select></label>
      <label>Event date *<input name="date" type="datetime-local" required value="${esc(d.date)}"></label>
      <label>Venue *<input name="venue" required maxlength="28" value="${esc(d.venue)}" placeholder="Landmark Beach"></label></div>
      <label>City *<input name="city" required maxlength="20" value="${esc(d.city)}" placeholder="Lagos"></label>
      <p class="hint">${icon("info", 14)} Your ticket prints the name, date, venue and city, so each has a length limit.</p></form>
      ${preview()}</div>${next()}`;
  } else if (step === 2) {
    body = `${head("Design your ticket", "Choose a style for your ticket.")}<div class="wiz"><div><div class="themes">${KINDS.map((k) => `<button class="theme ${k === d.kind ? "on" : ""}" data-kind="${k}"><img src="${previewUrl({ ...d, kind: k })}" alt=""><span>${kindLabel(k)}${k === d.kind ? icon("checkCircle", 16) : ""}</span></button>`).join("")}</div>
      <div class="card pad paint"><div class="agent-head">${icon("sparkle", 20)}<div><b>Background art ${chip("Optional", "gray")}</b><p class="muted small">Describe a look and Stubb paints the background in your theme's colours. The event details, barcode and stamp stay the same.</p></div></div>
        <div class="paint-row"><input id="style" maxlength="120" value="${esc(d.style)}" placeholder="Aso-ebi fabric folds, gold and purple" aria-label="Background style"><button class="btn dark sm" id="paint">${icon("sparkle", 14)} ${d.art ? "Paint again" : "Paint it"}</button>${d.art ? `<button class="btn outline sm" id="unpaint">Use the theme's art</button>` : ""}</div>
        <small class="muted" id="paint-state">${d.art ? "Your ticket uses this painted background." : ""}</small></div></div>
      ${preview()}</div>${next()}`;
  } else if (step === 3) {
    const inst = d.mode === "instant";
    body = `${head("Sale settings", "Set up your ticket sales.")}<div class="wiz"><form class="wiz-form" id="f">
      <fieldset class="sale-type"><legend>How tickets sell</legend>
        <label class="pick ${inst ? "on" : ""}"><input type="radio" name="mode" value="instant" ${inst ? "checked" : ""}><b>First come, first served</b><span>Buyers get their ticket the moment they pay. For most events.</span></label>
        <label class="pick ${inst ? "" : "on"}"><input type="radio" name="mode" value="draw" ${inst ? "" : "checked"}><b>Fair draw</b><span>Everyone enters, a verifiable draw picks the winners, everyone else gets every coin back. For events that will sell out.</span></label></fieldset>
      <div class="row2"><label>Total tickets *<input name="tickets" type="number" min="1" max="10000" required value="${d.tickets}"></label>
      <label>${inst ? "Sales end" : "Entries close"} <span class="tip" title="${inst ? "When unsold tickets come off sale." : "When the entry window ends and the draw can run."}">${icon("info", 14)}</span><input name="closes" type="datetime-local" required value="${esc(d.closes)}"></label></div>
      <div class="row2"><label>Ticket price *<span class="price-in"><select name="cur">${CURRENCIES.map((c) => `<option ${c === d.cur ? "selected" : ""}>${c}</option>`).join("")}</select><input name="price" type="number" min="0" step="any" required value="${d.price || ""}" placeholder="20000"></span><small id="usdt" class="muted"></small></label>
      <label>Claim window <span class="tip" title="${inst ? "How long a buyer has to claim their ticket after paying. Unclaimed payments go back to them." : "How long winners have to claim their ticket."}">${icon("info", 14)}</span><select name="claimHours">${[6, 12, 24, 48, 72].map((h) => `<option value="${h}" ${h === d.claimHours ? "selected" : ""}>${h} hours after ${inst ? "buying" : "the draw"}</option>`).join("")}</select></label></div>
      ${inst ? "" : `<label class="switch"><input type="checkbox" name="waitlistOn" ${d.waitlistOn ? "checked" : ""}><span></span><b>Enable waitlist</b></label>
      <p class="hint indent">If a winner doesn't claim, the next person in the draw gets the seat.</p>
      <label class="indent ${d.waitlistOn ? "" : "hide"}" id="wl">Waitlist size<input name="waitlist" type="number" min="0" max="10000" value="${d.waitlist}"></label>`}
      <label class="switch"><input type="checkbox" name="promotersOn" ${d.promotersOn ? "checked" : ""}><span></span><b>Share promoter links</b></label>
      <p class="hint indent">Give promoters a link to promote your drop.</p>
      <div class="indent ${d.promotersOn ? "" : "hide"}" id="pr">${(d.promoters.length ? d.promoters : [{ code: "", pct: 5 }]).map((p, i) => `<div class="row2 promo"><label>Link code<input data-p="code" data-i="${i}" value="${esc(p.code)}" placeholder="djtobi" pattern="[a-z0-9-]{2,24}"></label><label>Commission %<input data-p="pct" data-i="${i}" type="number" min="0" max="20" step="0.5" value="${p.pct}"></label></div>`).join("")}<button type="button" class="btn outline sm" id="addp">${icon("plus", 14)} Add promoter</button></div>
      </form><aside class="side-card"><div class="promo-card">${icon("megaphone", 36)}<p>Promoter links help you get more entries from your community.</p></div>
      <div class="cap-card">${icon("info", 16)}<p>${inst ? "<b>Up to 64 payments held at a time.</b> Each payment channel holds 64 payments until buyers claim. Keep tickets at 64 or fewer." : "<b>Up to 64 entries at a time.</b> Each payment channel holds 64 entries while the draw is pending. Entries past that are turned away, so keep tickets well under it for a fair draw."}</p></div></aside></div>${next()}`;
  } else {
    const p = await priceUsdt(d).catch(() => undefined);
    const price = Number(p?.usdt ?? 0);
    const guarantee = Math.ceil(price * 3) / 100;
    const perTicket = d.guaranteePaidBy === "organizer" ? price - guarantee : price;
    const youGet = d.tickets * perTicket * 0.98;
    const inst = d.mode === "instant";
    body = `${head("Review & publish", "Check your details before going live.")}${notesCard("The Stubb agent drafted this sale. Before you publish, check:")}<div class="wiz review">
      <div class="card pad"><h3>Event summary</h3><div class="sum">${`<img class="tix" data-pv data-price="${p?.usdt ?? ""}" src="${previewUrl(d, p?.usdt)}" alt="">`}<div><b>${esc(d.name)}</b>${chip(kindLabel(d.kind), "yellow")}<p class="meta">${icon("calendar", 14)} ${esc(ticketDate(d.date))}</p><p class="meta">${icon("pin", 14)} ${esc(ticketVenue(d))}</p></div></div>
        <div class="kv"><span>How tickets sell</span><b>${inst ? "First come, first served" : "Fair draw"}</b></div>
        <div class="kv"><span>Total tickets</span><b>${d.tickets.toLocaleString()}</b></div>
        <div class="kv"><span>Ticket price</span><b>${money(d.price, d.cur)} <small>${usdt(price)}, ${p ? `rate as of ${clock(p.asOf)}` : "rate loading"}</small></b></div>
        <div class="kv"><span>${inst ? "Sales end" : "Entries close"}</span><b>${esc(when(new Date(d.closes).getTime()))}</b></div>
        <div class="kv"><span>Platform fee (2%)</span><b>${usdt(d.tickets * perTicket * 0.02)}</b></div>
        <div class="kv"><span>Ticket guarantee (3%)</span><b><span class="seg"><button data-g="buyer" class="${d.guaranteePaidBy === "buyer" ? "on" : ""}">Buyers pay it</button><button data-g="organizer" class="${d.guaranteePaidBy === "organizer" ? "on" : ""}">I'll cover it</button></span></b></div>
        <p class="muted small">${d.guaranteePaidBy === "buyer" ? `Buyers pay ${usdt(price + guarantee)}: ${usdt(price)} + ${usdt(guarantee)} guarantee, ${inst ? "returned in full if the sale is cancelled before they get their ticket." : "all returned if they don't win."}` : `Buyers pay exactly ${usdt(price)}; you receive ${usdt(perTicket)} a ticket.`}</p>
        <div class="kv total"><span>You'll receive if every ticket sells</span><b>${usdt(youGet)}</b></div></div>
      <aside>${inst ? `<div class="card pad commit">${icon("shieldCheck", 34)}<div><b>Nobody goes first</b><p class="muted small">Tickets go in order of payment. Each payment is held, not paid out, until the buyer claims their ticket. If they never get it, every coin goes back to them.</p></div></div>` : `<div class="card pad commit">${icon("shieldCheck", 34)}<div><b>Security commitment</b><p class="muted small">A fair draw anyone can check. A secret seed is locked in when you publish. After entries close, Stubb reveals it and draws with the first Bitcoin block mined after the close, usually within 10 minutes.</p></div></div>
        <div class="card pad"><span class="muted small">Seed commitment</span><code>Locked in when you publish</code></div>`}
        <button class="btn yellow block lg" id="publish">${icon("rocket")} Publish drop</button></aside></div>`;
  }
  root().innerHTML = appPage("/app/create", `<div class="wizard">${body}</div>`);

  const f = document.getElementById("f") as HTMLFormElement | null;
  const read = () => {
    if (!f) return;
    for (const el of Array.from(f.elements) as HTMLInputElement[]) {
      if (!el.name || (el.type === "radio" && !el.checked)) continue;
      const k = el.name as keyof Draft;
      (d as unknown as Record<string, unknown>)[k] = el.type === "checkbox" ? el.checked : el.type === "number" || k === "claimHours" ? Number(el.value) : el.value;
    }
    const ps = Array.from(f.querySelectorAll<HTMLInputElement>("[data-p]"));
    if (ps.length) d.promoters = ps.filter((x) => x.dataset.p === "code").map((x) => ({ code: x.value.trim().toLowerCase(), pct: Number(ps.find((y) => y.dataset.p === "pct" && y.dataset.i === x.dataset.i)?.value ?? 0) }));
    saveDraft(d);
  };
  let pvTimer = 0;
  const refresh = async () => {
    f?.querySelectorAll<HTMLElement>(".count").forEach((c) => (c.textContent = `${String(d[c.dataset.for as keyof Draft] ?? "").length}/40`));
    document.getElementById("wl")?.classList.toggle("hide", !d.waitlistOn);
    document.getElementById("pr")?.classList.toggle("hide", !d.promotersOn);
    const u = document.getElementById("usdt");
    if (u) {
      try {
        const p = await priceUsdt(d);
        u.textContent = p ? `= ${usdt(p.usdt)} at the rate as of ${clock(p.asOf)}. Fixed at publish, so every buyer pays the same.` : "";
      } catch {
        u.textContent = "Rate unavailable right now: try USD.";
      }
    }
    clearTimeout(pvTimer);
    pvTimer = window.setTimeout(() => void showPreviews(d), 250);
  };
  if (f) {
    f.oninput = (ev) => { read(); if ((ev.target as HTMLInputElement).name === "mode") return void render(); void refresh(); };
    void refresh();
  }
  const asked = sessionStorage.getItem("stubb.ask");
  const askBox = document.getElementById("ask") as HTMLTextAreaElement | null;
  if (asked && askBox) { askBox.value = asked; sessionStorage.removeItem("stubb.ask"); askBox.focus(); }
  document.getElementById("ask-go")?.addEventListener("click", async (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    const message = (document.getElementById("ask") as HTMLTextAreaElement).value.trim();
    if (!message) return toast("Tell the Stubb agent about your event first", "err");
    if (!(await me())) {
      toast("Sign in to ask the Stubb agent: your draft is kept");
      return go(`/signin?next=${encodeURIComponent("/app/create")}`);
    }
    b.disabled = true;
    const state = document.getElementById("ask-state")!;
    state.textContent = "The Stubb agent is reading your message…";
    try {
      const r = await api<{ draft: AgentDraft; notes: string[] }>("/agent/draft", { body: { message, offsetMin: -new Date().getTimezoneOffset(), cur: currency() } });
      const { waitlist, ...fields } = r.draft;
      Object.assign(d, { mode: "instant" }, fields, { waitlistOn: waitlist > 0, waitlist: waitlist || d.waitlist });
      saveDraft(d);
      sessionStorage.setItem("stubb.agentNotes", JSON.stringify(r.notes));
      toast("The Stubb agent filled in your sale. Check each step, then publish.");
      void render();
    } catch (e) {
      state.textContent = "";
      toast((e as Error).message, "err");
      b.disabled = false;
    }
  });
  document.getElementById("addp")?.addEventListener("click", () => { read(); d.promoters.push({ code: "", pct: 5 }); saveDraft(d); void render(); });
  document.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach((b) => (b.onclick = () => {
    if (d.art && d.kind !== b.dataset.kind) toast("Background cleared: it was painted in the other theme's colours. Paint it again if you like.");
    if (d.kind !== b.dataset.kind) d.art = "";
    d.kind = b.dataset.kind!; saveDraft(d); void render();
  }));
  void showPreviews(d);
  document.getElementById("paint")?.addEventListener("click", async (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    const style = (document.getElementById("style") as HTMLInputElement).value.trim();
    if (!style) return toast("Describe a look first, like \"neon grid, sound waves\"", "err");
    if (!(await me())) {
      toast("Sign in to paint a background: your draft is kept");
      return go(`/signin?next=${encodeURIComponent("/app/create?step=2")}`);
    }
    b.disabled = true;
    const state = document.getElementById("paint-state")!;
    state.textContent = "Painting… this takes a few seconds.";
    try {
      const r = await api<{ art: string }>("/studio/art", { body: { kind: d.kind, brief: style } });
      Object.assign(d, { style, art: r.art });
      saveDraft(d);
      toast("Background painted");
      void render();
    } catch (e) {
      state.textContent = "";
      toast((e as Error).message, "err");
      b.disabled = false;
    }
  });
  document.getElementById("unpaint")?.addEventListener("click", () => { d.art = ""; saveDraft(d); void render(); });
  document.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => (b.onclick = () => { d.guaranteePaidBy = b.dataset.g as Draft["guaranteePaidBy"]; saveDraft(d); void render(); }));
  document.getElementById("next")?.addEventListener("click", () => {
    read();
    if (f && !f.reportValidity()) return;
    if (step === 1 && ticketVenue(d).length > 40) return toast("Venue and city together must fit 40 characters", "err");
    if (step === 3) {
      const mins = Math.round((new Date(d.closes).getTime() - Date.now()) / 60_000);
      const wl = d.mode === "draw" && d.waitlistOn && d.waitlist > 0;
      const maxMins = Math.floor(maxEntryWindowMs(d.claimHours * 3_600_000, wl) / 60_000);
      if (mins < 2 || mins > maxMins) return toast(`${d.mode === "instant" ? "Sales must end" : "Entries must close"} between 2 minutes and ${Math.floor(maxMins / 144) / 10} days from now. With a ${d.claimHours} hour claim window${wl ? " and a waitlist" : ""}, a payment can't be held longer than that.`, "err");
      if (!(d.price > 0)) return toast("Set a ticket price", "err");
    }
    go(`/app/create?step=${step + 1}`);
  });
  document.getElementById("publish")?.addEventListener("click", async (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    if (!(await me())) {
      toast("Sign in to publish: your draft is kept");
      return go(`/signin?next=${encodeURIComponent("/app/create?step=4")}`);
    }
    b.disabled = true;
    try {
      const p = await priceUsdt(d);
      if (!p) throw new Error("Set a ticket price first");
      const promoters = d.promotersOn ? Object.fromEntries(d.promoters.filter((x) => x.code).map((x) => [x.code, Math.round(x.pct * 100)])) : {};
      const res = await api<{ drop: PublicDrop; organizerKey: string; gateKey: string }>("/drops", { body: {
        mode: d.mode, name: d.name.trim(), kind: d.kind, priceUsdt: p.usdt, tickets: d.tickets, guaranteePaidBy: d.guaranteePaidBy,
        entryWindowMinutes: Math.round((new Date(d.closes).getTime() - Date.now()) / 60_000), claimWindowHours: d.claimHours,
        waitlist: d.mode === "draw" && d.waitlistOn ? d.waitlist : 0, promoters, date: ticketDate(d.date), venue: ticketVenue(d), ...(d.art ? { art: d.art } : {}),
      } });
      saveOrganizerKey({ dropId: res.drop.id, name: res.drop.name, key: res.organizerKey, at: Date.now() });
      sessionStorage.removeItem("stubb.draft");
      sessionStorage.removeItem("stubb.agentNotes");
      published(res.drop, res.organizerKey, res.gateKey);
    } catch (e) {
      toast((e as Error).message, "err");
      b.disabled = false;
    }
  });
}

const gateLink = (id: string, gateKey: string) => `${location.origin}/gate/${encodeURIComponent(id)}#k=${gateKey}`;

function published(dp: PublicDrop, key: string, gk: string) {
  const link = `${location.origin}/d/${dp.id}`;
  root().innerHTML = appPage("/app/create", `<div class="wizard center-col"><div class="state"><div class="res-ic green">${icon("check", 40)}</div><h1>Your drop is live</h1><p class="muted">${esc(dp.name)} is open for entries until ${esc(when(dp.closesAt))}.</p></div>
    <div class="card pad"><div class="kv"><span>Share link</span><code>${esc(link)}</code><button class="icon-btn" data-copy="${esc(link)}" aria-label="Copy link">${icon("copy")}</button></div>
      <div class="kv"><span>Gate staff link</span><code>${esc(gateLink(dp.id, gk))}</code><button class="icon-btn" data-copy="${esc(gateLink(dp.id, gk))}" aria-label="Copy gate link">${icon("copy")}</button></div>
      <p class="muted small">Door staff can admit tickets with this link and do nothing else.</p>
      <div class="kv"><span>Backup drop key</span><code>${esc(key)}</code><button class="icon-btn" data-copy="${esc(key)}" aria-label="Copy key">${icon("copy")}</button></div>
      <div class="notice warn">${icon("alert")} Your account manages this drop. Keep this backup key somewhere safe: it opens this drop if you lose your passkey. Never give it to door staff.</div>
      <div class="kv"><span>Seed commitment</span><code>${esc(dp.seedCommitment)}</code></div></div>
    <div class="row-btns"><a class="btn yellow" href="/app/drops/${esc(dp.id)}">Manage drop</a><a class="btn outline" href="/d/${esc(dp.id)}">View public page ${icon("external", 14)}</a></div></div>`);
  document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!)));
}

// ---------- 14. drop management ----------

const ENTRY_TONE: Record<string, Parameters<typeof chip>[1]> = { held: "yellow", won: "yellow", ticket: "yellow", paid: "green", waitlist: "purple", lost: "gray", refunded: "gray", expired: "red", unpaid: "gray", invoiced: "gray" };
const ENTRY_LABEL: Record<string, string> = { invoiced: "Paying", held: "Held", won: "Won", ticket: "Won", paid: "Paid", waitlist: "Waitlist", lost: "Refunded", refunded: "Refunded", expired: "Expired", unpaid: "Not paid" };

export async function manageDrop([id]: string[]) {
  root().innerHTML = appPage("/app/drops", loading());
  const key = keyFor(id!);
  const show = async () => {
    let m: ManageView;
    try {
      m = await manage(id!);
    } catch (e) {
      root().innerHTML = appPage("/app/drops", (e as { status?: number }).status === 401 ? needKeys("Sign in to manage this drop") : failed((e as Error).message));
      return;
    }
    const f = figures(m), now = Date.now();
    const count = (states: string[]) => m.entries.filter((e) => states.includes(e.state)).length;
    const paidN = m.report.ticketsPaid;
    const pct = m.tickets ? Math.round((paidN / m.tickets) * 100) : 0;
    const inst = m.mode === "instant";
    const canClose = !inst && m.phase === "open" && now >= m.closesAt;
    const scroll = (document.querySelector(".app-main") as HTMLElement | null)?.scrollTop ?? 0;
    root().innerHTML = appPage("/app/drops", `
      <div class="mg-head">${backLink("/app/drops")}<div class="mg-title"><h1>${esc(m.name)}</h1>${phaseChip(m.phase)}</div>
        <p class="meta">${icon("calendar", 15)} ${esc(m.date ?? when(m.closesAt))}${m.venue ? ` <span class="dot">•</span> ${icon("pin", 15)} ${esc(m.venue)}` : ""}</p>
        <div class="row-btns"><a class="btn outline sm" href="/d/${esc(m.id)}" target="_blank" rel="noopener">View public page ${icon("external", 14)}</a><a class="btn yellow sm" href="/app/drops/${esc(m.id)}/posters">${icon("sparkle", 14)} Make a poster</a><a class="btn dark sm" href="/app/drops/${esc(m.id)}/cfo">${icon("wallet", 14)} Agent CFO</a></div></div>
      ${m.agent.reminder ? `<div class="notice soft">${icon("clock")} <span>${esc(m.agent.reminder.text)} Window ends ${esc(when(m.agent.reminder.claimBy))}.</span></div>` : ""}
      ${m.phase === "closed" ? `<div class="notice soft">${icon("clock")} <span>Entries are closed. Stubb draws as soon as Bitcoin block ${m.drawBlock ? `#${m.drawBlock.toLocaleString()}` : ""} is mined, usually within 10 minutes. If the draw can't happen by ${esc(clock(m.seedDeadline))}, the drop is cancelled and everyone is refunded.</span></div>` : ""}
      <div class="mg-top"><div class="tiles four">
        <div class="tile">${icon("clock", 20)}<b>${m.phase === "open" ? left(m.closesAt - now) : "Closed"}</b><span>${m.phase === "open" ? "Ends in" : "Entries"}</span></div>
        ${inst ? `<div class="tile">${icon("users", 20)}<b>${(m.sold ?? 0).toLocaleString()}</b><span>Sold</span></div>
        <div class="tile">${icon("ticket", 20)}<b>${m.tickets.toLocaleString()}</b><span>Tickets</span></div>
        <div class="tile">${icon("chart", 20)}<b>${(m.left ?? 0).toLocaleString()}</b><span>Left</span></div></div>
        <div class="mg-actions">
          <a class="btn dark block" href="/gate/${esc(m.id)}">${icon("scan", 16)} Gate scanner</a>
          <p class="muted small">${m.phase === "open" ? `First come, first served. Buyers get their ticket as soon as they pay. Stubb ends sales at ${esc(when(m.closesAt))}.` : ""}</p>` : `<div class="tile">${icon("users", 20)}<b>${m.entries.filter((e) => e.state !== "invoiced" && e.state !== "unpaid").length.toLocaleString()}</b><span>Entries</span></div>
        <div class="tile">${icon("ticket", 20)}<b>${m.tickets.toLocaleString()}</b><span>Tickets</span></div>
        <div class="tile">${icon("chart", 20)}<b>${esc(m.odds.replace("every entry wins", "Everyone"))}</b><span>Odds</span></div></div>
        <div class="mg-actions">
          <button class="btn outline block" id="close" ${canClose ? "" : "disabled"}>Close now</button>
          <button class="btn yellow block" id="draw" ${m.phase === "closed" ? "" : "disabled"}>Draw now</button>
          ${m.phase === "drawn" || m.phase === "done" ? `<a class="btn dark block" href="/gate/${esc(m.id)}">${icon("scan", 16)} Gate scanner</a>` : `<p class="muted small">${m.phase === "open" ? (canClose ? "The entry window has ended." : `You can close entries at ${esc(when(m.closesAt))}.`) : ""}</p>`}`}</div></div>
      <div class="mg-grid">
        <div class="card pad"><h3>Sale progress</h3><div class="bar"><i style="width:${pct}%"></i></div><p class="muted small">${paidN.toLocaleString()} / ${m.tickets.toLocaleString()} tickets paid · ${pct}%</p>
          <div class="hold">${icon("wallet")}<span>Funds in hold<br><b>${usdt(f.held)}</b></span></div></div>
        <div class="card pad"><h3>Latest entries</h3>${m.entries.length ? `<ul class="entries">${m.entries.slice(-6).reverse().map((e) => `<li><span class="av">${esc(e.id.slice(0, 2).toUpperCase())}</span><code>${esc(e.id)}…</code>${chip(inst && (e.state === "won" || e.state === "ticket") ? "Sold" : ENTRY_LABEL[e.state] ?? e.state, ENTRY_TONE[e.state] ?? "gray")}${e.checkedIn ? chip("In", "blue") : ""}</li>`).join("")}</ul>` : `<p class="muted small">No entries yet. Share your link.</p>`}</div>
        <div class="card pad"><h3>Settlement summary</h3>
          <div class="kv"><span>${inst ? "Sold, not claimed" : "Won, not claimed"}</span><b>${count(["won", "ticket"])}</b></div><div class="kv"><span>Paid</span><b>${count(["paid"])}</b></div>
          <div class="kv"><span>Waiting</span><b>${count(["held", "waitlist"])}</b></div><div class="kv"><span>Refunded</span><b>${count(["lost", "refunded", "expired"])}</b></div>
          <div class="kv"><span>Checked in</span><b>${m.checkedIn}</b></div></div></div>
      <div class="mg-grid two">
        <div class="card pad"><h3>Earnings</h3>
          <div class="kv"><span>Tickets paid</span><b>${paidN}</b></div><div class="kv"><span>Total sales</span><b>${usdt(f.paid)}</b></div>
          <div class="kv"><span>Stubb fee (2%)</span><b>${usdt(f.paid * 0.02)}</b></div>
          ${m.report.promoters.map((p) => `<div class="kv"><span>${esc(p.code)} (${p.ticketsPaid} tickets)</span><b>${usdt(Number(p.commission) && Number(m.report.gross) ? (f.paid * Number(p.commission)) / Number(m.report.gross) : 0)}</b></div>`).join("")}
          <div class="kv total"><span>What you keep</span><b>${usdt(f.kept)}</b></div></div>
        <div class="card pad"><h3>Promoter links</h3>${m.promoters.length ? m.promoters.map((p) => { const link = `${location.origin}/d/${m.id}?p=${p}`; return `<div class="kv"><span>${esc(p)}</span><button class="btn outline sm" data-copy="${esc(link)}">${icon("copy", 14)} Copy link</button></div>`; }).join("") : `<p class="muted small">No promoter links on this drop.</p>`}
          <h3 class="mt">Gate staff link</h3><p class="muted small">Door staff can admit tickets with it and do nothing else.</p><button class="btn outline sm" data-copy="${esc(gateLink(m.id, m.gateKey))}">${icon("copy", 14)} Copy gate link</button>
          <h3 class="mt">Waitlist</h3><p class="muted small">${inst ? "No waitlist: in a first come, first served sale, an unclaimed ticket goes back on sale." : m.waitlist ? `${m.waitlist} seats on the waitlist${m.draw ? `; ${m.draw.waitlist.length} people waiting` : ""}.` : "No waitlist on this drop."}</p></div></div>
      ${agentCard(m)}
      <div class="card pad"><div class="row-between"><h3>Audit log</h3>${inst ? "" : `<a class="ul small" href="/verify?drop=${esc(m.id)}">Verify the draw</a>`}</div>
        <ul class="log">${m.log.slice().reverse().map((l) => `<li><i></i><time>${esc(clock(l.at))}</time><span>${esc(l.event)}</span></li>`).join("")}</ul></div>`);
    (document.querySelector(".app-main") as HTMLElement | null)?.scrollTo(0, scroll);
    document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!, "Link copied")));
    const act = (btnId: string, path: string, done: string) => document.getElementById(btnId)?.addEventListener("click", async (ev) => {
      (ev.currentTarget as HTMLButtonElement).disabled = true;
      try {
        await api(`/drops/${encodeURIComponent(m.id)}/${path}`, { method: "POST", body: {}, ...(key ? { key } : {}) });
        toast(done);
      } catch (e) {
        toast((e as Error).message, "err");
      }
      await show();
    });
    act("close", "close", "Entries closed. The entry list is frozen.");
    act("draw", "draw", "Drawn. Winners' tickets are being made.");
  };
  await show();
  every(6000, () => void show());
}

/** The agent's card: the final report once the drop ends, and what Stubb did, newest first. */
function agentCard(m: ManageView): string {
  const f = m.agent.final, money = figures(m);
  const report = f ? `<div class="agent-report"><h4>${f.outcome === "finished" ? "Final report" : "Sale cancelled"}</h4>
      <div class="tiles four"><div class="tile"><b>${f.sold.toLocaleString()} / ${f.tickets.toLocaleString()}</b><span>Sold</span></div><div class="tile"><b>${f.refunded.toLocaleString()}</b><span>Refunded</span></div>
      <div class="tile"><b>${f.checkedIn.toLocaleString()}</b><span>Checked in</span></div><div class="tile"><b>${usdt(money.kept)}</b><span>Yours after fees</span></div></div>
      <ul class="agent-lines">${f.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>` : "";
  const feed = m.agent.activity.slice().reverse().map((a) => `<li class="ak-${esc(a.kind)}"><i></i><time>${esc(clock(a.at))}</time><span>${esc(a.text)}</span></li>`).join("");
  return `<div class="card pad agent-card"><div class="row-between"><h3>${icon("sparkle", 18)} Stubb is running this sale</h3><span class="muted small">It closes, draws, refunds and pays out by the rules. It can't move money on its own.</span></div>
    ${report}<ul class="log agent-feed">${feed || `<li><i></i><span>Waiting for the first entry.</span></li>`}</ul></div>`;
}

// ---------- 15. payouts ----------

export async function payouts() {
  root().innerHTML = appPage("/app/payouts", `<div class="app-head"><div><h1>Payouts</h1><p class="muted">Each buyer's claim pays you over Fiber, in RUSD (testnet: CKB), at that moment.</p></div></div><div id="po">${loading()}</div>`);
  const ids = await signedInIds();
  if (!ids) return;
  const out = document.getElementById("po")!;
  const ms = (await Promise.all(ids.map((id) => manage(id).catch(() => undefined)))).filter((m): m is ManageView => !!m);
  if (!ms.length) return void (out.innerHTML = empty("No payouts yet", "Payouts appear here as winners claim their tickets.", `<a class="btn yellow" href="/app/create">Create a drop</a>`));
  const t = ms.reduce((a, m) => { const f = figures(m); return { paid: a.paid + f.paid, held: a.held + f.held, kept: a.kept + f.kept }; }, { paid: 0, held: 0, kept: 0 });
  const events = ms.flatMap((m) => m.log.filter((l) => /claimed and paid/.test(l.event)).map((l) => ({ m, l }))).sort((a, b) => b.l.at - a.l.at).slice(0, 12);
  out.innerHTML = `<div class="tiles three">${await moneyTile("checkCircle", "Total paid out", t.paid)}${await moneyTile("lock", "Money held in open drops", t.held)}${await moneyTile("chart", "Yours after fees", t.kept)}</div>
    <div class="card pad"><h3>Payment capacity</h3><p class="muted small">Each payment channel holds up to 64 entries while a draw is pending.</p>
      <div class="cap-grid">${ms.map((m) => { const n = m.entries.filter((e) => e.state !== "unpaid").length; const full = n >= m.maxEntries; return `<div class="cap">${icon("zap", 18)}<b>${esc(m.name)}</b><span>${n} / ${m.maxEntries}</span>${chip(m.phase === "open" ? (full ? "Full" : "Available") : "Closed", full ? "red" : m.phase === "open" ? "green" : "gray", true)}</div>`; }).join("")}</div></div>
    <div class="card pad"><h3>Recent payouts</h3>${events.length ? `<ul class="tx-list">${events.map(({ m, l }) => `<li><span class="tx-ic">${icon("arrow", 16)}</span><div><b>${esc(l.event.replace(/^ticket (\d+) claimed and paid$/, "Ticket #$1 claimed"))}</b><span class="muted small">${esc(m.name)} · ${esc(when(l.at))}</span></div><b class="good">+ ${usdt(figures(m).perTicket)}</b></li>`).join("")}</ul>` : `<p class="muted small">Payouts appear here as winners claim their tickets.</p>`}</div>`;
}

// ---------- 16. settings ----------

export async function settings() {
  const keys = organizerKeys();
  const account = (await me())?.account;
  root().innerHTML = appPage("/app/settings", `<div class="app-head"><h1>Settings</h1></div>
    <div class="settings-grid"><div><div class="card pad"><h3>Organizer account</h3>${account
      ? `<div class="acct"><span class="av big">${esc(account.name.slice(0, 2).toUpperCase())}</span><div><b>${esc(account.name)}</b><span class="muted small">Signed in with a passkey on this device</span></div><button class="btn outline sm" id="out">${icon("logout", 14)} Sign out</button></div>`
      : `<p class="muted">You're not signed in.</p><a class="btn yellow sm" href="/signin?next=/app/settings">Sign in</a>`}</div>
    <div class="card pad"><h3>Backup drop keys on this device</h3><p class="muted small">Each drop also has its own key, a backup if you lose your passkey. Anyone with a key can manage that drop.</p>
      ${keys.length ? `<ul class="keys">${keys.map((k) => `<li><div><b>${esc(k.name)}</b><span class="muted small">${esc(k.dropId)} · added ${esc(when(k.at))}</span></div><button class="btn outline sm" data-copy="${esc(k.key)}">${icon("copy", 14)} Copy key</button><button class="icon-btn" data-remove="${esc(k.dropId)}" aria-label="Remove ${esc(k.name)}">${icon("trash")}</button></li>`).join("")}</ul>` : `<p class="muted">No keys yet.</p>`}
      <div class="row-btns"><button class="btn yellow sm" id="export" ${keys.length ? "" : "disabled"}>${icon("download", 14)} Export keys</button><label class="btn outline sm">${icon("upload", 14)} Import keys<input type="file" accept="application/json" id="import" hidden></label><a class="btn outline sm" href="/signin?mode=key">${icon("key", 14)} Add a key</a></div></div></div>
      <div><div class="card pad"><h3>Currency</h3><p class="muted small">Prices show in dollars with this currency beside them.</p><select id="cur2">${CURRENCIES.map((c) => `<option ${c === currency() ? "selected" : ""}>${c}</option>`).join("")}</select></div>
      <div class="notice soft">${icon("lock")}<div><b>Your keys stay on this device</b><br>They're only sent to Stubb to prove it's you when you manage a drop. Export a copy before clearing your browser.</div></div></div></div>`);
  document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!, "Key copied")));
  document.querySelectorAll<HTMLElement>("[data-remove]").forEach((b) => (b.onclick = () => {
    if (!confirm("Remove this key from this device? Without a copy you can't manage the drop.")) return;
    removeOrganizerKey(b.dataset.remove!);
    void settings();
  }));
  document.getElementById("export")?.addEventListener("click", () => download("stubb-organizer-keys.json", organizerKeys()));
  document.getElementById("out")?.addEventListener("click", async () => {
    await api("/auth/logout", { body: {} });
    toast("Signed out");
    go("/");
  });
  (document.getElementById("import") as HTMLInputElement).onchange = async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      toast(`Imported ${importOrganizerKeys(JSON.parse(await file.text()))} keys`);
      void settings();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  (document.getElementById("cur2") as HTMLSelectElement).onchange = (ev) => { setCurrency((ev.target as HTMLSelectElement).value as Currency); toast("Currency saved"); };
}

// ---------- 22. gate scanner ----------

export async function gate([id]: string[]) {
  // Door staff open a link with the gate-only key after "#k=" (a fragment is never sent to the server or in referrers).
  const fromLink = new URLSearchParams(location.hash.slice(1)).get("k");
  if (fromLink) {
    sessionStorage.setItem(`stubb.gate.${id}`, fromLink);
    history.replaceState(null, "", location.pathname);
  }
  const key = sessionStorage.getItem(`stubb.gate.${id}`) ?? keyFor(id!);
  let name = "", admitted = 0, busy = false;
  root().innerHTML = `<div class="gate"><header class="gate-head"><a class="back light" href="/app/drops/${esc(id!)}">${icon("back", 18)}</a><span class="gate-logo">${icon("ticket", 16)} <b id="gname">Gate</b></span><span class="gate-count" id="gcount">0 in</span></header>
    <div class="cam"><video id="cam" playsinline muted></video><div class="corners"></div><p class="cam-msg" id="cmsg">Starting the camera…</p></div>
    <form class="gate-manual" id="manual"><input name="code" placeholder="Or paste a ticket code" autocomplete="off" aria-label="Ticket code"><button class="btn yellow">Check</button></form>
    <div class="gate-result hide" id="res"></div></div>`;
  const auth = key ? { key } : {};
  const refresh = async () => { try { const m = await api<{ name: string; checkedIn: number }>(`/drops/${encodeURIComponent(id!)}/gate`, auth); name = m.name; admitted = m.checkedIn; document.getElementById("gname")!.textContent = m.name; document.getElementById("gcount")!.textContent = `${admitted} in`; } catch { /* keep scanning */ } };
  await refresh();
  if (!name) {
    root().innerHTML = appPage("/app/drops", empty("This scanner isn't unlocked", "Open the gate staff link the organizer shared, or sign in as the organizer.", `<a class="btn yellow" href="/signin?next=${encodeURIComponent(location.pathname)}">Sign in</a>`));
    return;
  }
  const res = document.getElementById("res")!;
  const check = async (code: string) => {
    if (busy) return;
    busy = true;
    try {
      const r = await api<{ admitted: boolean; ticketNo?: number; reason?: string }>(`/drops/${encodeURIComponent(id!)}/checkin`, { body: { code }, ...auth });
      const used = !r.admitted && /already used/.test(r.reason ?? "");
      res.className = `gate-result ${r.admitted ? "valid" : used ? "used" : "invalid"}`;
      res.innerHTML = `<div class="gr-ic">${icon(r.admitted ? "check" : used ? "alert" : "x", 48)}</div><h2>${r.admitted ? "Valid ticket" : used ? "Already used" : "Invalid ticket"}</h2>
        <p>${r.admitted ? `${esc(name)}<br>#${r.ticketNo} · 1 entry` : esc(r.reason ?? "This ticket is not valid.")}</p><button class="btn ${r.admitted ? "yellow" : "outline"}" id="again">${r.admitted ? "Next guest" : "Try again"}</button>`;
      if (r.admitted) await refresh();
    } catch (e) {
      res.className = "gate-result invalid";
      res.innerHTML = `<div class="gr-ic">${icon("x", 48)}</div><h2>Invalid ticket</h2><p>${esc((e as Error).message)}</p><button class="btn outline" id="again">Try again</button>`;
    }
    document.getElementById("again")!.onclick = () => { res.className = "gate-result hide"; busy = false; };
  };
  (document.getElementById("manual") as HTMLFormElement).onsubmit = (ev) => {
    ev.preventDefault();
    const v = String(new FormData(ev.target as HTMLFormElement).get("code") ?? "").trim();
    if (v) void check(v);
  };
  const msg = document.getElementById("cmsg")!;
  const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    onLeave(() => stream.getTracks().forEach((t) => t.stop()));
    const video = document.getElementById("cam") as HTMLVideoElement;
    video.srcObject = stream;
    await video.play();
    if (!Detector) {
      msg.textContent = "This browser can't read codes from the camera. Paste the code below, or use Chrome on Android.";
      return;
    }
    msg.textContent = "Point at the guest's ticket code";
    const det = new Detector({ formats: ["qr_code"] });
    every(350, async () => {
      if (busy || video.readyState < 2) return;
      const [hit] = await det.detect(video).catch(() => []);
      if (hit?.rawValue.startsWith("stubb1:")) void check(hit.rawValue);
    });
  } catch {
    msg.textContent = "No camera access. Paste the ticket code below.";
  }
}
