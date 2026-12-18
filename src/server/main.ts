/**
 * Runs Stubb's back end on the public testnets: the API on PORT and the background work every few seconds.
 *
 *   Fiber:   the hub node (pays organizers' holds) and the organizer node (issues and settles them), as in
 *            proof 11. On testnet Stubb runs both; on mainnet each organizer's invoices come from their own node.
 *   USDT:    BSC testnet, the Test USDT, Boltz ERC20Swap and Stubb DepositFactory in docs/runs/bsc-testnet-contracts.json.
 *   Tickets: Spores on CKB testnet under the ticket lock, minted from the organizer's testnet wallet.
 *   CKB:     buyers may also pay in CKB, to the same HTLC lock with the hub as claimer (keys/testnet-hub.key;
 *            without that key the "ckb" method is turned off).
 *
 * On testnet the organizer is paid in CKB, standing in for RUSD: a ticket priced in USDT pays
 * STUBB_FIBER_SHANNONS_PER_USDT shannons per USDT (default 0.4 CKB, so a 25 USDT ticket pays 10 CKB,
 * the size of the testnet channel). On mainnet RUSD is a dollar stablecoin and the rate is 1:1.
 *
 * Usage: npm run serve   (needs the testnet nodes running: npm run testnet:nodes)
 */
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { meltSpore } from "@ckb-ccc/spore";
import { fetchWithTimeout, startLoop } from "./watchdog.js";
import { ccc } from "@ckb-ccc/core";
import { createPublicClient, createWalletClient, fallback, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { bitcoinBlockAt, bitcoinTip } from "../drop/bitcoin.js";
import { DropEngine } from "../drop/engine.js";
import { fiberPort } from "../drop/fiber-port.js";
import { FiberClient } from "../fiber/rpc.js";
import { bscUsdt } from "../hub/bsc-usdt.js";
import { ckbChainPort, payAddress, type CkbChain } from "../hub/ckb-chain.js";
import type { CkbScript } from "../hub/ckb-leg.js";
import { CURRENCIES, RateBook, usdPerCkb, type Currency } from "../money/rates.js";
import { fiberHub, Hub } from "../hub/hub.js";
import type { EventKind } from "../studio/themes.js";
import { testnetLockDep, TestnetTickets, txView, type TicketSpec } from "../tickets/ckb-testnet.js";
import { ckb } from "../fiber/hex.js";
import { openAiChat } from "../studio/design.js";
import { cloudflareImages } from "../studio/poster.js";
import { fiberToolPay } from "../agent/tool-pay.js";
import { parseEnv } from "node:util";
import { createApp, SECURITY_HEADERS, ticketText } from "./app.js";
import { withShareTags } from "./share.js";
import { webauthnPasskeys } from "./passkeys.js";
import { Store } from "./store.js";

/** Bitcoin block hashes by height; the background work asks every few seconds, so ask the sources at most every 30 s. */
const btcHashes = new Map<number, `0x${string}`>();
let btcLastMiss = 0;
async function bitcoinCache(height: number): Promise<`0x${string}` | undefined> {
  const known = btcHashes.get(height);
  if (known) return known;
  if (Date.now() - btcLastMiss < 30_000) return undefined;
  const hash = await bitcoinBlockAt(height);
  if (hash) btcHashes.set(height, hash);
  else btcLastMiss = Date.now();
  return hash;
}
const env = (name: string, fallbackValue: string) => process.env[name] ?? fallbackValue;
/** Model keys: from the environment, or .env (gitignored). Only these values are read from .env. */
const DOT_ENV = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
const DEEPSEEK_KEY = process.env.DEEPSEEK_API_KEY ?? DOT_ENV.DEEPSEEK_API_KEY;
/** Cloudflare Workers AI draws poster photos. Both values from the environment or .env. */
const CF_ACCOUNT = (process.env.CF_ACCOUNT_ID ?? DOT_ENV.CF_ACCOUNT_ID ?? "").trim();
const CF_TOKEN = (process.env.CF_API_TOKEN ?? DOT_ENV.CF_API_TOKEN ?? "").trim();
const PORT = Number(env("PORT", "8787"));
const DB = env("STUBB_DB", "data/stubb.sqlite");
const TICK_MS = Number(env("STUBB_TICK_MS", "5000"));
// Every outside call (Fiber nodes, chains, rates, AI) gets a time limit, so none can hang the server.
globalThis.fetch = fetchWithTimeout(globalThis.fetch.bind(globalThis), Number(env("STUBB_FETCH_TIMEOUT_MS", "60000")));
const SHANNONS_PER_USDT = BigInt(env("STUBB_FIBER_SHANNONS_PER_USDT", "40000000"));
const PAY_WINDOW_SEC = 900;
/** Where the site is served from: passkeys are bound to this origin. */
const ORIGIN = env("STUBB_ORIGIN", `http://localhost:${PORT}`);
const MARGIN_SEC = 1_800;
const key = (file: string) => readFileSync(file, "utf8").trim();

/** Average seconds per block over the last `span` blocks. */
async function ckbBlockSec(client: ccc.Client, span = 1_000n): Promise<number> {
  const tip = await client.getTipHeader();
  const earlier = await client.getHeaderByNumber(tip.number - span);
  return Number(tip.timestamp - earlier!.timestamp) / 1000 / Number(span);
}

async function main() {
  const contracts = JSON.parse(readFileSync("docs/runs/bsc-testnet-contracts.json", "utf8")) as { token: Address; swap: Address; depositFactory: Address };
  const transport = () => fallback([http(env("STUBB_BSC_RPC", "https://bsc-testnet-rpc.publicnode.com")), http()]);
  const bsc = createPublicClient({ chain: bscTestnet, transport: transport() });
  const hubAccount = privateKeyToAccount(key(env("STUBB_BSC_HUB_KEY", "keys/bsc-testnet-hub.key")) as Hex);
  const hubWallet = createWalletClient({ account: hubAccount, chain: bscTestnet, transport: transport() });
  const latest = await bsc.getBlock();
  const bscBlockSec = Number(latest.timestamp - (await bsc.getBlock({ blockNumber: latest.number - 200n })).timestamp) / 200;

  const ckbClient = new ccc.ClientPublicTestnet();
  const organizer = new ccc.SignerCkbPrivateKey(ckbClient, key(env("STUBB_CKB_ORGANIZER_KEY", "keys/testnet-organizer.key")));
  const organizerLock = (await organizer.getRecommendedAddressObj()).script;
  const { codeHash, dep } = await testnetLockDep(ckbClient, organizer);
  const ckbSec = await ckbBlockSec(ckbClient);
  const hubCkbKey = env("STUBB_CKB_HUB_KEY", "keys/testnet-hub.key");
  let ckbChain: CkbChain | undefined;
  if (existsSync(hubCkbKey)) {
    const hubCkb = new ccc.SignerCkbPrivateKey(ckbClient, key(hubCkbKey));
    ckbChain = { client: ckbClient, hub: hubCkb, hubLock: (await hubCkb.getRecommendedAddressObj()).script, codeHash, dep };
  } else console.warn(`no hub CKB key at ${hubCkbKey}: paying in CKB is off`);

  // Demo money: a separate test CKB wallet that pays for visitors with no wallet. One payment at a time,
  // so two sends never pick the same cells.
  const demoKey = env("STUBB_CKB_DEMO_KEY", "keys/testnet-demo.key");
  let demo: { address: string; lockHash: Hex; pay(to: string, shannons: bigint): Promise<Hex>; maxShannons: bigint } | undefined;
  if (ckbChain && existsSync(demoKey)) {
    const signer = new ccc.SignerCkbPrivateKey(ckbClient, key(demoKey));
    const addr = await signer.getRecommendedAddressObj();
    let queue: Promise<unknown> = Promise.resolve();
    demo = {
      address: addr.toString(), lockHash: addr.script.hash() as Hex,
      maxShannons: BigInt(env("STUBB_DEMO_MAX_CKB", "3000")) * 100_000_000n,
      pay(to, shannons) {
        const run = queue.then(async () => {
          const { script } = await ccc.Address.fromString(to, ckbClient);
          const tx = ccc.Transaction.from({ outputs: [{ lock: script, capacity: shannons }] });
          await tx.completeInputsByCapacity(signer);
          await tx.completeFeeBy(signer, 1000);
          return (await signer.sendTransaction(tx)) as Hex;
        });
        queue = run.catch(() => undefined);
        return run;
      },
    };
    console.log(`demo money on: ${demo.address}`);
  } else console.warn(`no demo CKB key at ${demoKey}: demo money is off`);

  mkdirSync(dirname(DB), { recursive: true });
  const store = new Store(DB);
  const hubNode = new FiberClient(env("STUBB_TESTNET_HUB_RPC", "http://127.0.0.1:8401"));
  const organizerNode = new FiberClient(env("STUBB_TESTNET_ORGANIZER_RPC", "http://127.0.0.1:8402"));

  // Each drop's ticket: its design, and a claim window counted in CKB blocks (it must end inside the Fiber hold).
  const tickets = new TestnetTickets(ckbClient, organizer, organizerLock, codeHash, dep, (dropId): TicketSpec => {
    const d = engine.get(dropId);
    const meta = store.meta(dropId)!;
    return {
      kind: meta.ticketKind as EventKind,
      text: ticketText(d, meta),
      ...(meta.art ? { art: meta.art } : {}),
      timeoutBlocks: Math.max(10, Math.floor(meta.claimWindowMs / 1000 / ckbSec)),
    };
  });
  const engine: DropEngine = new DropEngine(fiberPort(organizerNode, "Fibt"), tickets);
  const hub = new Hub(bscUsdt(bsc, hubWallet, { token: contracts.token, swap: contracts.swap, factory: contracts.depositFactory }), fiberHub(hubNode), {
    token: contracts.token, hub: hubAccount.address, blockTimeSec: bscBlockSec, marginSec: MARGIN_SEC, ckbBlockTimeSec: ckbSec,
  }, ckbChain && ckbChainPort(ckbChain));

  // The buyer's side: their phone holds a secp256k1 key, and their ticket sits under that key's lock.
  const holderLock = async (pubkey: Hex) => new ccc.SignerCkbPublicKey(ckbClient, pubkey).getRecommendedAddressObj();
  const rates = new RateBook();

  const app = createApp({
    engine, hub, store,
    chain: { chainId: bscTestnet.id, token: contracts.token, swap: contracts.swap, factory: contracts.depositFactory, hub: hubAccount.address, blockTimeSec: bscBlockSec, currentBlock: () => bsc.getBlockNumber() },
    fiberPriceFor: async (usdt) => (usdt * SHANNONS_PER_USDT) / 10n ** 18n,
    bitcoin: { tipHeight: async () => (await bitcoinTip()).height, hashAt: (h) => bitcoinCache(h) },
    channels: 1, payWindowSec: PAY_WINDOW_SEC, marginSec: MARGIN_SEC,
    passkeys: webauthnPasskeys({ id: new URL(ORIGIN).hostname, origin: ORIGIN }),
    requireSignIn: true, secureCookies: ORIGIN.startsWith("https://"), trustProxy: process.env.STUBB_TRUST_PROXY === "1",
    ...(DEEPSEEK_KEY ? {
      agent: { chat: openAiChat({ url: "https://api.deepseek.com/chat/completions", key: DEEPSEEK_KEY, model: env("AGENT_MODEL", "deepseek-chat"), temperature: 0, maxTokens: 600 }) },
      studio: { chat: openAiChat({ url: "https://api.deepseek.com/chat/completions", key: DEEPSEEK_KEY, model: env("STUDIO_MODEL", "deepseek-chat") }) },
    } : {}),
    origin: ORIGIN,
    // Stubb's tools are paid over Fiber: the hub node (Stubb) issues a hold invoice, the organizer node pays it.
    toolPay: fiberToolPay(hubNode, organizerNode, { priceCkb: Number(env("STUBB_POSTER_PRICE_CKB", "5")) }),
    ...(CF_ACCOUNT && CF_TOKEN ? {
      posters: {
        draw: cloudflareImages({ accountId: CF_ACCOUNT, token: CF_TOKEN }),
        ...(DEEPSEEK_KEY ? { chat: openAiChat({ url: "https://api.deepseek.com/chat/completions", key: DEEPSEEK_KEY, model: env("STUDIO_MODEL", "deepseek-chat"), temperature: 0.8, maxTokens: 300 }) } : {}),
        draftsPerDay: Number(env("STUBB_POSTER_DRAFTS_PER_DAY", "12")), finalsPerDay: Number(env("STUBB_POSTER_FINALS_PER_DAY", "3")),
      },
    } : {}),
    ...(ckbChain ? {
      ckb: {
        hubLockHash: ckbChain.hubLock.hash() as Hex,
        blockTimeSec: ckbSec,
        tipBlock: () => ckbClient.getTip(),
        usdPerCkb: () => usdPerCkb(),
        async parseAddress(address: string) {
          const script = (await ccc.Address.fromString(address, ckbClient)).script;
          return { script: { codeHash: script.codeHash as Hex, hashType: script.hashType as CkbScript["hashType"], args: script.args as Hex }, hash: script.hash() as Hex };
        },
        payAddress: (t) => payAddress(ckbChain!, t),
        // The hub's biggest ready channel balance, less 1 CKB for routing fees. Unreadable: nothing passes.
        async sendable() {
          try {
            const { channels } = await hubNode.listChannels();
            const ready = channels.filter((c) => (c.state as { state_name?: string } | undefined)?.state_name === "ChannelReady");
            const best = ready.reduce((m, c) => { const b = BigInt(String(c.local_balance ?? "0x0")); return b > m ? b : m; }, 0n);
            if (best < 5_000n * 10n ** 8n) console.warn(`fiber: hub can send only ${best / 10n ** 8n} CKB in one payment; top up with scripts/testnet-channel.mts`);
            return best - 10n ** 8n;
          } catch {
            return 0n;
          }
        },
        ...(demo ? { demo } : {}),
      },
    } : {}),
    rates: async (cur) => {
      if (!(CURRENCIES as readonly string[]).includes(cur)) throw new Error(`currency must be one of ${CURRENCIES.join(", ")}`);
      const r = await rates.get(cur as Currency);
      return { perUsdt: r.perUsdt, asOf: r.asOf.getTime() };
    },
    holder: {
      async lockFor(pubkey) {
        const a = await holderLock(pubkey);
        return { hash: a.script.hash() as Hex, address: a.toString() };
      },
      // The claim needs only the secret (no signature), so the server builds and sends it for the buyer.
      async claim(ref, pubkey, preimage) {
        return tickets.submit(await tickets.spend(ref, (await holderLock(pubkey)).script, preimage));
      },
      // The check-in melts the ticket and pays its CKB to the organizer; the holder's key signs it.
      async prepareDoor(ref, pubkey) {
        const signer = new ccc.SignerCkbPublicKey(ckbClient, pubkey);
        const { tx } = await meltSpore({ signer, id: (await tickets.load(ref)).sporeId, tx: { outputs: [{ lock: organizerLock, capacity: ckb(62) }], outputsData: ["0x"] } });
        await tx.completeFeeChangeToOutput(signer, 0, 1000);
        const ready = await signer.prepareTransaction(tx);
        const info = await ready.getSignHashInfo((await holderLock(pubkey)).script, ckbClient);
        if (!info) throw new Error("the ticket is not under this key");
        return { tx: ready, message: info.message as Hex, position: info.position };
      },
      signDoor(txLike, position, signature) {
        const tx = ccc.Transaction.from(txLike as ccc.TransactionLike);
        const w = tx.getWitnessArgsAt(position) ?? ccc.WitnessArgs.from({});
        w.lock = signature;
        tx.setWitnessArgsAt(position, w);
        return tx;
      },
      verify: (message, signature, pubkey) => {
        try {
          return ccc.verifyMessageSecp256k1(message, signature, pubkey);
        } catch {
          return false;
        }
      },
    },
    gate: {
      rule: (ref) => tickets.checkinRule(ref),
      view: (tx) => txView(ccc.Transaction.from(tx as ccc.TransactionLike)),
      submit: (tx) => tickets.submit(ccc.Transaction.from(tx as ccc.TransactionLike)),
    },
  });

  for (const [name, node] of [["hub", hubNode], ["organizer", organizerNode]] as const) {
    try {
      console.log(`fiber ${name} node: ${(await node.nodeInfo()).version}`);
    } catch (e) {
      console.warn(`fiber ${name} node not reachable at ${node.url} (${e instanceof Error ? e.message : e}); payments wait until it is`);
    }
  }

  // Background work, never two runs at once; a failed run is logged and the next one retries. A run stuck
  // past two minutes is logged and no longer blocks the next one.
  startLoop(() => app.tick(), { everyMs: TICK_MS, stuckMs: 120_000, log: (m) => console.error(m) });

  // The web app (npm run web:build) from web/; everything under /api goes to the API.
  const WEB = resolve("web");
  const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".ico": "image/x-icon" };
  const serveWeb = (url: string, res: import("node:http").ServerResponse) => {
    const path = normalize(join(WEB, decodeURIComponent(new URL(url, "http://x").pathname)));
    const file = path.startsWith(WEB) && existsSync(path) && statSync(path).isFile() ? path : join(WEB, "index.html"); // app routes fall back to the shell
    res.writeHead(200, { ...SECURITY_HEADERS, "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
    const page = new URL(url, "http://x").pathname;
    const info = extname(file) === ".html" ? app.share(page) : undefined; // a drop's link shows its ticket when shared
    res.end(info ? withShareTags(readFileSync(file, "utf8"), info, ORIGIN, page) : readFileSync(file));
  };

  createServer((req, res) => (req.url?.startsWith("/api/") ? app.handler(req, res) : serveWeb(req.url ?? "/", res))).listen(PORT, () =>
    console.log(`stubb api on http://localhost:${PORT} | hub ${hubAccount.address} | BSC ${bscBlockSec}s blocks | CKB ${ckbSec.toFixed(1)}s blocks | db ${DB}`),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
