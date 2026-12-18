/** The buyer's screens: the drop page, enter and pay, the result, the ticket at the door, and my tickets. */
import { renderSVG } from "uqr";
import {
  api, clock, doorCode, download, esc, hasVaultKey, importEntries, knownMe, signForTicket, syncVault, ticketPublicKey, equiv, findEntry, left, myEntries, newSecret, saveEntry, shortId, usdt, heldAmount, when,
  type EntryStatus, type Hex, type MyEntry, type PublicDrop,
} from "./lib.js";
import { kindLabel, ticketImg } from "./public.js";
import { every, go, root } from "./router.js";
import { bigState, copy, empty, failed, icon, loading, logo, notFound, publicPage, ticketStatus, toast } from "./ui.js";

const qr = (text: string) => renderSVG(text, { border: 1, pixelSize: 6 });
const drop = (id: string) => api<PublicDrop>(`/drops/${encodeURIComponent(id)}`);
const dateOf = (d: PublicDrop) => esc(d.date ?? when(d.closesAt));
const meta = (d: PublicDrop) => `<p class="meta">${icon("calendar", 16)} ${dateOf(d)}${d.venue ? `<span class="dot">•</span>${icon("pin", 16)} ${esc(d.venue)}` : ""}</p>`;
const heldNote = () => `<p class="held-note">${icon("shieldCheck", 16)} Your payment is held while your ticket is secured. If your ticket is not claimed under the sale rules, the payment is refunded. Stubb runs on public testnets, so no real money moves.</p>`;

// ---------- 17. drop page ----------

export async function dropPage([id]: string[], q: URLSearchParams) {
  root().innerHTML = publicPage("/explore", loading());
  let d: PublicDrop;
  try {
    d = await drop(id!);
  } catch (e) {
    root().innerHTML = publicPage("/explore", (e as { status?: number }).status === 404 ? notFound() : failed((e as Error).message));
    return;
  }
  const promoter = q.get("p");
  // Your newest entry that still counts: a refunded or lapsed one shouldn't stop you buying again.
  let mine: MyEntry | undefined;
  for (const e of myEntries().filter((x) => x.dropId === d.id).reverse()) {
    const st = await api<EntryStatus>(`/entries/${e.paymentHash}`).catch(() => undefined);
    if (st && (st.payment === "refunded" || st.payment === "lapsed" || st.entry === "expired")) continue;
    mine = e;
    break;
  }
  const inst = d.mode === "instant";
  const full = inst ? d.left === 0 : d.entries >= d.maxEntries;
  const soon = d.phase === "open" && d.closesAt - Date.now() < 3_600_000;
  const state =
    d.phase === "cancelled" ? "This drop was cancelled. Every entry has been refunded."
    : inst && (d.phase === "drawn" || d.phase === "done" || Date.now() >= d.closesAt) ? "Sales have ended."
    : d.phase === "done" ? "This drop is finished. Winners have their tickets; everyone else was refunded."
    : d.phase === "drawn" ? "The draw is done. Winners are claiming their tickets."
    : d.phase === "closed" || Date.now() >= d.closesAt ? "Entries are closed. The draw runs soon."
    : full ? (inst ? "Sold out. A ticket comes back on sale if a buyer's checkout lapses or they don't claim." : "This drop is full: no more entries can be held.")
    : "";
  const price = d.checkout.ticket;
  const open = d.phase === "open" && !state;
  const box = (ic: string, title: string, text: string) => `<div class="ev-box">${icon(ic as never, 34)}<b>${title}</b><span>${esc(text)}</span></div>`;
  const action = mine ? `<a class="btn yellow block lg" href="/t/${mine.paymentHash}">${inst ? "View your ticket" : "You're in: view your entry"} ${icon("arrow")}</a>`
    : !state ? (inst
      ? `<div class="price-box"><b>${usdt(price)}</b><span>Per ticket</span><small>${esc(await equiv(price))}</small></div><a class="btn yellow block lg" href="/d/${esc(d.id)}/enter${promoter ? `?p=${encodeURIComponent(promoter)}` : ""}">${icon("ticket")} Buy ticket</a>`
      : `<div class="ev-box draw">${icon("dice", 30)}<div><b>Draw open</b><span>Join the draw for a chance to get a ticket: ${usdt(price)} <small>${esc(await equiv(price))}</small>, all back if you're not picked.</span></div></div><a class="btn outline block lg" href="/d/${esc(d.id)}/enter${promoter ? `?p=${encodeURIComponent(promoter)}` : ""}">Enter draw</a>`)
    : full && d.phase === "open" ? box("ticketOff", "Sold out", state)
    : box("lock", d.phase === "cancelled" ? "Sale cancelled" : "Event closed", state);
  root().innerHTML = publicPage("/explore", `
  <section class="drop-page"><div class="wrap">
    <div class="card event-card"><div class="ev-art">${d.poster ? `<img src="${esc(d.poster.square)}" alt="Poster for ${esc(d.name)}">` : ticketImg(d.id, "tilt")}</div>
    <div class="drop-info">${logo(`/d/${esc(d.id)}`)}
      ${promoter && d.promoters.includes(promoter) ? `<p class="shared">${icon("megaphone", 15)} Shared by ${esc(promoter)}</p>` : ""}
      <h1>${esc(d.name)}</h1><p class="tag">${esc(kindLabel(d.kind))}</p>${meta(d)}
      ${action}
      ${open ? `<p class="countdown ${soon ? "soon" : ""}">${icon("clock", 16)} ${inst ? "Sales end in" : "Closes in"} <b id="cd">${left(d.closesAt - Date.now())}</b></p>` : ""}
      ${heldNote()}
    </div></div>
    <div class="drop-more">${inst ? `<div class="stat3"><div>${icon("ticket", 20)}<b>${d.tickets.toLocaleString()}</b><span>Tickets</span></div><div>${icon("users", 20)}<b>${(d.sold ?? 0).toLocaleString()}</b><span>Sold</span></div><div>${icon("chart", 20)}<b>${(d.left ?? 0).toLocaleString()}</b><span>Left</span></div></div>` : `<div class="stat3"><div>${icon("ticket", 20)}<b>${d.tickets.toLocaleString()}</b><span>Tickets</span></div><div>${icon("users", 20)}<b>${d.entries.toLocaleString()}</b><span>Entered</span></div><div>${icon("chart", 20)}<b>${esc(d.odds.replace("every entry wins", "Everyone"))}</b><span>Odds</span></div></div>`}
      <div class="card pad how3"><h3>How it works</h3>
        ${inst ? `<p>First come, first served: you get your ticket the moment your payment is held. Claim it within ${d.claimWindowHours} hours; only then is the organizer paid. Don't claim, and every coin comes back. Sales end ${esc(when(d.closesAt))}.</p>` : `<p>Entries close ${esc(when(d.closesAt))}. A fair draw picks ${d.tickets.toLocaleString()} ${d.tickets === 1 ? "winner" : "winners"}${d.waitlist ? ` and a waitlist of ${d.waitlist}` : ""}. Winners claim their ticket within ${d.claimWindowHours} hours.</p>
        <a class="ul" href="/verify?drop=${esc(d.id)}">How we know it's fair</a>`}</div></div>
  </div></section>`);
  if (d.phase === "open") every(1000, () => { const el = document.getElementById("cd"); if (el) el.textContent = left(d.closesAt - Date.now()); });
}

// ---------- 18. enter and pay ----------

type Method = "ckb" | "demo" | "wallet" | "address";
/** The choices, in order: your own CKB wallet first, demo money second, USDT shown as coming soon. */
const METHODS: [Method, string, string, string, boolean][] = [
  ["ckb", "zap", "Pay with CKB", "From your own CKB wallet: JoyID, Neuron, or CKB you withdrew from an exchange", true],
  ["demo", "sparkle", "Try it with demo money", "No wallet? Stubb pays in test CKB for you. Everything else is real.", true],
  ["wallet", "wallet", "Pay with USDT", "Pay in USDT from a wallet or an exchange. It works in our test runs and opens here soon.", false],
];
/** Demo money's wallet (refunds go back to it), when the server has it on. */
let demoInfo: { available: boolean; address?: string; maxCkb?: string; perVisitorPerDay?: number } | undefined;

async function checkoutLines(d: PublicDrop) {
  const c = d.checkout;
  return `<div class="lines">
    <div class="kv"><span>Ticket</span><b>${usdt(c.ticket)} <small>${esc(await equiv(c.ticket))}</small></b></div>
    <details class="kv-d"><summary class="kv"><span>Ticket guarantee (3%) ${icon("info", 14)}</span><b>${c.guaranteePaidBy === "organizer" ? "Included by the organizer" : `${usdt(c.guarantee)} <small>${esc(await equiv(c.guarantee))}</small>`}</b></summary>
      <p class="muted small">Ticket or your money back: no fake tickets, and your money back in full if the sale is cancelled before you get your ticket. ${d.mode === "instant" ? "" : " If you don't win, it comes back with everything else."}</p></details>
    <div class="kv total"><span>Total held</span><b>${usdt(c.total)} <small>${esc(await equiv(c.total))}</small></b></div></div>`;
}

export async function enterPage([id]: string[], q: URLSearchParams) {
  root().innerHTML = publicPage("/explore", loading());
  let d: PublicDrop;
  try {
    d = await drop(id!);
  } catch (e) {
    root().innerHTML = publicPage("/explore", failed((e as Error).message));
    return;
  }
  if (d.phase !== "open" || Date.now() >= d.closesAt) return go(`/d/${d.id}`, true);
  const promoter = q.get("p") ?? undefined;
  let method: Method = "ckb";
  demoInfo ??= await api<NonNullable<typeof demoInfo>>("/demo").catch(() => ({ available: false }));
  const inst = d.mode === "instant";
  const summary = `<div class="card sum">${ticketImg(d.id)}<div><h3>${esc(d.name)}</h3>${meta(d)}</div></div>${await checkoutLines(d)}`;
  const shell = (right: string) => publicPage("/explore", `<section class="enter"><div class="wrap enter-grid">
    <div class="enter-left"><a class="back" href="/d/${esc(d.id)}">${icon("back", 16)} Back</a><h1>${inst ? "Buy your ticket" : "Enter and pay"}</h1><p class="muted">${inst ? "Your ticket is yours the moment your payment is held." : "Complete your entry to join the draw."}</p>${summary}</div>
    <div class="enter-right card pad" id="pay">${right}</div></div></section>`);

  const choose = () => {
    root().innerHTML = shell(`<h2>Choose payment</h2><p class="muted">${inst ? "Your money is held securely until you claim your ticket." : "Your money will be held securely until the draw is complete."}</p>
      <div class="methods">${METHODS.filter(([m]) => m !== "demo" || demoInfo?.available).map(([m, ic, title, sub, on]) => `<label class="method ${m === method ? "on" : ""} ${on ? "" : "soon"}"><input type="radio" name="m" value="${m}" ${m === method ? "checked" : ""} ${on ? "" : "disabled"}><span class="m-ic">${icon(ic as never, 20)}</span><span><b>${title}${on ? "" : ` <em class="chip soon-chip">Coming soon</em>`}</b><small>${sub}</small></span><i></i></label>`).join("")}</div>
      <div class="notice soft">${icon("lock")} ${inst ? "Your payment is held, not charged, until you claim your ticket." : "Your payment is held, not charged, until the draw is complete."}</div>
      <button class="btn yellow block" id="go">Continue ${icon("arrow", 16)}</button>`);
    document.querySelectorAll<HTMLInputElement>("input[name=m]").forEach((r) => (r.onchange = () => { method = r.value as Method; document.querySelectorAll(".method").forEach((l) => l.classList.toggle("on", l.contains(r))); }));
    document.getElementById("go")!.onclick = () => (method === "demo" ? demoStep() : method === "wallet" ? walletStep() : refundStep());
  };

  /** Makes the entry: a fresh secret on this device, the ticket going to this device's key. */
  async function create(refundAddress: string): Promise<{ hash: Hex; res: any }> {
    const s = newSecret();
    const lock = await api<{ hash: Hex }>("/ckb/lock", { body: { pubkey: ticketPublicKey(s) } });
    const paidAs = method === "demo" ? "ckb" : method; // demo money is a CKB payment from Stubb's test wallet
    const entry: MyEntry = { paymentHash: s.paymentHash, preimage: s.preimage, key: s.key, dropId: d.id, dropName: d.name, method: paidAs, amount: d.checkout.total, at: Date.now() };
    saveEntry(entry); // the secret is kept before the entry exists anywhere else
    const res = await api(`/drops/${encodeURIComponent(d.id)}/entries`, { body: { paymentHash: s.paymentHash, buyerLockHash: lock.hash, refundAddress, method: paidAs, ...(promoter ? { promoter } : {}) } });
    saveEntry({ ...entry, amount: res.amount, ...(res.payBy ? { payBy: res.payBy } : {}), ...(res.address || res.depositAddress ? { payTo: res.address ?? res.depositAddress } : {}) } as MyEntry);
    return { hash: s.paymentHash, res };
  }

  const refundStep = () => {
    const ckb = method === "ckb";
    root().innerHTML = shell(`<a class="back" href="#" id="b">${icon("back", 16)} Payment method</a><h2>Where should refunds go?</h2>
      <p class="muted">${ckb ? "A CKB address you control. If you're not picked, your CKB comes back here." : "Any BNB Smart Chain (BEP20) address you control, such as your exchange deposit address. If you're not picked, your USDT comes back here."}</p>
      <form id="rf"><label>${ckb ? "CKB address" : "Refund address"}<input name="a" required autocomplete="off" placeholder="${ckb ? "ckt1…" : "0x…"}"></label>
      ${ckb ? `<p class="hint">${icon("info", 14)} Bought CKB on Binance? Withdraw it to your own CKB wallet (JoyID, Neuron) first, then send from there.</p>` : ""}
      <button class="btn yellow block">Get payment details ${icon("arrow", 16)}</button></form>`);
    document.getElementById("b")!.onclick = (ev) => (ev.preventDefault(), choose());
    const f = document.getElementById("rf") as HTMLFormElement;
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = f.querySelector("button")!;
      btn.disabled = true;
      btn.textContent = "Getting your payment details…";
      try {
        const { hash, res } = await create(String(new FormData(f).get("a")).trim());
        payScreen(hash, res);
      } catch (e) {
        toast((e as Error).message, "err");
        btn.disabled = false;
        btn.textContent = "Get payment details";
      }
    };
  };

  const payScreen = (hash: Hex, res: any) => {
    const ckb = method === "ckb";
    const address: string = ckb ? res.address : res.depositAddress;
    const amount = ckb ? `${Number(res.amount).toLocaleString()} CKB` : usdt(res.amount);
    root().innerHTML = shell(`<h2>Send exactly ${esc(amount)}</h2>
      ${ckb ? `<p class="muted">${esc(amount)} = ${usdt(res.lines.totalUsdt)} at the rate as of ${clock(res.rate.asOf * 1000)}; fixed for this entry.</p>` : `<p class="muted">On BNB Smart Chain (BEP20) only.</p>`}
      <div class="pay-box"><div class="qr">${qr(address)}</div>
        <div class="pay-fields"><div class="field-copy"><span>Amount</span><b>${esc(amount)}</b><button class="icon-btn" data-copy="${esc(ckb ? res.amount : res.amount)}" aria-label="Copy amount">${icon("copy")}</button></div>
        <div class="field-copy"><span>Network</span><b>${ckb ? "CKB" : "BNB Smart Chain (BEP20)"}</b></div>
        <div class="field-copy addr"><span>Address</span><code>${esc(address)}</code><button class="icon-btn" data-copy="${esc(address)}" aria-label="Copy address">${icon("copy")}</button></div></div></div>
      <p class="countdown">${icon("clock", 16)} Time to pay: <b id="cd">${left(res.payBy - Date.now())}</b></p>
      <p class="hint">${icon("info", 14)} Send the exact amount. ${ckb ? "A short payment comes straight back with the reason." : "Anything extra comes straight back."} If it arrives late, all of it comes back.</p>
      <a class="btn yellow block" href="/t/${hash}">I've sent it ${icon("arrow", 16)}</a>`);
    bindCopy();
    every(1000, () => { const el = document.getElementById("cd"); if (el) el.textContent = left(res.payBy - Date.now()); });
  };

  const demoStep = async () => {
    document.getElementById("pay")!.innerHTML = `<div class="state"><div class="spinner"></div><b>Paying with demo money...</b><p class="muted">Stubb's test wallet is sending test CKB to your entry's own lock on the CKB testnet. Your ticket's secret stays on this phone.</p></div>`;
    try {
      const { hash } = await create(demoInfo!.address!);
      await api(`/entries/${hash}/demo`, { body: {} });
      toast("Paid with demo money");
      go(`/t/${hash}`);
    } catch (e) {
      toast((e as Error).message, "err");
      choose();
    }
  };

  const walletStep = () => {
    const eth = (window as unknown as { ethereum?: { request(a: { method: string; params?: unknown[] }): Promise<any> } }).ethereum;
    if (!eth) {
      root().innerHTML = shell(`<a class="back" href="#" id="b">${icon("back", 16)} Payment method</a><h2>No wallet in this browser</h2>
        <p class="muted">Open this page in your wallet app's browser (MetaMask, Trust Wallet, Binance Wallet), or send from an exchange instead.</p>
        <button class="btn yellow block" id="ex">Send from an exchange instead</button>`);
      document.getElementById("b")!.onclick = (ev) => (ev.preventDefault(), choose());
      document.getElementById("ex")!.onclick = () => { method = "address"; refundStep(); };
      return;
    }
    const step = (n: number, total: number, text: string) => (document.getElementById("pay")!.innerHTML = `<div class="state"><div class="spinner"></div><b>Confirm in your wallet (step ${n} of ${total})</b><p class="muted">${text}</p><p class="muted small">Your wallet may show a small network fee.</p></div>`);
    root().innerHTML = shell(`<h2>Pay with wallet</h2><p class="muted">Your wallet opens to confirm. The first time it asks twice: allow USDT once, then confirm.</p>
      <button class="btn yellow block" id="connect">${icon("wallet")} Continue in wallet</button>`);
    document.getElementById("connect")!.onclick = async () => {
      try {
        const [from] = (await eth.request({ method: "eth_requestAccounts" })) as string[];
        await switchToBsc(eth);
        const { hash, res } = await create(from!);
        const w = res.wallet;
        const owner = w.from.slice(2).toLowerCase().padStart(64, "0"), spender = w.lock.to.slice(2).toLowerCase().padStart(64, "0");
        const allowance = BigInt(await eth.request({ method: "eth_call", params: [{ to: w.approve.to, data: `0xdd62ed3e${owner}${spender}` }, "latest"] }));
        const need = allowance < BigInt(res.lock.amount);
        if (need) {
          step(1, 2, `Allow ${usdt(res.amount)} for this entry.`);
          await waitTx(eth, await eth.request({ method: "eth_sendTransaction", params: [{ from: w.from, to: w.approve.to, data: w.approve.data }] }));
        }
        step(need ? 2 : 1, need ? 2 : 1, `Hold ${usdt(res.amount)} ${d.mode === "instant" ? "for your ticket" : "for the draw"}.`);
        await eth.request({ method: "eth_sendTransaction", params: [{ from: w.from, to: w.lock.to, data: w.lock.data }] });
        go(`/t/${hash}`);
      } catch (e) {
        toast((e as { message?: string }).message ?? "The wallet didn't confirm", "err");
        walletStep();
      }
    };
  };

  choose();
}

async function switchToBsc(eth: { request(a: { method: string; params?: unknown[] }): Promise<any> }) {
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x61" }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x61", chainName: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: ["https://bsc-testnet-rpc.publicnode.com"], blockExplorerUrls: ["https://testnet.bscscan.com"] }] });
  }
}

async function waitTx(eth: { request(a: { method: string; params?: unknown[] }): Promise<any> }, hash: string) {
  for (let i = 0; i < 120; i++) {
    const r = await eth.request({ method: "eth_getTransactionReceipt", params: [hash] });
    if (r) {
      if (r.status !== "0x1") throw new Error("the wallet transaction failed");
      return;
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error("the wallet transaction is taking too long");
}

const bindCopy = () => document.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => void copy(b.dataset.copy!)));

// ---------- 19 and 21. result, ticket, door ----------

export async function ticketPage([hash]: string[]) {
  if (!findEntry(hash!)) await syncVault(); // opened on another phone: the account may have it
  const mine = findEntry(hash!);
  root().innerHTML = publicPage("/tickets", `<section class="phone-page"><div class="phone-col" id="tp">${loading()}</div></section>`);
  const box = () => document.getElementById("tp");
  let d: PublicDrop | undefined, last = "", door = false;

  const show = async () => {
    let s: EntryStatus;
    try {
      s = await api<EntryStatus>(`/entries/${hash}`);
      d ??= await drop(s.dropId);
    } catch (e) {
      if (box()) box()!.innerHTML = failed((e as Error).message);
      return;
    }
    const key = JSON.stringify([s.payment, s.entry, s.usedAt, door]);
    if (key === last || !box()) return;
    last = key;
    box()!.innerHTML = await view(s, d, mine, hash as Hex, door);
    bindCopy();
    document.getElementById("claim")?.addEventListener("click", () => void claim(s));
    document.getElementById("door")?.addEventListener("click", () => void openDoor());
    document.getElementById("door-close")?.addEventListener("click", () => { door = false; last = ""; void show(); });
  };

  async function claim(s: EntryStatus) {
    if (!mine) return toast("This entry's secret isn't on this device: open the ticket on the phone you entered with.", "err");
    const b = document.getElementById("claim") as HTMLButtonElement;
    b.disabled = true;
    b.textContent = "Claiming your ticket…";
    try {
      await api(`/entries/${hash}/claim`, { body: { preimage: mine.preimage, pubkey: ticketPublicKey(mine) } });
      toast(`Ticket #${s.ticketNo} is yours`);
    } catch (e) {
      toast((e as Error).message, "err");
      b.disabled = false;
      b.textContent = "Claim ticket";
    }
  }

  async function openDoor() {
    if (!mine) return toast("Open this ticket on the phone you entered with.", "err");
    try {
      const { message } = await api<{ message: Hex }>(`/entries/${hash}/door`, { body: { pubkey: ticketPublicKey(mine) } });
      await api(`/entries/${hash}/door/sign`, { body: { signature: signForTicket(message, mine) } });
      door = true;
      last = "";
      await show();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  await show();
  every(4000, () => void show());
  every(5000, () => {
    const el = document.getElementById("door-qr");
    if (el && door) el.innerHTML = qr(doorCode(hash!, mine));
  });
}

async function view(s: EntryStatus, d: PublicDrop, mine: MyEntry | undefined, hash: Hex, door: boolean): Promise<string> {
  // A CKB entry stores the CKB it paid; every line here speaks dollars, with the CKB beside them.
  const ckbPaid = s.method === "ckb";
  const amount = ckbPaid ? d.checkout.total : (mine?.amount ?? d.checkout.total);
  const held = heldAmount(amount, ckbPaid ? s.amountCkb : undefined);
  const back = `<a class="back" href="/tickets">${icon("back", 16)}</a>`;
  const rows = (r: [string, string][]) => `<div class="kv-card">${r.map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join("")}</div>`;
  const status = ticketStatus(s, d.mode);
  const inst = d.mode === "instant";

  if (s.usedAt) {
    return `${back}<div class="used-card">${icon("checkCircle", 44)}<h2>Ticket used</h2><p class="muted">This ticket was checked in on ${esc(when(s.usedAt))}.</p></div>
      ${rows([["Ticket", `#${s.ticketNo}`], ["Status", `<span class="chip blue">Used</span>`], ["Checked in", esc(when(s.usedAt))]])}`;
  }
  if (s.entry === "won" || s.entry === "ticket") {
    return `${back}<div class="result won"><div class="rays">${icon(inst ? "ticket" : "trophy", 56)}</div><h2>${inst ? "Your ticket is ready" : "You won!"}</h2><p class="muted">${inst ? `Your ticket to ${esc(d.name)} is held until you claim it.` : `Congratulations! You've won a ticket to ${esc(d.name)}.`}</p></div>
      ${rows([["Ticket", `#${s.ticketNo}`], ["Event", esc(d.name)], ...(s.claimBy ? [["Claim by", esc(when(s.claimBy))] as [string, string]] : [])])}
      ${s.remind && s.claimBy ? `<div class="notice warn">${icon("alert")} Claim soon: your ticket goes back${inst ? " on sale" : ""} at ${esc(when(s.claimBy))} and you'll be refunded instead.</div>` : ""}
      ${s.entry === "ticket" ? `<button class="btn yellow block" id="claim">Claim ticket</button>` : `<div class="notice soft">${icon("clock")} Your ticket is being made. This takes about a minute.</div>`}
      <p class="muted small center">Claiming sends your ticket to this phone and pays the organizer. Don't claim, and your ${held} comes back when the claim window ends.</p>`;
  }
  if (s.entry === "paid") {
    if (door) {
      return `<div class="door-mode"><button class="back" id="door-close">${icon("back", 16)}</button><h2>Show at door</h2>
        <div class="door-frame"><div class="door-qr" id="door-qr">${qr(doorCode(hash, mine))}</div><b>#${s.ticketNo}</b></div>
        <p class="center">Present this code at the event entrance to get in.</p><p class="muted small center">It changes every few seconds, so a screenshot won't work.</p></div>`;
    }
    return `<div class="tp-head">${back}<h2>Your ticket</h2></div>
      <div class="card confirm"><img class="tix full" src="/api/entries/${hash}/ticket.svg" alt="Your ticket for ${esc(d.name)}">
        <span class="ok-pill">${icon("checkCircle", 18)} Ticket confirmed!</span>
        <h3>${esc(d.name)}</h3>${meta(d)}
        <div class="ref-box"><span>Ticket reference</span><b>#${s.ticketNo}</b>${s.ticketRef ? `<code>${esc(s.ticketRef)}</code>` : ""}</div>
        <button class="btn yellow block" id="door">${icon("scan")} Show at door</button></div>
      <details class="drawer"><summary>Proof ${icon("down")}</summary>
        ${s.txs.claim ? `<div class="kv"><span>Payment</span><a class="ul" href="${s.method === "ckb" ? "https://testnet.explorer.nervos.org/transaction/" : "https://testnet.bscscan.com/tx/"}${esc(s.txs.claim)}" target="_blank" rel="noopener">view ${icon("external", 13)}</a></div>` : ""}
        ${inst ? "" : `<div class="kv"><span>Draw</span><a class="ul" href="/verify?drop=${esc(d.id)}">check the draw</a></div>`}</details>`;
  }
  if (s.entry === "waitlist") {
    return `${back}<div class="result"><div class="res-ic yellow">${icon("clock", 40)}</div><h2>You're on the waitlist</h2><p class="muted">Your ${held} stays held. If a winner doesn't claim, their ticket is yours; if not, it comes straight back.</p></div>
      ${rows([["Position", s.waitlistPosition ? `#${s.waitlistPosition}` : "Pending"], ["Event", esc(d.name)]])}<a class="btn yellow block" href="/tickets">View my entries</a>`;
  }
  if (s.entry === "held") {
    return `${back}<div class="result"><div class="res-ic green">${icon("check", 40)}</div><h2>Entry confirmed</h2><p class="muted">You're in the draw for ${esc(d.name)}.</p></div>
      ${rows([["Entry ID", shortId(hash)], ["Amount", `${usdt(amount)} <small>${esc(await equiv(amount))}</small>`], ["Status", "Held"]])}
      <p class="muted small center">${held} held. If you don't win, it comes straight back.${d.phase === "open" ? ` The draw runs after entries close in ${left(d.closesAt - Date.now())}.` : ""}</p>
      <a class="btn yellow block" href="/tickets">View my entries</a><a class="btn outline block" href="/explore">Explore more drops</a>`;
  }
  if (status.label === "Refunded" || s.entry === "expired" || s.payment === "refunded" || s.payment === "lapsed") {
    const back2 = s.payment === "refunded" || s.payment === "lapsed" ? "Refunded" : "On its way back";
    const expired = s.entry === "expired";
    const done = back2 === "Refunded";
    const why = expired ? `You didn't claim in time, so your ${held} ${done ? "has been returned" : "is on its way back"}.` : s.payment === "lapsed" ? "The time to pay ran out. Anything you sent comes straight back." : `You weren't selected in this draw. Your ${held} is ${done ? "back with you" : "on its way back"}.`;
    return `${back}${bigState(done ? "green" : "yellow", done ? "check" : "clock", done ? "Refund processed" : "Refund on its way", esc(why))}
      <div class="pair"><span>${icon("wallet", 15)} Refund amount<b>${usdt(amount)}</b></span><span>${icon("clock", 15)} Status<b>${back2}</b></span></div>
      ${s.note ? `<p class="muted small">${esc(s.note)}</p>` : ""}
      <a class="btn yellow block" href="/explore">Back to events</a>${d.draw ? `<p class="center small"><a class="ul" href="/verify?drop=${esc(d.id)}">See the draw proof</a></p>` : ""}`;
  }
  // Waiting for the payment.
  const ckb = s.method === "ckb", payTo = ckb ? s.payTo : s.depositAddress;
  const received = s.payment === "fiber-paid";
  return `${back}<div class="result"><div class="spinner big"></div><h2>Processing payment</h2><p class="muted">Confirming your entry. This usually takes a few seconds once your payment arrives.</p></div>
    <ul class="progress"><li class="done">${icon("checkCircle")} Entry created</li><li class="${received ? "done" : "now"}">${icon(received ? "checkCircle" : "clock")} Payment received</li><li>${icon("lock")} ${inst ? "Your ticket is made" : "Held for the draw"}</li></ul>
    ${payTo && !received ? `<details class="drawer"><summary>Payment details ${icon("down")}</summary><div class="pay-box small"><div class="qr">${qr(payTo)}</div>
      <div class="pay-fields"><div class="field-copy"><span>Amount</span><b>${esc(ckb ? `${s.amountCkb} CKB` : usdt(amount))}</b></div><div class="field-copy addr"><span>Address</span><code>${esc(payTo)}</code><button class="icon-btn" data-copy="${esc(payTo)}" aria-label="Copy address">${icon("copy")}</button></div></div></div></details>` : ""}
    ${s.note ? `<p class="muted small">${esc(s.note)}</p>` : ""}`;
}

// ---------- 20. my tickets ----------

export async function myTickets(_p: string[], q: URLSearchParams) {
  const tab = q.get("tab") ?? "all";
  root().innerHTML = publicPage("/tickets", `<section class="panel"><div class="wrap narrow-wide"><h1>Your tickets.</h1><p class="muted">Your event passes live here. Open a ticket to see its details and get ready for the door.</p><div id="tl">${loading()}</div><p class="keep" id="keep"></p></div></section>`);
  await syncVault();
  const mine = myEntries();
  const signedIn = !!knownMe();
  const keep = document.getElementById("keep")!;
  keep.innerHTML = signedIn && hasVaultKey()
    ? `${icon("lock", 14)} Saved to your account, locked with your passkey.`
    : signedIn
      ? `This device's passkey can't lock tickets into your account. <a class="ul" href="#" id="bk">Save a backup file</a> or <label class="ul link">restore one<input type="file" accept="application/json" id="rs" hidden></label>.`
      : `<a class="ul" href="/signin?next=/tickets">Sign in</a> to keep your tickets in your account and open them on any phone. Or <a class="ul" href="#" id="bk">save a backup file</a>.`;
  document.getElementById("bk")?.addEventListener("click", (ev) => { ev.preventDefault(); download("stubb-my-entries.json", myEntries()); });
  const rs = document.getElementById("rs") as HTMLInputElement | null;
  if (rs) rs.onchange = async () => {
    const file = rs.files?.[0];
    if (!file) return;
    try {
      toast(`Restored ${importEntries(JSON.parse(await file.text()))} entries`);
      void myTickets(_p, q);
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  if (!mine.length) {
    document.getElementById("tl")!.innerHTML = empty("No tickets yet", "Find an event and your next one will show up here.", `<a class="btn yellow" href="/explore">Explore events</a>`);
    return;
  }
  const rows = await Promise.all(mine.map(async (e) => {
    const s = await api<EntryStatus>(`/entries/${e.paymentHash}`).catch(() => undefined);
    const d = await drop(e.dropId).catch(() => undefined);
    return { e, d, st: ticketStatus(s ?? {}, d?.mode) };
  }));
  const active = rows.filter((r) => r.st.active), past = rows.filter((r) => !r.st.active);
  const shown = tab === "active" ? active : tab === "past" ? past : rows;
  shown.sort((a, b) => (a.d?.closesAt ?? 0) - (b.d?.closesAt ?? 0));
  const t = (k: string, label: string, n: number) => `<a class="fchip ${tab === k ? "on" : ""}" href="/tickets?tab=${k}">${label} <span>${n}</span></a>`;
  document.getElementById("tl")!.innerHTML = `<div class="chips-row">${t("all", "All", rows.length)}${t("active", "Active", active.length)}${t("past", "Past", past.length)}</div>
    <div class="t-list">${shown.map(({ e, d, st }) => `<a class="t-row" href="/t/${e.paymentHash}">${ticketImg(e.dropId)}<div><b>${esc(e.dropName)}</b><span class="muted small">${d ? `${dateOf(d)}${d.venue ? `, ${esc(d.venue)}` : ""}` : ""}</span><span class="st ${st.tone}">${icon(st.icon, 14)} ${st.label === "Won" ? "Won: claim now" : st.label}</span></div>${icon("arrow")}</a>`).join("") || empty("Nothing here", "No entries in this list.")}</div>`;
}
