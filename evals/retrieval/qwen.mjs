// Offline checks against independent 170-page Chinese distractor samples.
// The manifest order fixes the numbered paths used as fields by the index.
import assert from "node:assert/strict";
import console from "node:console";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { pages } from "./dataset.mjs";

const questions = [
  ["导出的是哪个数据库？", "151.md#设计", "主机、端口和库名", 1],
  ["升级时导出的是哪个数据库？", "151.md#设计", "主机、端口和库名", 3],
  [
    "重定向能证明什么？",
    "019.md#daemon-设计",
    "重定向能证明什么、不能证明什么",
    5,
  ],
  [
    "会话重定向不能证明什么？",
    "019.md#daemon-设计",
    "重定向能证明什么、不能证明什么",
    5,
  ],
];

const original = {
  manifest: "qwen-files.txt",
  digest: "771598bc36385da880afef834f06d5ad27d497b69f64a9eea9058f07f0b842bd",
  questions,
};
const context = [
  {
    manifest: "qwen-context-2.txt",
    digest: "6ef8499a5eb70839a2753cedea2f6d7860fc721a262ac4de9d15302c084da5fc",
    questions: [
      [
        "实现流式派发需要解决什么问题？",
        "051.md#代码实际要求什么已核实",
        "执行器接口形状不同",
        2,
      ],
    ],
  },
  {
    manifest: "qwen-context-4.txt",
    digest: "23506ccf2d3ab466b302232c1d16c17dc894d382470647530ee6434e99f875a8",
    questions: [
      [
        "会话内协作有哪些事不做，具体指什么？",
        "120.md#2-不做什么",
        "不做项目看板",
        1,
      ],
      ["会话内协作不做什么？", "120.md#2-不做什么", "不做项目看板", 1],
      ["能力台账怎么读？", "139.md#怎么读", "每一行是 1.0 loop", 1],
      ["能力对照表怎么读？", "139.md#怎么读", "每一行是 1.0 loop", 1],
    ],
  },
];
const source = process.argv[2];
assert.ok(
  source,
  "Pass a local qwen-code checkout at 165a77199976d1eaa028bc61650bb60abc80550e",
);
const root = mkdtempSync(join(tmpdir(), "openwiki-questions-"));
process.env.OPENWIKI_CONFIG_DIR = join(root, "config");
try {
  const { searchWiki, readWikiSections } =
    await import("../../src/retrieval/wiki.ts");
  for (const sample of process.argv.includes("--context")
    ? context
    : [original]) {
    const work = join(root, sample.manifest);
    const files = readFileSync(
      new URL(sample.manifest, import.meta.url),
      "utf8",
    )
      .trim()
      .split(/\r?\n/u);
    const hash = createHash("sha256");
    const dir = join(work, "openwiki/design");
    mkdirSync(dir, { recursive: true });
    for (const [i, path] of files.entries()) {
      const raw = readFileSync(join(source, path));
      hash.update(raw);
      writeFileSync(join(dir, String(i + 1).padStart(3, "0") + ".md"), raw);
    }
    assert.equal(
      hash.digest("hex"),
      sample.digest,
      "Unexpected Qwen Code fixtures",
    );
    mkdirSync(join(work, "openwiki/architecture"));
    for (const { lang, file, title, sections } of pages.values()) {
      if (lang === "zh")
        writeFileSync(
          join(work, "openwiki", file),
          ["# " + title, ...sections.map((s) => s.text)].join("\n\n") + "\n",
        );
    }

    for (const [query, ref, expected, maxRank] of sample.questions) {
      const target = "openwiki/design/" + ref;
      const [page, anchor] = target.split("#");
      const { sections } = await readWikiSections(work, {
        page,
        sections: [anchor],
      });
      assert.ok(sections[0].content.includes(expected), target);
      const { results } = await searchWiki(work, { query, limit: 20 });
      const top = await searchWiki(work, { query });
      assert.deepEqual(
        top.results.map((hit) => hit.ref),
        results.slice(0, 5).map((hit) => hit.ref),
        query,
      );
      const rank = results.findIndex((r) => r.ref[0] === target) + 1;
      console.log(query, ref, rank || ">20", "expected at most", maxRank);
      if (!rank || rank > maxRank) process.exitCode = 1;
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
