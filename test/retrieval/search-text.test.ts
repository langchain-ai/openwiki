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
    expect(plan.topic?.match).toBe('"b缓存" OR "b更新"');
    expect(plan.isQuestionOnly?.("如何", "没有相关信息")).toBe(true);
    expect(plan.isQuestionOnly?.("如何", "更新说明")).toBe(false);
    expect(plan.isQuestionOnly?.("如何使用", "没有相关信息")).toBe(false);
    expect(planQuery(query, 1).isQuestionOnly).toBeUndefined();
  });

  test("scores only existing topic windows within the original budget", () => {
    expect(planQuery("缓存如何更新？", 3).topic?.match).toBe('"b缓存"');
    expect(planQuery("缓存如何更新？", 2).topic?.match).toBeUndefined();
    expect(planQuery("你怎么做？", budget).topic?.match).toBeUndefined();
    expect(planQuery("缓存如何更新缓存？", budget).topic?.match).toBe(
      '"b缓存" OR "b更新" OR "b新缓"',
    );
    expect(planQuery("索引，为什么重建？", budget).topic?.match).toBe(
      '"b索引" OR "b重建"',
    );
  });

  test.each([
    "如何开启双重验证？",
    "表怎么批量删除？",
    "华为什么时候推送更新？",
  ])(
    "keeps the original scores without an independent subject before the marker: %s",
    (query) => {
      expect(planQuery(query, budget).topic).toBeUndefined();
    },
  );

  function inspect(
    query: string,
    heading: string,
    prose = "",
    parentHeading = "",
  ) {
    const { topic } = planQuery(query, budget);
    expect(topic).toBeDefined();
    return topic!.inspect({ heading, prose, parentHeading, title: "" });
  }

  test("requires local evidence before using the parent heading", () => {
    expect(
      inspect(
        "备份任务为什么会频繁中断？",
        "为什么产生费用？",
        "按流量收费。",
        "备份任务",
      ).supported,
    ).toBe(false);
    expect(
      inspect("能力台账怎么读？", "怎么读", "", "能力台账").supported,
    ).toBe(true);
    expect(inspect("能力台账怎么读？", "怎么读", "", "通知").supported).toBe(
      false,
    );
  });

  test("distinguishes nested markers and partial page titles", () => {
    expect(
      inspect(
        "补办身份证需要什么材料？",
        "为什么要撤回申请？",
        "需要更换材料时，请先撤回。",
      ).asks,
    ).toBe(false);
    expect(
      inspect("系统日志怎么读？", "怎么读", "依次读出时分秒。", "系统时钟")
        .supported,
    ).toBe(false);
  });

  test("requires distinct nearby clues for priority and counts repeated pairs once", () => {
    const q = "订单为什么会被取消？";
    expect(
      inspect(q, "为什么", "订单可查询。会员资格将被取消。").connected,
    ).toBe(false);
    expect(inspect(q, "为什么", "未付款时系统会自动取消订单。").connected).toBe(
      true,
    );
    expect(inspect("缓存怎么更新缓存？", "缓存怎么用", "缓存").connected).toBe(
      false,
    );
    expect(inspect("缓存怎么更新缓存？", "缓存怎么用", "缓存").overlap).toBe(1);
  });

  test("keeps contextual matches without treating the generic follow-up as the subject", () => {
    const topic = "升级时导出的是哪个数据库？";
    expect(inspect(topic, "", "备份里导出的是哪个数据库").supported).toBe(true);
    expect(inspect(topic, "", "升级时导出的是一个快照").supported).toBe(true);
    expect(inspect(topic, "", "选用哪个数据库").supported).toBe(false);
    const followup = "索引保留多久，为什么这样设计？";
    expect(inspect(followup, "", "索引保留多久").supported).toBe(true);
    expect(inspect(followup, "", "多久为什么这样设计").supported).toBe(false);
    const order = "我的订单为什么会被取消？";
    expect(inspect(order, "为什么自动取消", "订单超时").supported).toBe(true);
    expect(inspect(order, "如何恢复订单", "订单超时").supported).toBe(false);
    expect(planQuery("缓存为什么更新？", 3).topic).toBeUndefined();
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
    const plan = planQuery(query, budget);
    expect(plan.isQuestionOnly).toBeUndefined();
    expect(plan.topic?.match).toBeUndefined();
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
