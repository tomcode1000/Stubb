/**
 * The hub's USDT port on BNB Smart Chain: reads locks and deposit balances, and sends the hub's own
 * transactions (create a deposit, claim with the buyer's secret, hub-signed refund). Every refund goes
 * to the refund address fixed in the lock; the hub pays the gas, so the buyer signs nothing.
 */
import { parseSignature, type Address, type Chain, type Hex, type PublicClient, type WalletClient, type Account, type Transport } from "viem";
import { depositFactoryAbi, type DepositTerms } from "./deposit.js";
import type { UsdtPort } from "./hub.js";
import { erc20SwapAbi, refundTypedData, swapKey, testTokenAbi } from "./usdt-leg.js";

export interface BscUsdtConfig {
  token: Address;
  swap: Address;
  factory: Address;
}

export function bscUsdt(chain: PublicClient, wallet: WalletClient<Transport, Chain, Account>, cfg: BscUsdtConfig): UsdtPort {
  const send = async (hash: Promise<Hex>): Promise<Hex> => {
    const h = await hash;
    const r = await chain.waitForTransactionReceipt({ hash: h });
    if (r.status !== "success") throw new Error(`transaction reverted: ${h}`);
    return h;
  };
  return {
    currentBlock: () => chain.getBlockNumber(),
    isLocked: (t) => chain.readContract({ address: cfg.swap, abi: erc20SwapAbi, functionName: "swaps", args: [swapKey(t)] }) as Promise<boolean>,
    balanceOf: (who) => chain.readContract({ address: cfg.token, abi: testTokenAbi, functionName: "balanceOf", args: [who] }) as Promise<bigint>,
    createDeposit: (t: DepositTerms) =>
      send(wallet.writeContract({ address: cfg.factory, abi: depositFactoryAbi, functionName: "create", args: [t.token, t.preimageHash, t.amount, t.claimAddress, t.refundAddress, t.timelock, t.lockDeadline] })),
    claim: (t, preimage) =>
      send(wallet.writeContract({ address: cfg.swap, abi: erc20SwapAbi, functionName: "claim", args: [preimage, t.amount, t.token, t.refundAddress, t.timelock] })),
    async refund(t) {
      const sig = parseSignature(await wallet.account.signTypedData!(refundTypedData(t, wallet.chain.id, cfg.swap)));
      return send(wallet.writeContract({ address: cfg.swap, abi: erc20SwapAbi, functionName: "refundCooperative", args: [t.preimageHash, t.amount, t.token, t.claimAddress, t.refundAddress, t.timelock, Number(sig.v), sig.r, sig.s] }));
    },
  };
}
