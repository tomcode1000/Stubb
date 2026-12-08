/**
 * Sends testnet CKB from the organizer wallet (keys/testnet-organizer.key) to an address.
 * Usage: npm run testnet:send -- <ckt1... address> <amount in CKB>
 * Testnet only: refuses any address that is not a testnet (ckt1) address.
 */
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";

const [to, amount] = process.argv.slice(2);
if (!to?.startsWith("ckt1") || !amount || !(Number(amount) > 0)) {
  console.error("usage: npm run testnet:send -- <ckt1... address> <amount in CKB>");
  process.exit(1);
}
const client = new ccc.ClientPublicTestnet();
const signer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
const { script: lock } = await ccc.Address.fromString(to, client);
const tx = ccc.Transaction.from({ outputs: [{ lock, capacity: ccc.fixedPointFrom(amount) }] });
await tx.completeInputsByCapacity(signer);
await tx.completeFeeBy(signer, 1000);
const hash = await signer.sendTransaction(tx);
console.log(`sent ${amount} CKB to ${to}`);
console.log(`tx: ${hash}`);
console.log(`explorer: https://testnet.explorer.nervos.org/transaction/${hash}`);
process.exit(0);
