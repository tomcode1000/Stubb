/**
 * Creates (once) the organizer's CKB testnet key in keys/testnet-organizer.key (gitignored) and prints
 * its address and balance. Testnet only: never put a mainnet key here.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { ccc } from "@ckb-ccc/core";

const PATH = "keys/testnet-organizer.key";
if (!existsSync(PATH)) writeFileSync(PATH, `0x${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
const client = new ccc.ClientPublicTestnet();
const signer = new ccc.SignerCkbPrivateKey(client, readFileSync(PATH, "utf8").trim());
const address = await signer.getRecommendedAddress();
const balance = await signer.getBalance();
console.log(`address: ${address}`);
console.log(`balance: ${ccc.fixedPointToString(balance)} CKB`);
process.exit(0);
