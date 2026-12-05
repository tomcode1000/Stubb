/**
 * Start or stop the Fairlock devnet.
 *
 * fiber-forge 0.4.1 pins Fiber 0.9.0-rc7, which predates hold invoices.
 * The CLI has no image flag, so this script calls the SDK with Fiber 0.10.1.
 *
 *   npm run devnet:up                              start (or replace) the network
 *   npm run devnet:down                            stop it and remove its containers
 *   tsx scripts/devnet.ts up devnet/<file>.yml     use another topology
 */
import { readFileSync } from "node:fs";
import { createFiberForge, parseTopology } from "@truthixify/fiber-forge/sdk";

export const FIBER_IMAGE = "nervos/fiber:0.10.1";
export const CKB_IMAGE = "nervos/ckb:v0.201.0";

async function main(): Promise<void> {
  const command = process.argv[2] ?? "up";
  const forge = createFiberForge();
  const file = process.argv[3] ?? "devnet/fairlock.yml";
  const topology = parseTopology(readFileSync(file, "utf8"));

  if (command === "down") {
    await forge.down(topology.name, { purge: true });
    console.log(`devnet ${topology.name} removed`);
    return;
  }

  const layout = await forge.up(topology, {
    fnnImage: FIBER_IMAGE,
    ckbImage: CKB_IMAGE,
    timeoutMs: 15 * 60_000,
    onProgress: (message) => console.log(`  ${message}`),
  });
  console.log(JSON.stringify(layout, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
