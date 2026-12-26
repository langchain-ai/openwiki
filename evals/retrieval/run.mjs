import assert from "node:assert/strict";
import console from "node:console";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { regression } from "./regression.mjs";
import * as dataset from "./dataset.mjs";
import { score, summary } from "./score.mjs";

const {
  values: { split, out, reverse },
} = parseArgs({
  options: {
    split: { type: "string", default: "dev" },
    out: { type: "string" },
    reverse: { type: "boolean" },
  },
});
assert.ok(["dev", "validation", "test", "all", "regression"].includes(split));
const { cases, pages } = split === "regression" ? regression() : dataset;
const selected = cases.filter((c) => split === "all" || split === c.split);
const base = mkdtempSync(join(tmpdir(), "openwiki-retrieval-"));
process.env.OPENWIKI_CONFIG_DIR = join(base, "config");
try {
  const { searchWiki, readWikiSections } =
    await import("../../src/retrieval/wiki.ts");
  const corpus = new Map();
  for (const { lang, file, title, sections } of pages.values()) {
    const wiki = join(base, lang, "openwiki");
    mkdirSync(join(wiki, "architecture"), { recursive: true });
    const ordered = reverse ? [...sections].reverse() : sections;
    writeFileSync(
      join(wiki, file),
      ["# " + title, ...ordered.map((s) => s.text)].join("\n\n") + "\n",
    );
    for (const s of sections) corpus.set(lang + s.ref, s.text);
  }
  async function read(lang, ref) {
    const [page, section] = ref.split("#");
    const value = await readWikiSections(join(base, lang), {
      page,
      sections: [section],
    });
    const text = value.sections[0].content.trim();
    assert.equal(text, corpus.get(lang + ref), ref);
    return text;
  }
  // Also validate expected references that the current search never retrieves.
  for (const c of selected.filter((x) => x.form === "literal")) {
    for (const s of c.evidence) await read(c.corpus, s.ref);
  }
  const rows = [];
  for (const c of selected) {
    const result = await searchWiki(join(base, c.corpus), { query: c.query });
    assert.ok(result.results && result.results.length <= 5, c.id);
    const hits = [];
    for (const item of result.results) {
      const [ref] = item.ref;
      hits.push({
        ref,
        text: await read(c.corpus, ref),
        excerpt: item.content,
      });
    }
    const metrics = score(c.evidence, hits);
    rows.push({ ...c, hits, metrics });
  }
  const breakdown = (key) =>
    Object.fromEntries(
      Object.entries(Object.groupBy(rows, (r) => r[key])).map(([k, v]) => [
        k,
        summary(v),
      ]),
    );
  const report = {
    split,
    reverse: !!reverse,
    readCount: rows.reduce((n, r) => n + r.hits.length, 0),
    overall: summary(rows),
    languages: breakdown("lang"),
    forms: breakdown("form"),
    splits: breakdown("split"),
  };
  if (out) writeFileSync(out, JSON.stringify({ report, rows }, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  rmSync(base, { recursive: true, force: true });
}
