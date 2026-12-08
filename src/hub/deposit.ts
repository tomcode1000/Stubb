/**
 * Paying by address: for buyers who send USDT from any wallet or exchange instead of connecting a wallet.
 *
 * Each entry gets its own deposit address (contracts/evm/Deposit.sol), computed with CREATE2 before
 * anything is deployed. The buyer sends the price there. Once it is paid in full, the hub creates the
 * deposit, which can only lock the money in ERC20Swap for this entry (refunds to the buyer's own
 * address) or, after `lockDeadline`, send it all back. From then on it is the same lock as when the
 * buyer connects a wallet, and the hub checks it with `lockProblems` before paying the Fiber hold.
 */
import { concat, encodeAbiParameters, getContractAddress, zeroAddress, type Abi, type Address, type Hex } from "viem";
import artifact from "../../contracts/evm/out/Deposit.json" with { type: "json" };
import type { UsdtLock } from "./usdt-leg.js";

export const depositAbi = artifact.Deposit.abi as Abi;
export const depositFactoryAbi = artifact.DepositFactory.abi as Abi;
export const depositBytecode = artifact.Deposit.bytecode as Hex;
export const depositFactoryBytecode = artifact.DepositFactory.bytecode as Hex;

/** The lock a deposit will make, plus the block after which it refunds instead. */
export interface DepositTerms extends UsdtLock {
  lockDeadline: bigint;
}

export interface DepositRequest {
  preimageHash: Hex;
  amount: bigint;
  token: Address;
  hub: Address;
  /** Where the buyer wants refunds: any address on this chain they control, e.g. their exchange deposit address. */
  refundAddress: Address;
  currentBlock: bigint;
  blockTimeSec: number;
  /** How long the buyer has to send the money. */
  payWindowSec: number;
  /** The Fiber hold's length, counted from when the hub pays it (just after the deposit is created). */
  fiberHoldSec: number;
  marginSec: number;
}

const blocks = (sec: number, bt: number) => BigInt(Math.ceil(sec / bt));

/**
 * Fixes the terms when the buyer chooses to pay by address. The timelock is set so that even a deposit
 * created at the last moment (just before `lockDeadline`) outlasts its Fiber hold plus the margin.
 */
export function depositTerms(r: DepositRequest): DepositTerms {
  if (!(r.blockTimeSec > 0) || !(r.payWindowSec > 0) || !(r.fiberHoldSec > 0) || !(r.marginSec >= 0)) {
    throw new RangeError("block time, pay window and Fiber hold must be positive, the margin non-negative");
  }
  const lockDeadline = r.currentBlock + blocks(r.payWindowSec, r.blockTimeSec);
  return {
    preimageHash: r.preimageHash,
    amount: r.amount,
    token: r.token,
    claimAddress: r.hub,
    refundAddress: r.refundAddress,
    timelock: lockDeadline + blocks(r.fiberHoldSec + r.marginSec, r.blockTimeSec),
    lockDeadline,
  };
}

/** The address the buyer pays: where DepositFactory will create this entry's deposit. */
export function depositAddress(factory: Address, swap: Address, t: DepositTerms): Address {
  const args = encodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }],
    [swap, t.token, t.preimageHash, t.amount, t.claimAddress, t.refundAddress, t.timelock, t.lockDeadline],
  );
  return getContractAddress({ opcode: "CREATE2", from: factory, salt: `0x${"00".repeat(32)}`, bytecode: concat([depositBytecode, args]) });
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Refund addresses that would lose the buyer's money, refused before we show a deposit address. */
export function refundAddressProblems(refund: Address, known: { hub: Address; token: Address; swap: Address; factory: Address }): string[] {
  const problems: string[] = [];
  if (!/^0x[0-9a-fA-F]{40}$/.test(refund)) problems.push("not an address");
  else {
    if (same(refund, zeroAddress)) problems.push("the zero address");
    if (same(refund, known.hub)) problems.push("Stubb's own address");
    if ([known.token, known.swap, known.factory].some((a) => same(a, refund))) problems.push("a contract address: refunds sent there are lost");
  }
  return problems;
}
