import { describe, expect, it } from "vitest";
import { askFor, fitSaid } from "../src/web/chat.js";

describe("the setup chat", () => {
  it("turns what the agent is missing into one friendly question", () => {
    expect(askFor("Tell Stubb the date, how many tickets and the ticket price, and it will draft the rest."))
      .toBe("Almost there! I still need to know when it is, how many tickets you're selling and the ticket price.");
    expect(askFor("Tell Stubb the venue, and it will draft the rest.")).toBe("Almost there! I still need to know the venue's name (the place itself, like Eko Hotel or Terra Kulture, not only the city).");
  });

  it("falls back to the agent's own words for anything else it asks", () => {
    expect(askFor("Tell Stubb the dress code, and it will draft the rest.")).toBe("Almost there! Tell me the dress code.");
  });

  it("sends the whole conversation when it fits", () => {
    expect(fitSaid(["Launch party at Landmark Beach", "Jan 10 at 7pm, 150 tickets, $20", "Change: 60 tickets"]))
      .toBe("Launch party at Landmark Beach\nJan 10 at 7pm, 150 tickets, $20\nChange: 60 tickets");
  });

  it("keeps the first message and the latest changes within 600 characters", () => {
    const said = ["First: the event", "a".repeat(400), "b".repeat(250), "Change: latest"];
    const out = fitSaid(said);
    expect(out.length).toBeLessThanOrEqual(600);
    expect(out.startsWith("First: the event")).toBe(true);
    expect(out.endsWith("Change: latest")).toBe(true);
    expect(out).not.toContain("aaaa");
    expect(out).toContain("b".repeat(250));
  });

  it("cuts a single overlong message to 600 characters", () => {
    expect(fitSaid(["x".repeat(900)])).toHaveLength(600);
  });
});
