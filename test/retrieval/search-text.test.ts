import { describe, expect, test } from "vitest";
import { planQuery } from "../../src/retrieval/search-text.ts";
import { WIKI_RETRIEVAL_LIMITS } from "../../src/retrieval/wiki.ts";

const budget = WIKI_RETRIEVAL_LIMITS.queryTerms;

describe("search query planning", () => {
  test("keeps overlapping pairs out of excerpts and deduplicates query windows", () => {
    const plan = planQuery("图书图书 书", budget);
    expect(plan.excerptTerms).toEqual(["图书图书", "书"]);
    expect(plan.match).toBe('("b图书" OR "b书图" OR "u书")');
  });

  test("keeps all the original identifiers but no mandatory aliases in a joined query", () => {
    const plan = planQuery("IT缓存MySQL备份", budget);
    expect(plan.match).toBe('"it" AND "mysql" AND ("b缓存" OR "b备份")');
    expect(plan.excerptTerms).toEqual(["it", "缓存", "mysql", "备份"]);
  });

  test("uses only the original query windows to identify generic question headings", () => {
    const query = "缓存如何更新？";
    const plan = planQuery(query, budget);
    expect(plan.match).toBe(planQuery("缓存如何更新", budget).match);
    expect(plan.isQuestionOnly?.("如何", "没有相关信息")).toBe(true);
    expect(plan.isQuestionOnly?.("如何", "更新说明")).toBe(false);
    expect(plan.isQuestionOnly?.("如何使用", "没有相关信息")).toBe(false);
    expect(planQuery(query, 1).isQuestionOnly).toBeUndefined();
  });

  test.each([
    "为什么？",
    "十万个为什么",
    "十万个为什么怎么读？",
    "如何是什么意思？",
    "如何 意味？",
    "中文分词器会过滤掉为什么吗？",
    "什么值得买怎么接入？",
    "如何配置Redis？",
    "为什么ですか？",
    "如何사용법？",
    "为什么，怎么？",
    "帮助更多少年儿童？",
  ])("does not reinterpret a literal or ambiguous query: %s", (query) => {
    expect(planQuery(query, budget).isQuestionOnly).toBeUndefined();
  });

  test("reserves space for identifiers when a long run expands past the budget", () => {
    const chars = Array.from(
      { length: WIKI_RETRIEVAL_LIMITS.queryCharacters },
      (_, i) => String.fromCodePoint(0x4e00 + i),
    ).join("");
    const plain = planQuery(chars, budget);
    const mixed = planQuery(chars.slice(5) + "Redis", budget);
    expect(plain.match.match(/"[^"]+"/gu)).toHaveLength(budget);
    expect(mixed.match.match(/"[^"]+"/gu)).toHaveLength(budget);
    expect(mixed.match).toContain('"redis" AND (');
    expect(mixed.match).toContain(chars.slice(5, 7));
    expect(mixed.match).not.toContain(chars.slice(-2));
  });

  test("preserves whole identifiers, aliases, and the all-stopword fallback", () => {
    expect(planQuery("the readWikiSections", budget).excerptTerms).toEqual([
      "readwikisections",
      "read",
      "wiki",
      "sections",
    ]);
    expect(planQuery("the and", budget).excerptTerms).toEqual(["the", "and"]);
    expect(planQuery('  () * "  ', budget).match).toBe("");
    expect(planQuery('"图书" NOT (Redis*)', budget).match).toBe(
      '"not" OR "redis" OR ("b图书")',
    );
  });
});
