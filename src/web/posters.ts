/** Posters: the organizer's poster studio for a drop, and the public page that checks a poster file. */
import { api, esc, keyFor, when, type PublicDrop } from "./lib.js";
import { root } from "./router.js";
import { appPage, backLink, chip, copy, failed, icon, loading, publicPage, toast } from "./ui.js";

interface Poster {
  id: string; dropId: string; framing: "wide" | "medium" | "close"; look: string; quality: "draft" | "final";
  prompt: string; promptBy: "agent" | "template"; createdAt: number; story: string; square: string;
  kept?: { at: number; story: string; square: string };
}
const FRAMES: [Poster["framing"], string][] = [["wide", "Wide"], ["medium", "Medium"], ["close", "Close-up"]];

export async function posterStudio([id]: string[]) {
  root().innerHTML = appPage("/app/drops", loading());
  const key = keyFor(id!);
  let d: PublicDrop, list: { posters: Poster[]; connected: boolean };
  try {
    [d, list] = await Promise.all([api<PublicDrop>(`/drops/${encodeURIComponent(id!)}`), api(`/drops/${encodeURIComponent(id!)}/posters`, { key })]);
  } catch (e) {
    root().innerHTML = appPage("/app/drops", failed((e as Error).message));
    return;
  }
  let framing: Poster["framing"] = "medium";
  let busy = false;
  const card = (p: Poster) => `<div class="card poster-card" data-id="${esc(p.id)}">
      <a href="${esc(p.story)}" target="_blank" rel="noopener"><img src="${esc(p.story)}" alt="Poster for ${esc(d.name)}" loading="lazy"></a>
      <div class="poster-meta">
        <div class="row-between">${p.kept ? chip("Kept", "green", true) : p.quality === "final" ? chip("Final", "yellow") : chip("Draft", "gray")}<span class="muted small">${esc(FRAMES.find((f) => f[0] === p.framing)?.[1] ?? p.framing)} · ${esc(when(p.createdAt))}</span></div>
        ${p.look ? `<p class="small">${esc(p.look)}</p>` : ""}
        <details class="small"><summary>What the ${p.promptBy === "agent" ? "Stubb agent" : "template"} asked the image model for</summary><p class="muted">${esc(p.prompt)}</p></details>
        <div class="row-btns">
          ${p.quality === "draft" ? `<button class="btn yellow sm" data-final="${esc(p.id)}">Make the final poster</button>` : ""}
          ${p.quality === "final" && !p.kept ? `<button class="btn yellow sm" data-keep="${esc(p.id)}">${icon("check", 14)} Keep this poster</button>` : ""}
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
        <p class="muted">The Stubb agent writes the photo request from your event. The image model draws the photo. Stubb prints your event's real name, date, venue, price and a QR code to your ticket page.</p></div>
      ${list.connected ? "" : `<div class="notice soft">${icon("info")} <span>Posters aren't connected on this server.</span></div>`}
      <div class="card pad poster-form">
        <label for="look"><b>Describe the look</b> <span class="muted small">Optional. Colours, dress code, mood.</span></label>
        <input id="look" maxlength="160" placeholder="Gold and purple aso-ebi, chandeliers, confetti, night">
        <div class="row-between wrap-row"><div class="seg" role="group" aria-label="Framing">${FRAMES.map(([f, label]) => `<button type="button" data-frame="${f}" class="${f === framing ? "on" : ""}">${label}</button>`).join("")}</div>
          <div class="row-btns"><button class="btn outline" id="draft" ${list.connected ? "" : "disabled"}>Quick draft</button><button class="btn yellow" id="final" ${list.connected ? "" : "disabled"}>Final poster</button></div></div>
        <p class="muted small">Drafts are quick and rough, for choosing a look. A final is full size and sharp, ready to print and share. Each day: 12 drafts and 3 finals.</p>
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
    document.getElementById("work")!.innerHTML = `<div class="card pad poster-wait"><div class="spinner"></div><div><b>${body.quality === "final" ? "Drawing your final poster…" : "Drawing a quick draft…"}</b><p class="muted small">The Stubb agent is writing the photo request, then the image model draws it. ${body.quality === "final" ? "This takes about 30 seconds." : "This takes a few seconds."}</p></div></div>`;
    try {
      const p = await api<Poster>(`/drops/${encodeURIComponent(d.id)}/posters`, { body, key });
      list.posters.unshift(p);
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
