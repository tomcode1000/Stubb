/**
 * Opens a channel from Stubb's hub node to the organizer node on the public Fiber testnet, funded on
 * CKB testnet, and waits until it is ready. Does nothing if a ready channel already exists.
 * Usage: npm run testnet:channel [-- <CKB to fund, default 1500>]
 *
 * Top up: `-- <CKB> --add --from-demo` first sends that much (plus 200 CKB for fees and the cell) from the
 * demo wallet (keys/testnet-demo.key) to the hub node's own CKB address, then opens one more channel of
 * that size even though one is ready. A ticket can only be paid if one channel can carry all of it.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { ckb, type Hex } from "../src/fiber/hex.js";
import { FiberClient, waitFor } from "../src/fiber/rpc.js";

const hub = new FiberClient("http://127.0.0.1:8401");
const organizer = new FiberClient("http://127.0.0.1:8402");
const args = process.argv.slice(2);
const add = args.includes("--add");
const fromDemo = args.includes("--from-demo");
const size = Number(args.find((a) => !a.startsWith("--")) ?? 1500);
const amount = ckb(size);

type Channel = { channel_id: Hex; state: { state_name: string }; local_balance: Hex; remote_balance: Hex; channel_outpoint?: Hex };
const orgInfo = await organizer.nodeInfo();
const list = async () => (await hub.call<{ channels: Channel[] }>("list_channels", { pubkey: orgInfo.pubkey })).channels.filter((c) => c.state.state_name === "ChannelReady");
const show = (c: Channel) => ({ channel_id: c.channel_id, state: c.state.state_name, hub_balance_ckb: Number(BigInt(c.local_balance)) / 1e8, organizer_balance_ckb: Number(BigInt(c.remote_balance)) / 1e8, funding_outpoint: c.channel_outpoint });

const before = await list();
let channel = add ? undefined : before[0];
if (!channel) {
  if (fromDemo) {
    const client = new ccc.ClientPublicTestnet();
    const demo = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-demo.key", "utf8").trim());
    const hubAddress = await new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-fiber-hub.key", "utf8").trim()).getRecommendedAddress();
    const { script: lock } = await ccc.Address.fromString(hubAddress, client);
    const tx = ccc.Transaction.from({ outputs: [{ lock, capacity: ccc.fixedPointFrom(size + 200) }] });
    await tx.completeInputsByCapacity(demo);
    await tx.completeFeeBy(demo, 1000);
    const hash = await demo.sendTransaction(tx);
    console.log(`sent ${size + 200} CKB from the demo wallet to the hub node (${hubAddress}): ${hash}`);
    console.log("waiting for it to confirm on CKB testnet...");
    await waitFor(async () => ((await client.getTransaction(hash))?.status === "committed" ? true : undefined), 10 * 60_000, 5_000);
    await new Promise((r) => setTimeout(r, 20_000)); // let the node's own view of its cells catch up
  }
  // The organizer's peer id is in its log; the two containers share the private network 10.90.0.0/24.
  const log = execFileSync("docker", ["logs", "stubb-testnet-organizer"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 30 });
  const peerId = log.replace(/\x1b\[[0-9;]*m/g, "").match(/\/p2p\/(Qm[1-9A-HJ-NP-Za-km-z]+)/)?.[1];
  if (!peerId) throw new Error("organizer peer id not found in its log");
  await hub.call("connect_peer", { address: `/ip4/10.90.0.12/tcp/8228/p2p/${peerId}` });
  await new Promise((r) => setTimeout(r, 3_000));
  const opened = await hub.call<{ temporary_channel_id: Hex }>("open_channel", { pubkey: orgInfo.pubkey, funding_amount: `0x${amount.toString(16)}`, public: true });
  console.log(`opening channel ${opened.temporary_channel_id}: waiting for the funding transaction to confirm on CKB testnet...`);
  const old = new Set(before.map((c) => c.channel_id));
  channel = await waitFor(async () => (await list()).find((c) => !old.has(c.channel_id)), 15 * 60_000, 5_000);
}
console.log(JSON.stringify((await list()).map(show), null, 2));
process.exit(0);
