import { describe, expect, it } from "vitest";
import { checkTemplate, escapeXml, fillTicket, MAX_TEMPLATE_BYTES, type TicketText } from "../src/studio/svg.js";
import { designTicket, extractSvg, type Chat } from "../src/studio/design.js";

const GOOD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 320">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#111"/><stop offset="1" stop-color="#c90"/></linearGradient></defs>
<rect width="800" height="320" rx="16" fill="url(#g)"/>
<line x1="620" y1="0" x2="620" y2="320" stroke="#fff" stroke-dasharray="6 6"/>
<text x="40" y="90" font-size="40" fill="#fff" font-family="Georgia, serif">{{EVENT}}</text>
<text x="40" y="150" font-size="18" fill="#fff"><tspan>{{DATE}}</tspan></text>
<text x="40" y="190" font-size="18" fill="#fff">{{VENUE}}</text>
<text x="650" y="170" font-size="20" fill="#fff">{{PRICE}}</text>
</svg>`;

const TEXT: TicketText = { EVENT: "Afro Nation Lagos", DATE: "Sat 27 Dec, 9pm", VENUE: "Eko Atlantic", PRICE: "$25" };

/** Replace one piece of GOOD and expect a rejection mentioning `why`. */
function rejects(from: string, to: string, why: RegExp) {
  const svg = GOOD.replace(from, to);
  expect(svg).not.toBe(GOOD);
  const r = checkTemplate(svg);
  expect(r.ok).toBe(false);
  expect(r.errors.join("\n")).toMatch(why);
}

describe("checkTemplate accepts", () => {
  it("a well-formed template with every placeholder", () => {
    expect(checkTemplate(GOOD)).toMatchObject({ ok: true, errors: [] });
  });
  it("local gradient references", () => {
    expect(checkTemplate(GOOD).ok).toBe(true);
    expect(GOOD).toContain('fill="url(#g)"');
  });
});

describe("checkTemplate refuses", () => {
  it("<script>", () => rejects("<defs>", "<script>alert(1)</script><defs>", /<script> is not allowed/));
  it("event-handler attributes", () => rejects('<rect width', '<rect onclick="x()" width', /onclick/));
  it("external images", () => rejects("<defs>", '<image width="1" height="1"/><defs>', /<image> is not allowed/));
  it("<use> and href", () => rejects("<defs>", '<use href="#g"/><defs>', /<use> is not allowed|href/));
  it("<foreignObject>", () => rejects("<defs>", "<foreignObject></foreignObject><defs>", /foreignObject/));
  it("<style> and the style attribute", () => {
    rejects("<defs>", "<style>rect{}</style><defs>", /<style> is not allowed/);
    rejects('<rect width', '<rect style="fill:red" width', /style/);
  });
  it("remote url() references", () => rejects('fill="url(#g)"', 'fill="url(https://x.io/a.svg)"', /url\(\)|link/));
  it("javascript: and data: values", () => {
    rejects('stop-color="#111"', 'stop-color="javascript:x"', /link or script/);
    rejects('stop-color="#111"', 'stop-color="data:x"', /link or script/);
  });
  it("entities and &", () => rejects("{{VENUE}}", "{{VENUE}} &amp; more", /&/));
  it("comments, doctypes and XML declarations", () => {
    rejects("<defs>", "<!-- hi --><defs>", /unreadable markup/);
    expect(checkTemplate(`<?xml version="1.0"?>${GOOD}`).ok).toBe(false);
    expect(checkTemplate(`<!DOCTYPE svg>${GOOD}`).ok).toBe(false);
  });
  it("single-quoted attributes", () => rejects('rx="16"', "rx='16'", /unreadable markup/));
  it("a missing placeholder", () => rejects("{{PRICE}}", "$25", /missing placeholder \{\{PRICE\}\}/));
  it("an unknown placeholder", () => rejects("{{PRICE}}", "{{PRICE}} {{SECRET}}", /unknown placeholder/));
  it("text outside <text>", () => rejects("<defs>", "loose words<defs>", /text outside <text>/));
  it("the wrong viewBox", () => rejects('viewBox="0 0 800 320"', 'viewBox="0 0 10 10"', /viewBox/));
  it("a foreign namespace", () => rejects('xmlns="http://www.w3.org/2000/svg"', 'xmlns="http://evil.example/ns"', /namespace|link/));
  it("unbalanced elements", () => {
    rejects("</defs>", "", /unclosed|does not close/);
    rejects("</svg>", "</g></svg>", /does not close/);
  });
  it("two root elements", () => expect(checkTemplate(GOOD + GOOD).errors.join()).toMatch(/exactly one <svg>/));
  it("templates over the size limit", () => {
    const big = GOOD.replace("</svg>", `<desc>${"x".repeat(MAX_TEMPLATE_BYTES)}</desc></svg>`);
    expect(checkTemplate(big).errors.join()).toMatch(/limit/);
  });
  it("an empty document", () => expect(checkTemplate("").ok).toBe(false));
});

describe("fillTicket", () => {
  it("writes the organizer's exact text into every placeholder", () => {
    const svg = fillTicket(GOOD, TEXT);
    for (const value of Object.values(TEXT)) expect(svg).toContain(value);
    expect(svg).not.toMatch(/\{\{/);
  });
  it("escapes markup in the organizer's text, so it cannot inject elements", () => {
    const svg = fillTicket(GOOD, { ...TEXT, EVENT: 'Rock & <script>x</script>' });
    expect(svg).toContain("Rock &amp; &lt;script&gt;x&lt;/script&gt;");
    expect(svg).not.toContain("<script>");
  });
  it("refuses empty or over-long fields", () => {
    expect(() => fillTicket(GOOD, { ...TEXT, DATE: "  " })).toThrow(/DATE is empty/);
    expect(() => fillTicket(GOOD, { ...TEXT, PRICE: "x".repeat(17) })).toThrow(/PRICE is longer/);
  });
  it("refuses an unchecked template", () => {
    expect(() => fillTicket(GOOD.replace("<defs>", "<script></script><defs>"), TEXT)).toThrow(/template rejected/);
  });
  it("escapeXml covers the five risky characters it needs", () => {
    expect(escapeXml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});

describe("extractSvg", () => {
  it("takes the SVG out of a fenced reply and drops comments", () => {
    const reply = "Here you go:\n```svg\n<?xml version=\"1.0\"?>\n" + GOOD.replace("<defs>", "<!-- bg --><defs>") + "\n```";
    expect(extractSvg(reply)).toBe(GOOD);
  });
  it("returns empty when there is no SVG", () => expect(extractSvg("sorry")).toBe(""));
});

describe("designTicket", () => {
  it("returns the first valid template", async () => {
    const chat: Chat = async () => GOOD;
    expect(await designTicket("gold", chat)).toMatchObject({ attempts: 1, check: { ok: true } });
  });
  it("feeds the errors back and retries until the template passes", async () => {
    const seen: string[] = [];
    const replies = [GOOD.replace("<defs>", "<script></script><defs>"), GOOD];
    const chat: Chat = async (messages) => {
      seen.push(messages[messages.length - 1]!.content);
      return replies.shift()!;
    };
    const r = await designTicket("gold", chat);
    expect(r).toMatchObject({ attempts: 2, check: { ok: true } });
    expect(seen[1]).toMatch(/Rejected[\s\S]*<script> is not allowed/);
  });
  it("gives up after maxAttempts and reports the last errors", async () => {
    const chat: Chat = async () => "no svg here";
    const r = await designTicket("gold", chat, 2);
    expect(r).toMatchObject({ attempts: 2, check: { ok: false } });
    expect(r.check.errors).toContain("reply had no <svg> element");
  });
});
