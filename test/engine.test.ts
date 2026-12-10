import { beforeEach, describe, expect, it } from "vitest";
import type { Hex } from "../src/fiber/hex.js";
import type { InvoiceStatus } from "../src/fiber/rpc.js";
import { newBuyerSecret, type BuyerSecret } from "../src/fiber/secret.js";
import { commitSeed, draw, entryListHash } from "../src/drop/draw.js";
import { DropEngine, GUARANTEE_BPS, guaranteeFor, type CreateDrop, type FiberPort, type TicketPort } from "../src/drop/engine.js";

const HOUR = 3_600_000;
const SEED = `0x${"11".repeat(32)}` as Hex;
const BLOCK = `0x${"22".repeat(32)}` as Hex;
const lockHash = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

/** A Fiber node in memory: invoices, who paid, what was settled or cancelled. */
class FakeFiber implements FiberPort {
  status = new Map<Hex, InvoiceStatus>();
  settled = new Map<Hex, Hex>();
  cancelled: Hex[] = [];
  failCancel = new Set<Hex>();
  async holdInvoice(req: { paymentHash: Hex }) {
    this.status.set(req.paymentHash, "Open");
    return `fibd-invoice-${req.paymentHash.slice(2, 10)}`;
  }
  async invoiceStatus(h: Hex) {
    return this.status.get(h)!;
  }
  pay(h: Hex) {
    this.status.set(h, "Received");
  }
  async settle(h: Hex, preimage: Hex) {
    if (this.status.get(h) !== "Received") throw new Error("not held");
    this.settled.set(h, preimage);
    this.status.set(h, "Paid");
  }
  async cancel(h: Hex) {
    if (this.failCancel.has(h)) throw new Error("node busy");
    this.cancelled.push(h);
    this.status.set(h, "Cancelled");
  }
}

/** The ticket chain in memory: minted tickets, buyer claims, timeouts. */
class FakeTickets implements TicketPort {
  minted = new Map<string, { paymentHash: Hex; ticketNo: number; claim?: Hex; expired?: boolean; takenBack?: boolean }>();
  failMint = 0;
  async mint(t: { ticketNo: number; paymentHash: Hex }) {
    if (this.failMint > 0) {
      this.failMint--;
      throw new Error("ckb rpc down");
    }
    const ref = `ticket-${t.ticketNo}-${t.paymentHash.slice(2, 10)}`;
    this.minted.set(ref, { paymentHash: t.paymentHash, ticketNo: t.ticketNo });
    return ref;
  }
  async claimedSecret(ref: string) {
    return this.minted.get(ref)!.claim;
  }
  async expired(ref: string) {
    return !!this.minted.get(ref)!.expired;
  }
  async takeBack(ref: string) {
    this.minted.get(ref)!.takenBack = true;
  }
  refFor(h: Hex) {
    return [...this.minted.entries()].find(([, t]) => t.paymentHash === h)?.[0];
  }
}

let t = 0;
let fiber: FakeFiber;
let tickets: FakeTickets;
let engine: DropEngine;
const drop = (over: Partial<CreateDrop> = {}): CreateDrop => ({
  id: "lagos-1",
  name: "Detty Beach Night",
  price: 2_500_000_000n,
  tickets: 2,
  timing: { entryWindowMs: 48 * HOUR, drawBufferMs: 2 * HOUR, claimWindowMs: 24 * HOUR, settleMarginMs: 2 * HOUR },
  channels: 1,
  seedCommitment: commitSeed(SEED),
  ...over,
});

/** Creates the drop and enters `n` buyers who all pay. Returns their secrets. */
async function enterAndPay(n: number, over: Partial<CreateDrop> = {}): Promise<BuyerSecret[]> {
  engine.create(drop(over));
  const secrets = Array.from({ length: n }, () => newBuyerSecret());
  for (const [i, s] of secrets.entries()) {
    await engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(i + 1) });
    fiber.pay(s.paymentHash);
  }
  return secrets;
}

beforeEach(() => {
  t = 1_000_000;
  fiber = new FakeFiber();
  tickets = new FakeTickets();
  engine = new DropEngine(fiber, tickets, () => t);
});

describe("create", () => {
  it("opens a drop with the hold length and entry cap from the measured limits", () => {
    const d = engine.create(drop());
    expect(d).toMatchObject({ phase: "open", holdMs: 76 * HOUR, maxEntries: 64, closesAt: t + 48 * HOUR });
    expect(d.log[0]!.event).toMatch(/created: 2 tickets/);
  });
  it("refuses bad drops", () => {
    expect(() => engine.create(drop({ tickets: 0 }))).toThrow(/tickets/);
    expect(() => engine.create(drop({ price: 0n }))).toThrow(/price/);
    expect(() => engine.create(drop({ name: "  " }))).toThrow(/name/);
    expect(() => engine.create(drop({ seedCommitment: "0x12" }))).toThrow(/commitment/);
    expect(() => engine.create(drop({ timing: { entryWindowMs: 400 * HOUR, drawBufferMs: HOUR, claimWindowMs: HOUR, settleMarginMs: HOUR } }))).toThrow(/328 h/);
    engine.create(drop());
    expect(() => engine.create(drop())).toThrow(/already exists/);
  });
});

describe("enter", () => {
  beforeEach(() => engine.create(drop()));
  it("issues a hold invoice on the buyer's own payment hash", async () => {
    const s = newBuyerSecret();
    expect(await engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(1) })).toMatch(/^fibd-invoice/);
    expect(fiber.status.get(s.paymentHash)).toBe("Open");
  });
  it("refuses duplicates, bad hashes and late entries", async () => {
    const s = newBuyerSecret();
    await engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(1) });
    await expect(engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(2) })).rejects.toThrow(/already entered/);
    await expect(engine.enter("lagos-1", { paymentHash: "0xabc", buyerLockHash: lockHash(2) })).rejects.toThrow(/32-byte/);
    t += 48 * HOUR;
    await expect(engine.enter("lagos-1", { paymentHash: newBuyerSecret().paymentHash, buyerLockHash: lockHash(3) })).rejects.toThrow(/closed/);
  });
  it("stops at what the organizer's channels can hold (64 per channel)", async () => {
    for (let i = 0; i < 64; i++) await engine.enter("lagos-1", { paymentHash: newBuyerSecret().paymentHash, buyerLockHash: lockHash(i + 1) });
    await expect(engine.enter("lagos-1", { paymentHash: newBuyerSecret().paymentHash, buyerLockHash: lockHash(99) })).rejects.toThrow(/full/);
  });
});

describe("close", () => {
  it("waits for the window, freezes the held entries and cancels unpaid invoices", async () => {
    const paid = await enterAndPay(3);
    const unpaid = newBuyerSecret();
    await engine.enter("lagos-1", { paymentHash: unpaid.paymentHash, buyerLockHash: lockHash(9) });
    await expect(engine.close("lagos-1")).rejects.toThrow(/not ended/);
    t += 48 * HOUR;
    const listHash = await engine.close("lagos-1");
    expect(listHash).toBe(entryListHash(paid.map((s) => s.paymentHash)));
    expect(fiber.cancelled).toEqual([unpaid.paymentHash]);
    expect(engine.get("lagos-1").phase).toBe("closed");
  });
  it("does not try to cancel an invoice that already expired unpaid", async () => {
    engine.create(drop());
    const s = newBuyerSecret();
    await engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(1) });
    fiber.status.set(s.paymentHash, "Expired");
    t += 48 * HOUR;
    await engine.close("lagos-1");
    expect(fiber.cancelled).toEqual([]);
    expect(engine.get("lagos-1").entries[0]).toMatchObject({ state: "unpaid" });
    expect(engine.get("lagos-1").entries[0]!.error).toBeUndefined();
  });
});

describe("draw", () => {
  it("picks exactly the draw's winners, numbers their tickets and refunds everyone else", async () => {
    const secrets = await enterAndPay(5);
    t += 48 * HOUR;
    await engine.close("lagos-1");
    const winners = await engine.draw("lagos-1", SEED, BLOCK);
    const expected = draw({ seed: SEED, commitment: commitSeed(SEED), blockHash: BLOCK, entries: secrets.map((s) => s.paymentHash), winners: 2 });
    expect(winners).toEqual(expected.winners);
    expect(fiber.cancelled.sort()).toEqual([...expected.losers].sort());
    const d = engine.get("lagos-1");
    expect(d.entries.filter((e) => e.state === "won").map((e) => e.ticketNo).sort()).toEqual([1, 2]);
    expect(d.draw).toMatchObject({ seed: SEED, blockHash: BLOCK, drawSeed: expected.drawSeed });
  });
  it("lets everyone win when entries don't exceed tickets", async () => {
    await enterAndPay(2, { tickets: 5 });
    t += 48 * HOUR;
    await engine.close("lagos-1");
    expect(await engine.draw("lagos-1", SEED, BLOCK)).toHaveLength(2);
    expect(fiber.cancelled).toEqual([]);
  });
  it("refuses a seed that doesn't match the commitment", async () => {
    await enterAndPay(3);
    t += 48 * HOUR;
    await engine.close("lagos-1");
    await expect(engine.draw("lagos-1", `0x${"33".repeat(32)}`, BLOCK)).rejects.toThrow(/commitment/);
  });
  it("refuses to draw before close or after the seed deadline", async () => {
    await enterAndPay(3);
    await expect(engine.draw("lagos-1", SEED, BLOCK)).rejects.toThrow(/open/);
    t += 48 * HOUR;
    await engine.close("lagos-1");
    t += 3 * HOUR;
    await expect(engine.draw("lagos-1", SEED, BLOCK)).rejects.toThrow(/deadline/);
  });
});

/** Runs a drop of 4 buyers for 2 tickets up to the draw; returns winners' and losers' secrets. */
async function drawn() {
  const secrets = await enterAndPay(4);
  t += 48 * HOUR;
  await engine.close("lagos-1");
  const winners = await engine.draw("lagos-1", SEED, BLOCK);
  return {
    won: secrets.filter((s) => winners.includes(s.paymentHash)),
    lost: secrets.filter((s) => !winners.includes(s.paymentHash)),
  };
}

describe("after the draw", () => {
  it("mints a ticket for each winner, bound to their payment hash", async () => {
    const { won } = await drawn();
    await engine.advance("lagos-1");
    expect([...tickets.minted.values()].map((x) => x.paymentHash).sort()).toEqual(won.map((s) => s.paymentHash).sort());
  });
  it("settles a payment only with the secret the buyer revealed by claiming", async () => {
    const { won } = await drawn();
    await engine.advance("lagos-1");
    expect(fiber.settled.size).toBe(0);
    tickets.minted.get(tickets.refFor(won[0]!.paymentHash)!)!.claim = won[0]!.preimage;
    await engine.advance("lagos-1");
    expect(fiber.settled.get(won[0]!.paymentHash)).toBe(won[0]!.preimage);
    expect(fiber.settled.size).toBe(1);
  });
  it("refuses a claimed secret that doesn't match, and settles nothing", async () => {
    const { won } = await drawn();
    await engine.advance("lagos-1");
    tickets.minted.get(tickets.refFor(won[0]!.paymentHash)!)!.claim = newBuyerSecret().preimage;
    await engine.advance("lagos-1");
    expect(fiber.settled.size).toBe(0);
    expect(engine.get("lagos-1").entries.find((e) => e.paymentHash === won[0]!.paymentHash)).toMatchObject({ state: "ticket", error: expect.stringMatching(/does not match/) });
  });
  it("takes back an unclaimed ticket after its timeout and refunds that buyer", async () => {
    const { won } = await drawn();
    await engine.advance("lagos-1");
    const ref = tickets.refFor(won[1]!.paymentHash)!;
    tickets.minted.get(ref)!.expired = true;
    await engine.advance("lagos-1");
    expect(tickets.minted.get(ref)!.takenBack).toBe(true);
    expect(fiber.cancelled).toContain(won[1]!.paymentHash);
  });
  it("is done once every winner has paid or been refunded", async () => {
    const { won } = await drawn();
    await engine.advance("lagos-1");
    tickets.minted.get(tickets.refFor(won[0]!.paymentHash)!)!.claim = won[0]!.preimage;
    await engine.advance("lagos-1");
    expect(engine.get("lagos-1").phase).toBe("drawn");
    tickets.minted.get(tickets.refFor(won[1]!.paymentHash)!)!.expired = true;
    const d = await engine.advance("lagos-1");
    expect(d.phase).toBe("done");
    expect(d.log.map((l) => l.event)).toEqual(expect.arrayContaining([expect.stringMatching(/claimed and paid/), expect.stringMatching(/taken back/), "done"]));
  });
});

describe("failure paths", () => {
  it("keeps retrying a refund the node refused, and isn't done until it goes through", async () => {
    const secrets = await enterAndPay(3, { tickets: 1 });
    // The draw is deterministic, so we know a loser in advance and make the node refuse their refund.
    const expected = draw({ seed: SEED, commitment: commitSeed(SEED), blockHash: BLOCK, entries: secrets.map((s) => s.paymentHash), winners: 1 });
    const loser = expected.losers[0]!;
    fiber.failCancel.add(loser);
    t += 48 * HOUR;
    await engine.close("lagos-1");
    await engine.draw("lagos-1", SEED, BLOCK);
    const entry = () => engine.get("lagos-1").entries.find((e) => e.paymentHash === loser)!;
    expect(entry()).toMatchObject({ state: "lost", error: "node busy" });
    await engine.advance("lagos-1");
    expect(entry().error).toBe("node busy");
    expect(fiber.cancelled).not.toContain(loser);
    fiber.failCancel.clear();
    await engine.advance("lagos-1");
    expect(entry().error).toBeUndefined();
    expect(fiber.cancelled).toContain(loser);
    // The winner never claims; once their ticket is taken back the drop is done.
    tickets.minted.get(tickets.refFor(expected.winners[0]!)!)!.expired = true;
    expect((await engine.advance("lagos-1")).phase).toBe("done");
  });
  it("is not done while a refund is still failing", async () => {
    const secrets = await enterAndPay(2, { tickets: 1 });
    const expected = draw({ seed: SEED, commitment: commitSeed(SEED), blockHash: BLOCK, entries: secrets.map((s) => s.paymentHash), winners: 1 });
    fiber.failCancel.add(expected.losers[0]!);
    t += 48 * HOUR;
    await engine.close("lagos-1");
    await engine.draw("lagos-1", SEED, BLOCK);
    await engine.advance("lagos-1");
    tickets.minted.get(tickets.refFor(expected.winners[0]!)!)!.claim = secrets.find((s) => s.paymentHash === expected.winners[0])!.preimage;
    expect((await engine.advance("lagos-1")).phase).toBe("drawn");
  });
  it("retries a ticket mint that failed", async () => {
    await drawn();
    tickets.failMint = 1;
    await engine.advance("lagos-1");
    expect(engine.get("lagos-1").entries.some((e) => e.error === "ckb rpc down")).toBe(true);
    await engine.advance("lagos-1");
    expect(tickets.minted.size).toBe(2);
    expect(engine.get("lagos-1").entries.every((e) => !e.error)).toBe(true);
  });
});

describe("cancelling", () => {
  it("anyone can cancel a drop whose seed was never revealed; every entry is refunded", async () => {
    const secrets = await enterAndPay(3);
    t += 48 * HOUR;
    await engine.close("lagos-1");
    expect(await engine.enforceSeedDeadline("lagos-1")).toBe(false);
    t += 2 * HOUR + 1;
    expect(await engine.enforceSeedDeadline("lagos-1")).toBe(true);
    expect(engine.get("lagos-1").phase).toBe("cancelled");
    expect(fiber.cancelled.sort()).toEqual(secrets.map((s) => s.paymentHash).sort());
    expect(engine.get("lagos-1").log.at(-1)!.event).toMatch(/did not reveal the seed/);
  });
  it("the organizer can cancel an open drop, refunding held and unpaid entries", async () => {
    const secrets = await enterAndPay(2);
    await engine.cancel("lagos-1", "venue fell through");
    expect(fiber.cancelled.sort()).toEqual(secrets.map((s) => s.paymentHash).sort());
  });
  it("can't cancel once tickets are issued", async () => {
    await drawn();
    await engine.advance("lagos-1");
    await expect(engine.cancel("lagos-1", "changed my mind")).rejects.toThrow(/already issued/);
  });
});

describe("waitlist: a no-show's seat goes to the next person", () => {
  const claim = (h: Hex, s: BuyerSecret[]) => (tickets.minted.get(tickets.refFor(h)!)!.claim = s.find((x) => x.paymentHash === h)!.preimage);
  async function drawnWithWaitlist(entries: number, waitlist: number) {
    const secrets = await enterAndPay(entries, { waitlist });
    t += 48 * HOUR;
    await engine.close("lagos-1");
    const winners = await engine.draw("lagos-1", SEED, BLOCK);
    return { secrets, winners, d: engine.get("lagos-1") };
  }

  it("holds a second claim round in the payment hold when there is a waitlist", () => {
    expect(engine.create(drop({ waitlist: 2 })).holdMs).toBe(102 * HOUR); // 48 + 2 + 2 x (24 + 2)
  });
  it("keeps the next entries in draw order held, refunds the rest, and leaves the winners unchanged", async () => {
    const { secrets, winners, d } = await drawnWithWaitlist(6, 2);
    const plain = draw({ seed: SEED, commitment: commitSeed(SEED), blockHash: BLOCK, entries: secrets.map((s) => s.paymentHash), winners: 2 });
    expect(winners).toEqual(plain.winners);
    expect(d.draw!.waitlist).toEqual(draw({ seed: SEED, commitment: commitSeed(SEED), blockHash: BLOCK, entries: secrets.map((s) => s.paymentHash), winners: 4 }).winners.slice(2));
    expect(d.entries.filter((e) => e.state === "waitlist").map((e) => e.paymentHash).sort()).toEqual([...d.draw!.waitlist].sort());
    expect(fiber.cancelled).toHaveLength(2);
    expect(d.log.at(-1)!.event).toMatch(/2 winners, 2 on the waitlist, 2 refunded/);
  });
  it("gives an unclaimed ticket's seat to waitlist #1, who can claim and pay", async () => {
    const { secrets, winners, d } = await drawnWithWaitlist(5, 2);
    await engine.advance("lagos-1");
    claim(winners[0]!, secrets);
    tickets.minted.get(tickets.refFor(winners[1]!)!)!.expired = true;
    await engine.advance("lagos-1");
    const first = d.entries.find((e) => e.paymentHash === d.draw!.waitlist[0])!;
    expect(first).toMatchObject({ ticketNo: 2, round: 2 });
    expect(["won", "ticket"]).toContain(first.state); // minted in the same pass if it comes later in the list
    // No first-round seat can open now, so waitlist #2 is refunded.
    expect(d.entries.find((e) => e.paymentHash === d.draw!.waitlist[1])!.state).toBe("lost");
    expect(fiber.cancelled).toContain(d.draw!.waitlist[1]);
    await engine.advance("lagos-1"); // mints for waitlist #1, if the last pass did not
    claim(first.paymentHash, secrets);
    await engine.advance("lagos-1");
    expect(first.state).toBe("paid");
    expect(d.phase).toBe("done");
    expect(fiber.settled.size).toBe(2);
  });
  it("refunds the whole waitlist once every winner has claimed", async () => {
    const { secrets, winners, d } = await drawnWithWaitlist(5, 2);
    await engine.advance("lagos-1");
    winners.forEach((h) => claim(h, secrets));
    await engine.advance("lagos-1");
    expect(d.entries.filter((e) => e.state === "waitlist")).toHaveLength(0);
    for (const h of d.draw!.waitlist) expect(fiber.cancelled).toContain(h);
    expect(d.phase).toBe("done");
  });
  it("does not refill a second-round no-show: there is no hold time left for a third round", async () => {
    const { winners, d } = await drawnWithWaitlist(5, 2);
    await engine.advance("lagos-1");
    for (const h of winners) tickets.minted.get(tickets.refFor(h)!)!.expired = true;
    await engine.advance("lagos-1");
    await engine.advance("lagos-1");
    const promoted = d.entries.filter((e) => e.round === 2);
    expect(promoted).toHaveLength(2);
    for (const e of promoted) tickets.minted.get(tickets.refFor(e.paymentHash)!)!.expired = true;
    await engine.advance("lagos-1");
    expect(promoted.every((e) => e.state === "expired")).toBe(true);
    expect(d.phase).toBe("done");
  });
  it("cancelling a drop before tickets are issued also refunds the waitlist", async () => {
    const { d } = await drawnWithWaitlist(5, 2);
    await engine.cancel("lagos-1", "venue cancelled");
    for (const h of d.draw!.waitlist) expect(fiber.cancelled).toContain(h);
  });
  it("refuses a bad waitlist size", () => {
    expect(() => engine.create(drop({ waitlist: -1 }))).toThrow(/waitlist/);
    expect(() => engine.create(drop({ waitlist: 1.5 }))).toThrow(/waitlist/);
  });
});

describe("promoter links and the drop report", () => {
  const promoters = { "dj-tobi": 1_000, "campus-amaka": 500 };
  async function paidDrop(entries: { promoter?: string }[]) {
    engine.create(drop({ tickets: entries.length, promoters }));
    const secrets = [] as BuyerSecret[];
    for (const [i, e] of entries.entries()) {
      const s = newBuyerSecret();
      secrets.push(s);
      await engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(i + 1), ...e });
      fiber.pay(s.paymentHash);
    }
    t += 48 * HOUR;
    await engine.close("lagos-1");
    await engine.draw("lagos-1", SEED, BLOCK);
    await engine.advance("lagos-1");
    return secrets;
  }

  it("records the promoter link on the entry and refuses unknown links", async () => {
    engine.create(drop({ promoters }));
    const s = newBuyerSecret();
    await engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(1), promoter: "dj-tobi" });
    expect(engine.get("lagos-1").entries[0]!.promoter).toBe("dj-tobi");
    await expect(engine.enter("lagos-1", { paymentHash: newBuyerSecret().paymentHash, buyerLockHash: lockHash(2), promoter: "nobody" })).rejects.toThrow(/unknown promoter/);
  });
  it("pays commission and the 2% fee only on tickets that were claimed and paid", async () => {
    const secrets = await paidDrop([{ promoter: "dj-tobi" }, { promoter: "dj-tobi" }, { promoter: "campus-amaka" }, {}]);
    // Three claim; one dj-tobi buyer never does.
    for (const s of [secrets[0]!, secrets[2]!, secrets[3]!]) tickets.minted.get(tickets.refFor(s.paymentHash)!)!.claim = s.preimage;
    await engine.advance("lagos-1");
    const r = engine.report("lagos-1");
    const price = 2_500_000_000n;
    expect(r.ticketsPaid).toBe(3);
    expect(r.gross).toBe(3n * price);
    expect(r.stubbFee).toBe((3n * price * 2n) / 100n);
    expect(r.promoters).toEqual([
      { code: "dj-tobi", ticketsPaid: 1, commission: price / 10n },
      { code: "campus-amaka", ticketsPaid: 1, commission: price / 20n },
    ]);
    expect(r.organizerNet).toBe(r.gross - r.stubbFee - price / 10n - price / 20n);
  });
  it("reports nothing earned before anyone has paid", () => {
    engine.create(drop({ promoters }));
    expect(engine.report("lagos-1")).toMatchObject({ ticketsPaid: 0, gross: 0n, stubbFee: 0n, organizerNet: 0n });
  });
  it("refuses bad promoter codes and commissions", () => {
    expect(() => engine.create(drop({ promoters: { "Has Space": 100 } }))).toThrow(/promoter code/);
    expect(() => engine.create(drop({ promoters: { ok: 3_001 } }))).toThrow(/commission/);
    expect(() => engine.create(drop({ promoters: { ok: -1 } }))).toThrow(/commission/);
  });
});

describe("ticket guarantee (3%)", () => {
  const CENT = 10n ** 16n;
  it("is 3% of the price", () => {
    expect(GUARANTEE_BPS).toBe(300);
    expect(guaranteeFor(20n * 10n ** 18n, CENT)).toBe(60n * CENT);
  });
  it("rounds up to the cent, never down", () => {
    expect(guaranteeFor(1477n * CENT, CENT)).toBe(45n * CENT); // 0.4431 -> 0.45
    expect(guaranteeFor(1n * CENT, CENT)).toBe(1n * CENT); // 0.0003 -> 0.01
    expect(guaranteeFor(100n * CENT, CENT)).toBe(3n * CENT); // exact stays exact
  });
  it("refuses a zero price or unit", () => {
    expect(() => guaranteeFor(0n, CENT)).toThrow(RangeError);
    expect(() => guaranteeFor(CENT, 0n)).toThrow(RangeError);
  });
});

describe("instant sale: first come, first served", () => {
  const instant = (over: Partial<CreateDrop> = {}) => engine.create(drop({ mode: "instant", ...over }));
  async function buy(n: number) {
    const s = newBuyerSecret();
    await engine.enter("lagos-1", { paymentHash: s.paymentHash, buyerLockHash: lockHash(n) });
    return s;
  }

  it("gives each paid buyer the next ticket at once, with no draw", async () => {
    instant();
    const a = await buy(1), b = await buy(2);
    fiber.pay(b.paymentHash); // b pays first
    await engine.refresh("lagos-1");
    fiber.pay(a.paymentHash);
    await engine.refresh("lagos-1");
    const d = engine.get("lagos-1");
    expect(d.entries.find((e) => e.paymentHash === b.paymentHash)).toMatchObject({ state: "won", ticketNo: 1 });
    expect(d.entries.find((e) => e.paymentHash === a.paymentHash)).toMatchObject({ state: "won", ticketNo: 2 });
    expect(d.phase).toBe("open");
    expect(d.draw).toBeUndefined();
    await engine.advance("lagos-1"); // tickets are made while the sale is still open
    expect(d.entries.every((e) => e.state === "ticket" && e.mintedAt === t)).toBe(true);
  });

  it("pays the organizer when the buyer claims, while the sale is still open", async () => {
    instant();
    const a = await buy(1);
    fiber.pay(a.paymentHash);
    await engine.refresh("lagos-1");
    await engine.advance("lagos-1");
    tickets.minted.get(tickets.refFor(a.paymentHash)!)!.claim = a.preimage;
    await engine.advance("lagos-1");
    expect(fiber.settled.get(a.paymentHash)).toBe(a.preimage);
    expect(engine.report("lagos-1").ticketsPaid).toBe(1);
    expect(engine.get("lagos-1").phase).toBe("open");
  });

  it("stops selling at the ticket count, counting checkouts in progress, and frees a seat when a checkout lapses", async () => {
    instant();
    const a = await buy(1);
    await buy(2);
    await expect(buy(3)).rejects.toThrow(/other buyers' checkouts/);
    fiber.status.set(a.paymentHash, "Expired"); // buyer 1 never paid
    await engine.refresh("lagos-1");
    expect(engine.get("lagos-1").entries[0]!.state).toBe("unpaid");
    const c = await buy(3); // the seat is back on sale
    fiber.pay(c.paymentHash);
    await engine.refresh("lagos-1");
    expect(engine.get("lagos-1").entries.find((e) => e.paymentHash === c.paymentHash)!.ticketNo).toBe(1);
  });

  it("says sold out once every ticket is paid", async () => {
    instant({ tickets: 1 });
    const a = await buy(1);
    fiber.pay(a.paymentHash);
    await engine.refresh("lagos-1");
    await expect(buy(2)).rejects.toThrow(/^sold out$/);
  });

  it("refunds an unclaimed ticket and puts its seat back on sale", async () => {
    instant({ tickets: 1 });
    const a = await buy(1);
    fiber.pay(a.paymentHash);
    await engine.refresh("lagos-1");
    await engine.advance("lagos-1");
    tickets.minted.get(tickets.refFor(a.paymentHash)!)!.expired = true;
    await engine.advance("lagos-1");
    expect(fiber.cancelled).toContain(a.paymentHash);
    expect(engine.get("lagos-1").entries[0]!.state).toBe("expired");
    const b = await buy(2);
    fiber.pay(b.paymentHash);
    await engine.refresh("lagos-1");
    expect(engine.get("lagos-1").entries[1]).toMatchObject({ state: "won", ticketNo: 1 });
  });

  it("ends when the window closes: open checkouts are cancelled, sold tickets finish, then it is done", async () => {
    instant();
    const a = await buy(1), b = await buy(2);
    fiber.pay(a.paymentHash);
    await engine.refresh("lagos-1");
    await engine.advance("lagos-1");
    await expect(engine.endSales("lagos-1")).rejects.toThrow(/not ended/);
    t += 49 * HOUR;
    await engine.endSales("lagos-1");
    const d = engine.get("lagos-1");
    expect(d.phase).toBe("drawn");
    expect(d.entries.find((e) => e.paymentHash === b.paymentHash)!.state).toBe("unpaid");
    expect(fiber.cancelled).toContain(b.paymentHash);
    expect(d.log.at(-1)!.event).toBe("sales ended: 1 tickets sold");
    tickets.minted.get(tickets.refFor(a.paymentHash)!)!.claim = a.preimage;
    await engine.advance("lagos-1");
    expect(d.phase).toBe("done");
  });

  it("has no draw, no close and no waitlist, and can't be cancelled once tickets are out", async () => {
    expect(() => instant({ waitlist: 3 })).toThrow(/no waitlist/);
    instant();
    t += 49 * HOUR;
    await expect(engine.close("lagos-1")).rejects.toThrow(/no draw/);
    t -= 49 * HOUR;
    const a = await buy(1);
    fiber.pay(a.paymentHash);
    await engine.refresh("lagos-1");
    await engine.advance("lagos-1");
    await expect(engine.cancel("lagos-1", "x")).rejects.toThrow(/already issued/);
    const d2 = engine.create(drop({ id: "lagos-2" }));
    await expect(engine.endSales(d2.id)).rejects.toThrow(/only an instant sale/);
    expect(d2.mode).toBe("draw");
  });
});
