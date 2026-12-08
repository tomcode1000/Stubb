/**
 * The small on-chain form of a ticket. Storing the whole SVG in the Spore costs about 5,300 CKB of
 * cell capacity per ticket (proof 11). That CKB moves to the buyer with the ticket, so it is a real
 * cost to the organizer. The record keeps only what the gate and the buyer need: which drop, which
 * ticket, and the sha256 of the design. The design itself is served off chain, and anyone can check
 * it against the hash.
 */
import { createHash } from "node:crypto";

export const RECORD_CONTENT_TYPE = "application/json";

export interface TicketRecord {
  v: 1;
  drop: string;
  no: number;
  design: string; // 0x + sha256 of the ticket SVG
}

export const designHash = (svg: string) => `0x${createHash("sha256").update(svg, "utf8").digest("hex")}`;

export function ticketRecord(t: { dropId: string; ticketNo: number; svg: string }): TicketRecord {
  if (!/^[0-9a-z-]{1,40}$/i.test(t.dropId)) throw new Error("drop id must be 1-40 letters, digits or dashes");
  if (!Number.isInteger(t.ticketNo) || t.ticketNo < 1) throw new Error("ticket number must be a positive integer");
  return { v: 1, drop: t.dropId, no: t.ticketNo, design: designHash(t.svg) };
}

export const encodeRecord = (r: TicketRecord) => JSON.stringify(r);

/** Reads a record back from Spore content; returns undefined for anything that is not one. */
export function decodeRecord(content: string): TicketRecord | undefined {
  try {
    const r = JSON.parse(content) as Partial<TicketRecord>;
    const ok = r.v === 1 && typeof r.drop === "string" && Number.isInteger(r.no) && (r.no as number) >= 1 && /^0x[0-9a-f]{64}$/.test(r.design ?? "");
    return ok ? (r as TicketRecord) : undefined;
  } catch {
    return undefined;
  }
}

/** True if this SVG is the design the record points to. */
export const designMatches = (r: TicketRecord, svg: string) => r.design === designHash(svg);
