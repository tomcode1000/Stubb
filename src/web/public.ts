/** The public site: landing, how it works, for organizers, explore, verify a draw, sign in. */
import { verifyDraw } from "../drop/verify.js";
import { api, equiv, esc, explorer, left, me, money, saveOrganizerKey, setVaultKey, syncVault, usdt, VAULT_SALT, when, type Currency, type PublicDrop } from "./lib.js";
import { go, root } from "./router.js";
import { chip, empty, failed, heroTicket, icon, loading, logo, mascot, motion, phaseChip, publicPage, star, themeToggle, toast } from "./ui.js";

const KIND_LABEL: Record<string, string> = { party: "Party", owambe: "Owambe", rave: "Rave", concert: "Concert", jazz: "Jazz", conference: "Conference" };
export const kindLabel = (k: string) => KIND_LABEL[k] ?? k;
export const ticketImg = (id: string, cls = "") => `<img class="tix ${cls}" src="/api/drops/${encodeURIComponent(id)}/ticket.svg" alt="" loading="lazy">`;
const when2 = (d: PublicDrop) => esc(d.date ?? when(d.closesAt));

// ---------- landing sections (each mirrors one panel of the design) ----------

const stepsRow = () => `<ol class="steps">
  ${[
    ["wallet", "Pay in CKB", "From your own wallet, or try it with demo money (USDT is coming soon). Your money is locked, not sent: nobody holds it, not even us."],
    ["zap", "Your ticket is made", "Most sales are first come, first served, so it's ready at once. Sold out? A draw nobody can rig picks who gets in, and everyone else is refunded."],
    ["ticket", "Claim it", "Claiming opens your ticket and pays the organizer in the same move. Don't claim, and your money comes back."],
    ["scan", "Show it at the door", "A live code on your phone that changes every few seconds, so a screenshot can't get in."],
  ].map(([ic, t, s], i) => `<li class="step"><div class="step-top"><b>${i + 1}</b><span class="badge-ic">${icon(ic as never)}</span></div><h4>${t}</h4><p>${s}</p></li>`).join(`<li class="step-arrow" aria-hidden="true">${icon("arrow")}</li>`)}
</ol>`;

const benefits = () => `<div class="benefits">
  ${[
    ["shield", "2% per ticket sold", "Plus a 3% guarantee the buyer pays, or you cover it."],
    ["refresh", "Refunds run themselves", "Nobody has to approve them, not even you."],
    ["ticket", "Tickets that can't be faked", "Each one is a single item on CKB, checked at the door."],
    ["zap", "Paid as tickets are claimed", "Each claim pays you straight away."],
  ].map(([ic, t, s]) => `<div class="benefit">${icon(ic as never, 22)}<div><b>${t}</b><span>${s}</span></div></div>`).join("")}
</div>`;

const blackBar = () => `<a class="black-bar" href="/organizers">${logo("/organizers").replace(/<a[^>]*>|<\/a>/g, "")}<span class="vr dark"></span><span>Tickets, posters and payments in one place. You're paid the moment each ticket is claimed.</span><b>Learn more ${icon("arrow", 14)}</b></a>`;

const shieldArt = () => `<svg class="shield-art" viewBox="0 0 200 220" aria-hidden="true">
  <defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD84D"/><stop offset="1" stop-color="#F5A800"/></linearGradient></defs>
  <path d="M95 8l78 28v62c0 55-38 92-78 108C55 190 17 153 17 98V36z" fill="url(#sg)"/>
  <path d="M95 22l64 23v53c0 46-31 77-64 91-33-14-64-45-64-91V45z" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="3"/>
  <path transform="translate(95 100) scale(2.6) translate(-12 -12)" d="M12 1c1.2 7.4 3.6 9.8 11 11-7.4 1.2-9.8 3.6-11 11-1.2-7.4-3.6-9.8-11-11 7.4-1.2 9.8-3.6 11-11z" fill="#141414"/>
  <g class="tick"><circle cx="160" cy="170" r="32" fill="#141414" stroke="#fff" stroke-width="5"/><path d="M146 170l10 10 19-20" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></g>
</svg>`;

const verifyForm = (value = "") => `<form class="verify-form" data-verify><span>${icon("search")}</span><input name="q" placeholder="Enter a drop link or ID" value="${esc(value)}" aria-label="Drop link or ID"><button class="btn dark">Verify</button></form>
<div class="trust-row"><span>${icon("checkCircle")} Transparent draws</span><span>${icon("lock")} Provable results</span><span>${icon("shield")} Fair for everyone</span></div>`;

/** What the agent does and what the fixed rules do, in the same words on the landing page and the organizers page. */
const agentPitch = () => `<p class="lead">Describe your event in one message and the Stubb agent drafts the whole sale. Once you publish, fixed rules run it to the end, the same way every time, and the lock keeps the money honest.</p>
  <p class="small pitch-label"><b>The agent sets it up</b></p>
  <ul class="ticks">
    <li>${icon("checkCircle", 16)} Fills in the event, date, venue, tickets and price, and asks when something's missing</li>
    <li>${icon("checkCircle", 16)} Picks how tickets sell: first come, first served, or a fair draw if you'll sell out</li>
    <li>${icon("checkCircle", 16)} Suggests a look and paints your ticket's background</li></ul>
  <p class="small pitch-label"><b>Fixed rules run it</b></p>
  <ul class="ticks">
    <li>${icon("checkCircle", 16)} End sales or run the draw on time, and refund everyone who doesn't get a ticket</li>
    <li>${icon("checkCircle", 16)} Remind buyers to claim, log every step, and send you a final report</li></ul>
  <p class="muted small">You check the draft and press Publish. The AI only sees your message: it never publishes, sets fees, or sees or moves money.</p>`;
/** The landing's sample figures in the visitor's currency: dollar amounts converted at the live rate and rounded to a price people would set. */
interface Sample { cur: Currency; perUsdt: number }
/** Landing figures are in US dollars; CKB and local equivalents are shown beside live prices. */
async function sample(): Promise<Sample> {
  return { cur: "USD", perUsdt: 1 };
}
/** 13,680 -> 14,000; 9.79 -> 10. */
const roundPrice = (x: number) => { const step = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 1); return Math.round(x / step) * step; };
const samplePrice = (s: Sample, usd: number) => roundPrice(usd * s.perUsdt);
/** A sample amount with no cents: $15, not $15.00. */
const whole = (x: number, cur: Currency) => money(x, cur).replace(/\.00$/, "");
const askText = (s: Sample) => `Owambe at Eko Hotel, Dec 28, 300 tickets at ${whole(samplePrice(s, 10), s.cur)}`;

const agentCard = (s: Sample) => `<div class="card pad agent-ask" data-anim><div class="agent-head">${icon("sparkle", 20)}<div><b>Ask the Stubb agent</b><p class="muted small type" data-type="&quot;${esc(askText(s))}&quot;">"${esc(askText(s))}"</p></div></div>
  <ul class="agent-lines">${["Event: Owambe at Eko Hotel", "Mon 28 Dec, 6:00 pm · Eko Hotel, Lagos", `300 tickets at ${whole(samplePrice(s, 10), s.cur)} · first come, first served`, "Owambe ticket design · aso-ebi gold and purple"].map((x, i) => `<li style="--n:${i}">${esc(x)}</li>`).join("")}</ul></div>`;

/** The core idea as a moving picture: the fan's coin goes into the lock; then the ticket and the payment change hands together. */
const swapFlow = () => `<div class="card pad swap" data-anim><svg viewBox="0 0 1000 230" role="img" aria-label="The fan's payment is locked on Fiber; the fan's ticket and the organizer's payment are released together">
  <path class="swap-track" d="M170 115H430M570 115H830"/>
  <g class="node" transform="translate(60 60)"><rect width="110" height="110" rx="22"/><circle cx="55" cy="44" r="18" fill="#141414"/><path d="M27 92c4-16 16-24 28-24s24 8 28 24" fill="#141414"/></g>
  <text class="lbl" x="115" y="200">Fan</text>
  <g class="node lock" transform="translate(440 50)"><rect width="120" height="130" rx="24"/><path class="shackle" d="M38 58V40a22 22 0 0 1 44 0v18" fill="none" stroke="#141414" stroke-width="9" stroke-linecap="round"/><rect x="26" y="58" width="68" height="52" rx="10" fill="#141414"/><circle cx="60" cy="82" r="7" fill="#FFC21A"/></g>
  <text class="lbl" x="500" y="212">Locked on Fiber</text>
  <g class="node" transform="translate(830 60)"><rect width="110" height="110" rx="22"/><path d="M28 86V48l27-18 27 18v38z" fill="#141414"/><rect x="47" y="62" width="16" height="24" fill="#FFC21A"/></g>
  <text class="lbl" x="885" y="200">Organizer</text>
  <g class="coin"><circle r="20" fill="#FFC21A" stroke="#141414" stroke-width="3"/><text y="7" text-anchor="middle" font-size="20" font-weight="800" fill="#141414">$</text></g>
  <g class="tkt"><path d="M-30-16h60v10a6 6 0 0 0 0 12v10h-60v-10a6 6 0 0 0 0-12z" fill="#FFC21A" stroke="#141414" stroke-width="3"/><path d="M8-16v32" stroke="#141414" stroke-width="2" stroke-dasharray="3 3"/></g>
</svg><p class="swap-cap"><b>One secret opens both.</b> The fan's ticket and the organizer's payment are released in the same move, so nobody goes first.</p></div>`;

/** What the fee comes to on one sale, as two bars that grow into place. */
const feeBars = (s: Sample) => {
  const n = 500, price = samplePrice(s, 15);
  const usual = n * price * 0.08 + (s.cur === "NGN" ? 100 * n : 0), stubb = n * price * 0.02;
  return `<div class="fee-bars" data-anim><p class="muted small">${n} tickets at ${whole(price, s.cur)}</p>
  <div class="fee-row"><span>Usual platforms</span><div class="bar-track"><i style="--w:100%"></i></div><b>${whole(usual, s.cur)}</b></div>
  <div class="fee-row stubb"><span>Stubb</span><div class="bar-track"><i style="--w:${((stubb / usual) * 100).toFixed(1)}%"></i></div><b>${whole(stubb, s.cur)}</b></div>
  <p class="muted small">Usual platforms: 8% plus a fixed fee a ticket; the bar shows the 8% only. Buyers add the 3% guarantee, or you cover it.</p></div>`;
};

async function dropCard(d: PublicDrop | undefined): Promise<string> {
  if (!d) return `<div class="drop-card">${empty("No live drops right now", "Be the first: create a drop in a few minutes.", `<a class="btn yellow" href="/app/create">Create a drop</a>`)}</div>`;
  return `<a class="drop-card" href="/d/${esc(d.id)}">
    <div class="drop-card-art">${ticketImg(d.id)}${d.phase === "open" ? `<span class="live">${icon("zap", 14)} Live</span>` : ""}</div>
    <div class="drop-card-body"><div><h4>${esc(d.name)}</h4><p>${icon("pin", 15)} ${esc(d.venue ?? kindLabel(d.kind))} · ${when2(d)}</p></div>
    <div class="price"><b>${usdt(d.checkout.ticket)}</b><span>${esc(await equiv(d.checkout.ticket))}</span></div></div></a>`;
}

/** The cases that started Stubb, each with its source (docs/REFERENCES.md R3, R4, R8, R6). */
const WHY: [string, string, [string, string][]][] = [
  ["Jakarta, 2023", "Police linked one Coldplay ticket scam suspect to <b>2,268 tickets worth Rp5.1 billion</b>. Fans paid a stranger first.", [["The Star, 22 Nov 2023", "https://www.thestar.com.my/aseanplus/aseanplus-news/2023/11/22/indonesian-police-arrest-suspect-in-coldplay-ticket-scam"]]],
  ["Lagos, Detty December", "Lagos' consumer protection agency warned December visitors about <b>fake event tickets and booking fraud</b>.", [["Business Post Nigeria", "https://businesspost.ng/?p=219234"]]],
  ["Nigeria, 2025", "<b>₦25.85 billion</b> lost to digital payment fraud. Fake bank alerts hit clubs, lounges and restaurants hardest: there, the seller goes first and hopes the alert is real.", [["NIBSS, via Nairametrics", "https://nairametrics.com/2026/07/25/nigerias-digital-payment-fraud-losses-plunge-50-to-n25-8-billion-but-ai-threats-intensify/"], ["ThisDay, 28 Jun 2025", "https://www.thisdaylive.com/2025/06/28/how-not-to-fall-prey-to-fake-bank-alerts"]]],
];

const faq = () => `<div class="faq">${[
  ["Do I always have to enter a draw?", "No. Most sales are first come, first served: your ticket is ready as soon as your payment is held. Organizers pick a draw only when they expect to sell out."],
  ["What can I pay with?", "CKB from your own CKB wallet (JoyID, Neuron, or CKB you withdrew from an exchange). Just want to try it? Pick demo money and Stubb pays in test CKB for you. USDT is coming soon. Refunds go back in the same coin."],
  ["What if I'm not picked in a draw?", "All of it comes straight back, on its own: the ticket price and the guarantee. You don't have to ask."],
  ["What is the 3% ticket guarantee?", "A small line at checkout that stands behind your ticket: no fake tickets, and your money back in full if the sale is cancelled before you get your ticket. If you're not picked in a draw, it comes back with everything else. Some organizers cover it for you."],
  ["How long until I get my money back?", "Usually minutes, in the same coin you paid with: right after the draw if you're not picked, or as soon as a payment window or claim window ends."],
  ["What if I get a ticket but can't go?", "Don't claim it. When the claim window ends your money comes back, and the ticket goes back on sale, or to the next person on a draw's waitlist."],
  ["How do I know the draw is fair?", "Before entries open, the organizer's secret seed is locked in. The draw mixes it with a Bitcoin block mined after entries close and the frozen list of entries, so no one can pick the result. Anyone can recompute the winners on the Verify page."],
  ["What does it cost organizers?", "2% of each ticket sold. Buyers add a 3% ticket guarantee, or you cover it. Entries that aren't picked and refunds cost nothing."],
  ["Can I use Stubb for crypto events?", "Yes. Crypto meetups, parties and side events are a natural fit: your guests already have wallets, so they can pay over Fiber straight away, and nobody has to send crypto to a stranger's address and hope."],
  ["Is this real money?", "Not yet. Stubb runs on public test networks: payments use test CKB, so nothing you try here costs real money."],
].map(([q, a]) => `<details><summary>${q}${icon("down")}</summary><p>${a}</p></details>`).join("")}</div>`;

/** Six ticket designs, one per event kind, fanned out like a hand of cards. The live drop's own ticket goes in front. */
const SAMPLES: [string, string, string, string][] = [
  ["party", "Detty Beach Night", "Landmark Beach, Lagos", "Sat 20 Dec, 8:00 pm"],
  ["owambe", "Owambe at Eko", "Eko Hotel, Lagos", "Sun 28 Dec, 6:00 pm"],
  ["rave", "Afro Rave Accra", "Labadi Beach, Accra", "Fri 26 Dec, 10:00 pm"],
  ["jazz", "Jazz on the Island", "Terra Kulture, Lagos", "Thu 18 Dec, 7:00 pm"],
  ["conference", "Fiber Builders Day", "iHub, Nairobi", "Tue 13 Jan, 9:00 am"],
  ["concert", "Lekki Live Sessions", "Lekki Arena, Lagos", "Sat 3 Jan, 7:00 pm"],
];
const sampleTicket = ([kind, name, venue, date]: [string, string, string, string]) => `/api/preview.svg?${new URLSearchParams({ kind, name, venue, date, price: "$15" })}`;
function deck(live: PublicDrop | undefined): string {
  const cards = SAMPLES.filter(([k]) => k !== live?.kind).slice(0, live ? 5 : 6).map((s) => `<img class="tix" src="${sampleTicket(s)}" alt="" loading="lazy">`);
  if (live) cards.push(`<a href="/d/${esc(live.id)}" aria-label="${esc(live.name)}">${ticketImg(live.id)}<span class="live">${icon("zap", 14)} Live</span></a>`);
  return `<div class="deck">${cards.map((c, i) => `<div class="deck-card" style="--i:${i - (cards.length - 1) / 2}">${c}</div>`).join("")}</div>`;
}

/** "Our promise" to buyers, in the same list style as the organizer benefits. */
const promise = () => `<div class="benefits">${[
  ["lock", "The price is fixed before anyone pays", "In dollars, when the drop is published, so every buyer pays the same."],
  ["wallet", "Your money waits under a lock", "On Fiber, not with us and not with the organizer."],
  ["ticket", "The organizer is paid when you claim", "Not before, and not without your ticket."],
  ["refresh", "Every coin back if there's no ticket", "Not picked, didn't claim, or the sale was cancelled: it comes back on its own."],
].map(([ic, t, x]) => `<div class="benefit">${icon(ic as never, 22)}<div><b>${t}</b><span>${x}</span></div></div>`).join("")}</div>`;

/** The ways to pay, in the same list style. */
const payWays = () => `<div class="benefits">${[
  ["zap", "CKB from your own wallet", "JoyID or Neuron, or CKB you withdrew from an exchange. Refunds come back in CKB."],
  ["sparkle", "Demo money, no wallet needed", "Just trying it? Stubb pays in test CKB for you, and everything else runs for real."],
  ["wallet", "USDT, coming soon", "From a wallet or straight from an exchange. It already works in our test runs."],
].map(([ic, t, x]) => `<div class="benefit">${icon(ic as never, 22)}<div><b>${t}</b><span>${x}</span></div></div>`).join("")}</div>`;

export async function landing() {
  const s = await sample();
  root().innerHTML = publicPage("/", `
  <section class="hero"><div class="wrap hero-grid">
    <div class="hero-copy">
      <span class="chip green"><i></i>Event tickets, posters and payments · Built on Fiber</span>
      <h1>Everything for your event. <br><span class="gold">All in one place.</span></h1>
      <p class="lead">Create your event, sell protected tickets, make your posters and manage your marketing spend without juggling different platforms. Your ticket or your money back. Guaranteed by code.</p>
      <a class="hero-agent" href="/app/create">${icon("sparkle", 18)}<span>Describe your event in one message</span>${icon("arrow", 16)}</a>
      <div class="ctas"><a class="btn yellow lg" href="/app/create">Create an event ${icon("arrow")}</a><a class="btn outline lg" href="/explore">Explore events</a></div>
      <div class="hero-pills">${[["#how", "Tickets"], ["#posters", "Posters"], ["#cfo", "Agent CFO"], ["/verify", "Fair draws"], ["#pay", "Pay in CKB"]].map(([h, t]) => `<a href="${h}">${t}</a>`).join("")}</div>
    </div>
    <div class="hero-art laptop-art"><div class="arc"></div>${star("spark")}${star("spark two")}${mascot("wave", 118, "hero-mascot")}
      <div class="laptop" aria-hidden="true"><div class="screen"><div class="mini-side">${logo("/").replace(/^<a[^>]*>/, "<span class=\"logo\">").replace(/<\/a>$/, "</span>")}${["Home", "Events", "Marketing", "Agent", "Payouts"].map((x, i) => `<span class="${i === 1 ? "on" : ""}">${x}</span>`).join("")}</div>
        <div class="mini-main"><div class="mini-head"><b>My events</b><span>View all ${icon("arrow", 10)}</span></div>
          <div class="mini-card"><img src="/img/ex-concert.webp" alt=""><div><b>Concert in Accra</b><small>${icon("calendar", 10)} Sample event</small><em>${icon("checkCircle", 10)} Selling</em></div>
            <svg viewBox="0 0 120 40"><polyline points="0,36 18,30 34,32 50,22 66,24 82,14 100,12 120,4" fill="none" stroke="#FFB400" stroke-width="3"/></svg></div>
          <div class="mini-rail">${star("tiny-star")} <span>Agent: posted a fresh poster. Budget left: 45 CKB.</span></div></div></div><div class="base"></div></div>
    </div>
  </div></section>
  <section class="built-band"><div class="wrap built-on"><span>Built on</span><b>Fiber Network</b><b>Nervos CKB</b><b>Spore</b><b>BNB Smart Chain</b><b>DeepSeek</b><b>Cloudflare Workers AI</b><a class="ul" href="/docs/under-the-hood">How it fits together</a></div></section>
  <section data-reveal class="panel protect" id="protected"><div class="wrap">
    <div class="panel-head"><div><span class="chip green"><i></i>Protected by Fiber</span><h2>Nobody has to pay first and hope.</h2>
      <p class="lead">When someone buys a ticket on Stubb, their payment is held while the ticket is secured. The buyer gets the ticket, or the payment is refunded. Your ticket or your money back, guaranteed by code.</p></div>
      <div class="protect-side">${mascot("shield", 116)}<a class="btn outline" href="/how-it-works">How it works ${icon("arrow", 16)}</a></div></div>
    <ol class="protect-steps" data-stagger>${([
      ["lock", "Payment held", "Your payment is held through Fiber. It is not sent to anyone yet."],
      ["ticket", "Ticket secured", "Your ticket is stored separately on CKB, under a lock only you can open."],
      ["key", "One secret unlocks both", "Claiming your ticket releases the payment to the organizer, in one move."],
      ["refresh", "No ticket? Get refunded.", "Not picked in a draw, not claimed in time, or the sale is cancelled: the hold is cancelled and the payment goes back to you."],
    ] as const).map(([ic, t, x], i) => `<li><span class="p-num">${i + 1}</span><span class="m-ic">${icon(ic, 22)}</span><b>${t}</b><p>${x}</p></li>`).join("")}</ol>
    <p class="protect-foot">${icon("shieldCheck", 18)} <span>Every step has been run on the public testnets and recorded. <a class="ul" href="/docs/proofs">See the proofs</a> or <a class="ul" href="/verify">recompute a draw</a> yourself.</span></p>
  </div></section>

  <section data-reveal class="panel" id="one-place"><div class="wrap">
    <div class="panel-head"><div><h2>Your event's ticket office, marketing team and CFO. In one place.</h2><p class="lead">Stubb brings your tickets, event marketing and spending together, for parties, concerts and crypto events alike, so you can run your event without juggling different tools.</p></div></div>
    <div class="one-grid" data-stagger>
      <article class="card pad one-card">${icon("ticket", 26)}<h3>Tickets</h3><p class="muted">Tickets that come with a promise. Sell first come, first served or run a fair draw. The buyer gets the ticket, or the payment is refunded.</p><a class="ul small" href="#how">How tickets work</a></article>
      <article class="card pad one-card">${icon("sparkle", 26)}<h3>Posters</h3><p class="muted">Your event deserves better than a last minute flyer. Tell Stubb about your event and it makes posters in story and square sizes, with your event details printed clearly.</p><a class="ul small" href="#posters">See examples</a></article>
      <article class="card pad one-card">${icon("wallet", 26)}<h3>Agent CFO</h3><p class="muted">Keep your marketing spend under control. Set your budget and rules, and Stubb runs promotion, tracks poster spending and stops when your limits are reached. It can't touch ticket money.</p><a class="ul small" href="#cfo">The rules</a></article>
    </div>
  </div></section>

  <section data-reveal class="panel split"><div class="wrap live-row">
    <div><h2>Make your next event easier to run.</h2><p class="lead">Bring ticketing, marketing and event spending together with Stubb.</p><a class="btn yellow" href="/app/create">Get started ${icon("arrow", 16)}</a></div>
    <ol class="live-steps" data-stagger>${[["calendar", "Create your event", "Tell the agent about your event."], ["ticket", "Sell tickets", "Start selling instantly."], ["megaphone", "Market with Agent CFO", "Let the agent promote it for you."], ["chart", "Track & manage", "See results and manage your event."]].map(([ic, t, x], i) => `<li><span class="n">${i + 1}</span><span class="badge-ic">${icon(ic as never, 22)}</span><b>${t}</b><small>${x}</small></li>`).join(`<li class="arr" aria-hidden="true">${icon("arrow", 16)}</li>`)}</ol>
    <p class="one-strip">${icon("zap", 18)} Less time switching tools. More time making your event happen.</p>
  </div></section>

  <section data-reveal class="panel" id="posters"><div class="wrap">
    <div class="panel-head"><div><h2>Your event deserves better than a last minute flyer.</h2><p class="lead">Example posters made with Stubb. The photo is drawn by AI with no words in it. The words and the QR code are printed by Stubb, so names, dates and prices are always right.</p></div><a class="btn yellow" href="/app/create">Make yours ${icon("arrow", 16)}</a></div>
    ${mascot("megaphone", 120, "m-posters")}<div class="poster-strip" data-stagger>${[["ex-owambe", "Owambe in Lagos"], ["ex-gala", "Gala night"], ["ex-concert", "Concert in Accra"], ["ex-summit", "Summit in Nairobi"]].map(([f, alt]) => `<figure><img src="/img/${f}.webp" width="540" height="960" alt="Example Stubb poster: ${alt}" loading="lazy"><figcaption>${alt}</figcaption></figure>`).join("")}</div>
    <p class="muted small">Every kept poster gets a fingerprint. Anyone can <a class="ul" href="/posters/check">check a poster</a> to see it's the real one, not a copy with a changed price or link.</p>
  </div></section>

  <section data-reveal class="panel split" id="cfo"><div class="wrap two">
    <div><span class="chip yellow">Autonomous, inside your rules</span><h2>Keep your marketing spend<br>under control.</h2><p class="lead">Switch it on and the Stubb agent markets your event on its own. It makes your first poster when sales open and tries a fresh look when sales are slow. Every payment is a Fiber hold with a receipt in your log.</p>
      <h3 class="mt">What it does by itself</h3>
      <ul class="ticks">${["Makes your first poster when sales open", "Tries a fresh look when sales are slow, at most every 12 hours", "Pays for each poster over Fiber from your budget", "Sends you a money report: ticket money held, paid out and refunded; budget spent and left", "Stops by itself when the budget runs out, and tells you"].map((t) => `<li>${icon("check", 16)}<span>${t}</span></li>`).join("")}</ul>
      <h3 class="mt">What it can never do</h3>
      <ul class="ticks no">${["Touch ticket money: buyers' payments are Fiber holds only the ticket's secret can settle", "Pay anyone but Stubb's own tools", "Spend past your budget or daily limit", "Change its own rules"].map((t) => `<li>${icon("x", 16)}<span>${t}</span></li>`).join("")}</ul>
      <div class="safe">${icon("shield", 22)}<div><b>Ticket money is out of reach.</b><span>The agent never touches ticket money. Buyers' payments are Fiber holds only the ticket's secret can settle.</span></div>${mascot("coin", 74, "m-safe")}</div>
    </div>
    <div class="card pad cfo-sample"><div class="row-between">${logo("/").replace(/^<a[^>]*>/, "<span class=\"logo\">").replace(/<\/a>$/, "</span>")}${chip("Agent active", "green", true)}</div>
      <h4>Agent status</h4><p class="muted small">Running within your rules and budget.</p>
      <h4>Allowed actions</h4><ul class="ticks yes">${["Make posters for your event", "Pay for them from your budget, over Fiber", "Send you a money report"].map((t) => `<li>${icon("checkCircle", 16)}<span>${t}</span></li>`).join("")}</ul>
      <h4>The rules you set</h4>
      ${[["Marketing budget", "50 CKB"], ["Most per day", "15 CKB"], ["Slow sales means", "Under 30% sold at half time"], ["What it may pay for", "Stubb posters only"]].map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join("")}
      <a class="btn yellow block" href="/app/agent">Set up your CFO ${icon("arrow", 16)}</a></div>
  </div></section>

  <section class="problem"><div class="wrap"><p>Fake tickets and fake bank alerts happen for one reason: someone has to pay first and hope. <b>With Stubb, nobody does.</b></p></div></section>

  <section data-reveal class="panel why"><div class="wrap">
    <div class="panel-head"><div><h2>Why we built Stubb</h2><p class="lead">It keeps happening, on both sides of the sale.</p></div></div>
    <div class="why-grid">${WHY.map(([where, fact, srcs]) => `<article class="card pad why-card"><span class="why-where">${where}</span><p>${fact}</p><span class="why-src">${srcs.map(([src, href]) => `<a class="ul small" href="${href}" target="_blank" rel="noopener noreferrer">${src} ${icon("external", 12)}</a>`).join("")}</span></article>`).join("")}</div>
    <p class="why-end">Fans get fake tickets. Organizers get fake payments. Both happen because someone has to pay first. <b>Stubb takes that step away.</b></p>
  </div></section>

  <section data-reveal class="panel" id="how"><div class="wrap">
    <div class="panel-head"><div><h2>Four steps. Nobody pays first.</h2><p class="lead">Your payment and your ticket change hands in one move: the secret that opens your ticket is the only thing that releases the organizer's money.</p></div><a class="btn yellow" href="/how-it-works">How it works ${icon("arrow", 16)}</a></div>
    ${swapFlow()}
    ${stepsRow()}
  </div></section>

  <section data-reveal class="panel split" id="pay"><div class="wrap two">
    <div><h2>Pay your way.</h2><p class="lead">CKB from your own wallet, or demo money to try it. USDT is coming soon. If there's no ticket for you, all of it comes back.</p>${payWays()}</div>
    <div class="card pad"><h3>Our promise</h3>${promise()}</div>
  </div></section>

  <section data-reveal class="panel split"><div class="wrap two">
    <div><h2>Drops open now</h2><p class="lead">A drop is a ticket sale with a set number of tickets. Buy into one, and you get a ticket or your money back. Six designs, one for every kind of night.</p><a class="btn yellow" href="/explore">Browse drops ${icon("arrow", 16)}</a><p class="interest" id="interest"></p></div>
    <div id="featured">${deck(undefined)}</div>
  </div></section>

  <section data-reveal class="panel split" id="fees"><div class="wrap two">
    <div><h2>Transparent and fair.</h2><p class="lead">A simple fee that helps you keep more. Sell to people who have never heard of you: they don't have to trust you.</p>
      <ul class="ticks yes">${["2% a ticket sold, nothing else", "No hidden charges", "Entries that aren't picked and refunds cost you nothing"].map((t) => `<li>${icon("checkCircle", 16)}<span>${t}</span></li>`).join("")}</ul>
      ${feeBars(s)}
      <a class="btn yellow" href="/organizers">See pricing details ${icon("arrow", 16)}</a></div>
    <div class="card pad price-card"><div class="row-between"><div><b class="pc-t">Stubb fee</b><span class="muted small">of each ticket sold</span></div><b class="pc-big">2%</b></div>
      <h4>Example: a $100 ticket</h4>
      <div class="kv"><span>Ticket sale</span><b>$100.00</b></div><div class="kv"><span>Stubb fee (2%)</span><b>-$2.00</b></div>
      <div class="kv keep"><span>You keep</span><b>$98.00</b></div>
      <p class="muted small">Buyers add a 3% ticket guarantee at checkout, or you cover it and keep about 95%.</p>
      <table class="cmp"><thead><tr><th>Platform</th><th>Fee</th><th>You keep</th></tr></thead><tbody><tr class="us"><td>${logo("/").replace(/^<a[^>]*>/, "<span class=\"logo\">").replace(/<\/a>$/, "</span>")}</td><td>2%</td><td>98%</td></tr><tr><td>Usual platforms</td><td>8% + a fixed fee</td><td>under 92%</td></tr></tbody></table></div>
  </div><div class="wrap">${blackBar()}</div></section>

  <section data-reveal class="panel split"><div class="wrap two">
    <div><h2>The agent sets it up.<br>Fixed rules run it.</h2>${agentPitch()}<a class="btn yellow" href="/app/create">Try it ${icon("arrow", 16)}</a></div>
    <div>${agentCard(s)}</div>
  </div></section>

  <section data-reveal class="panel split"><div class="wrap two">
    <div><h2>Every money path, run in public.</h2><p class="lead">We haven't sold to the public yet. What we have done: run whole drops on public test networks, with every payment, refund and ticket linked so anyone can check it.</p>
      <a class="btn yellow" href="/docs/proofs">See the proofs ${icon("arrow", 16)}</a></div>
    <div class="benefits">${[
      ["checkCircle", `<span data-count="13">13</span> proofs recorded`, "Each with its raw results, and explorer links for every testnet step."],
      ["refresh", `<span data-count="500">500</span> payments refunded within 41 seconds`, "Every coin back, on a local Fiber network."],
      ["shield", `<span data-count="362">362</span> tests`, "On every rule, money path and failure path, run on every change."],
    ].map(([ic, t, x]) => `<div class="benefit">${icon(ic as never, 22)}<div><b>${t}</b><span>${x}</span></div></div>`).join("")}</div>
  </div></section>

  <section data-reveal class="panel split"><div class="wrap two">
    <div><h2>Check a draw.<br>Build trust.</h2><p class="lead">For drops that will sell out, a draw no one can rig, not even us, picks who gets in. Enter a drop to see the proof and recompute it yourself.</p>${verifyForm()}</div>
    <div class="center"><span class="shield-wrap">${shieldArt()}</span></div>
  </div></section>

  <section data-reveal class="panel"><div class="wrap narrow"><h2 class="center-t">Questions</h2>${faq()}</div></section>
  <section data-reveal class="closing"><img class="closing-scene" src="/img/crowd.webp" width="1344" height="756" alt="" loading="lazy" decoding="async"><div class="wrap"><h2>What are you selling tickets for?</h2>
    <p>Say it in one sentence. Stubb drafts the sale; you check it and publish.</p>
    <form class="start-box" id="start"><textarea id="start-msg" maxlength="600" rows="2" aria-label="Your event in one sentence" placeholder="${esc(askText(s))}"></textarea><button class="btn yellow lg">Draft my sale ${icon("arrow")}</button></form></div></section>`);
  bindVerify();
  motion();
  document.getElementById("start")!.onsubmit = (ev) => {
    ev.preventDefault();
    const msg = (document.getElementById("start-msg") as HTMLTextAreaElement).value.trim();
    if (msg) sessionStorage.setItem("stubb.ask", msg);
    go("/app/create");
  };
  try {
    const drops = await api<PublicDrop[]>("/drops");
    const live = drops.filter((d) => d.phase === "open").sort((a, b) => b.entries - a.entries)[0] ?? drops[0];
    document.getElementById("featured")!.innerHTML = deck(live);
    motion(document.getElementById("featured")!);
    if (live?.mode === "instant" && live.sold) document.getElementById("interest")!.innerHTML = `${icon("ticket", 16)} ${live.sold.toLocaleString()} ${live.sold === 1 ? "ticket" : "tickets"} sold for ${esc(live.name)}, ${(live.left ?? 0).toLocaleString()} left`;
    else if (live?.mode !== "instant" && live?.entries) document.getElementById("interest")!.innerHTML = `${icon("users", 16)} ${live.entries.toLocaleString()} ${live.entries === 1 ? "person has" : "people have"} entered ${esc(live.name)}`;
  } catch (e) {
    document.getElementById("featured")!.innerHTML = failed((e as Error).message);
  }
}

function bindVerify() {
  for (const f of document.querySelectorAll<HTMLFormElement>("[data-verify]")) {
    f.onsubmit = (ev) => {
      ev.preventDefault();
      const q = String(new FormData(f).get("q") ?? "").trim();
      const id = q.match(/\/d\/([^/?#]+)/)?.[1] ?? q;
      if (id) go(`/verify?drop=${encodeURIComponent(id)}`);
    };
  }
}

// ---------- how it works ----------

export function moneyFlow() {
  const node = (ic: string, label: string, tone = "") => `<div class="flow-node ${tone}">${icon(ic as never)}<span>${label}</span></div>`;
  return `<div class="flow">${node("wallet", "Payment held")}
    <div class="flow-split"><div class="flow-row">${node("ticket", "Ticket claimed", "y")}<span class="flow-arrow">→</span>${node("checkCircle", "Organizer paid", "g")}</div>
    <div class="flow-row">${node("x", "Not picked or not claimed", "r")}<span class="flow-arrow">→</span>${node("refresh", "Automatic refund")}</div></div></div>`;
}

export function howItWorks() {
  root().innerHTML = publicPage("/how-it-works", `
  <section class="page-hero"><div class="wrap two">
    <div><h1>Nobody goes first.</h1><p class="lead">Your payment and your ticket change hands in one move, so you get the ticket or your money back.</p><a class="btn yellow" href="/explore">Explore drops ${icon("arrow", 16)}</a></div>
    <div class="hero-art small">${heroTicket()}</div></div></section>
  <section class="panel"><div class="wrap">${stepsRow()}</div></section>
  <section class="panel"><div class="wrap two">
    <div><h2>Where your money is</h2><p>When you pay, your payment is locked, not sent. Stubb never holds it. It waits under a lock that only two things can open.</p>
      <p>When you claim your ticket, the claim itself releases the payment to the organizer, at that moment and not before. If you're not picked in a draw, don't claim in time, or the sale is cancelled, the lock opens back to you and the money returns on its own. Nobody, including Stubb, can take it any other way.</p></div>
    <div class="card pad">${moneyFlow()}</div></div></section>
  <section class="panel"><div class="wrap two">
    <div><h2>How the draw stays fair</h2><p>Most drops sell first come, first served. When an organizer expects to sell out, they choose a draw instead. When a draw drop is created, a secret seed is locked in and its fingerprint is published on the drop page. It can't be changed later without everyone seeing.</p>
      <p>When entries close, the list of entries is frozen. The draw then mixes the seed with a Bitcoin block mined after the close, which no one can predict or choose. Same inputs, same winners: anyone can recompute the result and check it.</p>
      <a class="btn outline" href="/verify">Verify a draw</a></div>
    <div class="card pad"><ol class="numbered"><li>Seed locked in at the start</li><li>Entry list frozen at close</li><li>A later Bitcoin block mixed in</li><li>Winners anyone can recompute</li></ol></div></div></section>
  <section class="panel"><div class="wrap two">
    <div><h2>Under the hood</h2><p>The payment is a <b>Fiber hold invoice</b>: held in a payment channel, not sent. The ticket is a <b>Spore item on CKB</b> under a lock that opens with the same secret. Your browser makes that secret, and claiming the ticket reveals it, which is exactly what lets the organizer collect.</p>
      <p>Paying in USDT (coming soon) adds a third lock on BNB Smart Chain, tied to the same secret, so the hub that changes USDT into a Fiber payment can't keep it either.</p>
      <a class="btn outline" href="/docs/under-the-hood">How Stubb uses Fiber and CKB</a></div>
    <div class="card pad"><ol class="numbered"><li>Fiber holds the payment</li><li>CKB holds the ticket</li><li>One secret opens both</li><li>No secret, no money moves: it goes back</li></ol></div></div></section>`);
  motion();
}

// ---------- for organizers ----------

/** The integrations that come next, in order (no dates). */
const ROADMAP: [string, string, string][] = [
  ["wallet", "USDT", "Pay in USDT on BNB Smart Chain, from a wallet or straight from an exchange. It already works in our test runs."],
  ["megaphone", "Email and SMS", "Claim reminders and tickets sent by email and text message, not only in the app."],
  ["zap", "Fiber and CKB mainnet", "Real money on Fiber Network and CKB mainnet, with the same locks as today."],
  ["shield", "RUSD payouts", "Organizers paid in RUSD, a dollar stablecoin on CKB, over Fiber."],
  ["wallet", "Pay without crypto", "Fans top up a wallet from mobile money or a card through an on-ramp partner, then pay on Fiber as today."],
  ["key", "Your own Fiber node", "Organizers connect their own Fiber node and receive payments on it directly."],
];
const roadmap = () => `<div class="roadmap" data-stagger>${ROADMAP.map(([ic, name, text], i) => `<div class="card pad road" style="--i:${i}"><span class="m-ic">${icon(ic as never, 20)}</span><b>${name}</b><p>${text}</p></div>`).join("")}</div>`;

export async function organizers() {
  const cur: Currency = "USD";
  const s = await sample();
  root().innerHTML = publicPage("/organizers", `
  <section class="page-hero"><div class="wrap two">
    <div><h1>Run your event from one place.</h1><p class="lead">Create your event, sell protected tickets, make your marketing posters and keep track of promotional spending with Stubb. Sell with confidence, get paid when tickets are claimed, and let Stubb handle the busy work. Built for promoters, venues and crypto event hosts.</p><a class="btn yellow" href="/app/create">Start organizing ${icon("arrow", 16)}</a></div>
    <div>${benefits()}</div></div><div class="wrap">${blackBar()}</div></section>
  <section class="panel"><div class="wrap two">
    <div><h2>What it costs</h2>
      <p><b>2% on tickets sold.</b> Typical platforms charge about 8%. Entries that aren't picked and refunds cost you nothing, ever.</p>
      <p><b>The 3% ticket guarantee.</b> Buyers add it at checkout as its own line, and get it back if they aren't picked in a draw or the sale is cancelled. Or you cover it: buyers pay exactly your price and you keep about 95%.</p>
      <p><b>Paid when the ticket is claimed.</b> Each buyer's claim pays you straight away over Fiber, a network for fast payments, in RUSD, a dollar stablecoin (on testnet, CKB).</p></div>
    <form class="card pad calc" id="calc">
      <h3>Fee calculator</h3>
      <div class="row2"><label>Tickets<input name="n" type="number" min="1" value="500"></label><label>Price (${cur})<input name="p" type="number" min="1" value="20"></label></div>
      <label class="switch"><input type="checkbox" name="cover"><span></span>I'll cover the 3% guarantee</label>
      <div class="calc-out" id="calc-out"></div>
    </form></div></section>
  <section class="panel"><div class="wrap two">
    <div><h2>Tell the Stubb agent. It sets up the sale.</h2>${agentPitch()}
      <p class="muted small">Coming soon: venues, vendors and stays for your guests.</p></div>
    <div>${agentCard(s)}<a class="btn yellow sm mt" href="/app/create">Try it ${icon("arrow", 14)}</a></div></div></section>
  <section class="panel" id="roadmap" data-reveal><div class="wrap"><h2>Roadmap</h2><p class="lead">The integrations coming next, in order.</p>${roadmap()}</div></section>`);
  motion();
  const form = document.getElementById("calc") as HTMLFormElement;
  const update = () => {
    const f = new FormData(form);
    const n = Math.max(0, Number(f.get("n"))), p = Math.max(0, Number(f.get("p"))), cover = f.get("cover") === "on";
    const gross = n * p;
    const stubb = gross * 0.02 + (cover ? gross * 0.03 : 0);
    const usual = gross * 0.08;
    document.getElementById("calc-out")!.innerHTML = `
      <div class="kv"><span>Buyers pay per ticket</span><b>${money(cover ? p : p * 1.03, cur)}</b></div>
      <div class="kv"><span>You keep on Stubb</span><b class="good">${money(gross - stubb, cur)}</b></div>
      <div class="kv"><span>You'd keep on a typical platform</span><b>${money(gross - usual, cur)}</b></div>
      <div class="kv total"><span>Difference</span><b>${money(usual - stubb, cur)}</b></div>
      <p class="muted small">Typical platform: about 8%. Buyers pay in CKB at the live rate.</p>`;
  };
  form.oninput = update;
  update();
}

// ---------- explore ----------

export async function explore(_p: string[], q: URLSearchParams) {
  root().innerHTML = publicPage("/explore", `
  <section class="page-hero"><div class="wrap two">
    <div><h1>Find your next event.</h1><p class="lead">Explore events, check the details and get your ticket with buyer protection built in. Your ticket or your money back.</p></div>
    <div id="featured"></div></div></section>
  <section class="panel"><div class="wrap">
    <div class="filters"><label class="search">${icon("search")}<input id="find" placeholder="Search by name or venue" value="${esc(q.get("q") ?? "")}"></label>
    <div class="chips-row" id="kinds"><button class="fchip on" data-kind="">All</button>${Object.entries(KIND_LABEL).map(([k, v]) => `<button class="fchip" data-kind="${k}">${v}</button>`).join("")}</div></div>
    <div id="list">${loading()}</div></div></section>`);
  let drops: PublicDrop[];
  try {
    drops = await api<PublicDrop[]>("/drops");
  } catch (e) {
    document.getElementById("list")!.innerHTML = failed((e as Error).message);
    return;
  }
  const live = drops.filter((d) => d.phase === "open").sort((a, b) => b.entries - a.entries)[0];
  document.getElementById("featured")!.innerHTML = await dropCard(live);
  let kind = "";
  const draw = async () => {
    const text = (document.getElementById("find") as HTMLInputElement).value.toLowerCase();
    const shown = drops.filter((d) => (!kind || d.kind === kind) && (!text || `${d.name} ${d.venue ?? ""}`.toLowerCase().includes(text)));
    const order = (d: PublicDrop) => ["open", "closed", "drawn", "done", "cancelled"].indexOf(d.phase);
    shown.sort((a, b) => order(a) - order(b) || a.closesAt - b.closesAt);
    const rows = await Promise.all(shown.map(async (d) => `<a class="drop-row" href="/d/${esc(d.id)}">${ticketImg(d.id)}
      <div class="dr-main"><b>${esc(d.name)}</b><span>${icon("calendar", 14)} ${when2(d)} ${d.venue ? `· ${icon("pin", 14)} ${esc(d.venue)}` : ""}</span></div>
      <div class="dr-nums"><span><b>${d.tickets.toLocaleString()}</b> tickets</span>${d.mode === "instant" ? `<span><b>${(d.sold ?? 0).toLocaleString()}</b> sold</span><span><b>${(d.left ?? 0).toLocaleString()}</b> left</span>` : `<span><b>${d.entries.toLocaleString()}</b> entered</span><span><b>${esc(d.odds)}</b></span>`}</div>
      <div class="dr-price"><b>${usdt(d.checkout.ticket)}</b><span>${esc(await equiv(d.checkout.ticket))}</span></div>
      <div class="dr-end">${phaseChip(d.phase)}<span class="muted small">${d.phase === "open" ? `Closes in ${left(d.closesAt - Date.now())}` : ""}</span></div></a>`));
    document.getElementById("list")!.innerHTML = rows.length ? `<div class="drop-list">${rows.join("")}</div>` : empty("No drops yet", "Nothing matches. Try another search, or create the first drop.", `<a class="btn yellow" href="/app/create">Create a drop</a>`);
  };
  document.getElementById("find")!.oninput = () => void draw();
  document.getElementById("kinds")!.onclick = (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>("[data-kind]");
    if (!b) return;
    kind = b.dataset.kind!;
    document.querySelectorAll(".fchip").forEach((x) => x.classList.toggle("on", x === b));
    void draw();
  };
  await draw();
}

// ---------- verify a draw ----------

export async function verify(_p: string[], q: URLSearchParams) {
  const id = q.get("drop") ?? "";
  root().innerHTML = publicPage("/verify", `
  <section class="page-hero"><div class="wrap two">
    <div><h1>Check a draw.</h1><p class="lead">Enter a drop link or ID to check that the result was produced fairly, and see the proof.</p>${verifyForm(id)}</div>
    <div class="center"><span class="shield-wrap">${shieldArt()}</span></div></div></section>
  <section class="panel"><div class="wrap narrow" id="receipt">${id ? loading("Checking the draw…") : ""}</div></section>
  <section class="panel"><div class="wrap narrow" id="finished"></div></section>`);
  bindVerify();
  try {
    const drops = await api<PublicDrop[]>("/drops");
    const done = drops.filter((d) => d.draw);
    document.getElementById("finished")!.innerHTML = done.length ? `<h3>Finished draws</h3><div class="link-list">${done.map((d) => `<a href="/verify?drop=${esc(d.id)}">${esc(d.name)}<span>${icon("arrow", 16)}</span></a>`).join("")}</div>` : "";
  } catch { /* the list is a convenience */ }
  if (!id) return;
  const out = document.getElementById("receipt")!;
  try {
    const d = await api<PublicDrop>(`/drops/${encodeURIComponent(id)}`);
    if (!d.draw) {
      out.innerHTML = `<div class="receipt"><h3>${esc(d.name)}</h3><p class="muted">This drop hasn't been drawn yet. ${d.phase === "open" ? `Entries close in ${left(d.closesAt - Date.now())}.` : ""}</p>
        <div class="kv"><span>Seed fingerprint, locked in at creation</span><code>${esc(d.seedCommitment)}</code></div></div>`;
      return;
    }
    const checks = d.draw.entries
      ? verifyDraw({ seed_commitment: d.seedCommitment, revealed_seed: d.draw.seed, entry_list_hash: d.draw.entryListHash, entries: d.draw.entries, tickets: d.tickets, bitcoin_block: { height: d.drawBlock ?? 0, hash: d.draw.blockHash }, winners: d.draw.winners, waitlist: d.draw.waitlist })
      : [];
    const ok = checks.length > 0 && checks.every((c) => c.ok);
    const label: Record<string, string> = {
      "seed matches the commitment published at creation": "The seed matches what was promised at the start",
      "entry list matches the hash frozen at close": "The entry list matches what was frozen at close",
      "recomputed winners equal the published winners": "The winners recompute exactly",
      "recomputed waitlist equals the published waitlist, in order": "The waitlist recomputes exactly, in order",
    };
    out.innerHTML = `<div class="receipt">
      <div class="receipt-head ${ok ? "ok" : "bad"}">${icon(ok ? "checkCircle" : "alert", 28)}<div><b>${ok ? "This draw checks out" : checks.length ? "This draw does not check out" : "This draw can't be checked here"}</b><span>${esc(d.name)} · ${d.draw.entries?.length ?? d.entries} entries · ${d.tickets} tickets</span></div></div>
      ${checks.map((c) => `<div class="check ${c.ok ? "ok" : "bad"}">${icon(c.ok ? "check" : "x")}<span>${label[c.check] ?? esc(c.check)}</span></div>`).join("")}
      <p class="muted small">Checked in your browser just now, from the drop's public record.</p>
      <details class="drawer"><summary>The proof ${icon("down")}</summary>
        <div class="kv"><span>Seed fingerprint</span><code>${esc(d.seedCommitment)}</code></div>
        <div class="kv"><span>Revealed seed</span><code>${esc(d.draw.seed)}</code></div>
        <div class="kv"><span>Bitcoin block${d.drawBlock ? ` #${d.drawBlock.toLocaleString()}, the first mined after entries closed` : ""}</span><a href="${explorer.btcBlock(d.draw.blockHash)}" target="_blank" rel="noopener"><code>${esc(d.draw.blockHash)}</code> ${icon("external", 14)}</a></div>
        <div class="kv"><span>Entry list fingerprint</span><code>${esc(d.draw.entryListHash)}</code></div>
        <div class="kv"><span>Check it yourself</span><code>npm run verify:draw</code></div>
      </details></div>`;
  } catch (e) {
    out.innerHTML = failed((e as Error).message);
  }
}

// ---------- sign in (design 08): one passkey account for buyers and organizers ----------

/** Asks the passkey for its PRF output too: that becomes the key the ticket vault is locked with. */
const withPrf = (options: any) => ({ ...options, extensions: { ...options.extensions, prf: { eval: { first: VAULT_SALT } } } });
/** Takes the PRF output for this tab and strips it, so the server never sees it. */
async function keepPrf(response: any): Promise<{ got: boolean; enabled: boolean }> {
  const prf = response.clientExtensionResults?.prf;
  if (prf) delete response.clientExtensionResults.prf;
  const first = prf?.results?.first;
  if (first) await setVaultKey(first instanceof ArrayBuffer ? first : new Uint8Array(first).buffer);
  return { got: !!first, enabled: !!prf?.enabled || !!first };
}

export function signIn(_p: string[], q: URLSearchParams) {
  const asked = q.get("next");
  const mode = q.get("mode") ?? "signin";
  const shell = (inner: string) => `<header class="site-head"><div class="wrap head-row">${logo()}<div class="head-end"><a class="head-signin" href="/explore">Explore drops</a>${themeToggle()}</div></div></header>
    <main class="signin"><div class="card signin-card">${inner}</div></main>`;
  const devices = `<div class="devices"><span>${icon("faceScan", 26)}</span><span>${icon("fingerprint", 26)}</span><span>${icon("phone", 26)}</span></div>`;
  const link = (m: string) => `/signin?mode=${m}${asked ? `&next=${encodeURIComponent(asked)}` : ""}`;
  if (mode === "key") {
    root().innerHTML = shell(`<h1>Use a drop key</h1><p class="muted">The organizer key you got when you published a drop. It opens that one drop.</p>
      <form id="kf"><label>Drop link or ID<input name="drop" required value="${esc(q.get("drop") ?? "")}" placeholder="stubb.app/d/detty-beach-night"></label>
      <label>Organizer key<input name="key" required autocomplete="off" placeholder="Paste your key"></label>
      <button class="btn yellow block">${icon("key")} Open the drop</button></form>
      <hr><p class="center small"><a class="ul" href="${link("signin")}">Sign in with your passkey instead</a></p>`);
    const f = document.getElementById("kf") as HTMLFormElement;
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const data = new FormData(f);
      const raw = String(data.get("drop")).trim();
      const id = raw.match(/\/d\/([^/?#]+)/)?.[1] ?? raw;
      const key = String(data.get("key")).trim();
      try {
        const m = await api<PublicDrop>(`/drops/${encodeURIComponent(id)}/manage`, { key });
        saveOrganizerKey({ dropId: m.id, name: m.name, key, at: Date.now() });
        toast("Drop added to this device");
        go(`/app/drops/${encodeURIComponent(m.id)}`);
      } catch (e) {
        toast((e as Error).message === "organizer key required" ? "That key doesn't open this drop" : (e as Error).message, "err");
      }
    };
    return;
  }
  const creating = mode === "create";
  root().innerHTML = shell(creating
    ? `<h1>Create your account</h1><p class="muted">One account for the tickets you hold and the drops you run.</p>
      <form id="pf"><label>Your name<input name="name" required maxlength="40" placeholder="Ada or Tide Events" autocomplete="name"></label>
      <button class="btn yellow block">${icon("user")} Create passkey</button></form>${devices}
      <p class="muted small center">Your face, fingerprint or device PIN. No passwords.</p>
      <hr><p class="center small">Already have an account? <a class="ul" href="${link("signin")}">Sign in</a></p>`
    : `<h1>Welcome back</h1><p class="muted">See your tickets on any phone and run your drops.</p>
      <form id="pf"><button class="btn yellow block">${icon("user")} Continue with passkey</button></form>${devices}
      <p class="muted small center">Your face, fingerprint or device PIN. No passwords.</p>
      <hr><p class="center small">New to Stubb? <a class="ul" href="${link("create")}">Create an account</a></p>
      <p class="center small"><a class="muted" href="${link("key")}">Have a drop key? Use it instead</a></p>`);
  const f = document.getElementById("pf") as HTMLFormElement;
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const b = f.querySelector("button")!;
    b.disabled = true;
    try {
      const { startAuthentication, startRegistration } = await import("@simplewebauthn/browser");
      const login = async () => {
        const o = await api<{ flow: string; options: any }>("/auth/login/options", { body: {} });
        const response: any = await startAuthentication({ optionsJSON: withPrf(o.options) });
        await keepPrf(response);
        await api("/auth/login/verify", { body: { flow: o.flow, response } });
      };
      if (creating) {
        const o = await api<{ flow: string; options: any }>("/auth/register/options", { body: { name: String(new FormData(f).get("name")).trim() } });
        const response: any = await startRegistration({ optionsJSON: withPrf(o.options) });
        const prf = await keepPrf(response);
        await api("/auth/register/verify", { body: { flow: o.flow, response } });
        // Most passkeys only give the PRF output when used, not when made: one more touch locks the tickets in.
        if (prf.enabled && !prf.got) await login().catch(() => undefined);
        toast("Account created");
      } else {
        await login();
        toast("Signed in");
      }
      await syncVault();
      const m = await me();
      go(asked?.startsWith("/") && !asked.startsWith("//") ? asked : m?.drops.length ? "/app" : "/tickets");
    } catch (e) {
      const msg = (e as Error).name === "NotAllowedError" ? "The passkey request was cancelled" : (e as Error).message;
      toast(msg, "err");
      b.disabled = false;
    }
  };
}
