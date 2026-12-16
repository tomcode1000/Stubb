/**
 * Ask Stubb: a button at the bottom right of every page. It opens a full height panel (full screen on a
 * phone) where anyone can ask about Stubb. Answers come from /api/ask, which only uses fixed facts.
 * It lives outside #app, so page changes don't close it; the chat is kept for this browser tab.
 */
import { api, esc } from "./lib.js";
import { agentFace, icon } from "./ui.js";
import { bindMic, micButton } from "./voice.js";

type Turn = { role: "user" | "assistant"; content: string };
const KEY = "stubb.askChat";
const SUGGESTIONS = [
  "What happens if I don't get a ticket?",
  "How does the agent CFO spend money?",
  "What does Stubb charge?",
  "How do I know the draw is fair?",
];

const load = (): Turn[] => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as Turn[]; } catch { return []; }
};
const save = (t: Turn[]) => sessionStorage.setItem(KEY, JSON.stringify(t.slice(-20)));

/** Plain text from the server, made safe, with "- " lines as a list and /paths as links. */
function format(text: string): string {
  const linked = (s: string) => esc(s).replace(/(^|[\s(])(\/(?:docs|verify|posters\/check|explore)(?:\/[\w-]+)*)/g, '$1<a href="$2">$2</a>');
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) out.push(`<ul>${list.map((x) => `<li>${linked(x)}</li>`).join("")}</ul>`); list = []; };
  for (const line of text.split("\n")) {
    const m = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (m) { list.push(m[1]!); continue; }
    flush();
    if (line.trim()) out.push(`<p>${linked(line)}</p>`);
  }
  flush();
  return out.join("");
}

export function mountAsk() {
  let turns = load();
  let busy = false;
  const fab = document.createElement("button");
  fab.className = "ask-fab";
  fab.setAttribute("aria-label", "Ask Stubb a question");
  fab.innerHTML = `${agentFace(34)}<span>Ask Stubb</span>`;
  const panel = document.createElement("section");
  panel.className = "ask-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Ask Stubb");
  panel.hidden = true;
  document.body.append(fab, panel);

  const draw = (pending = false, err = "") => {
    const empty = !turns.length;
    panel.innerHTML = `<header>${agentFace(44)}<div><b>Ask Stubb</b><small>Answers about Stubb, from our docs</small></div>
        ${turns.length ? `<button class="ask-icon" data-ask-clear aria-label="Start a new chat" title="New chat">${icon("refresh", 18)}</button>` : ""}
        <button class="ask-icon" data-ask-close aria-label="Close">${icon("x", 20)}</button></header>
      <div class="ask-body" aria-live="polite">
        <div class="ask-msg bot"><p>Hi! Ask me anything about Stubb: tickets, refunds, the draw, posters, the agent CFO, fees or how payments work on Fiber.</p></div>
        ${empty ? `<div class="ask-sugg">${SUGGESTIONS.map((s) => `<button data-ask-q="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
        ${turns.map((t) => `<div class="ask-msg ${t.role === "user" ? "me" : "bot"}">${t.role === "user" ? `<p>${esc(t.content)}</p>` : format(t.content)}</div>`).join("")}
        ${pending ? `<div class="ask-msg bot typing" aria-label="Stubb is answering"><i></i><i></i><i></i></div>` : ""}
        ${err ? `<div class="ask-msg bot err"><p>${esc(err)}</p></div>` : ""}
      </div>
      <form class="ask-form"><textarea id="ask-in" rows="1" maxlength="500" placeholder="Ask about Stubb…" aria-label="Your question"></textarea>${micButton()}
        <button class="ask-send" aria-label="Send" ${pending ? "disabled" : ""}>${icon("arrow", 18)}</button></form>
      <p class="ask-note">${icon("lock", 12)} Ask Stubb can't see your account or move money. Don't share keys or passwords.</p>`;
    const body = panel.querySelector(".ask-body")!;
    body.scrollTop = body.scrollHeight;
    requestAnimationFrame(() => (body.scrollTop = body.scrollHeight));
    const input = panel.querySelector<HTMLTextAreaElement>("#ask-in")!;
    bindMic(panel.querySelector("[data-mic]"), input);
    input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input.value); } };
    panel.querySelector("form")!.onsubmit = (e) => { e.preventDefault(); void send(input.value); };
    if (!pending) input.focus();
  };

  const send = async (q: string) => {
    q = q.trim();
    if (!q || busy) return;
    busy = true;
    const history = turns.slice();
    turns.push({ role: "user", content: q });
    save(turns);
    draw(true);
    try {
      const r = await api<{ answer: string }>("/ask", { body: { question: q, history } });
      turns.push({ role: "assistant", content: r.answer });
      save(turns);
      draw();
    } catch (e) {
      turns.pop(); // not answered: let them send it again
      save(turns);
      const m = (e as Error).message.replace(/^./, (c) => c.toUpperCase());
      draw(false, /[.!?]$/.test(m) ? m : `${m}.`);
      panel.querySelector<HTMLTextAreaElement>("#ask-in")!.value = q;
    }
    busy = false;
  };

  const open = (yes: boolean) => {
    panel.hidden = !yes;
    fab.hidden = yes;
    document.body.classList.toggle("ask-open", yes);
    if (yes) draw();
    else fab.focus();
  };
  fab.onclick = () => open(true);
  panel.addEventListener("click", (e) => {
    const t = e.target as Element;
    if (t.closest("[data-ask-close]")) open(false);
    else if (t.closest("[data-ask-clear]")) { turns = []; save(turns); draw(); }
    else if (t.closest("[data-ask-q]")) void send(t.closest<HTMLElement>("[data-ask-q]")!.dataset.askQ!);
    else if (t.closest("a[href^='/']") && matchMedia("(max-width: 640px)").matches) open(false); // a link on a phone: show the page
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) open(false); });
  // Not on the door scanner: staff need the whole screen.
  const place = () => { const gate = location.pathname.startsWith("/gate/"); fab.classList.toggle("hide", gate); if (gate) open(false); };
  place();
  window.addEventListener("popstate", place);
  document.addEventListener("click", () => setTimeout(place));
}
