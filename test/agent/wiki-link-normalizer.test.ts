import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import { OpenWikiLocalShellBackend } from "../../src/agent/docs-only-backend.ts";
import {
  normalizeRepositoryWikiLinks,
  validateWikiInternalLinks,
} from "../../src/agent/wiki-link-validator.ts";

async function setupPage(page: string, content: string) {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-normalize-"));
  const backend = new OpenWikiLocalShellBackend({
    docsOnly: true,
    outputMode: "repository",
    rootDir,
    virtualMode: true,
  });
  await backend.write(page, content);
  return { backend, read: () => readFile(path.join(rootDir, page), "utf8") };
}

describe("normalizeRepositoryWikiLinks", () => {
  test.each([
    ["/openwiki/guide.md", "topics/x.md", "../src/x.ts"],
    ["/openwiki/a/guide.md", "../topics/x.md", "../../src/x.ts"],
    ["/openwiki/a/b/guide.md", "../../topics/x.md", "../../../src/x.ts"],
  ])(
    "resolves targets from the folder containing %s",
    async (page, wiki, source) => {
      const { backend, read } = await setupPage(
        page,
        '[Topic](/openwiki/topics/x.md#caf%C3%A9) and [`x`]( /src/x.ts#L10-L20 "Source" )\n',
      );
      await normalizeRepositoryWikiLinks(backend);
      expect(await read()).toBe(
        `[Topic](${wiki}#caf%C3%A9) and [\`x\`]( ${source}#L10-L20 "Source" )\n`,
      );
    },
  );

  test("preserves self-links and directory semantics", async () => {
    const { backend, read } = await setupPage(
      "/openwiki/index.md",
      "[Self](/openwiki/index.md) [Here](/openwiki/) [Forms](/forms/)\n",
    );
    await normalizeRepositoryWikiLinks(backend);
    expect(await read()).toBe(
      "[Self](index.md) [Here](./) [Forms](../forms/)\n",
    );
  });

  test("only edits Markdown destinations once, not matching examples or evidence text", async () => {
    const unchanged = [
      "```md",
      "[Form](repo://forms/x.md#L3-L9)",
      "```",
      "~~~",
      "[File](/src/x.ts)",
      "~~~",
      "repo://forms/x.md#L3-L9 `/src/x.ts`",
      "[Site](https://example.com) [CDN](//example.com/a) [Email](mailto:a@example.com)",
      "[Heading](#local) [Relative](./guide.md) [Broken](../../../missing.md)",
      "![Image](/src/x.ts) `[File](/src/x.ts)` ",
    ].join("\n");
    const { backend, read } = await setupPage(
      "/openwiki/a/guide.md",
      `${unchanged}[File](/src/x.ts) [Form](repo://forms/x.md#L3-L9)\n`,
    );
    const edit = vi.spyOn(backend, "edit");
    await normalizeRepositoryWikiLinks(backend);
    const first = await read();
    expect(first).toBe(
      `${unchanged}[File](../../src/x.ts) [Form](../../forms/x.md#L3-L9)\n`,
    );
    await normalizeRepositoryWikiLinks(backend);
    expect(await read()).toBe(first);
    expect(edit).toHaveBeenCalledTimes(1);
  });

  test("reports a failed rewrite instead of silently leaving a root path", async () => {
    const { backend } = await setupPage(
      "/openwiki/guide.md",
      "[File](/x.ts)\n",
    );
    vi.spyOn(backend, "edit").mockResolvedValue({ error: "write denied" });
    await expect(normalizeRepositoryWikiLinks(backend)).rejects.toThrow(
      "Unable to rewrite /openwiki/guide.md: write denied",
    );
  });

  test("lets validation diagnose missing targets using the converted path", async () => {
    const { backend, read } = await setupPage(
      "/openwiki/a/guide.md",
      "[Missing](/forms/missing.md)\n",
    );
    await normalizeRepositoryWikiLinks(backend);
    expect(await read()).toBe("[Missing](../../forms/missing.md)\n");
    const report = await validateWikiInternalLinks(backend, "repository");
    expect(report.issuesFound).toBe(1);
    expect(await read()).toContain(
      'file "../../forms/missing.md" does not exist',
    );
  });
});
