// Keep the public issue probes out of all three scored partitions.
const fixtures = [
  [
    "zh",
    "图书借阅流程",
    "读者可以在线办理续借。",
    ["图书借阅流程", "图书借阅", "借阅流程", "借阅", "在线办理", "续借", "书"],
  ],
  [
    "ko",
    "대출",
    "독자는 온라인으로 연장할 수 있습니다. 반납일을 확인하세요.",
    ["독자", "온라인", "연장", "반납일"],
  ],
  [
    "ja",
    "図書館",
    "利用者はオンラインで貸出を延長できます。データベースの設定を確認します。",
    ["貸出", "延長", "オンライン", "データベース", "設定"],
  ],
  ["mixed", "加速", "使用Redis缓存加速查询。", ["Redis", "redis缓存"]],
];
export function regression() {
  const pages = new Map(),
    cases = [];
  for (const [lang, anchor, body, queries] of fixtures) {
    const file = "architecture/library.md";
    const evidence = [
      {
        anchor,
        ref: "openwiki/" + file + "#" + anchor,
        text: "## " + anchor + "\n\n" + body,
      },
    ];
    pages.set(lang, { lang, file, title: "Library", sections: evidence });
    queries.forEach((query, i) =>
      cases.push({
        id: lang + "-" + i,
        task: lang + "-library",
        lang,
        corpus: lang,
        split: "regression",
        form: "issue",
        query,
        evidence,
      }),
    );
  }
  return { pages, cases };
}
