import assert from "node:assert/strict";
import console from "node:console";
import { cases } from "./dataset.mjs";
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
