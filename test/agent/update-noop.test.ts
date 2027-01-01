import { seedCurrentCoverage } from "../support/repository-coverage.ts";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, test, vi } from "vitest";
import { OpenWikiIgnore } from "../../src/agent/openwiki-ignore.ts";
import {
  getUpdateNoopStatus,
  shouldCheckUpdateNoop,
  writeLastUpdateMetadata,
} from "../../src/agent/utils.ts";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout.trim();
}

async function createRepoWithOpenWiki(): Promise<string> {
  const repo = await mkdtemp(path.join(tmpdir(), "openwiki-noop-"));
  await git(repo, ["init"]);
  await git(repo, ["config", "user.email", "test@example.com"]);
  await git(repo, ["config", "user.name", "OpenWiki Test"]);
  await writeFile(path.join(repo, "README.md"), "# Test Repo\n", "utf8");
  await mkdir(path.join(repo, "openwiki"));
  await writeFile(
    path.join(repo, "openwiki", "quickstart.md"),
    "# Quickstart\n",
    "utf8",
  );
  await git(repo, ["add", "."]);
  await git(repo, ["commit", "-m", "initial"]);
  await seedCurrentCoverage(repo);
  return repo;
}

async function writeLastUpdate(
  repo: string,
  gitHead: string,
  extraFields: Record<string, unknown> = {},
): Promise<void> {
  await writeFile(
    path.join(repo, "openwiki", ".last-update.json"),
    `${JSON.stringify({
      updatedAt: new Date().toISOString(),
      command: "update",
      gitHead,
      model: "test-model",
      ...extraFields,
    })}\n`,
    "utf8",
  );
}

describe("getUpdateNoopStatus", () => {
  test("detects a complete checkout without writing metadata", async () => {
    const repo = await createRepoWithOpenWiki();
    const sidecar = path.join(repo, "openwiki/.claims/quickstart.json");
    const before = await readFile(sidecar);
    const status = await getUpdateNoopStatus(repo);
    expect(status).toMatchObject({ shouldSkip: true, language: "en" });
    expect(await readFile(sidecar)).toEqual(before);
    await expect(
      readFile(path.join(repo, "openwiki/.last-update.json")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("requires coverage in the requested language", async () => {
    const repo = await createRepoWithOpenWiki();
    expect(await getUpdateNoopStatus(repo, undefined, "fr")).toEqual({
      shouldSkip: false,
      reason: "output language changed",
    });
    expect(await getUpdateNoopStatus(repo, undefined, "en-GB")).toMatchObject({
      shouldSkip: true,
    });
    await seedCurrentCoverage(repo, "fr");
    expect(await getUpdateNoopStatus(repo, undefined, "fr")).toMatchObject({
      shouldSkip: true,
      language: "fr",
    });
  });

  test("does not skip update when the worktree has uncommitted changes", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);
    await writeFile(
      path.join(repo, "README.md"),
      "# Test Repo\nChanged\n",
      "utf8",
    );

    const status = await getUpdateNoopStatus(repo);

    expect(status.shouldSkip).toBe(false);
  });

  test("skips update when worktree changes only touch ignored paths", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);
    await mkdir(path.join(repo, "private"));
    await writeFile(
      path.join(repo, "private", "notes.md"),
      "Ignored\n",
      "utf8",
    );

    const status = await getUpdateNoopStatus(
      repo,
      OpenWikiIgnore.parse("private/\n"),
    );

    expect(status.shouldSkip).toBe(true);
  });

  test("skips after an index-only wiki commit", async () => {
    const repo = await createRepoWithOpenWiki();
    await writeFile(path.join(repo, "openwiki", "index.md"), "# Index\n");
    await git(repo, ["add", "openwiki"]);
    await git(repo, ["commit", "-m", "update generated index"]);
    expect(await getUpdateNoopStatus(repo)).toMatchObject({ shouldSkip: true });
  });

  test("checks the Markdown even if legacy metadata says the run completed", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head, { status: "complete" });
    await writeFile(
      path.join(repo, "openwiki", "quickstart.md"),
      "# Changed\n",
    );
    expect(await getUpdateNoopStatus(repo)).toMatchObject({
      shouldSkip: false,
    });
  });

  test("does not skip update when commits since the last run touch source files", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);
    await writeFile(
      path.join(repo, "README.md"),
      "# Test Repo\nChanged\n",
      "utf8",
    );
    await git(repo, ["add", "README.md"]);
    await git(repo, ["commit", "-m", "update readme"]);

    const status = await getUpdateNoopStatus(repo);

    expect(status.shouldSkip).toBe(false);
  });
});

describe("writeLastUpdateMetadata gitHead", () => {
  async function readPersistedMetadata(
    repo: string,
  ): Promise<Record<string, unknown>> {
    const raw = await readFile(
      path.join(repo, "openwiki", ".last-update.json"),
      "utf8",
    );
    return JSON.parse(raw) as Record<string, unknown>;
  }

  test("records the commit id of the current HEAD", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);

    await writeLastUpdateMetadata("init", repo, "model", "repository");

    const metadata = await readPersistedMetadata(repo);
    expect(metadata.gitHead).toBe(head);
  });

  test("omits gitHead for a repository with no commits", async () => {
    const repo = await mkdtemp(path.join(tmpdir(), "openwiki-empty-repo-"));
    await git(repo, ["init"]);
    await mkdir(path.join(repo, "openwiki"));

    await writeLastUpdateMetadata("init", repo, "model", "repository");

    const metadata = await readPersistedMetadata(repo);
    expect(metadata).not.toHaveProperty("gitHead");
  });
});

describe("writeLastUpdateMetadata atomicity", () => {
  // Mirrors the analogous ~/.openwiki/.env fix (#407): a failed write must
  // not leave .last-update.json truncated. A torn/empty file here reads back
  // as "no prior metadata" via readLastUpdate's SyntaxError guard, silently
  // discarding the crash guard's interrupted-status signal and defeating the
  // update no-op check.
  test("a failed write leaves the existing .last-update.json intact", async () => {
    const repo = await createRepoWithOpenWiki();
    const original = `${JSON.stringify({
      updatedAt: new Date().toISOString(),
      command: "update",
      gitHead: "0000000000000000000000000000000000000000",
      model: "test-model",
      status: "complete",
    })}\n`;
    await writeFile(
      path.join(repo, "openwiki", ".last-update.json"),
      original,
      "utf8",
    );

    // Re-import against a writeFile that emulates O_TRUNC-then-ENOSPC: it
    // truncates whatever path it is handed, then throws. mkdir/readFile/
    // rename stay real.
    vi.resetModules();
    vi.doMock("node:fs/promises", async () => {
      const actual =
        await vi.importActual<typeof import("node:fs/promises")>(
          "node:fs/promises",
        );
      return {
        ...actual,
        default: actual,
        writeFile: vi.fn(
          async (file: Parameters<typeof actual.writeFile>[0]) => {
            await actual.writeFile(file, "");
            const error: NodeJS.ErrnoException = new Error(
              "ENOSPC: no space left on device",
            );
            error.code = "ENOSPC";
            throw error;
          },
        ),
      };
    });

    try {
      const failingUtils = await import("../../src/agent/utils.ts");
      await expect(
        failingUtils.writeLastUpdateMetadata(
          "update",
          repo,
          "test-model",
          "repository",
          "complete",
          undefined,
          null,
        ),
      ).rejects.toThrow(/ENOSPC/);
    } finally {
      vi.doUnmock("node:fs/promises");
    }

    // The original file survives: the failed write hit only the temp file
    // and the rename that would have replaced it never ran.
    await expect(
      readFile(path.join(repo, "openwiki", ".last-update.json"), "utf8"),
    ).resolves.toBe(original);
  });
});

describe("shouldCheckUpdateNoop", () => {
  test("does not check for update no-op when an update message is provided", () => {
    expect(shouldCheckUpdateNoop({ userMessage: "document the API" })).toBe(
      false,
    );
  });

  test("checks for update no-op when no update message is provided", () => {
    expect(shouldCheckUpdateNoop({ userMessage: null })).toBe(true);
    expect(shouldCheckUpdateNoop({ userMessage: "   " })).toBe(true);
  });
});
