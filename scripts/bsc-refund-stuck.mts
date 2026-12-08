/**
 * Finds the test buyer's USDT locks that are still open on BSC testnet (for example after a proof
 * crashed mid-run) and refunds them at once with the hub's signature.
 *
 * The hub's rule: it signs a refund only when its own Fiber payment for that hash did NOT succeed.
 * If the payment succeeded, the organizer has been paid and the hub claims instead (with the secret).
 * Usage: npm run bsc:refund-stuck [-- <blocks to scan back, default 20000>]
 */
import { parseAbiItem, type Hex } from "viem";
import { buyerAccount, chain, contracts, hubAccount, isLocked, refundNow, tx } from "./proofs/bsc.js";
import { nodes } from "./proofs/lib.js";
import type { UsdtLock } from "../src/hub/usdt-leg.js";

const back = BigInt(process.argv[2] ?? 20_000);
const STEP = 500n; // public RPCs cap the range of one log query
const { swap } = await contracts();
const event = parseAbiItem("event Lockup(bytes32 indexed preimageHash, uint256 amount, address tokenAddress, address indexed claimAddress, address indexed refundAddress, uint256 timelock)");
const tip = await chain.getBlockNumber();

const locks: UsdtLock[] = [];
for (let from = tip - back; from <= tip; from += STEP) {
  const to = from + STEP - 1n > tip ? tip : from + STEP - 1n;
  const logs = await chain.getLogs({ address: swap, event, args: { claimAddress: hubAccount.address, refundAddress: buyerAccount.address }, fromBlock: from, toBlock: to });
  for (const l of logs) {
    const a = l.args;
    locks.push({ preimageHash: a.preimageHash!, amount: a.amount!, token: a.tokenAddress!, claimAddress: a.claimAddress!, refundAddress: a.refundAddress!, timelock: a.timelock! });
  }
}

let refunded = 0;
for (const lock of locks) {
  if (!(await isLocked(swap, lock))) continue;
  const payment = await nodes.hub.getPayment(lock.preimageHash as Hex).catch(() => undefined);
  if (payment?.status === "Success") {
    console.log(`${lock.preimageHash}: the hub's Fiber payment succeeded, so the hub must claim, not refund. Skipped.`);
    continue;
  }
  if (payment && payment.status !== "Failed") {
    console.log(`${lock.preimageHash}: the hub's Fiber payment is still ${payment.status}. Skipped for now.`);
    continue;
  }
  console.log(`${lock.preimageHash}: refunded ${tx(await refundNow(swap, lock))}`);
  refunded++;
}
console.log(`${locks.length} lock(s) found in the last ${back} blocks, ${refunded} refunded`);
process.exit(0);
