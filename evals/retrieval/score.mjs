import assert from "node:assert/strict";

const mean = (a) => a.reduce((sum, x) => sum + x, 0) / a.length;
const dcg = (a) =>
  a.reduce((sum, g, i) => sum + (2 ** g - 1) / Math.log2(i + 2), 0);

// A fact is credited only for its reviewed section, after a full read.
export function score(evidence, hits) {
  if (!evidence.length) return { correctEmpty: Number(!hits.length) };
  const seen = new Set();
  const grades = hits.map(({ ref, text }) => {
    if (seen.has(ref)) return 0;
    seen.add(ref);
    return evidence.some((s) => s.ref === ref && s.text === text)
      ? evidence.length === 1
        ? 3
        : 2
      : 0;
  });
  const matched = grades.filter(Boolean).length;
  const first = grades.findIndex(Boolean);
  return {
    complete5: Number(matched === evidence.length),
    complete2: Number(
      grades.slice(0, 2).filter(Boolean).length === evidence.length,
    ),
    coverage5: matched / evidence.length,
    rr5: first < 0 ? 0 : 1 / (first + 1),
    ndcg5:
      dcg(grades) / dcg(evidence.map(() => (evidence.length === 1 ? 3 : 2))),
    usefulShare: hits.length ? matched / hits.length : 0,
  };
}
export function summary(rows) {
  assert.ok(rows.length);
  const report = {
    queries: rows.length,
    positive: rows.filter((x) => x.form !== "absent").length,
  };
  for (const metric of new Set(rows.flatMap((r) => Object.keys(r.metrics)))) {
    const valid = rows.filter((r) => metric in r.metrics);
    const byLanguage = Object.values(Object.groupBy(valid, (r) => r.lang));
    report[metric] = Number(
      mean(
        byLanguage.map((group) => {
          const tasks = Object.values(Object.groupBy(group, (r) => r.task));
          return mean(tasks.map((t) => mean(t.map((r) => r.metrics[metric]))));
        }),
      ).toFixed(6),
    );
  }
  return report;
}
