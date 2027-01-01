import assert from "node:assert/strict";
import console from "node:console";
import { cases } from "./dataset.mjs";
import { headings } from "./headings.mjs";
import { questions as questionRegressions } from "./questions.mjs";
import { regression } from "./regression.mjs";
import { score, summary } from "./score.mjs";
assert.equal(regression().cases.length, 18);
assert.equal(new Set(cases.map((c) => c.corpus + "\n" + c.query)).size, 570);
for (const [split, n] of Object.entries({
  dev: 342,
  validation: 114,
  test: 114,
}))
  assert.equal(cases.filter((c) => c.split === split).length, n);
// Keep the same questions, evidence and competing bodies across all four
// variants. Only the distractor headings should account for ranking changes.
const suite = headings();
assert.equal(suite.cases.length, 142);
assert.equal(new Set(suite.cases.map((c) => c.id)).size, 142);
const questions = cases.filter((c) => c.lang === "zh" && c.form === "question");
const labels = ({ task, query, evidence }) => ({ task, query, evidence });
const notes = (form) =>
  [...suite.pages.values()]
    .filter((p) => p.lang === form && p.file.startsWith("architecture/note-"))
    .map((p) => p.sections[0]);
const bodies = (form) => notes(form).map((s) => s.text.split("\n\n")[1]);
for (const form of ["neutral", "bare", "long", "mixed"]) {
  assert.deepEqual(
    suite.cases.filter((c) => c.form === form).map(labels),
    questions.map(labels),
  );
  assert.equal(notes(form).length, 9);
  assert.deepEqual(bodies(form), bodies("neutral"));
}
assert.equal(
  notes("mixed").filter((s, i) => s.anchor === notes("long")[i].anchor).length,
  7,
);
assert.equal(suite.cases.filter((c) => c.form === "control").length, 10);
for (const form of ["topic", "faq"]) {
  const extra = suite.cases.filter((c) => c.form === form);
  assert.equal(extra.length, 6);
  const page = suite.pages.get(`${form}architecture/${form}.md`);
  for (const c of extra) {
    assert.equal(
      suite.cases.filter((other) => c.query === other.query).length,
      1,
    );
    assert.ok(page.sections.includes(c.evidence[0]));
  }
}
for (const [split, count, corpora] of [
  ["questions", 24, 6],
  ["context", 17, 6],
  ["context-mixed", 19, 8],
]) {
  const counterexamples = questionRegressions(split);
  assert.equal(counterexamples.cases.length, count);
  assert.equal(new Set(counterexamples.cases.map((c) => c.id)).size, count);
  assert.equal(
    new Set(counterexamples.cases.map((c) => c.corpus + "\n" + c.query)).size,
    count,
  );
  assert.equal(
    new Set(counterexamples.cases.map((c) => c.corpus)).size,
    corpora,
  );
  for (const c of counterexamples.cases) {
    assert.equal(c.split, split);
    const [answer] = c.evidence;
    const pages = [...counterexamples.pages.values()].filter(
      (p) => p.lang === c.corpus,
    );
    const sections = pages.flatMap((p) => p.sections);
    assert.ok(sections.includes(answer));
    assert.equal(new Set(sections.map((s) => s.ref)).size, sections.length);
  }
}
const a = { ref: "one", text: "owner" },
  b = { ref: "two", text: "policy" },
  c = { ref: "three", text: "other" };
const delayed = score([a, b], [a, c, b]);
assert.equal(delayed.complete2, 0);
assert.equal(delayed.complete5, 1);
assert.equal(score([a, b], [a, a]).coverage5, 0.5);
assert.equal(score([a], [{ ...a, text: "stale" }]).complete5, 0);
assert.equal(score([a], [c, a]).rr5, 0.5);
assert.equal(score([a], []).ndcg5, 0);
assert.equal(score([a, b], [a, b]).ndcg5, 1);
assert.equal(score([], []).correctEmpty, 1);
assert.equal(score([], [c]).correctEmpty, 0);
const one = { lang: "zh", task: "1", metrics: score([a], [a]) };
const miss = { ...one, task: "2", metrics: score([a], []) };
assert.equal(
  summary([one, one, miss, { ...miss, lang: "ja" }]).complete5,
  0.25,
);
console.log("Dataset and scoring checks passed.");
