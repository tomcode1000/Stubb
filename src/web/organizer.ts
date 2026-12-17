/** The organizer app: home, events, create an event with the agent, the event workspace (overview, tickets, door), payouts, settings, and the gate scanner. */
import {
  CURRENCIES, api, clock, currency, download, equiv, esc, importOrganizerKeys, keyFor, left, me, myDropIds, organizerKeys, rate, removeOrganizerKey, saveOrganizerKey, setCurrency, usdt, when,
  type Currency, type PublicDrop,
} from "./lib.js";
import { maxEntryWindowMs } from "../drop/rules.js";
import { kindLabel, ticketImg } from "./public.js";
import { every, go, onLeave, render, root } from "./router.js";
import { bindMic, micButton } from "./voice.js";
import { askFor, fitSaid } from "./chat.js";
import {
  agentFace, appPage, bigState, chip, copy, empty, failed, icon, loading, phaseChip, rail, railCard, salesChart, sideEvent, star, toast, wsHead,
  type RailItem,
} from "./ui.js";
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

/** Dollar figures for one event: held now, paid to the organizer, and kept after Stubb's 2% and promoters. */
function figures(m: ManageView) {
  const total = Number(m.checkout.total), price = Number(m.checkout.ticket);
  const perTicket = m.checkout.guaranteePaidBy === "organizer" ? price - Math.ceil(price * 3) / 100 : price;
  const held = m.entries.filter((e) => HELD.has(e.state)).length * total;
  const paid = m.report.ticketsPaid * perTicket;
  const gross = Number(m.report.gross);
  const kept = gross > 0 ? (paid * Number(m.report.organizerNet)) / gross : 0;
  return { held, paid, kept, perTicket };
}
/** When each ticket was claimed and paid, from the event's log. */
const paidTimes = (m: ManageView) => m.log.filter((l) => /claimed and paid$/.test(l.event)).map((l) => l.at);

/** A tile with dollars big and the CKB and local equivalents small. */
async function moneyTile(ic: string, label: string, usd: number) {
  return `<div class="tile">${icon(ic as never, 20)}<span>${label}</span><b>${usdt(usd)}</b><small>${esc(await equiv(usd))}</small></div>`;
}
const numTile = (ic: string, label: string, value: string) => `<div class="tile">${icon(ic as never, 20)}<span>${label}</span><b>${value}</b></div>`;

const needKeys = (title: string) => empty(title, "Sign in to see your events, or create your first one.", `<div class="row-btns"><a class="btn yellow" href="/signin?next=${encodeURIComponent(location.pathname)}">Sign in</a><a class="btn outline" href="/app/create">Create an event</a></div>`);
/** Sends visitors who aren't signed in (and hold no event keys) to sign in first. */
async function signedInIds(): Promise<string[] | undefined> {
  const { me: m, ids } = await myDropIds();
  if (!m && !ids.length) {
    go(`/signin?next=${encodeURIComponent(location.pathname + location.search)}`, true);
    return undefined;
  }
  return ids;
}

/** The most urgent thing for an event, if anything. */
function nextFor(m: ManageView): { title: string; text: string } | undefined {
  const now = Date.now();
  if (m.phase === "open" && now >= m.closesAt) return { title: "Closing", text: `Stubb is ${m.mode === "instant" ? "ending sales" : "closing entries"} for ${m.name}.` };
  if (m.phase === "closed") return { title: "Draw next", text: `Stubb draws ${m.name} when the next Bitcoin block is mined, usually within 10 minutes.` };
  if (m.agent.reminder) return { title: "Claims due", text: m.agent.reminder.text };
  if (m.phase === "open") return { title: "Promote your event", text: `${m.mode === "instant" ? "Sales end" : "Entries close"} in ${left(m.closesAt - now)}. A poster helps you reach more people.` };
  return undefined;
}

// ---------- home (the dashboard) and the events list ----------

export async function dashboard(_p: string[], _q: URLSearchParams, listOnly = false) {
  const active = listOnly ? "/app/drops" : "/app";
  const name = (await me())?.account.name.split(/\s+/)[0];
  root().innerHTML = appPage(active, `<div class="app-head"><div><h1>${listOnly ? "Events" : `Welcome back${name ? `, ${esc(name)}` : ""}!`}</h1><p class="muted">${listOnly ? "Every event you run on Stubb." : "Here's your event overview."}</p></div><a class="btn yellow" href="/app/create">${icon("plus", 16)} Create event</a></div><div id="dash">${loading("Loading your events…", "Fetching your events and sales.", "calendar")}</div>`);
  const ids = await signedInIds();
  if (!ids) return;
  const out = document.getElementById("dash")!;
  if (!ids.length) return void (out.innerHTML = bigState("yellow", "chart", "Your event overview will appear here", "Create an event and start selling to see your sales, money and what the agent did.", `<a class="btn yellow" href="/app/create">Create your event ${icon("arrow", 16)}</a>`));
  const all = await Promise.all(ids.map(async (id) => ({ k: { dropId: id, name: organizerKeys().find((x) => x.dropId === id)?.name ?? id }, m: await manage(id).catch((e: Error) => e) })));
  const ok = all.filter((x): x is { k: { dropId: string; name: string }; m: ManageView } => !(x.m instanceof Error));
  const sum = ok.reduce((a, { m }) => { const f = figures(m); return { sold: a.sold + m.report.ticketsPaid, held: a.held + f.held, paid: a.paid + f.paid, kept: a.kept + f.kept, inn: a.inn + m.checkedIn }; }, { sold: 0, held: 0, paid: 0, kept: 0, inn: 0 });
  const next = ok.map(({ m }) => ({ m, n: nextFor(m) })).find((x) => x.n);
  const rows = all.map(({ k, m }) => m instanceof Error
    ? `<tr><td><div class="t-cell"><b>${esc(k.name)}</b></div></td><td colspan="3" class="muted">${esc(m.message)}</td><td><a class="icon-btn" href="/app/settings" aria-label="Settings">${icon("dots")}</a></td></tr>`
    : `<tr><td><a class="t-cell" href="/app/drops/${esc(m.id)}">${ticketImg(m.id, "thumb")}<span><b>${esc(m.name)}</b><small class="muted">${esc(m.date ?? when(m.closesAt))}</small></span></a></td><td>${phaseChip(m.phase)}</td><td>${m.report.ticketsPaid.toLocaleString()} / ${m.tickets.toLocaleString()}</td><td>${usdt(figures(m).held)}</td><td><a class="btn outline sm" href="/app/drops/${esc(m.id)}">Open</a></td></tr>`);
  const since = Math.min(...ok.map(({ m }) => m.opensAt), Date.now());
  out.innerHTML = `${listOnly ? "" : `<div class="tiles">${numTile("ticket", "Tickets sold", sum.sold.toLocaleString())}
      ${await moneyTile("wallet", "Total revenue", sum.paid)}${numTile("users", "Checked in", sum.inn.toLocaleString())}${await moneyTile("clock", "Money held", sum.held)}</div>
    ${next ? `<div class="next">${star("next-star")}<span><b>${esc(next.n!.title)}.</b> ${esc(next.n!.text)}</span><a class="btn yellow sm" href="/app/drops/${esc(next.m.id)}">Open event ${icon("arrow", 14)}</a></div>` : ""}
    <div class="card pad"><div class="row-between"><h3>Sales trend</h3><span class="muted small">Tickets claimed and paid</span></div>${salesChart(ok.flatMap(({ m }) => paidTimes(m)), since)}</div>
    <h2 class="h-sec mt">Your events</h2>`}
    <div class="card table-card"><table><thead><tr><th>Event</th><th>Status</th><th>Tickets sold</th><th>Money held</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

/** Marketing and Agent in the sidebar: straight to the event when there is one, else a choice. */
export async function pickEvent(target: "posters" | "cfo") {
  const active = target === "posters" ? "/app/marketing" : "/app/agent";
  root().innerHTML = appPage(active, loading());
  const ids = await signedInIds();
  if (!ids) return;
  if (ids.length === 1) return go(`/app/drops/${encodeURIComponent(ids[0]!)}/${target}`, true);
  const ds = (await Promise.all(ids.map((id) => api<PublicDrop>(`/drops/${encodeURIComponent(id)}`).catch(() => undefined)))).filter((d): d is PublicDrop => !!d);
  root().innerHTML = appPage(active, `<div class="app-head"><div><h1>${target === "posters" ? "Marketing" : "Agent CFO"}</h1><p class="muted">Choose an event.</p></div></div>
    ${ds.length ? `<div class="pick-grid">${ds.map((d) => `<a class="card pick-event" href="/app/drops/${esc(d.id)}/${target}">${ticketImg(d.id)}<b>${esc(d.name)}</b>${phaseChip(d.phase)}</a>`).join("")}</div>` : bigState("yellow", "calendar", "No events yet", "Create your first event, then come back to market it.", `<a class="btn yellow" href="/app/create">Create your event ${icon("arrow", 16)}</a>`)}`);
}

// ---------- create an event: the agent fills it in, four steps, then review ----------

interface Draft {
  /** "instant": first come, first served. "draw": a fair draw when demand beats supply. */
  mode: "instant" | "draw";
  name: string; kind: string; date: string; venue: string; city: string;
  tickets: number; cur: Currency | "CKB"; price: number; closes: string; claimHours: number;
  waitlistOn: boolean; waitlist: number; promotersOn: boolean; promoters: { code: string; pct: number }[];
  guaranteePaidBy: "buyer" | "organizer";
  /** A look for the AI background, and the checked art once painted ("" = the theme's own art). */
  style: string; art: string;
}
const inDays = (d: number) => { const t = new Date(Date.now() + d * 86_400_000); t.setMinutes(0, 0, 0); return new Date(t.getTime() - t.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const fresh = (): Draft => ({ mode: "instant", name: "", kind: "party", date: inDays(14), venue: "", city: "", tickets: 50, cur: "USD", price: 0, closes: inDays(2), claimHours: 24, waitlistOn: false, waitlist: 5, promotersOn: false, promoters: [], guaranteePaidBy: "buyer", style: "", art: "" });
const loadDraft = (): Draft => { try { return { ...fresh(), ...JSON.parse(sessionStorage.getItem("stubb.draft") ?? "{}") }; } catch { return fresh(); } };
const saveDraft = (d: Draft) => sessionStorage.setItem("stubb.draft", JSON.stringify(d));
/** What Stubb asked the organizer to check, after it drafted from their message. */
const agentNotes = (): string[] => { try { return JSON.parse(sessionStorage.getItem("stubb.agentNotes") ?? "[]"); } catch { return []; } };
const agentFilled = () => sessionStorage.getItem("stubb.agentFilled") === "1";
type AgentDraft = Pick<Draft, "mode" | "name" | "kind" | "date" | "venue" | "city" | "tickets" | "price" | "closes" | "claimHours" | "guaranteePaidBy" | "style"> & { cur: Currency; waitlist: number };
const ticketDate = (v: string) => (v ? new Date(v).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "Date");
const ticketVenue = (d: Draft) => [d.venue.trim(), d.city.trim()].filter(Boolean).join(", ");
const KINDS = ["party", "owambe", "rave", "concert", "jazz", "conference"];
const STEPS = ["Details", "Sale Type", "Price", "Ticket Look"];

async function priceUsdt(d: Draft): Promise<{ usdt: string; asOf: number } | undefined> {
  if (!(d.price > 0)) return undefined;
  const r = await rate(d.cur as Currency); // "CKB" is served by the same rates API: CKB per dollar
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

/** The agent rail on the create page: what the agent filled in, and its notes. */
function createRail(d: Draft, step: number, p?: { usdt: string }): string {
  const items: RailItem[] = [];
  if (agentFilled()) {
    if (d.name) items.push({ tone: "green", title: "Event name added", text: d.name });
    items.push({ tone: "green", title: "Category selected", text: kindLabel(d.kind) });
    if (d.date) items.push({ tone: "green", title: "Date set", text: ticketDate(d.date) });
    if (ticketVenue(d)) items.push({ tone: "green", title: "Venue set", text: ticketVenue(d) });
  }
  if (step >= 2) items.push({ tone: "green", title: "Sale type selected", text: d.mode === "instant" ? "Standard sale" : "Draw" });
  if (step >= 3 && p) items.push({ tone: "green", title: "Price set", text: `${usdt(p.usdt)} a ticket` });
  if (!items.length) items.push({ tone: "blue", title: "Ready to help", text: "Tell me about your event, and I'll fill in the details." });
  const notes = agentNotes().map((n) => railCard("info", "Agent note", n)).join("");
  return rail(items, `${notes}${railCard("info", "You can edit any information anytime.", "Nothing is published until you press Publish.")}`);
}

const stepper = (step: number) => `<ol class="stepper">${STEPS.map((s, i) => `<li class="${i + 1 < step ? "done" : i + 1 === step ? "now" : ""}"><b>${i + 1 < step ? icon("check", 14) : i + 1}</b><span>${s}</span></li>`).join(`<li class="sep" aria-hidden="true"></li>`)}</ol>`;
const filledMark = () => (agentFilled() ? ` <em class="by-agent">${star("tiny-star")} filled by the agent</em>` : "");

type ChatTurn = { who: "bot" | "me"; text: string; err?: boolean };
type ChatState = { turns: ChatTurn[]; said: string[]; stage: "greet" | "describe" | "more" | "done" | "manual" };
const CHAT_KEY = "stubb.agentChat";
const loadChat = (): ChatState | undefined => { try { return JSON.parse(sessionStorage.getItem(CHAT_KEY) ?? "null") ?? undefined; } catch { return undefined; } };
const saveChat = (c: ChatState) => sessionStorage.setItem(CHAT_KEY, JSON.stringify(c));
/** A bubble's text: safe HTML, "- " lines as a list. */
const bubble = (t: string) => {
  const out: string[] = []; let list: string[] = [];
  const flush = () => { if (list.length) out.push(`<ul>${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`); list = []; };
  for (const line of t.split("\n")) { const m = /^- (.*)$/.exec(line); if (m) { list.push(m[1]!); continue; } flush(); if (line.trim()) out.push(`<p>${esc(line)}</p>`); }
  flush();
  return out.join("");
};
/** The setup agent as a conversation, above the form on step 1. The chat is kept for this tab. */
function agentChat(box: HTMLElement, d: Draft, name?: string) {
  const hi = `Hi${name ? ` ${name}` : ""}! I'm the Stubb agent. Are you looking to create an event?`;
  let c: ChatState = loadChat() ?? { turns: [{ who: "bot", text: hi }], said: [], stage: "greet" };
  let busy = false;
  const bot = (text: string, err = false) => c.turns.push({ who: "bot", text, ...(err ? { err } : {}) });
  const quick: Record<ChatState["stage"], [string, string][]> = {
    greet: [["yes", "Yes, let's create one"], ["manual", "I'll fill the form myself"]],
    describe: [], more: [],
    done: [["next", "Looks good, next step"], ["change", "Change something"]],
    manual: [["yes", "Actually, help me set it up"]],
  };
  const draw = () => {
    const open = c.stage === "describe" || c.stage === "more" || c.stage === "done";
    box.innerHTML = `<div class="card agent-chat"><header>${agentFace(44)}<div><b>Stubb agent</b><small><i class="dot"></i> Sets up your event. It never publishes or touches money.</small></div>
        <button class="ask-icon" data-chat-reset aria-label="Start over" title="Start over">${icon("refresh", 18)}</button></header>
      <div class="chat-body" aria-live="polite">${c.turns.map((t) => `<div class="ask-msg ${t.who === "me" ? "me" : "bot"}${t.err ? " err" : ""}">${t.who === "me" ? `<p>${esc(t.text)}</p>` : bubble(t.text)}</div>`).join("")}
        ${busy ? `<div class="ask-msg bot typing" aria-label="The agent is setting things up"><i></i><i></i><i></i></div>` : ""}
        ${!busy && quick[c.stage].length ? `<div class="chat-quick">${quick[c.stage].map(([k, l]) => `<button data-quick="${k}">${l}</button>`).join("")}</div>` : ""}</div>
      ${open ? `<form class="ask-form chat-form"><textarea id="chat-in" rows="1" maxlength="400" aria-label="Your answer" placeholder="${c.stage === "describe" ? "e.g. Afrobeats night at Eko Hotel, Lagos, Dec 28 at 8pm, 200 tickets at $12" : "Type your answer…"}" ${busy ? "disabled" : ""}></textarea>${micButton()}<button class="ask-send" aria-label="Send" ${busy ? "disabled" : ""}>${icon("arrow", 18)}</button></form>` : ""}</div>`;
    const body = box.querySelector(".chat-body")!;
    body.scrollTop = body.scrollHeight;
    requestAnimationFrame(() => (body.scrollTop = body.scrollHeight));
    const input = box.querySelector<HTMLTextAreaElement>("#chat-in");
    if (input) {
      bindMic(box.querySelector("[data-mic]"), input);
      input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input.value); } };
      box.querySelector("form")!.onsubmit = (e) => { e.preventDefault(); void send(input.value); };
      if (!busy && document.activeElement === document.body) input.focus({ preventScroll: true });
    }
  };
  const send = async (text: string, retry = false) => {
    text = text.trim();
    if (busy || (!text && !retry)) return;
    if (!retry) {
      c.turns.push({ who: "me", text });
      c.said.push(c.stage === "done" ? `Change: ${text}` : text);
    }
    busy = true; saveChat(c); draw();
    try {
      const r = await api<{ draft: AgentDraft; notes: string[] }>("/agent/draft", { body: { message: fitSaid(c.said), offsetMin: -new Date().getTimezoneOffset(), cur: "USD" } });
      const { waitlist, ...fields } = r.draft;
      Object.assign(d, { mode: "instant" }, fields, { waitlistOn: waitlist > 0, waitlist: waitlist || d.waitlist });
      saveDraft(d);
      sessionStorage.setItem("stubb.agentNotes", JSON.stringify(r.notes));
      sessionStorage.setItem("stubb.agentFilled", "1");
      bot(`Done! I filled in the form below:\n- Name: ${d.name}\n- Category: ${kindLabel(d.kind)}\n- When: ${ticketDate(d.date)}\n- Where: ${ticketVenue(d)}\n- Tickets: ${d.tickets.toLocaleString()}, ${d.mode === "instant" ? "first come, first served" : "fair draw"}\n- Price: ${d.cur === "USD" ? usdt(d.price) : `${d.price} ${d.cur}`} a ticket\nCheck it, and tell me if anything should change.`);
      for (const n of r.notes) bot(n);
      c.stage = "done";
      busy = false; saveChat(c);
      void render(); // the form below shows the new details
      return;
    } catch (e) {
      const msg = (e as Error).message;
      if (/^Tell Stubb /.test(msg)) { bot(askFor(msg)); c.stage = c.stage === "done" ? "done" : "more"; }
      else { bot(`Sorry, I couldn't set that up. ${msg}`, true); c.turns.push({ who: "bot", text: "Try again, change your message, or fill the form yourself." }); }
    }
    busy = false; saveChat(c); draw();
  };
  box.addEventListener("click", (e) => {
    const t = e.target as Element;
    if (t.closest("[data-chat-reset]")) { c = { turns: [{ who: "bot", text: hi }], said: [], stage: "greet" }; for (const k of ["stubb.agentFilled", "stubb.agentNotes"]) sessionStorage.removeItem(k); saveChat(c); return void render(); } // the rail drops the last draft's notes
    const q = t.closest<HTMLElement>("[data-quick]")?.dataset.quick;
    if (!q) return;
    const label = quick[c.stage].find(([k]) => k === q)?.[1];
    if (label) c.turns.push({ who: "me", text: label });
    if (q === "yes") { bot("Great! Tell me about it: what it's called, when and where, how many tickets and the price. Type it, or tap the mic and say it however you like."); c.stage = "describe"; }
    else if (q === "manual") { bot("No problem. The form is right below. I'm here if you change your mind."); c.stage = "manual"; document.getElementById("f")?.scrollIntoView({ behavior: "smooth" }); }
    else if (q === "change") { bot("Sure. What should I change?"); }
    else if (q === "next") { saveChat(c); return void (document.getElementById("next") as HTMLButtonElement | null)?.click(); }
    saveChat(c); draw();
  });
  draw();
  // From the landing page: the visitor already described the event there.
  const fromLanding = sessionStorage.getItem("stubb.ask");
  sessionStorage.removeItem("stubb.ask");
  if (fromLanding && !/^\s*[[{]/.test(fromLanding) && fromLanding.length <= 600) { if (c.stage === "greet") { c.turns.push({ who: "me", text: "Yes, let's create one" }); c.stage = "describe"; } void send(fromLanding); }
}

export async function createDrop(_p: string[], q: URLSearchParams) {
  // Selling needs an account: sign in (or create one) first, then come straight back here.
  const who = await me();
  if (!who) return go(`/signin?mode=create&next=${encodeURIComponent(location.pathname + location.search)}`, true);
  const step = Math.min(5, Math.max(1, Number(q.get("step") ?? 1)));
  const d = loadDraft();
  const back = (label = "Back") => `<a class="btn outline" href="${step === 1 ? "/app" : `/app/create?step=${step - 1}`}">${icon("back", 16)} ${label}</a>`;
  const foot = (label: string) => `<div class="wiz-foot">${back()}<button class="btn yellow" id="next">${label} ${icon("arrow", 16)}</button></div>`;
  const count = (name: keyof Draft, max: number) => `<small class="count" data-for="${name}">${String(d[name] ?? "").length}/${max}</small>`;
  const p = step >= 3 ? await priceUsdt(d).catch(() => undefined) : undefined;
  let body = "";

  if (step === 1) {
    body = `${stepper(1)}<div id="agent-box"></div>
      <form class="wiz-form" id="f"><h2>Event Details</h2><p class="muted">Let's start with the basics about your event.</p>
      <label>Event name *${filledMark()}<input name="name" maxlength="40" required value="${esc(d.name)}" placeholder="Lagos Music Festival">${count("name", 40)}</label>
      <div class="row2"><label>Category *<select name="kind">${KINDS.map((k) => `<option value="${k}" ${k === d.kind ? "selected" : ""}>${kindLabel(k)}</option>`).join("")}</select></label>
      <label>Date & time *<input name="date" type="datetime-local" required value="${esc(d.date)}"></label></div>
      <div class="row2"><label>Venue *<input name="venue" required maxlength="28" value="${esc(d.venue)}" placeholder="Eko Convention Centre"></label>
      <label>City *<input name="city" required maxlength="20" value="${esc(d.city)}" placeholder="Lagos"></label></div>
      <p class="hint">${icon("info", 14)} Your ticket prints the name, date, venue and city, so each has a length limit.</p>
      ${foot("Next: Sale Type")}</form>`;
  } else if (step === 2) {
    const inst = d.mode === "instant";
    body = `${stepper(2)}<form class="wiz-form" id="f"><h2>Sale Type</h2><p class="muted">Choose how you want to sell tickets.</p>
      <fieldset class="sale-type"><legend class="sr">How tickets sell</legend>
        <label class="pick ${inst ? "on" : ""}"><input type="radio" name="mode" value="instant" ${inst ? "checked" : ""}>${icon("zap", 26)}<b>Standard Sale</b><span>Sell tickets directly to your audience. First come, first served.</span></label>
        <label class="pick ${inst ? "" : "on"}"><input type="radio" name="mode" value="draw" ${inst ? "" : "checked"}>${icon("dice", 26)}<b>Draw</b><span>Everyone enters; a fair draw picks the winners and everyone else gets every coin back.</span></label></fieldset>
      <div class="notice soft">${icon("info", 16)} <span>A standard sale suits most events. Pick a draw only if you expect to sell out.</span></div>
      <div class="row2"><label>Total tickets *<input name="tickets" type="number" min="1" max="10000" required value="${d.tickets}"></label>
      <label>${inst ? "Sales end" : "Entries close"} <span class="tip" title="${inst ? "When unsold tickets come off sale." : "When the entry window ends and the draw can run."}">${icon("info", 14)}</span><input name="closes" type="datetime-local" required value="${esc(d.closes)}"></label></div>
      <label>Claim window <span class="tip" title="${inst ? "How long a buyer has to claim their ticket after paying. Unclaimed payments go back to them." : "How long winners have to claim their ticket."}">${icon("info", 14)}</span><select name="claimHours">${[6, 12, 24, 48, 72].map((h) => `<option value="${h}" ${h === d.claimHours ? "selected" : ""}>${h} hours after ${inst ? "buying" : "the draw"}</option>`).join("")}</select></label>
      ${inst ? "" : `<label class="switch"><input type="checkbox" name="waitlistOn" ${d.waitlistOn ? "checked" : ""}><span></span><b>Enable waitlist</b></label>
      <p class="hint indent">If a winner doesn't claim, the next person in the draw gets the seat.</p>
      <label class="indent ${d.waitlistOn ? "" : "hide"}" id="wl">Waitlist size<input name="waitlist" type="number" min="0" max="10000" value="${d.waitlist}"></label>`}
      <label class="switch"><input type="checkbox" name="promotersOn" ${d.promotersOn ? "checked" : ""}><span></span><b>Share promoter links</b></label>
      <p class="hint indent">Give promoters their own link and a commission on each ticket they sell.</p>
      <div class="indent ${d.promotersOn ? "" : "hide"}" id="pr">${(d.promoters.length ? d.promoters : [{ code: "", pct: 5 }]).map((x, i) => `<div class="row2 promo"><label>Link code<input data-p="code" data-i="${i}" value="${esc(x.code)}" placeholder="djtobi" pattern="[a-z0-9-]{2,24}"></label><label>Commission %<input data-p="pct" data-i="${i}" type="number" min="0" max="20" step="0.5" value="${x.pct}"></label></div>`).join("")}<button type="button" class="btn outline sm" id="addp">${icon("plus", 14)} Add promoter</button></div>
      <div class="cap-card">${icon("info", 16)}<p>${inst ? "<b>Up to 64 payments held at a time.</b> Each payment channel holds 64 payments until buyers claim. Keep tickets at 64 or fewer." : "<b>Up to 64 entries at a time.</b> Each payment channel holds 64 entries while the draw is pending. Entries past that are turned away, so keep tickets well under it for a fair draw."}</p></div>
      ${foot("Next: Price")}</form>`;
  } else if (step === 3) {
    const curs = ["USD", "CKB", ...(d.cur === "USD" || d.cur === "CKB" ? [] : [d.cur])];
    body = `${stepper(3)}<form class="wiz-form" id="f"><h2>Price</h2><p class="muted">Set the ticket price for your event.</p>
      <label>Ticket price *<span class="price-in"><input name="price" type="number" min="0" step="any" required value="${d.price || ""}" placeholder="50"><select name="cur">${curs.map((c) => `<option ${c === d.cur ? "selected" : ""}>${c}</option>`).join("")}</select></span></label>
      <div id="breakdown" class="breakdown"></div>
      <div class="notice soft">${icon("info", 16)} <span>The price is fixed in dollars when you publish, so every buyer pays the same. Buyers pay in CKB at the live rate.</span></div>
      ${foot("Next: Ticket Look")}</form>`;
  } else if (step === 4) {
    body = `${stepper(4)}<div class="look"><div class="wiz-form"><h2>Choose a ticket theme</h2><p class="muted">Pick a design, or describe your own background.</p>
        <div class="themes">${KINDS.map((k) => `<button class="theme ${k === d.kind ? "on" : ""}" data-kind="${k}"><img src="${previewUrl({ ...d, kind: k })}" alt=""><span>${kindLabel(k)}${k === d.kind ? icon("checkCircle", 16) : ""}</span></button>`).join("")}</div>
        <div class="paint-row">${star("btn-star")}<input id="style" maxlength="120" value="${esc(d.style)}" placeholder="Describe a background (optional)" aria-label="Background style"><button class="btn outline sm" id="paint">${icon("refresh", 14)} ${d.art ? "Paint again" : "Paint it"}</button>${d.art ? `<button class="btn outline sm" id="unpaint">Use the theme's art</button>` : ""}</div>
        <small class="muted" id="paint-state">${d.art ? "Your ticket uses this painted background. The event details, barcode and stamp stay the same." : "The agent paints only the background, in your theme's colours."}</small></div>
      <div class="preview-panel"><b>Live preview</b><img class="tix" data-pv data-price="${p?.usdt ?? ""}" src="${previewUrl(d, p?.usdt)}" alt="Ticket preview"></div></div>
      <div class="wiz-foot">${back()}<button class="btn yellow" id="next">Keep theme ${icon("arrow", 16)}</button></div>`;
  } else {
    const price = Number(p?.usdt ?? 0);
    const guarantee = Math.ceil(price * 3) / 100;
    const perTicket = d.guaranteePaidBy === "organizer" ? price - guarantee : price;
    const youGet = d.tickets * perTicket * 0.98;
    const inst = d.mode === "instant";
    body = `${stepper(5)}<div class="wiz review">
      <div class="card pad"><h2>Review & publish</h2><p class="muted">Check your details before going live.</p><div class="sum"><img class="tix" data-pv data-price="${p?.usdt ?? ""}" src="${previewUrl(d, p?.usdt)}" alt=""><div><b>${esc(d.name)}</b>${chip(kindLabel(d.kind), "yellow")}<p class="meta">${icon("calendar", 14)} ${esc(ticketDate(d.date))}</p><p class="meta">${icon("pin", 14)} ${esc(ticketVenue(d))}</p></div></div>
        <div class="kv"><span>Sale type</span><b>${inst ? "Standard sale" : "Draw"}</b></div>
        <div class="kv"><span>Total tickets</span><b>${d.tickets.toLocaleString()}</b></div>
        <div class="kv"><span>Ticket price</span><b>${usdt(price)} <small>${esc(await equiv(price))}${p ? `, rate as of ${clock(p.asOf)}` : ""}</small></b></div>
        <div class="kv"><span>${inst ? "Sales end" : "Entries close"}</span><b>${esc(when(new Date(d.closes).getTime()))}</b></div>
        <div class="kv"><span>Stubb fee (2%)</span><b>${usdt(d.tickets * perTicket * 0.02)}</b></div>
        <div class="kv"><span>Ticket guarantee (3%)</span><b>${d.guaranteePaidBy === "buyer" ? "Buyers pay it" : "You cover it"}</b></div>
        <div class="kv total"><span>You'll receive if every ticket sells</span><b>${usdt(youGet)}<small>${esc(await equiv(youGet))}</small></b></div></div>
      <aside>${inst ? `<div class="card pad commit">${icon("shieldCheck", 34)}<div><b>Nobody goes first</b><p class="muted small">Tickets go in order of payment. Each payment is held, not paid out, until the buyer claims their ticket. If they never get it, every coin goes back to them.</p></div></div>` : `<div class="card pad commit">${icon("shieldCheck", 34)}<div><b>A fair draw anyone can check</b><p class="muted small">A secret seed is locked in when you publish. After entries close, Stubb reveals it and draws with the first Bitcoin block mined after the close, usually within 10 minutes.</p></div></div>`}
        <a class="btn outline block" href="/app/create?step=4">${icon("back", 16)} Back</a>
        <button class="btn yellow block lg" id="publish">${icon("rocket")} Publish event</button></aside></div>`;
  }
  root().innerHTML = appPage("/app/create", `<div class="wizard">${body}</div>`, { rail: createRail(d, step, p) });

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
  /** The price step's breakdown: what buyers pay, Stubb's fee, and what the organizer keeps, in dollars with CKB below. */
  const breakdown = async () => {
    const box = document.getElementById("breakdown");
    if (!box) return;
    let pr: { usdt: string } | undefined;
    try {
      pr = await priceUsdt(d);
    } catch {
      box.innerHTML = `<p class="muted small">Rate unavailable right now: try USD.</p>`;
      return;
    }
    if (!pr) return void (box.innerHTML = "");
    const price = Number(pr.usdt), g = Math.ceil(price * 3) / 100;
    const per = d.guaranteePaidBy === "organizer" ? price - g : price;
    const keep = per * 0.98;
    box.innerHTML = `<div class="kv"><span>Ticket price</span><b>${usdt(price)}</b></div>
      <div class="kv"><span>Ticket guarantee (3%)</span><b><span class="seg"><button type="button" data-g="buyer" class="${d.guaranteePaidBy === "buyer" ? "on" : ""}">Buyers pay it</button><button type="button" data-g="organizer" class="${d.guaranteePaidBy === "organizer" ? "on" : ""}">I'll cover it</button></span></b></div>
      <div class="kv"><span>Buyers pay per ticket</span><b>${usdt(d.guaranteePaidBy === "buyer" ? price + g : price)}</b></div>
      <div class="kv"><span>Stubb fee (2%)</span><b>${usdt(per * 0.02)}</b></div>
      <div class="kv total"><span>You'll keep per ticket</span><b>${usdt(keep)}<small>${esc(await equiv(keep))}</small></b></div>
      <p class="muted small">If all ${d.tickets.toLocaleString()} tickets sell, you keep ${usdt(keep * d.tickets)}. The guarantee comes back to buyers if the sale is cancelled before they get their ticket.</p>`;
    box.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => (b.onclick = () => { d.guaranteePaidBy = b.dataset.g as Draft["guaranteePaidBy"]; saveDraft(d); void breakdown(); }));
  };
  let pvTimer = 0;
  const refresh = () => {
    f?.querySelectorAll<HTMLElement>(".count").forEach((c) => (c.textContent = `${String(d[c.dataset.for as keyof Draft] ?? "").length}/40`));
    document.getElementById("wl")?.classList.toggle("hide", !d.waitlistOn);
    document.getElementById("pr")?.classList.toggle("hide", !d.promotersOn);
    void breakdown();
    clearTimeout(pvTimer);
    pvTimer = window.setTimeout(() => void showPreviews(d), 250);
  };
  if (f) {
    f.onsubmit = (ev) => ev.preventDefault();
    f.oninput = (ev) => { read(); if ((ev.target as HTMLInputElement).name === "mode") return void render(); refresh(); };
    refresh();
  }

  // Step 1: the agent chats. It greets, asks for the event, asks for what's missing, fills the form, takes changes.
  const box = document.getElementById("agent-box");
  if (box) agentChat(box, d, who.account.name);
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
  document.getElementById("next")?.addEventListener("click", (ev) => {
    ev.preventDefault();
    read();
    if (f && !f.reportValidity()) return;
    if (step === 1 && ticketVenue(d).length > 40) return toast("Venue and city together must fit 40 characters", "err");
    if (step === 2) {
      const mins = Math.round((new Date(d.closes).getTime() - Date.now()) / 60_000);
      const wl = d.mode === "draw" && d.waitlistOn && d.waitlist > 0;
      const maxMins = Math.floor(maxEntryWindowMs(d.claimHours * 3_600_000, wl) / 60_000);
      if (mins < 2 || mins > maxMins) return toast(`${d.mode === "instant" ? "Sales must end" : "Entries must close"} between 2 minutes and ${Math.floor(maxMins / 144) / 10} days from now. With a ${d.claimHours} hour claim window${wl ? " and a waitlist" : ""}, a payment can't be held longer than that.`, "err");
    }
    if (step === 3 && !(d.price > 0)) return toast("Set a ticket price", "err");
    go(`/app/create?step=${step + 1}`);
  });
  document.getElementById("publish")?.addEventListener("click", async (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    b.disabled = true;
    try {
      const pr = await priceUsdt(d);
      if (!pr) throw new Error("Set a ticket price first");
      const promoters = d.promotersOn ? Object.fromEntries(d.promoters.filter((x) => x.code).map((x) => [x.code, Math.round(x.pct * 100)])) : {};
      const res = await api<{ drop: PublicDrop; organizerKey: string; gateKey: string }>("/drops", { body: {
        mode: d.mode, name: d.name.trim(), kind: d.kind, priceUsdt: pr.usdt, tickets: d.tickets, guaranteePaidBy: d.guaranteePaidBy,
        entryWindowMinutes: Math.round((new Date(d.closes).getTime() - Date.now()) / 60_000), claimWindowHours: d.claimHours,
        waitlist: d.mode === "draw" && d.waitlistOn ? d.waitlist : 0, promoters, date: ticketDate(d.date), venue: ticketVenue(d), ...(d.art ? { art: d.art } : {}),
      } });
      saveOrganizerKey({ dropId: res.drop.id, name: res.drop.name, key: res.organizerKey, at: Date.now() });
      for (const k of ["stubb.draft", "stubb.agentNotes", "stubb.agentFilled"]) sessionStorage.removeItem(k);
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
  root().innerHTML = appPage("/app/create", `<div class="wizard center-col">${bigState("green", "check", "Your event is live", `${esc(dp.name)} is on sale until ${esc(when(dp.closesAt))}.`)}
    <div class="card pad"><div class="kv"><span>Share link</span><code>${esc(link)}</code><button class="icon-btn" data-copy="${esc(link)}" aria-label="Copy link">${icon("copy")}</button></div>
      <div class="kv"><span>Door staff link</span><code>${esc(gateLink(dp.id, gk))}</code><button class="icon-btn" data-copy="${esc(gateLink(dp.id, gk))}" aria-label="Copy door link">${icon("copy")}</button></div>
      <p class="muted small">Door staff can admit tickets with this link and do nothing else.</p>
      <div class="kv"><span>Backup event key</span><code>${esc(key)}</code><button class="icon-btn" data-copy="${esc(key)}" aria-label="Copy key">${icon("copy")}</button></div>
      <div class="notice warn">${icon("alert")} Your account manages this event. Keep this backup key somewhere safe: it opens this event if you lose your passkey. Never give it to door staff.</div>
      ${dp.mode === "draw" ? `<div class="kv"><span>Seed commitment</span><code>${esc(dp.seedCommitment)}</code></div>` : ""}</div>
    <div class="row-btns"><a class="btn yellow" href="/app/drops/${esc(dp.id)}/posters">${star("btn-star")} Make a poster</a><a class="btn outline" href="/app/drops/${esc(dp.id)}">Open your event</a></div></div>`);
  document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!)));
}

// ---------- the event workspace ----------

const ENTRY_TONE: Record<string, Parameters<typeof chip>[1]> = { held: "yellow", won: "yellow", ticket: "yellow", paid: "green", waitlist: "purple", lost: "gray", refunded: "gray", expired: "red", unpaid: "gray", invoiced: "gray" };
const ENTRY_LABEL: Record<string, string> = { invoiced: "Paying", held: "Held", won: "Won", ticket: "Won", paid: "Paid", waitlist: "Waitlist", lost: "Refunded", refunded: "Refunded", expired: "Expired", unpaid: "Not paid" };
const AK_TONE: Record<string, RailItem["tone"]> = { setup: "green", paid: "green", draw: "green", done: "green", refund: "gray", cancel: "red", sold: "blue", close: "blue", waitlist: "blue" };

/** The event's agent rail: where the sale stands, what Stubb did, the final report, and what comes next. */
function eventRail(m: ManageView): string {
  const inst = m.mode === "instant";
  const status: RailItem = m.phase === "open" ? { tone: "green", title: "Your sale is running.", text: `${(inst ? m.sold ?? 0 : m.entries.filter((e) => e.state !== "invoiced" && e.state !== "unpaid").length).toLocaleString()} ${inst ? "sold" : "entered"} of ${m.tickets.toLocaleString()} tickets.` }
    : m.phase === "closed" ? { tone: "blue", title: "Drawing is in progress.", text: "The winners show here when it's done." }
    : m.phase === "drawn" ? { tone: "blue", title: "Winners are claiming.", text: "Each claim pays you at once." }
    : m.phase === "done" ? { tone: "green", title: "Your event is finished.", text: "Every claim was paid; everyone else was refunded." }
    : { tone: "red", title: "The sale was cancelled.", text: "Everyone was refunded." };
  const acts = m.agent.activity.slice().reverse().slice(0, 5).map((a): RailItem => ({ tone: AK_TONE[a.kind] ?? "blue", title: a.text, text: clock(a.at) }));
  const f = m.agent.final;
  const report = f ? `<div class="rail-card report">${icon("chart", 16)}<div><b>Final report</b><ul>${f.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div></div>
    ${railCard("zap", "Settlement", "You were paid as each ticket was claimed, over Fiber. Nothing is left to collect.")}` : "";
  const n = nextFor(m);
  const next = n ? railCard("calendar", "Next action", n.text, m.phase === "open" ? [`/app/drops/${esc(m.id)}/posters`, "Open marketing"] : undefined) : "";
  return rail([status, ...acts], `${report}${next}`);
}

async function workspace(id: string, tab: "overview" | "tickets" | "door", draw: (m: ManageView) => Promise<string> | string, bind?: (m: ManageView) => void) {
  root().innerHTML = appPage("/app/drops", loading());
  const show = async () => {
    let m: ManageView;
    try {
      m = await manage(id);
    } catch (e) {
      root().innerHTML = appPage("/app/drops", (e as { status?: number }).status === 401 ? needKeys("Sign in to manage this event") : failed((e as Error).message));
      return false;
    }
    const scroll = (document.querySelector(".app-main") as HTMLElement | null)?.scrollTop ?? 0;
    root().innerHTML = appPage("/app/drops", `${wsHead(m as unknown as PublicDrop, tab)}${await draw(m)}`, { rail: eventRail(m), event: sideEvent(m) });
    (document.querySelector(".app-main") as HTMLElement | null)?.scrollTo(0, scroll);
    document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!, "Link copied")));
    bind?.(m);
    return true;
  };
  // Refreshes every few seconds, but never while the organizer is typing in a field.
  if (await show()) every(8000, () => { if (!document.querySelector(".app-main input:focus, .app-main input.typed")) void show(); });
}

/** A time as a datetime-local input value, in the viewer's own time zone. */
const localInput = (ms: number) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000); return d.toISOString().slice(0, 16); };

export async function manageDrop([id]: string[]) {
  const key = keyFor(id!);
  await workspace(id!, "overview", async (m) => {
    const f = figures(m), now = Date.now(), inst = m.mode === "instant";
    const entered = m.entries.filter((e) => e.state !== "invoiced" && e.state !== "unpaid").length;
    const canClose = !inst && m.phase === "open" && now >= m.closesAt;
    const fin = m.agent.final;
    const state = m.phase === "closed" ? `<div class="drawing"><div class="card pad draw-card">${icon("trophy", 40)}<h3>Drawing in progress</h3><p class="muted">Stubb draws as soon as Bitcoin block ${m.drawBlock ? `#${m.drawBlock.toLocaleString()} ` : ""}is mined, usually within 10 minutes. If it can't draw by ${esc(clock(m.seedDeadline))}, the sale is cancelled and everyone is refunded.</p><div class="bar"><i class="indet"></i></div></div>
        <div class="draw-side">${numTile("users", "Total entries", entered.toLocaleString())}${await moneyTile("wallet", "Money held", f.held)}</div></div>`
      : m.phase === "done" && fin ? `<div class="done-bar">${icon("checkCircle", 26)}<div><b>Event completed!</b><span>Your event has finished. Here is how it went.</span></div></div>
        <div class="tiles three">${numTile("ticket", "Tickets sold", fin.sold.toLocaleString())}${await moneyTile("wallet", "Total sales", f.paid)}${await moneyTile("chart", "You keep", f.kept)}</div>`
      : m.phase === "cancelled" ? `<div class="done-bar red">${icon("x", 26)}<div><b>Sale cancelled</b><span>Every buyer was refunded in full.</span></div></div>` : "";
    return `${m.agent.reminder ? `<div class="notice soft">${icon("clock")} <span>${esc(m.agent.reminder.text)} Window ends ${esc(when(m.agent.reminder.claimBy))}.</span></div>` : ""}
      ${state}
      ${m.phase === "done" || m.phase === "cancelled" ? "" : `<div class="tiles">${numTile("clock", m.phase === "open" ? "Time left" : "Sales", m.phase === "open" ? left(m.closesAt - now) : "Ended")}
        ${numTile("users", inst ? "Sold" : "Entered", (inst ? m.sold ?? 0 : entered).toLocaleString())}${numTile("ticket", "Total tickets", m.tickets.toLocaleString())}${await moneyTile("wallet", "Money held", f.held)}</div>`}
      ${!inst && (m.phase === "open" || m.phase === "closed") ? `<div class="card pad row-between wrap-row"><span class="muted small">${m.phase === "open" ? (canClose ? "The entry window has ended. Stubb closes entries by itself, or close them now." : `Entries close at ${esc(when(m.closesAt))}.`) : "Stubb draws by itself, or draw now once the block is mined."}</span>
        <span class="row-btns tight"><button class="btn outline sm" id="close" ${canClose ? "" : "disabled"}>Close now</button><button class="btn yellow sm" id="draw" ${m.phase === "closed" ? "" : "disabled"}>Draw now</button></span></div>` : ""}
      ${inst && m.phase === "open" ? `<div class="card pad row-between wrap-row"><span class="muted small">Sales end ${esc(when(m.closesAt))}. Want to sell longer? Each ticket stays protected: the buyer's payment is held only until they claim.</span>
        <span class="row-btns tight"><input class="input sm" type="datetime-local" id="extendAt" aria-label="New end of sales" min="${esc(localInput(m.closesAt + 60_000))}" value="${esc(localInput(m.closesAt + 7 * 86_400_000))}"><input class="input sm" id="extendDate" aria-label="Event date (optional)" placeholder="Event date (optional)" maxlength="32" value="${esc(m.date ?? "")}"><button class="btn yellow sm" id="extend">Extend sales</button></span></div>` : ""}
      <div class="card pad"><div class="row-between"><h3>Sales overview</h3><span class="muted small">${m.report.ticketsPaid.toLocaleString()} of ${m.tickets.toLocaleString()} tickets paid</span></div>${salesChart(paidTimes(m), m.opensAt)}</div>
      <div class="mg-grid two">
        <div class="card pad"><h3>Earnings</h3>
          <div class="kv"><span>Tickets paid</span><b>${m.report.ticketsPaid}</b></div><div class="kv"><span>Total sales</span><b>${usdt(f.paid)}</b></div>
          <div class="kv"><span>Stubb fee (2%)</span><b>${usdt(f.paid * 0.02)}</b></div>
          ${m.report.promoters.map((x) => `<div class="kv"><span>${esc(x.code)} (${x.ticketsPaid} tickets)</span><b>${usdt(Number(x.commission) && Number(m.report.gross) ? (f.paid * Number(x.commission)) / Number(m.report.gross) : 0)}</b></div>`).join("")}
          <div class="kv total"><span>What you keep</span><b>${usdt(f.kept)}<small>${esc(await equiv(f.kept))}</small></b></div></div>
        <div class="card pad"><div class="row-between"><h3>Audit log</h3>${inst ? "" : `<a class="ul small" href="/verify?drop=${esc(m.id)}">Verify the draw</a>`}</div>
          <ul class="log">${m.log.slice().reverse().map((l) => `<li><i></i><time>${esc(clock(l.at))}</time><span>${esc(l.event)}</span></li>`).join("")}</ul></div></div>`;
  }, (m) => {
    const act = (btnId: string, path: string, done: string) => document.getElementById(btnId)?.addEventListener("click", async (ev) => {
      (ev.currentTarget as HTMLButtonElement).disabled = true;
      try {
        await api(`/drops/${encodeURIComponent(m.id)}/${path}`, { method: "POST", body: {}, ...(key ? { key } : {}) });
        toast(done);
      } catch (e) {
        toast((e as Error).message, "err");
      }
      void render();
    });
    act("close", "close", "Entries closed. The entry list is frozen.");
    document.getElementById("extend")?.addEventListener("click", async (ev) => {
      const at = new Date((document.getElementById("extendAt") as HTMLInputElement).value).getTime();
      const date = (document.getElementById("extendDate") as HTMLInputElement).value.trim();
      (ev.currentTarget as HTMLButtonElement).disabled = true;
      try {
        await api(`/drops/${encodeURIComponent(m.id)}/extend`, { method: "POST", body: { closesAt: at, ...(date && date !== m.date ? { date } : {}) }, ...(key ? { key } : {}) });
        toast(`Sales now end ${when(at)}.`);
      } catch (e) {
        toast((e as Error).message, "err");
      }
      void render();
    });
    act("draw", "draw", "Drawn. Winners' tickets are being made.");
  });
}

const SOLD = ["won", "ticket", "paid"], GONE = ["lost", "refunded", "expired"];
/** The Tickets tab: every ticket and entry, filterable, with an export. */
export async function ticketsTab([id]: string[], q: URLSearchParams) {
  const tab = q.get("f") ?? "all";
  let search = "";
  await workspace(id!, "tickets", (m) => {
    const rows = m.entries.filter((e) => e.state !== "invoiced");
    const pick = (k: string) => rows.filter((e) => k === "sold" ? SOLD.includes(e.state) : k === "in" ? e.checkedIn : k === "refunded" ? GONE.includes(e.state) : true);
    const t = (k: string, label: string) => `<a class="ftab ${tab === k ? "on" : ""}" href="?f=${k}">${label}</a>`;
    const inst = m.mode === "instant";
    const label = (e: ManageView["entries"][number]) => (inst && (e.state === "won" || e.state === "ticket") ? "Sold" : ENTRY_LABEL[e.state] ?? e.state);
    return `<div class="tiles">${numTile("ticket", "Total tickets", m.tickets.toLocaleString())}${numTile("checkCircle", "Sold", pick("sold").length.toLocaleString())}${numTile("scan", "Checked in", m.checkedIn.toLocaleString())}${numTile("refresh", "Refunded", pick("refunded").length.toLocaleString())}</div>
      <div class="card pad"><div class="row-between wrap-row"><nav class="ftabs">${t("all", "All")}${t("sold", "Sold")}${t("in", "Checked in")}${t("refunded", "Refunded")}</nav><button class="btn outline sm" id="export">${icon("download", 14)} Export</button></div>
        <label class="search">${icon("search")}<input id="find" placeholder="Search by ticket number or entry ID" aria-label="Search tickets" value="${esc(search)}"></label>
        <div class="table-card"><table><thead><tr><th>Ticket</th><th>Entry ID</th><th>Status</th><th>Door</th><th>Promoter</th></tr></thead>
        <tbody id="rows">${pick(tab).slice().reverse().map((e) => `<tr data-s="${esc(`${e.ticketNo ?? ""} ${e.id}`.toLowerCase())}"><td><b>${e.ticketNo ? `#${e.ticketNo}` : "Not yet"}</b></td><td><code>${esc(e.id)}…</code></td><td>${chip(label(e), ENTRY_TONE[e.state] ?? "gray", true)}</td><td>${e.checkedIn ? chip("Checked in", "blue") : `<span class="muted small">Not yet</span>`}</td><td>${esc(e.promoter ?? "")}</td></tr>`).join("") || `<tr><td colspan="5" class="muted center-t">No tickets here yet. Share your event link.</td></tr>`}</tbody></table></div></div>
      <div class="mg-grid two"><div class="card pad"><h3>Promoter links</h3>${m.promoters.length ? m.promoters.map((x) => `<div class="kv"><span>${esc(x)}</span><button class="btn outline sm" data-copy="${esc(`${location.origin}/d/${m.id}?p=${x}`)}">${icon("copy", 14)} Copy link</button></div>`).join("") : `<p class="muted small">No promoter links on this event.</p>`}</div>
        <div class="card pad"><h3>Waitlist</h3><p class="muted small">${inst ? "No waitlist: in a standard sale, an unclaimed ticket goes back on sale." : m.waitlist ? `${m.waitlist} seats on the waitlist${m.draw ? `; ${m.draw.waitlist.length} people waiting` : ""}.` : "No waitlist on this event."}</p></div></div>`;
  }, (m) => {
    const find = document.getElementById("find") as HTMLInputElement;
    const filter = () => document.querySelectorAll<HTMLElement>("#rows tr[data-s]").forEach((r) => r.classList.toggle("hide", !r.dataset.s!.includes(search.toLowerCase().replace(/^#/, ""))));
    find.classList.toggle("typed", !!search);
    find.oninput = () => { search = find.value.trim(); find.classList.toggle("typed", !!search); filter(); };
    filter();
    document.getElementById("export")!.onclick = () => {
      const csv = ["ticket,entry,status,checked_in,promoter", ...m.entries.map((e) => [e.ticketNo ?? "", e.id, ENTRY_LABEL[e.state] ?? e.state, e.checkedIn ? "yes" : "no", e.promoter ?? ""].join(","))].join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `${m.name} tickets.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  });
}

/** The Door tab: open the scanner, and the link for door staff. */
export async function doorTab([id]: string[]) {
  await workspace(id!, "door", (m) => {
    const paid = m.entries.filter((e) => e.state === "paid").length;
    return `<div class="door-grid"><a class="scan-card" href="/gate/${esc(m.id)}">${icon("scan", 44)}<b>Tap to scan</b><span>or allow camera access</span></a>
      <div class="card pad"><h3>At the door</h3><div class="kv"><span>Checked in</span><b>${m.checkedIn.toLocaleString()} / ${paid.toLocaleString()}</b></div>
        <div class="bar"><i style="width:${paid ? Math.round((m.checkedIn / paid) * 100) : 0}%"></i></div>
        <p class="muted small">Each ticket shows a live code on the buyer's phone that changes every few seconds, so a screenshot can't get in. Scanned once, it can't be used again.</p>
        <h3 class="mt">Door staff link</h3><p class="muted small">Staff with this link can admit tickets and do nothing else.</p><button class="btn outline sm" data-copy="${esc(gateLink(m.id, m.gateKey))}">${icon("copy", 14)} Copy door link</button></div></div>`;
  });
}

// ---------- payouts ----------

export async function payouts() {
  root().innerHTML = appPage("/app/payouts", `<div class="app-head"><div><h1>Payouts</h1><p class="muted">Track your earnings and payouts.</p></div></div><div id="po">${loading("Loading payouts…", "This may take a few seconds.", "wallet")}</div>`);
  const ids = await signedInIds();
  if (!ids) return;
  const out = document.getElementById("po")!;
  const ms = (await Promise.all(ids.map((id) => manage(id).catch(() => undefined)))).filter((m): m is ManageView => !!m);
  if (!ms.length) return void (out.innerHTML = bigState("yellow", "wallet", "No payouts yet", "Payouts appear here as buyers claim their tickets.", `<a class="btn yellow" href="/app/create">Create your event ${icon("arrow", 16)}</a>`));
  const t = ms.reduce((a, m) => { const f = figures(m); return { paid: a.paid + f.paid, held: a.held + f.held, kept: a.kept + f.kept }; }, { paid: 0, held: 0, kept: 0 });
  const events = ms.flatMap((m) => m.log.filter((l) => /claimed and paid/.test(l.event)).map((l) => ({ m, l }))).sort((a, b) => b.l.at - a.l.at).slice(0, 20);
  out.innerHTML = `<div class="card pad earn">${icon("wallet", 34)}<div><span class="muted">Total earnings</span><b>${usdt(t.kept)}</b><small class="muted">${esc(await equiv(t.kept))}</small></div>${chip("Paid as tickets are claimed", "green", true)}</div>
    <div class="notice soft">${icon("info", 16)} <span>Each buyer's claim pays you over Fiber at that moment, to the wallet in your <a class="ul" href="/app/settings?s=payment">payment settings</a>. Nothing waits for a payout run.</span></div>
    <div class="tiles three">${await moneyTile("checkCircle", "Total paid out", t.paid)}${await moneyTile("lock", "Held in open sales", t.held)}${await moneyTile("chart", "Yours after fees", t.kept)}</div>
    <div class="card pad"><h3>Recent payouts</h3>${events.length ? `<div class="table-card"><table><thead><tr><th>Date</th><th>Event</th><th>Ticket</th><th>Amount</th><th>Status</th></tr></thead><tbody>${events.map(({ m, l }) => `<tr><td>${esc(when(l.at))}</td><td>${esc(m.name)}</td><td>#${esc(l.event.replace(/^ticket (\d+) claimed and paid$/, "$1"))}</td><td><b>${usdt(figures(m).perTicket)}</b></td><td>${chip("Paid", "green", true)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted small">Payouts appear here as buyers claim their tickets.</p>`}</div>
    <div class="card pad"><h3>Payment capacity</h3><p class="muted small">Each payment channel holds up to 64 payments while they wait to be claimed.</p>
      <div class="cap-grid">${ms.map((m) => { const n = m.entries.filter((e) => e.state !== "unpaid").length; const full = n >= m.maxEntries; return `<div class="cap">${icon("zap", 18)}<b>${esc(m.name)}</b><span>${n} / ${m.maxEntries}</span>${chip(m.phase === "open" ? (full ? "Full" : "Available") : "Closed", full ? "red" : m.phase === "open" ? "green" : "gray", true)}</div>`; }).join("")}</div></div>`;
}

// ---------- settings ----------

export async function settings(_p: string[] = [], q: URLSearchParams = new URLSearchParams()) {
  const s = q.get("s") ?? "";
  const keys = organizerKeys();
  const account = (await me())?.account;
  const sub = (title: string, text: string, body: string) => `<a class="back" href="/app/settings">${icon("back", 16)} Settings</a><div class="app-head"><div><h1>${title}</h1><p class="muted">${text}</p></div></div>${body}`;
  let body: string;
  if (s === "security") {
    body = sub("Security", "Keep your account and your events safe.", `<div class="card pad"><h3>Passkey</h3><p class="muted small">You sign in with your face, fingerprint or device PIN. Stubb never sees or stores a password.</p></div>
      <div class="card pad"><h3>Backup event keys on this device</h3><p class="muted small">Each event also has its own key, a backup if you lose your passkey. Anyone with a key can manage that event.</p>
      ${keys.length ? `<ul class="keys">${keys.map((k) => `<li><div><b>${esc(k.name)}</b><span class="muted small">${esc(k.dropId)} · added ${esc(when(k.at))}</span></div><button class="btn outline sm" data-copy="${esc(k.key)}">${icon("copy", 14)} Copy key</button><button class="icon-btn" data-remove="${esc(k.dropId)}" aria-label="Remove ${esc(k.name)}">${icon("trash")}</button></li>`).join("")}</ul>` : `<p class="muted">No keys yet.</p>`}
      <div class="row-btns left"><button class="btn yellow sm" id="export" ${keys.length ? "" : "disabled"}>${icon("download", 14)} Export keys</button><label class="btn outline sm">${icon("upload", 14)} Import keys<input type="file" accept="application/json" id="import" hidden></label><a class="btn outline sm" href="/signin?mode=key">${icon("key", 14)} Add a key</a></div></div>
      <div class="notice soft">${icon("lock")}<div><b>Your keys stay on this device</b><br>They're only sent to Stubb to prove it's you when you manage an event. Export a copy before clearing your browser.</div></div>`);
  } else if (s === "payment") {
    body = sub("Payment settings", "How you're paid, and how amounts are shown.", `<div class="notice blue">${icon("info", 16)} <span>Payouts happen by themselves: each buyer's claim pays you at that moment.</span></div>
      <div class="card pad"><h3>Payout wallet</h3><div class="wallet-row">${icon("wallet", 26)}<div><b>Stubb organizer Fiber wallet</b><span class="muted small">Testnet: paid in CKB over Fiber. Mainnet: RUSD, a dollar stablecoin on CKB.</span></div>${chip("Connected", "green", true)}</div>
        <p class="muted small">Coming next: connect your own Fiber node and receive payments on it directly.</p></div>
      <div class="card pad"><h3>Currency</h3><p class="muted small">Prices are set and shown in US dollars, with CKB beside them. Pick a currency to also see a rough local equivalent.</p>
        <label>Local equivalent<select id="cur2">${CURRENCIES.map((c) => `<option value="${c}" ${c === currency() ? "selected" : ""}>${c === "USD" ? "None (US dollars only)" : c}</option>`).join("")}</select></label></div>`);
  } else if (s === "profile") {
    body = sub("Organizer details", "Your organizer account.", `<div class="card pad">${account
      ? `<div class="acct"><span class="av big">${esc(account.name.slice(0, 2).toUpperCase())}</span><div><b>${esc(account.name)}</b><span class="muted small">Signed in with a passkey on this device</span></div><button class="btn outline sm" id="out">${icon("logout", 14)} Sign out</button></div>`
      : `<p class="muted">You're not signed in.</p><a class="btn yellow sm" href="/signin?next=/app/settings">Sign in</a>`}</div>`);
  } else {
    const card = (k: string, ic: string, title: string, text: string) => `<a class="card set-card" href="/app/settings?s=${k}">${icon(ic as never, 22)}<span><b>${title}</b><small class="muted">${text}</small></span>${icon("arrow", 16)}</a>`;
    body = `<div class="app-head"><div><h1>Settings</h1><p class="muted">Manage your organizer account settings.</p></div>${account ? `<span class="acct-pill"><span class="av">${esc(account.name.slice(0, 2).toUpperCase())}</span><span class="nm">${esc(account.name)}</span></span>` : ""}</div>
      <div class="set-grid"><div class="card pad org-card"><span class="org-ic">${icon("user", 34)}</span><b>Organizer details</b><p class="muted small">Your account and how you sign in.</p><a class="btn outline sm" href="/app/settings?s=profile">Edit profile ${icon("arrow", 14)}</a></div>
        <div class="set-list">${card("security", "shield", "Security", "Your passkey and backup event keys.")}${card("payment", "wallet", "Payment settings", "Your payout wallet and currency.")}</div></div>`;
  }
  root().innerHTML = appPage("/app/settings", body);
  document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!, "Key copied")));
  document.querySelectorAll<HTMLElement>("[data-remove]").forEach((b) => (b.onclick = () => {
    if (!confirm("Remove this key from this device? Without a copy you can't manage the event.")) return;
    removeOrganizerKey(b.dataset.remove!);
    void render();
  }));
  document.getElementById("export")?.addEventListener("click", () => download("stubb-organizer-keys.json", organizerKeys()));
  document.getElementById("out")?.addEventListener("click", async () => {
    await api("/auth/logout", { body: {} });
    toast("Signed out");
    go("/");
  });
  const imp = document.getElementById("import") as HTMLInputElement | null;
  if (imp) imp.onchange = async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      toast(`Imported ${importOrganizerKeys(JSON.parse(await file.text()))} keys`);
      void render();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  const cur2 = document.getElementById("cur2") as HTMLSelectElement | null;
  if (cur2) cur2.onchange = () => { setCurrency(cur2.value as Currency); toast("Currency saved"); };
}

// ---------- gate scanner ----------

export async function gate([id]: string[]) {
  // Door staff open a link with the gate-only key after "#k=" (a fragment is never sent to the server or in referrers).
  const fromLink = new URLSearchParams(location.hash.slice(1)).get("k");
  if (fromLink) {
    sessionStorage.setItem(`stubb.gate.${id}`, fromLink);
    history.replaceState(null, "", location.pathname);
  }
  const key = sessionStorage.getItem(`stubb.gate.${id}`) ?? keyFor(id!);
  let name = "", admitted = 0, busy = false;
  root().innerHTML = `<div class="gate"><header class="gate-head"><a class="back light" href="/app/drops/${esc(id!)}/door">${icon("back", 18)}</a><span class="gate-logo">${icon("ticket", 16)} <b id="gname">Door</b></span><span class="gate-count" id="gcount">0 in</span></header>
    <div class="cam"><video id="cam" playsinline muted></video><div class="corners"><i class="scanline"></i></div><p class="cam-msg" id="cmsg">Starting the camera…</p></div>
    <form class="gate-manual" id="manual"><input name="code" placeholder="Or paste a ticket code" autocomplete="off" aria-label="Ticket code"><button class="btn yellow">Check</button></form>
    <div class="gate-result hide" id="res"></div></div>`;
  const auth = key ? { key } : {};
  const refresh = async () => { try { const m = await api<{ name: string; checkedIn: number }>(`/drops/${encodeURIComponent(id!)}/gate`, auth); name = m.name; admitted = m.checkedIn; document.getElementById("gname")!.textContent = m.name; document.getElementById("gcount")!.textContent = `${admitted} in`; } catch { /* keep scanning */ } };
  await refresh();
  if (!name) {
    root().innerHTML = appPage("/app/drops", empty("This scanner isn't unlocked", "Open the door staff link the organizer shared, or sign in as the organizer.", `<a class="btn yellow" href="/signin?next=${encodeURIComponent(location.pathname)}">Sign in</a>`));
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
        <p>${r.admitted ? `${esc(name)}<br>Ticket #${r.ticketNo} · 1 entry` : esc(r.reason ?? "This ticket is not valid.")}</p><button class="btn ${r.admitted ? "yellow" : "outline"}" id="again">${r.admitted ? "Scan next ticket" : "Try again"} ${icon("arrow", 16)}</button>`;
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
