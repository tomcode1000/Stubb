/**
 * The hub's USDT leg: how a buyer who holds USDT pays into a Fiber hold without trusting the hub.
 *
 * The buyer locks USDT in Boltz's open-source ERC20Swap contract (MIT, used unmodified) under
 * H = sha256(R), where R is the buyer's own secret, the same one their Fiber hold and CKB ticket use.
 * - The hub can claim the USDT only with R, and R only becomes public when the buyer claims their ticket.
 * - If the entry loses, the hub signs a refund (EIP-712) and the buyer takes the USDT back at once.
 * - If the hub vanishes, the buyer takes it back anyway after the timelock (a block height).
 *
 * Before paying the organizer's Fiber hold for H, the hub checks the lock with `lockProblems`.
 * The key timing rule: the USDT must stay locked until after the Fiber hold can no longer be
 * settled, or the buyer could refund the USDT while the hub's Fiber payment still goes through.
 */
import { encodeAbiParameters, keccak256, type Abi, type Address, type Hex } from "viem";
import swapArtifact from "boltz-core/out/ERC20Swap.sol/ERC20Swap.json" with { type: "json" };
import tokenArtifact from "boltz-core/out/TestERC20.sol/TestERC20.json" with { type: "json" };

export const erc20SwapAbi = swapArtifact.abi as Abi;
export const erc20SwapBytecode = swapArtifact.bytecode.object as Hex;
/** Boltz's test token. Stubb deploys it on testnets as "Test USDT": there is no official testnet USDT. */
export const testTokenAbi = tokenArtifact.abi as Abi;
export const testTokenBytecode = tokenArtifact.bytecode.object as Hex;

/** The EIP-712 domain version ERC20Swap was built with (its VERSION constant). */
export const ERC20_SWAP_VERSION = "6";

/** Everything that identifies one buyer's lock. The contract stores only a hash of these values. */
export interface UsdtLock {
  preimageHash: Hex;
  amount: bigint;
  token: Address;
  /** Who can claim with the secret: the hub. */
  claimAddress: Address;
  /** Who locked and gets refunds: the buyer. */
  refundAddress: Address;
  /** Block height after which the buyer can refund without the hub. */
  timelock: bigint;
}

/** The key ERC20Swap stores for a lock: keccak256 of the six values, each as a 32-byte word (its hashValues). */
export function swapKey(lock: UsdtLock): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }],
      [lock.preimageHash, lock.amount, lock.token, lock.claimAddress, lock.refundAddress, lock.timelock],
    ),
  );
}

/** What the hub signs so a losing buyer can refund at once (ERC20Swap.refundCooperative). */
export function refundTypedData(lock: UsdtLock, chainId: number, swapContract: Address) {
  return {
    domain: { name: "ERC20Swap", version: ERC20_SWAP_VERSION, chainId, verifyingContract: swapContract },
    types: {
      Refund: [
        { name: "preimageHash", type: "bytes32" },
        { name: "amount", type: "uint256" },
        { name: "tokenAddress", type: "address" },
        { name: "claimAddress", type: "address" },
        { name: "timelock", type: "uint256" },
      ],
    },
    primaryType: "Refund" as const,
    message: {
      preimageHash: lock.preimageHash,
      amount: lock.amount,
      tokenAddress: lock.token,
      claimAddress: lock.claimAddress,
      timelock: lock.timelock,
    },
  };
}

/** What the hub requires of a lock before it pays the organizer's Fiber hold. */
export interface LockPolicy {
  token: Address;
  hub: Address;
  /** The entry price in the token's smallest unit. */
  amount: bigint;
  /** The chain's current block height. */
  currentBlock: bigint;
  /** Seconds per block on this chain, measured, not assumed. */
  blockTimeSec: number;
  /** How long the Fiber hold can still be settled, from now (the hold invoice's final expiry delta). */
  fiberHoldSec: number;
  /** Extra time after the Fiber hold ends, so the hub can always claim before the buyer can refund. */
  marginSec: number;
}

/** The lowest timelock the hub accepts: the Fiber hold plus the margin, in blocks, rounded up. */
export function minTimelock(p: LockPolicy): bigint {
  if (!(p.blockTimeSec > 0)) throw new RangeError("blockTimeSec must be positive");
  if (!(p.fiberHoldSec > 0) || !(p.marginSec >= 0)) throw new RangeError("fiberHoldSec must be positive and marginSec non-negative");
  return p.currentBlock + BigInt(Math.ceil((p.fiberHoldSec + p.marginSec) / p.blockTimeSec));
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every reason the hub must refuse this lock; empty means it may pay the Fiber hold. */
export function lockProblems(lock: UsdtLock, p: LockPolicy): string[] {
  const problems: string[] = [];
  if (!same(lock.token, p.token)) problems.push("wrong token");
  if (!same(lock.claimAddress, p.hub)) problems.push("the hub is not the claim address");
  if (lock.amount !== p.amount) problems.push(`amount ${lock.amount} is not the price ${p.amount}`);
  if (same(lock.refundAddress, p.hub)) problems.push("the refund address is the hub");
  if (lock.timelock < minTimelock(p)) problems.push("the timelock ends before the Fiber hold does (plus margin)");
  return problems;
}
