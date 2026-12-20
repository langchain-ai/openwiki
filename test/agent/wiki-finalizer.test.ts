import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { OpenWikiLocalShellBackend } from "../../src/agent/docs-only-backend.ts";
import {
  finalizeWikiArtifacts,
  prepareWikiForAuthoring,
  type WikiFinalizerOperation,
  type WikiFinalizerOperationRunner,
  type WikiPreparationOperation,
  type WikiPreparationOperationRunner,
} from "../../src/agent/wiki-finalizer.ts";
import { RepositoryWikiPaths } from "../../src/repository-wiki/paths.ts";

const RUN_TIMESTAMP = "2026-08-19T18:30:00.000Z";

const BROKEN_MERMAID = [
  "```mermaid",
  "flowchart TD",
  "  A[Start] --> end[The End]",
  "```",
].join("\n");

/**
 * Test wiki rooted in an isolated temporary repository.
 */
interface TestWiki {
  /**
   * Backend used by deterministic lifecycle operations.
   */
  backend: OpenWikiLocalShellBackend;

  /**
   * Real filesystem root used for persisted-content assertions.
   */
  rootDir: string;
}

/**
 * Creates an isolated wiki backend.
 *
 * @returns Temporary backend and its real filesystem root.
 */
async function setupWiki(
  outputMode: "repository" | "local-wiki" = "repository",
): Promise<TestWiki> {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-finalizer-"));
  return {
    backend: new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode,
      rootDir,
      virtualMode: true,
    }),
    rootDir,
  };
}

describe("prepareWikiForAuthoring", () => {
  test("migrates before capturing provenance and preserves operation details", async () => {
    const { backend } = await setupWiki();
    await backend.write("/openwiki/legacy.md", "# Pregled\n\nTijelo.\n");

    const operations: WikiPreparationOperation[] = [];
    let contentBeforeSnapshot: string | undefined;
    const runOperation: WikiPreparationOperationRunner = async (
      operation,
      task,
    ) => {
      operations.push(operation);
      if (operation === "provenance_snapshot") {
        const read = await backend.readRaw("/openwiki/legacy.md");
        contentBeforeSnapshot = read.data?.content as string | undefined;
      }
      return task();
    };

    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
      conceptType: "Referenca",
      runOperation,
    });

    expect(operations).toEqual(["migrate", "provenance_snapshot"]);
    expect(contentBeforeSnapshot).toContain('type: "Referenca"');
    expect(contentBeforeSnapshot).toContain("openwiki_generated: true");
    expect(prepared.generatedProvenance.has("/openwiki/legacy.md")).toBe(true);
  });
});

describe("finalizeWikiArtifacts", () => {
  test("rejects an empty producer before running finalization operations", async () => {
    const { backend } = await setupWiki();
    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
    });
    const operations: WikiFinalizerOperation[] = [];

    await expect(
      finalizeWikiArtifacts({
        backend,
        outputMode: "repository",
        prepared,
        at: RUN_TIMESTAMP,
        producerActor: "   ",
        runOperation: async (operation, task) => {
          operations.push(operation);
          return task();
        },
      }),
    ).rejects.toThrow("Wiki finalization requires a non-empty producer actor.");
    expect(operations).toEqual([]);
  });

  test("runs finalization operations in internal-agent order", async () => {
    const { backend } = await setupWiki();
    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
    });
    const operations: WikiFinalizerOperation[] = [];
    const runOperation: WikiFinalizerOperationRunner = async (
      operation,
      task,
    ) => {
      operations.push(operation);
      return task();
    };

    await finalizeWikiArtifacts({
      backend,
      outputMode: "repository",
      prepared,
      at: RUN_TIMESTAMP,
      runOperation,
    });

    expect(operations).toEqual([
      "mermaid",
      "index_sync",
      "link_normalization",
      "link_validation",
      "generated_provenance",
    ]);
  });

  test("normalizes old and newly authored links before stamping broken links", async () => {
    const { backend, rootDir } = await setupWiki();
    const options = { backend, outputMode: "repository" as const };
    await backend.write(
      "/openwiki/old.md",
      "# Old\n\n[New](/openwiki/a/b/new.md)\n",
    );
    const prepared = await prepareWikiForAuthoring(options);
    await backend.write(
      "/openwiki/a/b/new.md",
      "# New\n\n[Old](/openwiki/old.md#old)\n",
    );

    await finalizeWikiArtifacts({ ...options, prepared, at: RUN_TIMESTAMP });

    const oldPage = await readFile(
      path.join(rootDir, "openwiki/old.md"),
      "utf8",
    );
    const newPage = await readFile(
      path.join(rootDir, "openwiki/a/b/new.md"),
      "utf8",
    );
    expect(oldPage).toContain("[New](a/b/new.md)");
    expect(newPage).toContain("[Old](../../old.md#old)");
    expect(oldPage + newPage).not.toContain("openwiki: broken internal link");
  });

  test("leaves local-wiki root paths alone", async () => {
    const { backend, rootDir } = await setupWiki("local-wiki");
    const options = { backend, outputMode: "local-wiki" as const };
    const prepared = await prepareWikiForAuthoring(options);
    await backend.write("/guide.md", "# Guide\n\n[Guide](/guide.md)\n");
    const operations: WikiFinalizerOperation[] = [];
    await finalizeWikiArtifacts({
      ...options,
      prepared,
      at: RUN_TIMESTAMP,
      runOperation: (operation, task) => {
        operations.push(operation);
        return task();
      },
    });
    expect(operations).not.toContain("link_normalization");
    await expect(
      readFile(path.join(rootDir, "guide.md"), "utf8"),
    ).resolves.toContain("[Guide](/guide.md)");
  });

  test("uses direct runners to repair and reconcile the authored wiki", async () => {
    const { backend, rootDir } = await setupWiki();
    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
    });
    await backend.write(
      "/openwiki/quickstart.md",
      [
        "---",
        "type: Guide",
        "title: Quickstart",
        "description: Start here.",
        "---",
        "",
        "# Quickstart",
        "",
        BROKEN_MERMAID,
        "",
        "See [missing](./missing.md).",
        "",
      ].join("\n"),
    );

    await finalizeWikiArtifacts({
      backend,
      outputMode: "repository",
      prepared,
      at: RUN_TIMESTAMP,
      producerActor: "host-agent/test",
    });

    const page = await readFile(
      path.join(rootDir, "openwiki/quickstart.md"),
      "utf8",
    );
    const index = await readFile(
      path.join(rootDir, "openwiki/index.md"),
      "utf8",
    );
    expect(page).toContain("openwiki: mermaid parse failed");
    expect(page).toContain("```text");
    expect(page).toContain("openwiki: broken internal link [./missing.md]");
    expect(page).toContain(
      `generated: { by: "host-agent/test", at: "${RUN_TIMESTAMP}" }`,
    );
    expect(index).toContain("[Quickstart](quickstart.md) - Start here.");
  });

  test("runs deterministic finalization below the configured wiki root", async () => {
    const rootDir = await mkdtemp(
      path.join(os.tmpdir(), "openwiki-finalizer-"),
    );
    const wikiPaths = new RepositoryWikiPaths("docs");
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
      wikiPaths,
    });
    await backend.write(
      "/docs/quickstart.md",
      [
        "---",
        "type: Guide",
        "title: Quickstart",
        "description: Start here.",
        "---",
        "",
        "# Quickstart",
        "",
        "See [missing](./missing.md).",
        "",
      ].join("\n"),
    );

    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
      wikiPaths,
    });
    await finalizeWikiArtifacts({
      backend,
      outputMode: "repository",
      prepared,
      at: RUN_TIMESTAMP,
      producerActor: "host-agent/test",
      wikiPaths,
    });

    await expect(
      readFile(path.join(rootDir, "docs/index.md"), "utf8"),
    ).resolves.toContain("Quickstart");
    await expect(
      readFile(path.join(rootDir, "docs/quickstart.md"), "utf8"),
    ).resolves.toContain("openwiki: broken internal link [./missing.md]");
    await expect(
      readFile(path.join(rootDir, "openwiki/index.md"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("preserves the prior producer when a host run leaves the body unchanged", async () => {
    const { backend, rootDir } = await setupWiki();
    const previousTimestamp = "2026-08-18T10:00:00.000Z";
    await backend.write(
      "/openwiki/existing.md",
      [
        "---",
        "type: Guide",
        `generated: {by: "openwiki/0.3.2", at: "${previousTimestamp}"}`,
        "---",
        "",
        "# Existing",
        "",
        "Unchanged body.",
        "",
      ].join("\n"),
    );
    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
    });

    await finalizeWikiArtifacts({
      backend,
      outputMode: "repository",
      prepared,
      at: RUN_TIMESTAMP,
      producerActor: "host-agent/codex",
    });

    const page = await readFile(
      path.join(rootDir, "openwiki/existing.md"),
      "utf8",
    );
    expect(page).toContain(
      `generated: {by: "openwiki/0.3.2", at: "${previousTimestamp}"}`,
    );
    expect(page).not.toContain("host-agent/codex");
    expect(page).not.toContain(RUN_TIMESTAMP);
  });

  test("replaces multiline generated metadata without invalidating the page", async () => {
    const { backend, rootDir } = await setupWiki();
    await backend.write(
      "/openwiki/existing.md",
      '---\ntype: Guide\ngenerated:\n  by: openwiki/0.3.2\n  at: "2026-08-18T10:00:00.000Z"\n---\n\n# Existing\n\nOld body.\n',
    );
    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
    });
    await backend.write(
      "/openwiki/existing.md",
      '---\ntype: Guide\ngenerated:\n  by: openwiki/0.3.2\n  at: "2026-08-18T10:00:00.000Z"\n---\n\n# Existing\n\nNew body.\n',
    );

    await expect(
      finalizeWikiArtifacts({
        backend,
        outputMode: "repository",
        prepared,
        at: RUN_TIMESTAMP,
        producerActor: "host-agent/codex",
      }),
    ).resolves.toBeUndefined();

    const page = await readFile(
      path.join(rootDir, "openwiki/existing.md"),
      "utf8",
    );
    expect(page).toContain(
      `generated: { by: "host-agent/codex", at: "${RUN_TIMESTAMP}" }`,
    );
    expect(page).not.toContain("\n  by: openwiki/0.3.2");
  });

  test("preserves a semantically unchanged generated event byte-for-byte", async () => {
    const { backend, rootDir } = await setupWiki();
    const previousTimestamp = "2026-08-18T10:00:00.000Z";
    const original = [
      "---",
      "type: Guide",
      "generated:",
      "  by: openwiki/0.3.2",
      `  at: ${previousTimestamp}`,
      "---",
      "",
      "# Existing",
      "",
      "Unchanged body.",
      "",
    ].join("\n");
    await backend.write("/openwiki/existing.md", original);
    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
    });

    await finalizeWikiArtifacts({
      backend,
      outputMode: "repository",
      prepared,
      at: RUN_TIMESTAMP,
      producerActor: "host-agent/codex",
    });

    await expect(
      readFile(path.join(rootDir, "openwiki/existing.md"), "utf8"),
    ).resolves.toBe(original);
  });

  test("canonicalizes changed concepts once and remains idempotent", async () => {
    const { backend, rootDir } = await setupWiki();
    const prepared = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
    });
    await backend.write(
      "/openwiki/new.md",
      "---\ntype: Guide\n---\n\n# New\n\nBody.\n\n\n",
    );

    const options = {
      backend,
      outputMode: "repository" as const,
      prepared,
      at: RUN_TIMESTAMP,
      producerActor: "host-agent/codex",
    };
    await finalizeWikiArtifacts(options);
    const first = await readFile(path.join(rootDir, "openwiki/new.md"), "utf8");
    await finalizeWikiArtifacts(options);
    const second = await readFile(
      path.join(rootDir, "openwiki/new.md"),
      "utf8",
    );

    expect(first).toContain(
      `generated: { by: "host-agent/codex", at: "${RUN_TIMESTAMP}" }`,
    );
    expect(first).toMatch(/[^\n]\n$/u);
    expect(second).toBe(first);
  });
});
