import assert from "node:assert/strict";
import console from "node:console";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { headings } from "./headings.mjs";
import { questions } from "./questions.mjs";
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
assert.ok(
  [
    "dev",
    "validation",
    "test",
    "all",
    "regression",
    "headings",
    "questions",
    "context",
    "context-mixed",
  ].includes(split),
);
const suites = {
  headings,
  questions,
  context: () => questions("context"),
  "context-mixed": () => questions("context-mixed"),
  regression,
};
const context = split === "context" || split === "context-mixed";
const requireFirst = split === "questions" || split === "context";
const { cases, pages } = suites[split]?.() ?? dataset;
const selected = cases.filter((c) => split === "all" || split === c.split);
const base = mkdtempSync(join(tmpdir(), "openwiki-retrieval-"));
process.env.OPENWIKI_CONFIG_DIR = join(base, "config");
try {
  const { searchWiki, readWikiSections } =
    await import("../../src/retrieval/wiki.ts");
  const corpus = new Map();
  for (const { lang, file, title, sections, metadata = "" } of pages.values()) {
    const wiki = join(base, lang, "openwiki");
    mkdirSync(join(wiki, "architecture"), { recursive: true });
    const ordered = reverse ? [...sections].reverse() : sections;
    writeFileSync(
      join(wiki, file),
      [metadata + "# " + title, ...ordered.map((s) => s.text)].join("\n\n") +
        "\n",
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
  // Check every competing heading, including ones outside the top five.
  if (split === "headings" || requireFirst || context) {
    for (const { lang, sections } of pages.values()) {
      for (const s of sections) await read(lang, s.ref);
    }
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
    if (split === "headings" || requireFirst || context)
      metrics.firstHit = Number(metrics.rr5 === 1);
    const row = { ...c, hits, metrics };
    if (context) {
      const wide = await searchWiki(join(base, c.corpus), {
        query: c.query,
        limit: 20,
      });
      const refs = wide.results.map((h) => h.ref[0]);
      assert.deepEqual(
        hits.map((h) => h.ref),
        refs.slice(0, 5),
        c.id,
      );
      row.rank20 = refs.indexOf(c.evidence[0].ref) + 1 || null;
    }
    rows.push(row);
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
  if (requireFirst || context) {
    const misses = rows.filter((row) =>
      requireFirst ? !row.metrics.firstHit : !row.metrics.complete5,
    );
    assert.deepEqual(
      misses.map((row) => row.id),
      [],
      requireFirst ? "Expected rank one" : "Expected a top-five hit",
    );
  }
} finally {
  rmSync(base, { recursive: true, force: true });
}
