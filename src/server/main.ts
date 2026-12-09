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
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { ccc } from "@ckb-ccc/core";
import { createPublicClient, createWalletClient, fallback, formatUnits, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { bitcoinTip } from "../drop/bitcoin.js";
import { DropEngine } from "../drop/engine.js";
import { fiberPort } from "../drop/fiber-port.js";
import { FiberClient } from "../fiber/rpc.js";
import { bscUsdt } from "../hub/bsc-usdt.js";
import { ckbChainPort, payAddress, type CkbChain } from "../hub/ckb-chain.js";
import type { CkbScript } from "../hub/ckb-leg.js";
import { usdPerCkb } from "../money/rates.js";
import { fiberHub, Hub } from "../hub/hub.js";
import type { EventKind } from "../studio/themes.js";
import { testnetLockDep, TestnetTickets, txView, type TicketSpec } from "../tickets/ckb-testnet.js";
import { createApp } from "./app.js";
import { Store } from "./store.js";

const env = (name: string, fallbackValue: string) => process.env[name] ?? fallbackValue;
const PORT = Number(env("PORT", "8787"));
const DB = env("STUBB_DB", "data/stubb.sqlite");
const TICK_MS = Number(env("STUBB_TICK_MS", "5000"));
const SHANNONS_PER_USDT = BigInt(env("STUBB_FIBER_SHANNONS_PER_USDT", "40000000"));
const PAY_WINDOW_SEC = 900;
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
      text: {
        EVENT: d.name,
        DATE: meta.date ?? new Date(d.closesAt).toUTCString().slice(0, 16),
        VENUE: meta.venue ?? "On your ticket page",
        PRICE: `${formatUnits(meta.priceUsdt, 18)} USDT`.slice(0, 16),
      },
      timeoutBlocks: Math.max(10, Math.floor(meta.claimWindowMs / 1000 / ckbSec)),
    };
  });
  const engine: DropEngine = new DropEngine(fiberPort(organizerNode, "Fibt"), tickets);
  const hub = new Hub(bscUsdt(bsc, hubWallet, { token: contracts.token, swap: contracts.swap, factory: contracts.depositFactory }), fiberHub(hubNode), {
    token: contracts.token, hub: hubAccount.address, blockTimeSec: bscBlockSec, marginSec: MARGIN_SEC, ckbBlockTimeSec: ckbSec,
  }, ckbChain && ckbChainPort(ckbChain));

  const app = createApp({
    engine, hub, store,
    chain: { token: contracts.token, swap: contracts.swap, factory: contracts.depositFactory, hub: hubAccount.address, blockTimeSec: bscBlockSec, currentBlock: () => bsc.getBlockNumber() },
    fiberPriceFor: async (usdt) => (usdt * SHANNONS_PER_USDT) / 10n ** 18n,
    bitcoinBlockHash: async () => (await bitcoinTip()).hash,
    channels: 1, payWindowSec: PAY_WINDOW_SEC, marginSec: MARGIN_SEC,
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
      },
    } : {}),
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

  // Background work, never two runs at once; a failed run is logged and the next one retries.
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await app.tick();
    } catch (e) {
      console.error("tick:", e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  }, TICK_MS);

  createServer(app.handler).listen(PORT, () =>
    console.log(`stubb api on http://localhost:${PORT} | hub ${hubAccount.address} | BSC ${bscBlockSec}s blocks | CKB ${ckbSec.toFixed(1)}s blocks | db ${DB}`),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
