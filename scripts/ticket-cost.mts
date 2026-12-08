/**
 * Prints how much CKB one ticket cell holds on testnet: with the whole SVG on chain, and as the small
 * record (drop, number, design hash). Builds the transactions but sends nothing.
 * Usage: npm run ticket:cost
 */
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { createSpore, getSporeScriptInfo } from "@ckb-ccc/spore";
import { encodeHtlcArgs, relativeBlocks } from "../src/ckb/htlc.js";
import { encodeRecord, RECORD_CONTENT_TYPE, ticketRecord } from "../src/studio/ticket-record.js";
import { renderTicket } from "../src/studio/ticket.js";
import { SAMPLE_TEXT } from "../src/studio/samples.js";

const client = new ccc.ClientPublicTestnet();
const signer = new ccc.SignerCkbPrivateKey(client, readFileSync("keys/testnet-organizer.key", "utf8").trim());
const organizer = (await signer.getRecommendedAddressObj()).script;
const codeHash = ccc.hashCkb(readFileSync("contracts/ckb/build/htlc-lock"));
const lock = ccc.Script.from({
  codeHash,
  hashType: "data1",
  args: encodeHtlcArgs({ paymentHash: `0x${"ab".repeat(32)}`, claimLockHash: organizer.hash(), refundLockHash: organizer.hash(), timeoutSince: relativeBlocks(10) }),
});
const sporeCode = getSporeScriptInfo(client).codeHash;
const sample = { kind: "party" as const, text: SAMPLE_TEXT.party };
const svg = renderTicket({ kind: sample.kind, text: sample.text, ticketNo: 1, dropId: "ab".repeat(8) });

async function capacity(contentType: string, content: string): Promise<number> {
  const { tx } = await createSpore({ signer, data: { contentType, content: ccc.bytesFrom(content, "utf8") }, to: lock });
  const out = tx.outputs.find((o) => o.type?.codeHash === sporeCode)!;
  return Number(out.capacity) / 1e8;
}

const full = await capacity("image/svg+xml", svg);
const small = await capacity(RECORD_CONTENT_TYPE, encodeRecord(ticketRecord({ dropId: "beach-27dec", ticketNo: 1, svg })));
console.log(JSON.stringify({ svgBytes: Buffer.byteLength(svg), fullSvgTicketCkb: full, recordTicketCkb: small, saving: `${Math.round((1 - small / full) * 100)}%` }, null, 2));
process.exit(0);
