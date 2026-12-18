/** Docs home (page 6) and the article template (page 7), with the eight articles. */
import { esc } from "./lib.js";
import { moneyFlow } from "./public.js";
import { go, root } from "./router.js";
import { icon, notFound, publicPage } from "./ui.js";

type Group = "Buyers" | "Organizers" | "Developers";
/** Testnet explorers, for the proofs article. */
const CKB = "https://testnet.explorer.nervos.org/transaction/";
const BSC = "https://testnet.bscscan.com/tx/";
interface Article { slug: string; group: Group; title: string; summary: string; intro: string; sections: [id: string, heading: string, html: string][] }

const A: Article[] = [
  {
    slug: "buyer-guide", group: "Buyers", title: "Buyer guide", summary: "Learn how to find drops and buy tickets.",
    intro: "Pay once, and either get a ticket or get your money back.",
    sections: [
      ["entering", "Buying a ticket", `<p>Most drops are <b>first come, first served</b>: your ticket is made as soon as your payment is held. Organizers who expect to sell out can run a <b>fair draw</b> instead: everyone enters, a draw picks who gets in, and everyone else is refunded. The drop page says which.</p><ol><li>Open the drop's link and tap <b>Buy ticket</b> (or <b>Enter</b>, for a draw).</li><li>Check the two lines at checkout: the ticket and the 3% ticket guarantee (or "included by the organizer").</li><li>Choose how to pay, then pay the exact amount shown.</li></ol>`],
      ["paying", "Ways to pay", `<table><tr><th>Option</th><th>What you do</th></tr>
        <tr><td>Pay with CKB</td><td>Give a CKB address you control for refunds, then send the CKB amount shown before the countdown ends. The amount is fixed at the rate when you enter.</td></tr>
        <tr><td>Try it with demo money</td><td>No wallet needed: Stubb's test wallet pays in test CKB for you, and refunds go back to it. Everything else is the real flow: your secret, your ticket, your claim. Up to 3 tickets a day.</td></tr>
        <tr><td>Pay with USDT</td><td>Coming soon: from a wallet on BNB Smart Chain, or straight from an exchange. It already works in our test runs.</td></tr></table>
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
      ["create", "Creating a drop", `<p>On the first step the Stubb agent says hi and asks about your event. Describe it, typed or spoken: it asks for anything missing, fills in the form for you to check, and takes changes. Or fill the form yourself.</p><ol><li><b>Details:</b> name, category, date, venue and city. They print on the ticket, so each has a length limit.</li><li><b>Sale type:</b> how tickets sell (first come, first served, or a fair draw when you expect to sell out), how many, when sales end or entries close, the claim window, a waitlist (draws only) and promoter links. Entries, the draw and the claim window must fit in one payment hold, so with a 24 hour claim window entries can stay open up to 12.5 days.</li><li><b>Price:</b> in US dollars or CKB, and who pays the 3% ticket guarantee: buyers, or you.</li><li><b>Ticket look:</b> pick one of six styles, and if you like, have Stubb paint the background in that style's colours. Then check everything and publish.</li></ol><p>At publish, your price is fixed in dollars, rounded up to the cent, so every buyer pays the same. Buyers pay in CKB at the live rate.`],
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
      ["example", "Worked example", `<table><tr><th>500 tickets at $15</th><th>Platform keeps</th></tr><tr><td>Typical platform: 8% + a fixed fee a ticket</td><td>over $600</td></tr><tr><td>Stubb: 2%</td><td>$150</td></tr><tr><td>Stubb, you cover the guarantee</td><td>$150 + $225 guarantee</td></tr></table>`],
    ],
  },
  {
    slug: "security", group: "Organizers", title: "Security", summary: "Keep your event safe and fair.",
    intro: "What can't go wrong, and what you should know.",
    sections: [
      ["cant", "What can't happen", `<ul><li>The organizer can't take a payment unless the buyer claims their ticket.</li><li>Stubb can't keep held money: it can only pass it on when a ticket is claimed, or send it back.</li><li>No one can pick the draw's result, and anyone can check it.</li><li>A ticket can't be copied or sold twice, and a screenshot of the door code doesn't work.</li></ul>`],
      ["know", "What you should know", `<ul><li>Keys live in your browser: export organizer keys, and enter and claim from the same phone.</li><li>A CKB payment returns the same CKB; its dollar value may have moved.</li><li>This build runs on public testnets: payments use test CKB, not real money.</li></ul><p>Every step of a sale is recorded and can be checked on the testnet explorers: see <a href="/docs/proofs">Proofs you can check</a>.</p>`],
    ],
  },
  {
    slug: "under-the-hood", group: "Developers", title: "How Stubb uses Fiber and CKB", summary: "The one secret behind every ticket, step by step.",
    intro: "Every ticket and every payment hangs on one secret that only the buyer has. This is how Fiber, CKB and the other chains use it.",
    sections: [
      ["idea", "The one idea", `<p>The buyer's browser makes a random secret. Its sha256 fingerprint (the <b>payment hash</b>) is the only thing anyone else sees. Three locks are tied to that one hash:</p><ul><li><b>The payment</b>: a Fiber hold invoice on the organizer's node. The money is held in the channel, not sent.</li><li><b>The ticket</b>: a Spore item on CKB under Stubb's lock, which opens to the buyer only with the secret.</li><li><b>The USDT</b>, when paying with USDT (coming soon in the app): a lock on BNB Smart Chain that opens to the hub only with the secret.</li></ul><p>Claiming the ticket on CKB reveals the secret on chain. The organizer settles the held Fiber payment with that same secret, so they are paid at the moment the buyer gets the ticket: never before, and never without it. Stubb never has the secret before the buyer uses it, so it can't move the money.</p>`],
      ["flow", "A sale, step by step", `<table><tr><th>Step</th><th>What happens</th><th>Where</th></tr>${[
        ["1. Pay", "The organizer's node issues a hold invoice for the buyer's payment hash. The payment arrives and waits as <i>held</i>.", "Fiber"],
        ["2. Ticket", "First come, first served: the ticket is minted at once. Draw: when entries close, the winners are picked and their tickets minted.", "CKB (Spore)"],
        ["3. Claim", "The buyer moves the ticket to their own key, which puts the secret on chain.", "CKB"],
        ["4. Settle", "The organizer's node settles the held invoice with that secret. The organizer is paid.", "Fiber"],
        ["5. Refund", "Not picked, not claimed in time, or the sale cancelled: the held invoice is cancelled and the money goes back in about 0.2 s. An unclaimed ticket returns to the organizer after its timeout.", "Fiber, CKB"],
        ["6. Door", "At check in the ticket is destroyed and its CKB goes back to the organizer, so an attended ticket costs 0.001 CKB.", "CKB"],
      ].map(([a, b, c]) => `<tr><td><b>${a}</b></td><td>${b}</td><td>${c}</td></tr>`).join("")}</table>`],
      ["fiber", "The Fiber calls", `<p>Stubb talks to Fiber 0.10.1 over its JSON RPC with a small typed client:</p><table><tr><th>Call</th><th>Used for</th></tr>${[
        ["new_invoice", "A hold invoice on the buyer's payment hash (no preimage given, so the node can't settle it alone)"], ["get_invoice", "Is the payment held yet?"],
        ["settle_invoice", "Pay the organizer with the secret the claim revealed"], ["cancel_invoice", "Refund: release the hold back to the buyer"],
        ["send_payment / get_payment", "The hub pays an organizer's hold invoice for a USDT or CKB buyer"], ["node_info", "Checks each node is up when the server starts"],
      ].map(([a, b]) => `<tr><td><code>${a}</code></td><td>${b}</td></tr>`).join("")}</table><p>Measured limits: a hold lasts from 2 h 40 min to 328 h through one hub, and a channel holds 64 open payments at once. Stubb's rules keep every sale inside them.</p>`],
      ["ckb", "The ticket on CKB", `<p>Each ticket is a <b>Spore</b> item that stores a small record: the drop, the ticket number and a fingerprint of its design. It sits under Stubb's ticket lock, a Rust script for CKB VM, with two ways to open:</p><ul><li><b>Claim:</b> the secret whose sha256 is the payment hash, and the ticket can only go to the buyer's own key. Binding the recipient matters: once the secret is public, the organizer must not be able to take the ticket with it.</li><li><b>Take back:</b> the organizer, only after the claim window has ended (CKB itself refuses it earlier).</li></ul><p>On the public CKB testnet the lock refused six attacks: a wrong secret, the ticket sent to an attacker or to the organizer, the ticket's type dropped, and two early take backs.</p>`],
      ["pay", "Paying with CKB, and USDT soon", `<p><b>In the app today buyers pay in CKB.</b> The buyer sends CKB to their entry's own lock on CKB, built from the same payment hash: the hub can take it only with the secret, and a buyer who isn't picked gets it back at once. Visitors without a wallet can use demo money: Stubb's test wallet pays the lock for them, and refunds go back to that wallet.</p><p><b>USDT, coming soon to the app, already works in our test runs.</b> USDT can't travel on Fiber, so a hub sits between the buyer and the organizer. The buyer locks USDT on BNB Smart Chain in Boltz's open source swap contract under the same payment hash, from a wallet or by sending to a deposit address from an exchange. The hub then pays the organizer's hold invoice from its own funds. It can only take the USDT with the secret, which it learns only when the organizer is paid. If it won't refund a buyer who wasn't picked, the buyer takes the USDT back alone after a timelock that always outlasts the Fiber hold. </p>`],
      ["draw", "The draw", `<p>A seed is committed when the drop is created, the entry list is frozen at close, and the first Bitcoin block mined after the close is mixed in. Nobody can pick it, and anyone can recompute it on the <a href="/verify">Verify page</a>.</p>`],
      ["status", "What runs where", `<ul><li><b>Live on public testnets:</b> Fiber testnet payments, Spore tickets and the ticket lock on CKB testnet. Paying in USDT on BNB Smart Chain testnet is proven in our runs and opens in the app soon.</li><li><b>Test money only:</b> test CKB, or demo money from Stubb's test wallet. Organizers are paid in CKB on testnet; RUSD payouts are the mainnet design, because the testnet RUSD faucet is down.</li><li><b>Run by Stubb in this demo:</b> the hub and the organizer's Fiber node. In production organizers connect their own node.</li></ul><p>Every claim has a recorded run: see <a href="/docs/proofs">Proofs you can check</a>.</p>`],
    ],
  },
  {
    slug: "verify-a-draw", group: "Developers", title: "Verify a draw yourself", summary: "Learn how to check results.",
    intro: "Three checks, in your browser or on your own machine.",
    sections: [
      ["page", "On the Verify page", `<p>Enter a drop link or ID on <a href="/verify">Verify a draw</a>. Your browser recomputes the draw from the drop's public record and checks that:</p><ol class="num"><li>the seed matches what was promised at the start,</li><li>the entry list matches what was frozen at close,</li><li>the winners (and waitlist) recompute exactly.</li></ol>`],
      ["cli", "From the command line", `<p>With Stubb's source code, recompute any saved draw record:</p><pre><code>npm install
npm run verify:draw -- path/to/draw-record.json</code></pre>`],
    ],
  },
  {
    slug: "developer-reference", group: "Developers", title: "Developer reference", summary: "Integrate with Stubb.",
    intro: "A plain JSON API. Amounts are decimal strings.",
    sections: [
      ["routes", "Routes", `<table><tr><th>Route</th><th>What it does</th></tr>${[
        ["POST /api/drops", "Create a drop; returns the organizer key once"], ["GET /api/drops", "Every drop, public view"], ["GET /api/drops/:id", "One drop, public view"],
        ["POST /api/drops/:id/entries", "Enter: pay in CKB (USDT from a wallet or to an address: coming soon in the app)"], ["POST /api/entries/:hash/demo", "Pay a CKB entry with demo money; GET /api/demo says if it is on"], ["GET /api/entries/:hash", "An entry's status"], ["POST /api/ckb/lock", "The CKB lock for the buyer's own key (where the ticket goes)"],
        ["POST /api/entries/:hash/claim", "Claim a ticket with the buyer's secret"], ["POST /api/entries/:hash/door", "Prepare the door check for the holder to sign"], ["GET /api/rates/:currency", "Local currency per USDT, with the rate's time"],
        ["POST /api/drops/:id/close", "Organizer: freeze the entry list"], ["POST /api/drops/:id/draw", "Organizer: draw with a Bitcoin block from after the close"], ["POST /api/drops/:id/extend", "Organizer: keep an instant sale open longer (and move the event date)"], ["GET /api/drops/:id/manage", "Organizer: entries, log, report and the agent's feed"],
        ["GET /api/drops/:id/report", "Organizer: earnings, promoters and fees"], ["POST /api/drops/:id/checkin", "Organizer or gate staff: admit a door code"], ["POST /api/agent/draft", "Signed in: the Stubb agent drafts a drop from one message (never publishes)"],
        ["POST /api/auth/register/options", "Passkey sign up (then /verify); login works the same way"], ["GET /api/me", "The signed in account"],
      ].map(([r, w]) => `<tr><td><code>${r}</code></td><td>${w}</td></tr>`).join("")}</table><p>Organizer routes take the owner's passkey session or <code>Authorization: Bearer &lt;organizer key&gt;</code>. Every write must be JSON.</p>`],
      ["example", "Example", `<pre><code>curl -X POST /api/drops -H 'content-type: application/json' \\
  -d '{"name":"Detty Beach Night","kind":"party","priceUsdt":"14.77","tickets":500,"entryWindowMinutes":1440}'</code></pre>`],
      ["proofs", "Proofs", `<p>Every claim is backed by a recorded run; see <a href="/docs/proofs">Proofs you can check</a> for each testnet step on the explorer.</p>`],
    ],
  },
  {
    slug: "proofs", group: "Developers", title: "Proofs you can check", summary: "Open every testnet step on the explorer.",
    intro: "Each run below happened on public testnets. Open any step on the explorer, or check a secret yourself.",
    sections: [
      ["secret", "Check one secret yourself", `<p>A buyer's secret stays on their phone until they claim. Claiming puts it on chain, and that is what pays the organizer. Here is one from a real sale paid in CKB:</p><ul class="proof-steps">
        <li>Open the winner's <a class="ul" href="${CKB}0x31c75f228666c89ac41f46667eeb4473e64d76c57391028f3545fcdfffe02ca9" target="_blank" rel="noopener">ticket claim</a> on the CKB explorer. Its first witness holds the secret <code>0xdeab8222e14fece59bab9750bc43cb84eb5b518dd0ac9058f19f6c57ddc26802</code>.</li>
        <li>Hash it: its sha256 is the payment hash <code>0x00038a18f6dd87d45b3dacb0c8d036f16c936c19dbfe75c1079e7dff31657857</code>, the hash the buyer paid against.</li>
        <li>Only then could Stubb's hub take the buyer's CKB, with the <a class="ul" href="${CKB}0xdb6a7cf19f0418f803ff373e76390e24848bdad174c179d9dbc2a7e9e1545d65" target="_blank" rel="noopener">same secret</a>.</li></ul>
        <pre><code>node -e "console.log(require('crypto').createHash('sha256').update(Buffer.from('deab8222e14fece59bab9750bc43cb84eb5b518dd0ac9058f19f6c57ddc26802','hex')).digest('hex'))"</code></pre>`],
      ["runs", "The runs on public testnets", `<table><tr><th>Run</th><th>What it showed</th><th>On the explorer</th></tr>${[
        ["Paying in CKB", "A winner, a buyer not picked and refunded, a short payment sent back, and 3 attacks refused", [["Payment", `${CKB}0xd811f57e11342fa47299cc189bd12705c88465675c1c46465e21c0c82bd06d44`], ["Refund", `${CKB}0x5225f6aa6791a2040e2c64561a349411d5a666289bb7dd303dc4707c19cf2e06`], ["Claim", `${CKB}0x31c75f228666c89ac41f46667eeb4473e64d76c57391028f3545fcdfffe02ca9`]]],
        ["A whole sale paid in USDT", "Four buyers, a draw, refunds, a ticket claimed and the USDT released, on BSC, Fiber and CKB testnets only", [["USDT locked", `${BSC}0xee6f76984f07a9aa3966a9656fdbd35652462471f85020d9c65bfe6fe6dc4393`], ["Refund", `${BSC}0xb18a862df6c29ec3bda730a3f4c6bc1ede71a2a81348adca2fe76e4b41ff1da8`], ["Ticket made", `${CKB}0xee7d2ba6f749381293e5005b0bd6ea1b38371c60be04260f434eca235fd19457`], ["Claim", `${CKB}0x1b7ec0eaa34cf0661a287cf200100965181d12031a8152c7dde733baa76d5c49`]]],
        ["At the door", "Check in destroys the ticket and gives its CKB back to the organizer", [["Ticket made", `${CKB}0xd914736a79702c37aab7a911ffb8f0ee822fdb68970e54f66bfd16350e29d4d3`], ["Claim", `${CKB}0x160a8b0b0d2bb8185856fdd95df4ce0d1f1ce70122d6fef8aac806a269228062`], ["Check in", `${CKB}0x6d968f835acd365b24fee8a5ccbf62afa5e7ff5fbde1002fc025ad851fda2e15`]]],
        ["Paying by address", "USDT sent from any wallet or exchange: paid exactly, too much, too little and twice, each handled", [["Paid", `${BSC}0x11e515060c1b48f85dfc2e29d1ef233ec5db1c2512861791810cf889ec7fdccc`], ["Overpay returned", `${BSC}0xa1f8a675b490103891848cfc24211160bf98a2462a1c9389eb53c5e8bd7cdf53`]]],
        ["A real Spore ticket", "Stubb's ticket lock deployed, a ticket made and claimed, another returned after its timeout", [["Lock", `${CKB}0x070557f245343cea1ab8d26d22fa7828e72dc0f6e5f058974c0bec2f8b44168e`], ["Claim", `${CKB}0xa934e96ef55d1cfa37978230470e617e457650d731447cc07468d794272f87e5`], ["Returned", `${CKB}0xb4819726e8cf22d5b6238952c226b91aa5d3ba13f54de4bcc0b5e953e5a52291`]]],
      ].map(([t, w, links]) => `<tr><td><b>${t}</b></td><td>${w}</td><td>${(links as string[][]).map(([l, u]) => `<a class="ul" href="${u}" target="_blank" rel="noopener">${l}</a>`).join(" · ")}</td></tr>`).join("")}</table>`],
      ["cfo", "The agent CFO, measured", `<p>The agent CFO checks the organizer's rules in code before every payment. We sent it 5,000 worst-case spending requests a broken or hostile agent could make: over the budget, over the day's limit, while paused, with the agent switched off, and transfers, withdrawals or refunds instead of posters. Each was judged against the rules as the CFO page states them.</p>
        <table><thead><tr><th></th><th>Wrong payments</th><th>Honest requests refused</th></tr></thead><tbody>
        <tr><td><b>With the CFO</b></td><td><b>0</b></td><td>0</td></tr><tr><td>No rules</td><td>4,745</td><td>0</td></tr></tbody></table>
        <p>A runaway agent asking for a poster every 5 minutes for 7 days on a slow sale spent <b>40 CKB</b> of its 50 CKB budget, never more than 10 CKB in a day. With no rules it would have spent 10,080 CKB.</p>`],
      ["devnet", "On a local network", `<p>Other runs used a local Fiber and CKB network: a payment held then refunded or settled, 500 payments held and refunded in 41 seconds, how long a hold can last, one secret that both pays and claims, and a whole sale from start to finish. Each run saved its raw results.</p>`],
    ],
  },
];
const POPULAR = ["how-the-draw-works", "ticket-or-refund", "organizer-guide", "under-the-hood"];
const GROUPS: Group[] = ["Buyers", "Organizers", "Developers"];

export function docsHome(_p: string[], q: URLSearchParams) {
  const term = (q.get("q") ?? "").toLowerCase();
  const hit = (a: Article) => !term || `${a.title} ${a.summary} ${a.intro} ${a.sections.map((s) => s[1] + s[2]).join(" ")}`.toLowerCase().includes(term);
  const link = (a: Article) => `<a href="/docs/${a.slug}"><b>${esc(a.title)}</b><span>${esc(a.summary)}</span>${icon("arrow", 14)}</a>`;
  root().innerHTML = publicPage("/docs", `<section class="docs-hero"><div class="wrap"><h1>Documentation</h1><p class="lead">Learn how Stubb works, how ticket protection is handled and how to organize an event.</p>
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
