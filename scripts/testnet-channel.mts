/**
 * Opens a channel from Stubb's hub node to the organizer node on the public Fiber testnet, funded on
 * CKB testnet, and waits until it is ready. Does nothing if a ready channel already exists.
 * Usage: npm run testnet:channel [-- <CKB to fund, default 1500>]
 */
import { execFileSync } from "node:child_process";
import { ckb, type Hex } from "../src/fiber/hex.js";
import { FiberClient, waitFor } from "../src/fiber/rpc.js";

const hub = new FiberClient("http://127.0.0.1:8401");
const organizer = new FiberClient("http://127.0.0.1:8402");
const amount = ckb(Number(process.argv[2] ?? 1500));

const orgInfo = await organizer.nodeInfo();
const ready = async () => {
  const { channels } = await hub.call<{ channels: Array<{ channel_id: Hex; state: { state_name: string }; local_balance: Hex; remote_balance: Hex; channel_outpoint?: Hex }> }>("list_channels", { pubkey: orgInfo.pubkey });
  return channels.find((c) => c.state.state_name === "ChannelReady");
};

let channel = await ready();
if (!channel) {
  // The organizer's peer id is in its log; the two containers share the private network 10.90.0.0/24.
  const log = execFileSync("docker", ["logs", "stubb-testnet-organizer"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const peerId = log.replace(/\x1b\[[0-9;]*m/g, "").match(/\/p2p\/(Qm[1-9A-HJ-NP-Za-km-z]+)/)?.[1];
  if (!peerId) throw new Error("organizer peer id not found in its log");
  await hub.call("connect_peer", { address: `/ip4/10.90.0.12/tcp/8228/p2p/${peerId}` });
  await new Promise((r) => setTimeout(r, 3_000));
  const opened = await hub.call<{ temporary_channel_id: Hex }>("open_channel", { pubkey: orgInfo.pubkey, funding_amount: `0x${amount.toString(16)}`, public: true });
  console.log(`opening channel ${opened.temporary_channel_id}: waiting for the funding transaction to confirm on CKB testnet...`);
  channel = await waitFor(ready, 15 * 60_000, 5_000);
}
console.log(JSON.stringify({ channel_id: channel.channel_id, state: channel.state.state_name, hub_balance_ckb: Number(BigInt(channel.local_balance)) / 1e8, organizer_balance_ckb: Number(BigInt(channel.remote_balance)) / 1e8, funding_outpoint: channel.channel_outpoint }, null, 2));
process.exit(0);
