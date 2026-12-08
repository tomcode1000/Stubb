/**
 * Creates (once) the hub's and a test buyer's BSC testnet keys in keys/ (gitignored) and prints
 * their addresses and tBNB balances. Testnet only: never put a mainnet key here.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createPublicClient, formatEther, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";

const client = createPublicClient({ chain: bscTestnet, transport: http() });
for (const who of ["hub", "buyer"]) {
  const path = `keys/bsc-testnet-${who}.key`;
  if (!existsSync(path)) writeFileSync(path, `0x${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
  const { address } = privateKeyToAccount(readFileSync(path, "utf8").trim() as `0x${string}`);
  console.log(`${who}: ${address}  ${formatEther(await client.getBalance({ address }))} tBNB`);
}
