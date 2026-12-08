import { describe, expect, it } from "vitest";
import { checkArt, escapeXml, MAX_ART_BYTES } from "../src/studio/svg.js";
import { artPrompt, designArt, extractSvg, type Chat } from "../src/studio/design.js";
import { THEMES } from "../src/studio/themes.js";

const ART = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 650 320">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#111"/><stop offset="1" stop-color="#c90"/></linearGradient></defs>
<rect width="650" height="320" fill="url(#g)"/>
<circle cx="560" cy="80" r="40" fill="#f2c14e"/>
<path d="M0 262Q160 240 325 262T650 258V320H0Z" fill="#1a140a"/>
</svg>`;

/** Replace one piece of ART and expect a rejection mentioning `why`. */
function rejects(from: string, to: string, why: RegExp) {
  const svg = ART.replace(from, to);
  expect(svg).not.toBe(ART);
  const r = checkArt(svg);
  expect(r.ok).toBe(false);
  expect(r.errors.join("\n")).toMatch(why);
}

describe("checkArt accepts", () => {
  it("shapes, gradients and local url() references", () => {
    expect(checkArt(ART)).toMatchObject({ ok: true, errors: [] });
  });
  it("every static theme's own art, wrapped as a panel", () => {
    for (const t of Object.values(THEMES)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 650 320">${t.art.replace(/id="st-/g, 'id="t-').replace(/#st-/g, "#t-")}</svg>`;
      expect(checkArt(svg).errors, t.label).toEqual([]);
    }
  });
});

describe("checkArt refuses", () => {
  it("any text: the AI never writes words", () => {
    rejects("<circle", '<text x="1" y="1">FREE</text><circle', /<text> is not allowed|contains text/);
    rejects("<circle", "loose words<circle", /contains text/);
  });
  it("<script>", () => rejects("<defs>", "<script>alert(1)</script><defs>", /<script> is not allowed/));
  it("event-handler attributes", () => rejects("<rect width", '<rect onclick="x()" width', /onclick/));
  it("external images", () => rejects("<defs>", '<image width="1" height="1"/><defs>', /<image> is not allowed/));
  it("<use> and href", () => rejects("<defs>", '<use href="#g"/><defs>', /<use> is not allowed|href/));
  it("<foreignObject>", () => rejects("<defs>", "<foreignObject></foreignObject><defs>", /foreignObject/));
  it("<style> and the style attribute", () => {
    rejects("<defs>", "<style>rect{}</style><defs>", /<style> is not allowed/);
    rejects("<rect width", '<rect style="fill:red" width', /style/);
  });
  it("remote url() references", () => rejects('fill="url(#g)"', 'fill="url(https://x.io/a.svg)"', /url\(\)|link/));
  it("javascript: and data: values", () => {
    rejects('stop-color="#111"', 'stop-color="javascript:x"', /link or script/);
    rejects('stop-color="#111"', 'stop-color="data:x"', /link or script/);
  });
  it("ids that would shadow ours (st-*)", () => rejects('id="g"', 'id="st-card"', /reserved/));
  it("comments, doctypes, XML declarations and entities", () => {
    rejects("<defs>", "<!-- hi --><defs>", /unreadable markup/);
    expect(checkArt(`<?xml version="1.0"?>${ART}`).ok).toBe(false);
    expect(checkArt(`<!DOCTYPE svg>${ART}`).ok).toBe(false);
    rejects('fill="#f2c14e"', 'fill="&amp;"', /&/);
  });
  it("single-quoted attributes", () => rejects('r="40"', "r='40'", /unreadable markup/));
  it("the wrong viewBox", () => rejects('viewBox="0 0 650 320"', 'viewBox="0 0 10 10"', /viewBox/));
  it("a foreign namespace", () => rejects('xmlns="http://www.w3.org/2000/svg"', 'xmlns="http://evil.example/ns"', /namespace/));
  it("unbalanced elements", () => {
    rejects("</defs>", "", /unclosed|does not close/);
    rejects("</svg>", "</g></svg>", /does not close/);
  });
  it("two root elements", () => expect(checkArt(ART + ART).errors.join()).toMatch(/exactly one <svg>/));
  it("art over the size limit", () => {
    const big = ART.replace("</svg>", `${'<rect width="1" height="1"/>'.repeat(MAX_ART_BYTES / 20)}</svg>`);
    expect(checkArt(big).errors.join()).toMatch(/limit/);
  });
  it("an empty document", () => expect(checkArt("").ok).toBe(false));
});

describe("escapeXml", () => {
  it("covers the characters that could break out of text or attributes", () => {
    expect(escapeXml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});

describe("extractSvg", () => {
  it("takes the SVG out of a fenced reply and drops comments", () => {
    const reply = "Here you go:\n```svg\n<?xml version=\"1.0\"?>\n" + ART.replace("<defs>", "<!-- bg --><defs>") + "\n```";
    expect(extractSvg(reply)).toBe(ART);
  });
  it("leaves no comment behind when comments are nested", () => {
    expect(extractSvg(ART.replace("<defs>", "<!<!-- a -->-- b --><defs>"))).toBe(ART);
  });
  it("returns empty when there is no SVG", () => expect(extractSvg("sorry")).toBe(""));
});

describe("designArt", () => {
  it("tells the model the theme's colours and that it must write no text", () => {
    const p = artPrompt(THEMES.owambe);
    expect(p).toContain(THEMES.owambe.bg);
    expect(p).toContain(THEMES.owambe.accent);
    expect(p).toMatch(/No text of any kind/);
  });
  it("returns the first valid art", async () => {
    const chat: Chat = async () => ART;
    expect(await designArt("gold", THEMES.party, chat)).toMatchObject({ attempts: 1, check: { ok: true } });
  });
  it("feeds the errors back and retries until the art passes", async () => {
    const seen: string[] = [];
    const replies = [ART.replace("<defs>", "<script></script><defs>"), ART];
    const chat: Chat = async (messages) => {
      seen.push(messages[messages.length - 1]!.content);
      return replies.shift()!;
    };
    const r = await designArt("gold", THEMES.party, chat);
    expect(r).toMatchObject({ attempts: 2, check: { ok: true } });
    expect(seen[1]).toMatch(/Rejected[\s\S]*<script> is not allowed/);
  });
  it("gives up after maxAttempts and reports the last errors", async () => {
    const chat: Chat = async () => "no svg here";
    const r = await designArt("gold", THEMES.party, chat, 2);
    expect(r).toMatchObject({ attempts: 2, check: { ok: false } });
    expect(r.check.errors).toContain("reply had no <svg> element");
  });
});
