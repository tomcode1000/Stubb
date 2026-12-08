/**
 * Starts Stubb's two Fiber nodes on the PUBLIC Fiber testnet (CKB testnet), in Docker:
 *   hub       RPC http://127.0.0.1:8401   P2P 8238
 *   organizer RPC http://127.0.0.1:8402   P2P 8248
 * Each node gets its own CKB key (keys/testnet-fiber-<node>.key, gitignored) and a data folder in
 * ~/.stubb-testnet/<node>. The config is Fiber 0.10.1's bundled testnet config, with the RPC opened
 * inside the container (Docker publishes it on 127.0.0.1 only).
 *
 *   npm run testnet:nodes            start (or restart) both nodes and print their funding addresses
 *   npm run testnet:nodes -- down    stop and remove the containers (data is kept)
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { ccc } from "@ckb-ccc/core";

const IMAGE = "nervos/fiber:0.10.1";
const NODES = [
  { name: "hub", rpc: 8401, p2p: 8238, ip: "10.90.0.11" },
  { name: "organizer", rpc: 8402, p2p: 8248, ip: "10.90.0.12" },
] as const;
// fnn only serves RPC without an auth key on a private address, so each node gets a fixed private IP.
const NETWORK = "stubb-testnet";
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const container = (n: string) => `stubb-testnet-${n}`;

if (process.argv[2] === "down") {
  for (const n of NODES) docker("rm", "-f", container(n.name));
  console.log("testnet nodes stopped (data kept in ~/.stubb-testnet)");
  process.exit(0);
}

mkdirSync("keys", { recursive: true });
const passFile = "keys/testnet-fiber-password";
if (!existsSync(passFile)) writeFileSync(passFile, randomBytes(24).toString("hex"), { mode: 0o600 });
const password = readFileSync(passFile, "utf8").trim();
try {
  docker("network", "create", "--subnet", "10.90.0.0/24", NETWORK);
} catch {
  /* already there */
}
const template = docker("run", "--rm", "--entrypoint", "cat", IMAGE, "/usr/local/share/fiber/config/testnet/config.yml");
const client = new ccc.ClientPublicTestnet();

for (const n of NODES) {
  const home = join(homedir(), ".stubb-testnet", n.name);
  mkdirSync(join(home, "ckb"), { recursive: true });
  const keyFile = `keys/testnet-fiber-${n.name}.key`;
  if (!existsSync(keyFile)) writeFileSync(keyFile, `0x${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
  const key = readFileSync(keyFile, "utf8").trim();
  // fnn reads a plain hex key on first start and encrypts it in place with the password.
  if (!existsSync(join(home, "ckb", "key"))) writeFileSync(join(home, "ckb", "key"), key.slice(2), { mode: 0o600 });
  const config = template
    .replace('listening_addr: "127.0.0.1:8227"', `listening_addr: "${n.ip}:8227"`)
    .replace('# announced_node_name: "my-fiber-node"', `announced_node_name: "stubb-${n.name}"`);
  writeFileSync(join(home, "config.yml"), config);

  try {
    docker("rm", "-f", container(n.name));
  } catch {
    /* not running */
  }
  docker(
    "run", "-d", "--name", container(n.name), "--restart", "unless-stopped",
    "-e", `FIBER_SECRET_KEY_PASSWORD=${password}`, "-e", "RUST_LOG=info",
    "--network", NETWORK, "--ip", n.ip,
    "-p", `127.0.0.1:${n.rpc}:8227`, "-p", `${n.p2p}:8228`,
    "-v", `${home}:/fiber`, IMAGE,
  );
  const address = await new ccc.SignerCkbPrivateKey(client, key).getRecommendedAddress();
  console.log(`${n.name}: rpc http://127.0.0.1:${n.rpc}  funding address ${address}`);
}
process.exit(0);
