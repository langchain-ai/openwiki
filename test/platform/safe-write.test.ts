import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { ensureCodeModeRepoSetup } from "../../src/ingestion/code-mode.ts";
import { saveRepositoryWikiInstructions } from "../../src/setup/onboarding.ts";
import { writeLangSmithRepoConfig } from "../../src/connectors/sources/langsmith/repo-config.ts";
import {
  writeRepositoryRunState,
  type RepositoryRunState,
} from "../../src/generation/run-state.ts";
import {
  createEmptyRepositoryPageManifest,
  writeRepositoryPageManifest,
} from "../../src/generation/page-manifest.ts";
import { exportStaticVisualizer } from "../../src/visualize/static-export.ts";

function createRunState(): RepositoryRunState {
  return {
    schemaVersion: 1,
    runId: "11111111-1111-4111-8111-111111111111",
    mode: "update",
    phase: "generating",
    startedAt: "2026-08-24T12:00:00.000Z",
    language: "en",
    languageChanged: false,
    requiredRewritePages: [],
    initialPages: ["/openwiki/quickstart.md"],
    sourceFingerprint: `sha256:${"a".repeat(64)}`,
    targetGitHead: "0123456789abcdef",
    planningContext: "Preserve the public API examples.",
    actor: {
      producerActor: "host-agent/codex",
      metadataModel: "gpt-5.6-sol",
    },
    previousLastUpdate: {
      updatedAt: "2026-08-23T12:00:00.000Z",
      command: "update",
      gitHead: "0123456789abcdef",
      model: "gpt-5.5",
      status: "complete",
      language: "en",
    },
    baseGitHead: "0123456789abcdef",
    wikiGoal: "Document stable repository behavior.",
    beforeContentSnapshot: "before-snapshot",
    preparedWiki: {
      generatedProvenance: [
        {
          page: "/openwiki/quickstart.md",
          bodyHash: "body-hash",
          generated: {
            by: "openwiki/0.3.3",
            at: "2026-08-23T12:00:00.000Z",
          },
        },
      ],
    },
    plan: {
      pages: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Explain repository entry points.",
          seedPaths: ["src/index.ts"],
          relatedPages: [],
          instructions: ["Keep examples concise."],
          status: "pending",
        },
      ],
      deletePages: [],
    },
  };
}

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("setup and state writes refuse symlinks (#1169)", () => {
  test("ensureCodeModeRepoSetup refuses symlinked AGENTS.md and dangling workflow symlink", async () => {
    const outside = await makeTempDir("openwiki-outside-");
    const target = path.join(outside, "dotfile");
    await writeFile(target, "original\n", "utf8");

    const repo1 = await makeTempDir("openwiki-repo-");
    await symlink(target, path.join(repo1, "AGENTS.md"));
    await expect(ensureCodeModeRepoSetup(repo1)).rejects.toThrow(
      /symbolic link/iu,
    );
    expect(await readFile(target, "utf8")).toBe("original\n");

    const repo2 = await makeTempDir("openwiki-repo-");
    const danglingTarget = path.join(outside, "dangling-workflow.yml");
    await mkdir(path.join(repo2, ".github", "workflows"), { recursive: true });
    await symlink(
      danglingTarget,
      path.join(repo2, ".github", "workflows", "openwiki-update.yml"),
    );
    await expect(
      ensureCodeModeRepoSetup(repo2, { createWorkflow: true }),
    ).rejects.toThrow(/symbolic link/iu);
    await expect(lstat(danglingTarget)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  test("ensureCodeModeRepoSetup refuses external or dangling CLAUDE.md symlink", async () => {
    const outside = await makeTempDir("openwiki-outside-");
    const dangling = path.join(outside, "dangling-claude.md");
    const repo = await makeTempDir("openwiki-repo-");
    await symlink(dangling, path.join(repo, "CLAUDE.md"));
    await expect(ensureCodeModeRepoSetup(repo)).rejects.toThrow(
      /symbolic link/iu,
    );
    await expect(lstat(dangling)).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("saveRepositoryWikiInstructions refuses symlinked INSTRUCTIONS.md and symlinked openwiki dir", async () => {
    const outside = await makeTempDir("openwiki-outside-");
    const target = path.join(outside, "target.md");
    await writeFile(target, "keep\n", "utf8");

    const repo = await makeTempDir("openwiki-repo-");
    await mkdir(path.join(repo, "openwiki"), { recursive: true });
    await symlink(target, path.join(repo, "openwiki", "INSTRUCTIONS.md"));
    await expect(
      saveRepositoryWikiInstructions(repo, "Document architecture."),
    ).rejects.toThrow(/symbolic link/iu);
    expect(await readFile(target, "utf8")).toBe("keep\n");
  });

  test("writeLangSmithRepoConfig refuses symlinked openwiki/.langsmith.json", async () => {
    const outside = await makeTempDir("openwiki-outside-");
    const target = path.join(outside, "ls.json");
    await writeFile(target, "{}\n", "utf8");

    const repo = await makeTempDir("openwiki-repo-");
    await mkdir(path.join(repo, "openwiki"), { recursive: true });
    await symlink(target, path.join(repo, "openwiki", ".langsmith.json"));
    await expect(
      writeLangSmithRepoConfig(repo, {
        apiKeyEnv: "LANGSMITH_API_KEY",
        projects: ["proj"],
      }),
    ).rejects.toThrow(/symbolic link/iu);
    expect(await readFile(target, "utf8")).toBe("{}\n");
  });

  test("writeRepositoryRunState and writeRepositoryPageManifest refuse symlinked openwiki dir or file", async () => {
    const outside = await makeTempDir("openwiki-outside-");
    const repo = await makeTempDir("openwiki-repo-");
    await symlink(outside, path.join(repo, "openwiki"));

    await expect(
      writeRepositoryPageManifest(repo, createEmptyRepositoryPageManifest()),
    ).rejects.toThrow(/symbolic link/iu);

    const repo2 = await makeTempDir("openwiki-repo-");
    await mkdir(path.join(repo2, "openwiki"), { recursive: true });
    const target = path.join(outside, "manifest.json");
    await writeFile(target, "{}\n", "utf8");
    await symlink(target, path.join(repo2, "openwiki", ".page-manifest.json"));
    await expect(
      writeRepositoryPageManifest(repo2, createEmptyRepositoryPageManifest()),
    ).rejects.toThrow(/symbolic link/iu);
    expect(await readFile(target, "utf8")).toBe("{}\n");

    const runTarget = path.join(outside, "run.json");
    await writeFile(runTarget, "{}\n", "utf8");
    await symlink(runTarget, path.join(repo2, "openwiki", ".run.json"));
    await expect(
      writeRepositoryRunState(repo2, createRunState()),
    ).rejects.toThrow(/symbolic link/iu);
    expect(await readFile(runTarget, "utf8")).toBe("{}\n");
  });

  test("exportStaticVisualizer refuses symlinked output file", async () => {
    const outside = await makeTempDir("openwiki-outside-");
    const target = path.join(outside, "index.html");
    await writeFile(target, "keep", "utf8");

    const wikiRoot = await makeTempDir("openwiki-wiki-");
    await writeFile(path.join(wikiRoot, "index.md"), "# Home\n", "utf8");
    const outDir = await makeTempDir("openwiki-out-");
    await symlink(target, path.join(outDir, "index.html"));

    await expect(
      exportStaticVisualizer({
        wikiRoot,
        outputDir: outDir,
        assets: { clientJs: "", clientLibJs: "", stylesCss: "" },
      }),
    ).rejects.toThrow(/symbolic link/iu);
    expect(await readFile(target, "utf8")).toBe("keep");
  });
});
