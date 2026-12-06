/** Helpers for the devnet CKB chain, shared by proofs 5 and 7. */
import { ccc } from "@ckb-ccc/core";
import { scriptErrorCode } from "../../src/ckb/htlc.js";

export const CKB_RPC = process.env.STUBB_CKB_RPC ?? "http://127.0.0.1:8114";
/** fiber-forge's public devnet genesis key (it is in that package's source). Devnet only; never a real key. */
export const DEVNET_TREASURY_KEY = "0xd00c06bfd800d27397002dca6fb0993d5ba6399b4238b2f29ee9deb97593d2bc";
export const SIMPLE_UDT_CODE_HASH = "0xe1e354d6d643ad42724d40967e334984534e0367405c5ae42a9d7d63d77df419";

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const r = await fetch(CKB_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }) });
  const body = (await r.json()) as { result?: T; error?: unknown };
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result as T;
}

export async function mine(n = 1) {
  for (let i = 0; i < n; i++) await rpc("generate_block", []);
}

export async function committed(txHash: string, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const t = await rpc<{ tx_status: { status: string; block_number?: string } }>("get_transaction", [txHash]);
    if (t?.tx_status.status === "committed") return Number(t.tx_status.block_number);
    if (Date.now() > end) throw new Error(`tx ${txHash} not committed: ${t?.tx_status.status}`);
    await mine();
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** A CCC client for the devnet, with the genesis secp256k1 dep group and simple_udt dep. */
export async function devClient() {
  const client = new ccc.ClientPublicTestnet({ url: CKB_RPC });
  const genesis = await client.getBlockByNumber(0n);
  if (!genesis) throw new Error("no genesis block");
  const depGroupTx = genesis.transactions[1]!.hash();
  const cellbase = genesis.transactions[0]!;
  const udtIndex = cellbase.outputsData.findIndex((d) => ccc.hashCkb(d) === SIMPLE_UDT_CODE_HASH);
  if (udtIndex < 0) throw new Error("simple_udt not in genesis");
  const original = client.getKnownScript.bind(client);
  client.getKnownScript = async (script) => {
    const info = await original(script);
    if (script === ccc.KnownScript.Secp256k1Blake160) {
      info.cellDeps = [ccc.CellDepInfo.from({ cellDep: { outPoint: { txHash: depGroupTx, index: 0 }, depType: "depGroup" } })];
    }
    return info;
  };
  return { client, udtDep: ccc.CellDep.from({ outPoint: { txHash: cellbase.hash(), index: udtIndex }, depType: "code" }) };
}

/** Sends a transaction expected to be refused; returns the lock's exit code (or the node's reason). */
export async function expectRefused(client: ccc.Client, tx: ccc.Transaction) {
  try {
    const hash = await client.sendTransaction(tx);
    return { refused: false, tx_hash: hash };
  } catch (e) {
    const message = String(e instanceof Error ? e.message : e);
    return { refused: true, script_error_code: scriptErrorCode(message) ?? null, reason: message.replace(/\s+/g, " ").slice(0, 220) };
  }
}
