/** Docs home (page 6) and the article template (page 7), with the eight articles. */
import { esc } from "./lib.js";
import { moneyFlow } from "./public.js";
import { go, root } from "./router.js";
import { icon, notFound, publicPage } from "./ui.js";

type Group = "Buyers" | "Organizers" | "Developers";
interface Article { slug: string; group: Group; title: string; summary: string; intro: string; sections: [id: string, heading: string, html: string][] }

const A: Article[] = [
  {
    slug: "buyer-guide", group: "Buyers", title: "Buyer guide", summary: "Learn how to find drops and buy tickets.",
    intro: "Pay once, and either get a ticket or get your money back.",
    sections: [
      ["entering", "Buying a ticket", `<p>Most drops are <b>first come, first served</b>: your ticket is made as soon as your payment is held. Organizers who expect to sell out can run a <b>fair draw</b> instead: everyone enters, a draw picks who gets in, and everyone else is refunded. The drop page says which.</p><ol><li>Open the drop's link and tap <b>Buy ticket</b> (or <b>Enter</b>, for a draw).</li><li>Check the two lines at checkout: the ticket and the 3% ticket guarantee (or "included by the organizer").</li><li>Choose how to pay, then pay the exact amount shown.</li></ol>`],
      ["paying", "Ways to pay", `<table><tr><th>Option</th><th>What you do</th></tr>
        <tr><td>Pay with wallet</td><td>USDT on BNB Smart Chain from MetaMask, Trust Wallet or Binance Wallet. The first time, your wallet asks twice: allow USDT once, then confirm.</td></tr>
        <tr><td>Send from an exchange</td><td>Say where refunds should go, then send USDT (BEP20) to the address shown before the countdown ends. Anything extra comes straight back.</td></tr>
        <tr><td>Pay with CKB</td><td>Give a CKB address you control for refunds, then send the CKB amount shown. The amount is fixed at the rate when you enter.</td></tr></table>
        <div class="callout">${icon("info", 16)}<span>Bought CKB on Binance? Withdraw it to your own CKB wallet (JoyID, Neuron) first, then send from there.</span></div>`],
      ["phone", "What your phone keeps", `<p>Each purchase makes a secret on your phone, and your ticket is sent to a key that lives on your phone too. Claim and show your ticket from the same phone and browser.</p><div class="callout warn">${icon("alert", 16)}<span>If you clear this browser's data you lose them. Refunds still come back on their own, but a ticket couldn't be claimed.</span></div>`],
      ["after", "After you pay", `<p><b>Got a ticket</b> (straight away, or by winning a draw): claim it on your ticket page before the deadline. Claiming is what pays the organizer; don't claim, and your money comes back. <b>Not picked in a draw:</b> your money comes straight back. <b>Waitlist:</b> your money stays held; if a winner doesn't claim, their ticket is yours, and if not, it comes back.</p>`],
      ["door", "At the door", `<p>Open your ticket and tap <b>Show at door</b>. The code changes every few seconds, so a screenshot won't get anyone in.</p>`],
    ],
  },
  {
    slug: "ticket-or-refund", group: "Buyers", title: "Ticket or refund, explained", summary: "Understand where your money is, and when it comes back.",
    intro: "Here's what happens after you pay on Stubb.",
    sections: [
      ["overview", "Overview", `${moneyFlow()}<ol class="num"><li>When you pay, your payment is held, not spent.</li><li>When you have a ticket, claim it within the stated time. That pays the organizer.</li><li>If you're not picked in a draw, don't claim in time, or the sale is cancelled, you get an automatic refund.</li></ol>
        <div class="callout">${icon("info", 16)}<span>Refunds are sent automatically and usually arrive within a few minutes.</span></div>`],
      ["payment-flow", "Payment flow", `<p>Your payment waits under a lock that opens one of two ways. Claiming your ticket reveals a secret that only your phone had, and that secret is what releases the payment to the organizer, at that moment. If you're not picked, don't claim in time, or the sale is cancelled, the lock opens back to the refund address you gave.</p><p>The organizer is paid over Fiber, a network for fast payments, and only when your claim reveals the secret.</p>`],
      ["refunds", "Refunds", `<p>You get back what you paid, in the coin you paid with: the ticket price and the guarantee. The local amount shown beside it can differ slightly from when you paid, because exchange rates move.</p>`],
      ["help", "Need help?", `<p>Your ticket page always shows where your money is. If something looks wrong, check the drop's draw on the <a href="/verify">Verify</a> page.</p>`],
    ],
  },
  {
    slug: "how-the-draw-works", group: "Buyers", title: "How the draw works", summary: "See how winners are chosen when a drop sells out.",
    intro: "For drops that expect to sell out: a draw no one can rig, not even us, and anyone can check.",
    sections: [
      ["seed", "A seed locked in at the start", `<p>When a drop is created, a secret seed is chosen and its fingerprint (a SHA256 hash) is published on the drop. The seed can't be swapped later: a different seed has a different fingerprint.</p>`],
      ["list", "The entry list, frozen at close", `<p>When entries close, the list of entries is frozen and its fingerprint is recorded. Nobody can add or remove an entry after that.</p>`],
      ["block", "A Bitcoin block no one can predict", `<p>The draw mixes three things: the seed, the hash of a Bitcoin block mined after entries close, and the frozen list. At the close, Stubb records the newest Bitcoin block's height and draws with the next one, which nobody could know while entries were open. The organizer can't choose the block, and the miners can't know the seed.</p><pre><code>draw seed = sha256(seed | Bitcoin block hash | entry list hash)</code></pre><p>The draw seed picks winners from the sorted list, then the waitlist, in order.</p>`],
      ["deadline", "The deadline", `<div class="callout warn">${icon("alert", 16)}<span>Stubb reveals the seed and draws as soon as that block is mined, usually within about 10 minutes of the close. If the draw hasn't happened within 2 hours, the drop is cancelled and everyone is refunded.</span></div>`],
    ],
  },
  {
    slug: "organizer-guide", group: "Organizers", title: "Organizer guide", summary: "Run your own drop on Stubb.",
    intro: "Create a drop, let Stubb run it, and get paid as each buyer claims.",
    sections: [
      ["create", "Creating a drop", `<p>Or tell Stubb about your event in one message on the first step: it fills in the form for you to check.</p><ol><li><b>Event details:</b> name, kind, date, venue and city. They print on the ticket, so each has a length limit.</li><li><b>Ticket design:</b> pick one of six styles, and if you like, have Stubb paint the background in that style's colours.</li><li><b>Sale settings:</b> how tickets sell (first come, first served, or a fair draw when you expect to sell out), tickets, price in your currency, when sales end or entries close, the claim window, a waitlist (draws only) and promoter links. Entries, the draw and the claim window must fit in one payment hold, so with a 24 hour claim window entries can stay open up to 12.5 days.</li><li><b>Review and publish:</b> choose who pays the 3% ticket guarantee, then publish.</li></ol><p>At publish, your price becomes a fixed USDT price, rounded up to the cent, so every buyer pays the same.</p>`],
      ["key", "Your organizer key", `<div class="callout warn">${icon("alert", 16)}<span>Your account manages the drop. Publishing also shows a backup key once, saved on this device: it opens the drop if you lose your passkey. Export a copy from Settings, and never give it to door staff.</span></div>`],
      ["capacity", "Capacity", `<p>Each payment channel holds up to 64 payments at a time: entries waiting for a draw, or tickets waiting to be claimed. Past that, new payments are turned away.</p>`],
      ["run", "Running the drop", `<p><b>First come, first served:</b> each buyer gets their ticket as soon as their payment is held, and claiming it pays you. A checkout that lapses or a ticket not claimed in time goes back on sale. Stubb ends sales at the time you set.</p><p><b>Fair draw:</b></p><ol><li>When the entry window ends, Stubb closes entries and freezes the list.</li><li>Stubb draws when the first Bitcoin block after the close is mined, usually within 10 minutes. Winners' tickets are made; everyone else is refunded. You can watch each step on the drop's page.</li><li>Winners claim their tickets.</li></ol><p>Either way, each claim pays you at that moment over Fiber, in RUSD, a dollar stablecoin (on testnet, CKB). At the event, open the <b>Gate scanner</b> from the drop.</p>`],
    ],
  },
  {
    slug: "fees", group: "Organizers", title: "Fees", summary: "Know what to expect.",
    intro: "One fee for organizers, one optional line for buyers, nothing hidden.",
    sections: [
      ["organizer", "The organizer's fee", `<p><b>2% of each ticket sold.</b> Entries that aren't picked and refunds cost nothing. Promoter commissions come out of your share.</p>`],
      ["guarantee", "The 3% ticket guarantee", `<p>Buyers add it at checkout as its own line, and get it back if they're not picked in a draw or the sale is cancelled. Or you cover it: buyers pay exactly your price and you receive 97% of it, so you keep about 95% after the fee.</p>`],
      ["example", "Worked example", `<table><tr><th>500 tickets at ₦20,000</th><th>Platform keeps</th></tr><tr><td>Typical platform: 8% + ₦100 a ticket</td><td>₦850,000</td></tr><tr><td>Stubb: 2%</td><td>₦200,000</td></tr><tr><td>Stubb, you cover the guarantee</td><td>₦200,000 + ₦300,000 guarantee</td></tr></table>`],
    ],
  },
  {
    slug: "security", group: "Organizers", title: "Security", summary: "Keep your event safe and fair.",
    intro: "What can't go wrong, and what you should know.",
    sections: [
      ["cant", "What can't happen", `<ul><li>The organizer can't take a payment unless the buyer claims their ticket.</li><li>Stubb can't keep held money: it can only pass it on when a ticket is claimed, or send it back.</li><li>No one can pick the draw's result, and anyone can check it.</li><li>A ticket can't be copied or sold twice, and a screenshot of the door code doesn't work.</li></ul>`],
      ["know", "What you should know", `<ul><li>Keys live in your browser: export organizer keys, and enter and claim from the same phone.</li><li>A CKB payment returns the same CKB; its dollar value may have moved.</li><li>This build runs on public testnets: payments use test USDT and test CKB, not real money.</li></ul><p>The full threat list is in <a href="https://github.com/tomcode1000/fairlock/blob/main/docs/SECURITY.md" target="_blank" rel="noopener">SECURITY.md</a>.</p>`],
    ],
  },
  {
    slug: "verify-a-draw", group: "Developers", title: "Verify a draw yourself", summary: "Learn how to check results.",
    intro: "Three checks, in your browser or on your own machine.",
    sections: [
      ["page", "On the Verify page", `<p>Enter a drop link or ID on <a href="/verify">Verify a draw</a>. Your browser recomputes the draw from the drop's public record and checks that:</p><ol class="num"><li>the seed matches what was promised at the start,</li><li>the entry list matches what was frozen at close,</li><li>the winners (and waitlist) recompute exactly.</li></ol>`],
      ["cli", "From the command line", `<pre><code>git clone https://github.com/tomcode1000/fairlock
cd fairlock && npm install
npm run verify:draw -- path/to/draw-record.json</code></pre>`],
    ],
  },
  {
    slug: "developer-reference", group: "Developers", title: "Developer reference", summary: "Integrate with Stubb.",
    intro: "A plain JSON API. Amounts are decimal strings.",
    sections: [
      ["routes", "Routes", `<table><tr><th>Route</th><th>What it does</th></tr>${[
        ["POST /api/drops", "Create a drop; returns the organizer key once"], ["GET /api/drops", "Every drop, public view"], ["GET /api/drops/:id", "One drop, public view"],
        ["POST /api/drops/:id/entries", "Enter: wallet, address or ckb"], ["GET /api/entries/:hash", "An entry's status"], ["POST /api/entries/:hash/claim", "Claim a won ticket with the buyer's secret"],
        ["POST /api/entries/:hash/door", "Prepare the door check for the holder to sign"], ["POST /api/drops/:id/close", "Organizer: freeze the entry list"], ["POST /api/drops/:id/draw", "Organizer: draw"],
        ["GET /api/drops/:id/manage", "Organizer: entries, log and report"], ["POST /api/drops/:id/checkin", "Organizer: admit a door code"],
      ].map(([r, w]) => `<tr><td><code>${r}</code></td><td>${w}</td></tr>`).join("")}</table><p>Organizer routes need <code>Authorization: Bearer &lt;organizer key&gt;</code>.</p>`],
      ["example", "Example", `<pre><code>curl -X POST /api/drops -H 'content-type: application/json' \\
  -d '{"name":"Detty Beach Night","kind":"party","priceUsdt":"14.77","tickets":500,"entryWindowMinutes":1440}'</code></pre>`],
      ["proofs", "Proofs", `<p>Every claim is backed by a run on testnet; see <a href="https://github.com/tomcode1000/fairlock/blob/main/docs/PROOFS.md" target="_blank" rel="noopener">PROOFS.md</a>.</p>`],
    ],
  },
];
const POPULAR = ["how-the-draw-works", "ticket-or-refund", "organizer-guide"];
const GROUPS: Group[] = ["Buyers", "Organizers", "Developers"];

export function docsHome(_p: string[], q: URLSearchParams) {
  const term = (q.get("q") ?? "").toLowerCase();
  const hit = (a: Article) => !term || `${a.title} ${a.summary} ${a.intro} ${a.sections.map((s) => s[1] + s[2]).join(" ")}`.toLowerCase().includes(term);
  const link = (a: Article) => `<a href="/docs/${a.slug}"><b>${esc(a.title)}</b><span>${esc(a.summary)}</span>${icon("arrow", 14)}</a>`;
  root().innerHTML = publicPage("/docs", `<section class="docs-hero"><div class="wrap"><h1>Documentation</h1><p class="lead">Everything you need to enter, run and verify a drop.</p>
    <form class="search big" id="ds">${icon("search")}<input name="q" placeholder="Search the docs…" value="${esc(q.get("q") ?? "")}" aria-label="Search the docs"></form></div></section>
    <section class="panel"><div class="wrap docs-groups">
      ${GROUPS.map((g) => { const list = A.filter((a) => a.group === g && hit(a)); return `<div class="card pad dg"><span class="pill">${g}</span>${list.map(link).join("") || `<p class="muted small">No matches.</p>`}</div>`; }).join("")}
      <div class="card pad dg popular"><h3>${icon("zap", 18)} Popular</h3>${POPULAR.map((s) => A.find((a) => a.slug === s)!).map((a) => `<a href="/docs/${a.slug}">${esc(a.title)}${icon("arrow", 14)}</a>`).join("")}</div>
    </div></section>`);
  (document.getElementById("ds") as HTMLFormElement).onsubmit = (ev) => { ev.preventDefault(); go(`/docs?q=${encodeURIComponent(String(new FormData(ev.target as HTMLFormElement).get("q") ?? ""))}`); };
}

export function docArticle([slug]: string[]) {
  const i = A.findIndex((a) => a.slug === slug);
  const a = A[i];
  if (!a) return void (root().innerHTML = publicPage("/docs", notFound()));
  const prev = A[i - 1], next = A[i + 1];
  root().innerHTML = publicPage("/docs", `<section class="doc"><div class="wrap doc-grid">
    <nav class="doc-side"><a class="all" href="/docs">${icon("grid", 14)} All articles</a>${GROUPS.map((g) => `<b>For ${g}</b>${A.filter((x) => x.group === g).map((x) => `<a href="/docs/${x.slug}" class="${x.slug === a.slug ? "on" : ""}">${esc(x.title)}</a>`).join("")}`).join("")}</nav>
    <article class="doc-body"><p class="crumb"><a href="/docs">Docs</a> › For ${a.group}</p><h1>${esc(a.title)}</h1><p class="lead">${esc(a.intro)}</p>
      ${a.sections.map(([id, h, html]) => `<h2 id="${id}">${esc(h)}</h2>${html}`).join("")}
      <div class="doc-nav">${prev ? `<a class="btn outline sm" href="/docs/${prev.slug}">${icon("back", 14)} Previous: ${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a class="btn outline sm" href="/docs/${next.slug}">Next: ${esc(next.title)} ${icon("arrow", 14)}</a>` : ""}</div></article>
    <aside class="doc-toc"><b>On this page</b>${a.sections.map(([id, h]) => `<a href="#${id}">${esc(h)}</a>`).join("")}</aside></div></section>`);
}
