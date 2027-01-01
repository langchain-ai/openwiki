import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";

export const languages = ["zh", "ko", "en", "ja"];
const rows = (name, sep = "|") =>
  readFileSync(new URL(name, import.meta.url), "utf8")
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split(sep));
const sources = new Map(
  rows("sources.tsv", "\t").map(([id, topic, split, source]) => [
    id,
    { topic, split, source },
  ]),
);
const forms = ["literal", "keywords", "question", "rewrite"];
const pages = new Map();
const cases = [];
const labels = new Map();
const titles = {
  zh: ["搜索", "阅读", "工作区", "图谱", "维护"],
  ko: ["검색", "읽기", "작업 공간", "그래프", "유지 관리"],
  en: ["Search", "Reading", "Workspaces", "Viewer", "Maintenance"],
  ja: ["検索", "読み込み", "ワークスペース", "グラフ", "保守"],
};
function add(lang, corpus, id, queries) {
  const evidence = labels.get(corpus + id);
  assert.ok(evidence, corpus + id);
  assert.equal(queries.length, 4);
  assert.ok(
    evidence.some((s) =>
      s.text.toLowerCase().includes(queries[0].toLowerCase()),
    ),
    lang + id + " " + queries[0],
  );
  const task = lang + "-" + id;
  for (const [i, query] of queries.entries()) {
    cases.push({
      id: task + "-" + forms[i],
      task,
      lang,
      corpus,
      ...sources.get(id),
      form: forms[i],
      query,
      evidence,
    });
  }
}
for (const lang of languages) {
  for (const [id, heading, ...parts] of rows(lang + ".txt")) {
    const queries = parts.splice(-4);
    const { topic } = sources.get(id);
    const file = "architecture/" + topic + ".md";
    const key = lang + file;
    if (!pages.has(key))
      pages.set(key, {
        lang,
        file,
        title: titles[lang][Math.floor((Number(id) - 1) / 6)],
        sections: [],
      });
    const page = pages.get(key);
    const sections = [heading, ...parts]
      .join("|")
      .split("^")
      .map((s) => {
        const pair = s.split("|");
        assert.equal(pair.length, 2);
        const [h, body] = pair;
        assert.match(h, /^[\p{L}\p{M}\p{N} ]+$/u);
        assert.ok(body.length);
        const anchor = h.toLowerCase().replaceAll(" ", "-");
        assert.ok(
          anchor !== page.title.toLowerCase().replaceAll(" ", "-") &&
            !page.sections.some((t) => t.anchor === anchor),
          h,
        );
        const section = {
          anchor,
          ref: "openwiki/" + file + "#" + anchor,
          text: "## " + h + "\n\n" + body,
        };
        page.sections.push(section);
        return section;
      });
    assert.equal(sections.length, Number(id) % 6 === 0 ? 2 : 1);
    labels.set(lang + id, sections);
    add(lang, lang, id, queries);
  }
}
for (const [id, lang, ...queries] of rows("mixed.txt"))
  add("mixed", lang, id, queries);
for (const [i, [lang, corpus, split, query]] of rows("absent.txt").entries()) {
  const task = lang + "-absent-" + (i + 1);
  cases.push({
    id: task,
    task,
    lang,
    corpus,
    split,
    form: "absent",
    query,
    evidence: [],
  });
}
assert.equal(sources.size, 30);
assert.equal(cases.length, 570);
assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
for (const [lang, count] of Object.entries({
  zh: 30,
  ko: 30,
  en: 30,
  ja: 20,
  mixed: 20,
})) {
  const group = cases.filter((c) => c.lang === lang);
  assert.equal(group.filter((c) => c.form === "absent").length, 10);
  assert.equal(group.length, 4 * count + 10);
}
for (const c of cases) {
  assert.ok(
    languages.includes(c.corpus) &&
      ["dev", "validation", "test"].includes(c.split) &&
      c.query.trim(),
  );
}
export { cases, pages };
