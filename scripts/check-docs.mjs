// Checks the docs: every relative link resolves (file and #heading), every [Rn]/[Mn] citation is
// listed in docs/REFERENCES.md, and every M row links to a run file that exists. Exits 1 on failure.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const docs = ["README.md", "PLAN.md", ...readdirSync("docs").filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)];
const errors = [];

// GitHub-style heading anchors.
export function slug(text) {
  return text.trim().toLowerCase().replace(/[`*_]/g, "").replace(/[^\p{L}\p{N}\- ]/gu, "").replace(/ /g, "-");
}
const anchorsCache = new Map();
function anchors(file) {
  if (!anchorsCache.has(file)) {
    const set = new Set();
    let inCode = false;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      if (line.startsWith("```")) inCode = !inCode;
      const m = !inCode && /^#{1,6}\s+(.*)$/.exec(line);
      if (m) set.add(slug(m[1]));
    }
    anchorsCache.set(file, set);
  }
  return anchorsCache.get(file);
}

const refs = readFileSync("docs/REFERENCES.md", "utf8");
const defined = new Set([...refs.matchAll(/^\| ([RM]\d+) \|/gm)].map((m) => m[1]));

for (const file of docs) {
  const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:)/.test(target)) continue;
    const [path, anchor] = target.split("#");
    const resolved = path ? normalize(join(dirname(file), path)) : file;
    if (!existsSync(resolved)) {
      errors.push(`${file}: link to missing file ${target}`);
      continue;
    }
    if (anchor && resolved.endsWith(".md") && statSync(resolved).isFile() && !anchors(resolved).has(anchor)) {
      errors.push(`${file}: link to missing heading ${target}`);
    }
  }
  // Citations: [R1], [R3, R4], [M1–M4] (a range expands to every ID in it).
  for (const [, group] of text.matchAll(/\[((?:[RM]\d+(?:[–-][RM]?\d+)?(?:,\s*)?)+)\]/g)) {
    for (const part of group.split(/,\s*/)) {
      const m = /^([RM])(\d+)(?:[–-][RM]?(\d+))?$/.exec(part);
      if (!m) continue;
      const [, kind, from, to] = m;
      for (let n = Number(from); n <= Number(to ?? from); n++) {
        if (!defined.has(`${kind}${n}`)) errors.push(`${file}: cites ${kind}${n}, which docs/REFERENCES.md does not list`);
      }
    }
  }
}

for (const id of defined) {
  if (!id.startsWith("M")) continue;
  const row = refs.split(/\r?\n/).find((l) => l.startsWith(`| ${id} |`));
  const links = [...row.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
  if (!links.length) errors.push(`REFERENCES.md: ${id} has no run file`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`docs ok: ${docs.length} files, ${defined.size} references`);
