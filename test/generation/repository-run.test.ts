import { seedCurrentCoverage } from "../support/repository-coverage.ts";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

let coverageRefreshRoot: string;

const failureHarness = vi.hoisted(() => ({
  coverageRefreshes: 0,
  coverageWrites: 0,
  sourceMutationsDuringNoop: 0,
  stateWrites: 0,
  stateRemovals: 0,
  sourceMutationsAfterCoverageRefresh: 0,
  changedPathLookups: [] as (string | undefined)[],
}));

vi.mock("../../src/generation/page-coverage.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../src/generation/page-coverage.js")
    >();
  return {
    ...actual,
    async recordRepositoryPageCompletion(
      ...args: Parameters<typeof actual.recordRepositoryPageCompletion>
    ) {
      if (failureHarness.coverageWrites > 0) {
        failureHarness.coverageWrites -= 1;
        throw new Error("injected page-coverage write failure");
      }
      return actual.recordRepositoryPageCompletion(...args);
    },
    async refreshRepositoryPageCoverage(
      ...args: Parameters<typeof actual.refreshRepositoryPageCoverage>
    ) {
      if (failureHarness.coverageRefreshes > 0) {
        failureHarness.coverageRefreshes -= 1;
        throw new Error("injected coverage refresh failure");
      }
      const result = await actual.refreshRepositoryPageCoverage(...args);
      if (failureHarness.sourceMutationsAfterCoverageRefresh > 0) {
        failureHarness.sourceMutationsAfterCoverageRefresh -= 1;
        await writeFile(
          path.join(coverageRefreshRoot, "README.md"),
          "# Repository\n\nChanged during coverage finalization.\n",
          "utf8",
        );
      }
      return result;
    },
  };
});

vi.mock("../../src/agent/utils.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../src/agent/utils.js")>();
  return {
    ...actual,
    async getRepositoryChangedPaths(
      ...args: Parameters<typeof actual.getRepositoryChangedPaths>
    ) {
      failureHarness.changedPathLookups.push(args[2]);
      return actual.getRepositoryChangedPaths(...args);
    },
    async getUpdateNoopStatus(
      ...args: Parameters<typeof actual.getUpdateNoopStatus>
    ) {
      if (failureHarness.sourceMutationsDuringNoop > 0) {
        failureHarness.sourceMutationsDuringNoop -= 1;
        const store = new ClaimsStore(args[0], args[3]);
        const discover = store.discoverSidecarPages.bind(store);
        vi.spyOn(
          ClaimsStore.prototype,
          "discoverSidecarPages",
        ).mockImplementationOnce(async () => {
          await writeFile(
            path.join(args[0], "README.md"),
            "# Changed during freshness check\n",
          );
          return discover();
        });
      }
      return actual.getUpdateNoopStatus(...args);
    },
  };
});

vi.mock("../../src/generation/run-state.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../src/generation/run-state.js")>();
  return {
    ...actual,
    async writeRepositoryRunState(
      ...args: Parameters<typeof actual.writeRepositoryRunState>
    ) {
      if (failureHarness.stateWrites > 0) {
        failureHarness.stateWrites -= 1;
        throw new Error("injected run-state write failure");
      }
      return actual.writeRepositoryRunState(...args);
    },
    async removeRepositoryRunState(
      ...args: Parameters<typeof actual.removeRepositoryRunState>
    ) {
      if (failureHarness.stateRemovals > 0) {
        failureHarness.stateRemovals -= 1;
        throw new Error("injected run-state removal failure");
      }
      return actual.removeRepositoryRunState(...args);
    },
  };
});

import type { OpenWikiRunEvent } from "../../src/agent/types.ts";
import { ensureCodeModeRepoSetup } from "../../src/ingestion/code-mode.ts";
import { OpenWikiIgnore } from "../../src/agent/openwiki-ignore.ts";
import {
  getRepositoryCommitContext,
  getUpdateNoopStatus,
  readRepositoryLastUpdate,
} from "../../src/agent/utils.ts";
import { ClaimsPersistenceError } from "../../src/claims/core/errors.ts";
import { ClaimsStore } from "../../src/claims/brains/code/store.ts";
import {
  parseFrontmatterFields,
  validateOkfFrontmatter,
} from "../../src/okf/frontmatter.ts";
import { OPENWIKI_PRODUCER_ACTOR } from "../../src/version.ts";
import {
  beginRepositoryRun,
  captureRepositoryPageSnapshot,
  finishRepositoryRun,
  inspectRepositoryPageClaims,
  isNotFoundBackendError,
  nextRepositoryPage,
  restoreRepositoryPage,
  skipRepositoryPage,
  submitRepositoryPage,
  submitRepositoryPlan,
  type ActiveRepositoryRun,
  type BeginRepositoryRunResult,
} from "../../src/generation/repository-run.ts";
import {
  readRepositoryPageCoverage,
  recordRepositoryPageCompletion,
} from "../../src/generation/page-coverage.ts";

import {
  readRepositoryRunState,
  repositoryRunStatePath,
  writeRepositoryRunState,
} from "../../src/generation/run-state.ts";
import { RepositoryWikiPaths } from "../../src/repository-wiki/paths.ts";

const execFileAsync = promisify(execFile);
const ACTOR = {
  producerActor: "host-agent/test",
  metadataModel: "test-model",
};
const OTHER_ACTOR = {
  producerActor: "host-agent/other",
  metadataModel: "other-model",
};
const STARTED_AT = "2026-08-24T12:00:00.000Z";
const temporaryDirectories: string[] = [];

/**
 * Runs one Git command in a temporary test repository.
 *
 * @param root - Absolute temporary repository root.
 * @param args - Git arguments excluding the executable name.
 * @returns Trimmed standard output.
 */
async function git(root: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd: root });
  return stdout.trim();
}

/**
 * Creates one valid factual OpenWiki Markdown page.
 *
 * @param title - Human-readable page title.
 * @returns Complete valid OKF Markdown.
 */
function validPage(title: string): string {
  return `---\ntype: Guide\ntitle: ${title}\n---\n\n# ${title}\n`;
}

/**
 * Writes one generated Markdown page below a repository's OpenWiki directory.
 *
 * @param root - Absolute temporary repository root.
 * @param page - Repository-relative path below `openwiki/`.
 * @param content - Complete page contents.
 */
async function writeWikiPage(
  root: string,
  page: string,
  content: string,
): Promise<void> {
  const target = path.join(root, "openwiki", page);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content, "utf8");
}

/**
 * Creates a committed Git repository with stable code-mode setup and wiki.
 *
 * @param extraPages - Additional factual pages committed before the run.
 * @returns Absolute temporary repository root.
 */
async function createRepository(extraPages: string[] = []): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "openwiki-repository-run-"));
  temporaryDirectories.push(root);
  await git(root, ["init", "--quiet"]);
  await git(root, ["config", "user.email", "test@example.com"]);
  await git(root, ["config", "user.name", "OpenWiki Test"]);
  await writeFile(path.join(root, "README.md"), "# Repository\n", "utf8");
  await writeWikiPage(root, "quickstart.md", validPage("Quickstart"));
  for (const page of extraPages) {
    const title = path.basename(page, ".md");
    await writeWikiPage(root, page, validPage(title));
  }
  await ensureCodeModeRepoSetup(root);
  const baselineStore = new ClaimsStore(root);
  for (const page of await baselineStore.discoverPages()) {
    await baselineStore.writePage(page, {
      schemaVersion: 1,
      pageVersion: await baselineStore.hashPage(page),
      claims: [],
      verification: {
        by: "openwiki/test",
        at: "2026-08-23T12:00:00.000Z",
      },
    });
  }
  await git(root, ["add", "."]);
  await git(root, ["commit", "--quiet", "-m", "initial"]);
  const head = await git(root, ["rev-parse", "HEAD"]);
  await writeFile(
    path.join(root, "openwiki", ".last-update.json"),
    `${JSON.stringify(
      {
        updatedAt: "2026-08-23T12:00:00.000Z",
        command: "update",
        gitHead: head,
        model: "previous-model",
        status: "complete",
        language: "en",
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  return root;
}

/**
 * Narrows a begin result to an active repository run.
 *
 * @param result - Begin result that must require semantic work.
 * @returns Active process-local repository run.
 */
async function readCoverage(root: string) {
  const store = new ClaimsStore(root);
  return {
    schemaVersion: 1,
    pages: Object.fromEntries(
      await readRepositoryPageCoverage(store, await store.discoverPages()),
    ),
  };
}

async function expectNoSharedCoverage(root: string) {
  for (const file of [".page-manifest.json", ".last-update.json"]) {
    await expect(
      readFile(path.join(root, "openwiki", file)),
    ).rejects.toMatchObject({ code: "ENOENT" });
  }
}

function requireActiveRun(
  result: BeginRepositoryRunResult,
): ActiveRepositoryRun {
  if (!("run" in result)) {
    throw new Error("Expected an active repository run.");
  }
  return result.run;
}

/**
 * Starts one forced update with deterministic identity and time.
 *
 * @param root - Absolute temporary repository root.
 * @param planningContext - Optional real host/user planning context.
 * @returns Active update run.
 */
async function beginForcedUpdate(
  root: string,
  planningContext?: string,
): Promise<ActiveRepositoryRun> {
  return requireActiveRun(
    await beginRepositoryRun({
      root,
      mode: "update",
      force: true,
      ...(planningContext ? { planningContext } : {}),
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    }),
  );
}

/**
 * Writes and durably submits the first job in an active run.
 *
 * @param run - Active run with a persisted one-page plan.
 * @param title - Final page title.
 * @param terminalNewline - Whether the authored page includes a final newline.
 */
async function completeCurrentPage(
  run: ActiveRepositoryRun,
  title: string,
  terminalNewline = true,
): Promise<void> {
  const next = await nextRepositoryPage(run);
  if (next.status !== "pending") {
    throw new Error("Expected a pending page job.");
  }
  const content = validPage(title);
  const write = await run.backend.write(
    next.job.path,
    terminalNewline ? content : content.replace(/\n$/u, ""),
  );
  if (write.error) throw new Error(write.error);
  await submitRepositoryPage(run, {
    jobId: next.job.id,
    claims: [
      {
        statement: "The repository has a README.",
        evidence: [{ resource: "repo://README.md#L1-L1" }],
      },
    ],
  });
}

test("shares one custom wiki path policy across durable run state", async () => {
  const root = await createRepository();
  const defaultRun = await beginForcedUpdate(root);
  const wikiPaths = new RepositoryWikiPaths("docs");
  const page = "/docs/quickstart.md";
  const customState = JSON.parse(
    JSON.stringify(defaultRun.state).replaceAll("/openwiki/", "/docs/"),
  ) as typeof defaultRun.state;
  await rm(repositoryRunStatePath(root));
  await writeFile(
    path.join(root, ".openwiki.json"),
    '{"wikiDirectory":"docs"}\n',
    "utf8",
  );
  await mkdir(path.join(root, "docs"), { recursive: true });
  await writeFile(
    path.join(root, "docs", "quickstart.md"),
    validPage("Custom Quickstart"),
    "utf8",
  );
  const store = new ClaimsStore(root, wikiPaths);
  await store.writePage(page, {
    schemaVersion: 1,
    pageVersion: await store.hashPage(page),
    claims: [],
    verification: {
      by: "openwiki/test",
      at: "2026-08-23T12:00:00.000Z",
    },
  });
  await writeRepositoryRunState(root, customState, wikiPaths);

  const run = requireActiveRun(
    await beginRepositoryRun({
      root,
      mode: "update",
      force: true,
      wikiLocation: {
        directory: "docs",
        root: path.join(root, "docs"),
        source: "config",
      },
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    }),
  );

  expect(run.location).toMatchObject({
    directory: "docs",
    root: path.join(root, "docs"),
    source: "config",
  });
  expect(run.wikiPaths.canonicalRoot).toBe("/docs");
  expect(run.state.initialPages).toEqual([page]);
  await expect(readRepositoryRunState(root, run.wikiPaths)).resolves.toEqual(
    run.state,
  );
  await expect(readRepositoryRunState(root)).resolves.toBeNull();
});

test("rejects a symlinked custom wiki before repository-run I/O", async () => {
  const root = await createRepository();
  const external = await mkdtemp(
    path.join(tmpdir(), "openwiki-repository-run-external-"),
  );
  temporaryDirectories.push(external);
  await symlink(external, path.join(root, "docs"));

  await expect(
    beginRepositoryRun({
      root,
      mode: "update",
      force: true,
      wikiLocation: {
        directory: "docs",
        root: path.join(root, "docs"),
        source: "config",
      },
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    }),
  ).rejects.toThrow("symbolic link");
  await expect(
    readFile(path.join(external, ".run.json"), "utf8"),
  ).rejects.toMatchObject({ code: "ENOENT" });
});

test("restores the exact pending Markdown and Claims snapshot", async () => {
  const root = await createRepository(["testing.md"]);
  const page = "/openwiki/testing.md";
  await writeFile(
    path.join(root, "README.md"),
    "# Changed repository\n",
    "utf8",
  );
  await git(root, ["add", "README.md"]);
  await git(root, ["commit", "--quiet", "-m", "change source"]);
  const store = new ClaimsStore(root);
  const originalClaims = {
    schemaVersion: 1 as const,
    pageVersion: await store.hashPage(page),
    claims: [],
  };
  await store.writePage(page, originalClaims);

  const run = await beginForcedUpdate(root);
  await submitRepositoryPlan(run, {
    pages: [
      {
        path: page,
        title: "Testing",
        purpose: "Update testing documentation.",
      },
    ],
  });
  const next = await nextRepositoryPage(run);
  if (next.status !== "pending") throw new Error("Expected pending page.");
  const snapshot = await captureRepositoryPageSnapshot(run, next.job.id);

  await run.backend.write(page, validPage("Changed"));
  await store.writePage(page, {
    schemaVersion: 1,
    pageVersion: await store.hashPage(page),
    claims: [],
  });

  await skipRepositoryPage(run, snapshot);

  expect(await readFile(path.join(root, "openwiki/testing.md"), "utf8")).toBe(
    validPage("testing"),
  );
  expect(await store.loadPage(page)).toEqual(originalClaims);
  expect(run.state.plan?.pages[0]?.status).toBe("skipped");
  expect((await nextRepositoryPage(run)).status).toBe("complete");

  await finishRepositoryRun(run, { skippedPageSnapshots: [snapshot] });

  expect(await readFile(path.join(root, "openwiki/testing.md"), "utf8")).toBe(
    validPage("testing"),
  );
  expect(await store.loadPage(page)).toEqual(originalClaims);
  expect(await readRepositoryRunState(root)).toBeNull();
  await expectNoSharedCoverage(root);
});

test("restores a page snapshot without skipping the pending job", async () => {
  const root = await createRepository(["testing.md"]);
  const page = "/openwiki/testing.md";
  const store = new ClaimsStore(root);
  const originalClaims = {
    schemaVersion: 1 as const,
    pageVersion: await store.hashPage(page),
    claims: [],
  };
  await store.writePage(page, originalClaims);

  const run = await beginForcedUpdate(root);
  await submitRepositoryPlan(run, {
    pages: [
      {
        path: page,
        title: "Testing",
        purpose: "Update testing documentation.",
      },
    ],
  });
  const next = await nextRepositoryPage(run);
  if (next.status !== "pending") throw new Error("Expected pending page.");
  const snapshot = await captureRepositoryPageSnapshot(run, next.job.id);

  await run.backend.write(page, validPage("Rewritten"));
  await store.writePage(page, {
    schemaVersion: 1 as const,
    pageVersion: await store.hashPage(page),
    claims: [],
  });

  await restoreRepositoryPage(run, snapshot);

  expect(await readFile(path.join(root, "openwiki/testing.md"), "utf8")).toBe(
    validPage("testing"),
  );
  expect(await store.loadPage(page)).toEqual(originalClaims);
  expect(run.state.plan?.pages[0]?.status).toBe("pending");
  expect(await nextRepositoryPage(run)).toMatchObject({ status: "pending" });
});

test("preserves prior page coverage when a worker is skipped", async () => {
  const root = await createRepository();
  await writeFile(path.join(root, "README.md"), "# Repository at H1\n", "utf8");
  await git(root, ["add", "README.md"]);
  await git(root, ["commit", "--quiet", "-m", "source at H1"]);

  const firstRun = await beginForcedUpdate(root);
  await submitRepositoryPlan(firstRun, {
    pages: [
      {
        path: "/openwiki/quickstart.md",
        title: "Quickstart",
        purpose: "Refresh the entry point.",
      },
    ],
  });
  await completeCurrentPage(firstRun, "Quickstart at H1");
  await finishRepositoryRun(firstRun);
  const priorCoverage = (await readCoverage(root)).pages[
    "/openwiki/quickstart.md"
  ];
  expect(priorCoverage).toBeDefined();

  await writeFile(path.join(root, "README.md"), "# Repository at H2\n", "utf8");
  await git(root, ["add", "README.md"]);
  await git(root, ["commit", "--quiet", "-m", "source at H2"]);
  const secondRun = await beginForcedUpdate(root);
  await submitRepositoryPlan(secondRun, {
    pages: [
      {
        path: "/openwiki/quickstart.md",
        title: "Quickstart",
        purpose: "Refresh the entry point again.",
      },
    ],
  });
  const next = await nextRepositoryPage(secondRun);
  if (next.status !== "pending") throw new Error("Expected pending page.");
  const snapshot = await captureRepositoryPageSnapshot(secondRun, next.job.id);
  await secondRun.backend.write(next.job.path, validPage("Partial H2"));
  await skipRepositoryPage(secondRun, snapshot);

  await finishRepositoryRun(secondRun, {
    skippedPageSnapshots: [snapshot],
  });

  expect((await readCoverage(root)).pages["/openwiki/quickstart.md"]).toEqual(
    priorCoverage,
  );
});

test.each([
  { mode: "init" as const, page: "/openwiki/quickstart.md" },
  { mode: "update" as const, page: "/openwiki/new-page.md" },
])(
  "treats an absent $mode page as a restorable snapshot",
  async ({ mode, page }) => {
    const root = await createRepository();
    const run =
      mode === "init"
        ? requireActiveRun(
            await beginRepositoryRun({ root, mode: "init", actor: ACTOR }),
          )
        : await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: page,
          title: "New Page",
          purpose: "Document a newly planned page.",
        },
      ],
    });
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") throw new Error("Expected pending page.");

    const snapshot = await captureRepositoryPageSnapshot(run, next.job.id);

    expect(snapshot).toMatchObject({
      path: page,
      markdown: null,
      claims: null,
    });
    const write = await run.backend.write(page, validPage("Partial"));
    if (write.error) throw new Error(write.error);

    await skipRepositoryPage(run, snapshot);

    await expect(
      readFile(path.join(root, page.replace(/^\//u, "")), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(run.state.plan?.pages[0]?.status).toBe("skipped");
  },
);

test("tolerates a human-readable not-found error from the backend when skipping a never-written page", async () => {
  // Regression for #765: DeepAgents filesystem backends return
  // `"Error: File '...' not found"` (human-readable) rather than the
  // `"file_not_found"` error code when deleting a file that never existed.
  // Rolling back a new page worker must not abort the whole run.
  const root = await createRepository();
  const page = "/openwiki/never-written.md";
  const run = await beginForcedUpdate(root);
  await submitRepositoryPlan(run, {
    pages: [
      {
        path: page,
        title: "Never Written",
        purpose: "Document a page whose worker fails before writing anything.",
      },
    ],
  });
  const next = await nextRepositoryPage(run);
  if (next.status !== "pending") throw new Error("Expected pending page.");

  const snapshot = await captureRepositoryPageSnapshot(run, next.job.id);
  expect(snapshot).toMatchObject({ path: page, markdown: null, claims: null });

  const deleteSpy = vi
    .spyOn(run.backend, "delete")
    .mockResolvedValue({ error: `Error: File '${page}' not found` });

  await expect(skipRepositoryPage(run, snapshot)).resolves.toBeUndefined();
  expect(deleteSpy).toHaveBeenCalledWith(page);
  expect(run.state.plan?.pages[0]?.status).toBe("skipped");
});

test("isNotFoundBackendError matches error codes, prose, and ENOENT messages", () => {
  expect(isNotFoundBackendError("file_not_found")).toBe(true);
  expect(
    isNotFoundBackendError("Error: File '/openwiki/page.md' not found"),
  ).toBe(true);
  expect(isNotFoundBackendError("Error: '/openwiki/page.md' not found")).toBe(
    true,
  );
  expect(
    isNotFoundBackendError(
      "Error deleting '/openwiki/operations/environment-setup.md': ENOENT: no such file or directory, lstat '/Users/.../openwiki/operations'",
    ),
  ).toBe(true);
  expect(isNotFoundBackendError("ENOENT: no such file or directory")).toBe(
    true,
  );
  expect(isNotFoundBackendError("EACCES: permission denied")).toBe(false);
  expect(isNotFoundBackendError("invalid_state")).toBe(false);
});

test("isNotFoundBackendError ignores a page path that merely contains the error code", () => {
  expect(
    isNotFoundBackendError(
      "Error deleting '/openwiki/troubleshooting/enoent.md': EACCES: permission denied, unlink '/repo/openwiki/troubleshooting/enoent.md'",
    ),
  ).toBe(false);
  expect(
    isNotFoundBackendError(
      "Error deleting '/openwiki/ENOENT.md': EACCES: permission denied, unlink '/repo/openwiki/ENOENT.md'",
    ),
  ).toBe(false);
  expect(
    isNotFoundBackendError(
      "Error deleting '/openwiki/Not Found Errors.md': EACCES: permission denied, unlink '/repo/openwiki/Not Found Errors.md'",
    ),
  ).toBe(false);
});

test("tolerates an ENOENT missing-directory error from the backend when skipping a never-written page", async () => {
  // Regression for #871: when a new page belongs to a directory not yet created on disk,
  // DeepAgents filesystem backend delete() throws ENOENT during lstat traversal:
  // `Error deleting '<path>': ENOENT: no such file or directory, lstat '<dir>'`.
  // Rolling back a new page worker must not abort the whole run.
  const root = await createRepository();
  const page = "/openwiki/operations/never-written.md";
  const run = await beginForcedUpdate(root);
  await submitRepositoryPlan(run, {
    pages: [
      {
        path: page,
        title: "Never Written",
        purpose:
          "Document a page in a new subdirectory whose worker fails before writing anything.",
      },
    ],
  });
  const next = await nextRepositoryPage(run);
  if (next.status !== "pending") throw new Error("Expected pending page.");

  const snapshot = await captureRepositoryPageSnapshot(run, next.job.id);
  expect(snapshot).toMatchObject({ path: page, markdown: null, claims: null });

  const deleteSpy = vi.spyOn(run.backend, "delete").mockResolvedValue({
    error: `Error deleting '${page}': ENOENT: no such file or directory, lstat '${path.join(root, "openwiki", "operations")}'`,
  });

  await expect(skipRepositoryPage(run, snapshot)).resolves.toBeUndefined();
  expect(deleteSpy).toHaveBeenCalledWith(page);
  expect(run.state.plan?.pages[0]?.status).toBe("skipped");
});

beforeEach(() => {
  failureHarness.coverageRefreshes = 0;
  failureHarness.coverageWrites = 0;
  failureHarness.sourceMutationsDuringNoop = 0;
  failureHarness.stateWrites = 0;
  failureHarness.stateRemovals = 0;
  failureHarness.sourceMutationsAfterCoverageRefresh = 0;
  failureHarness.changedPathLookups = [];
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("repository layout", () => {
  const quickstart = {
    path: "quickstart.md",
    title: "Start",
    purpose: "Navigate.",
  };
  const guide = {
    path: "guide/auth.md",
    title: "Auth",
    purpose: "Explain auth.",
  };
  const moved = { ...guide, path: "auth.md" };
  const paths = ["/openwiki/guide/auth.md", "/openwiki/quickstart.md"];

  async function initWiki() {
    const root = await createRepository();
    const run = requireActiveRun(
      await beginRepositoryRun({ root, mode: "init", actor: ACTOR }),
    );
    await submitRepositoryPlan(run, { pages: [quickstart, guide] });
    await completeCurrentPage(run, "Auth");
    await completeCurrentPage(run, "Start");
    await finishRepositoryRun(run);
    return root;
  }

  test("keeps prior paths through replacement and resume without retaining old content", async () => {
    const root = await initWiki();
    const input = { root, mode: "init" as const, actor: ACTOR };
    const begun = await beginRepositoryRun(input);
    expect(begun.view).toMatchObject({ lockedPagePaths: paths });
    expect(requireActiveRun(begun).state.initialPages).toEqual([]);
    const resumed = await beginRepositoryRun(input);
    expect(resumed.view).toMatchObject({ lockedPagePaths: paths });
    const run = requireActiveRun(resumed);
    await expect(
      submitRepositoryPlan(run, { pages: [quickstart] }),
    ).rejects.toThrow("/openwiki/guide/auth.md");
    await expect(
      submitRepositoryPlan(run, { pages: [quickstart, moved] }),
    ).rejects.toThrow("/openwiki/auth.md");
    expect((await readRepositoryRunState(root))?.phase).toBe("planning");
    await submitRepositoryPlan(run, { pages: [quickstart, guide] });
    await completeCurrentPage(run, "Updated Auth");
    await completeCurrentPage(run, "Start");
    await finishRepositoryRun(run);
    expect(await new ClaimsStore(root).discoverPages()).toEqual(paths);
  });

  test("keeps paths through a no-op and accepts in-place partial updates", async () => {
    const root = await initWiki();
    await git(root, ["add", "openwiki"]);
    await git(root, ["commit", "--quiet", "-m", "record wiki"]);
    const noop = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
    });
    expect(noop.view.status).toBe("noop");
    const run = await beginForcedUpdate(root);
    await expect(
      submitRepositoryPlan(run, { pages: [], deletePages: [guide.path] }),
    ).rejects.toThrow("/openwiki/guide/auth.md");
    await expect(submitRepositoryPlan(run, { pages: [moved] })).rejects.toThrow(
      "/openwiki/auth.md",
    );
    await expect(
      submitRepositoryPlan(run, {
        pages: [{ ...guide, relatedPages: [moved.path] }],
      }),
    ).rejects.toThrow("/openwiki/auth.md");
    await expect(
      submitRepositoryPlan(run, { pages: [guide] }),
    ).resolves.toMatchObject({ totalPages: 1 });
  });

  test("allows new paths after a source change while planning", async () => {
    const root = await initWiki();
    await beginForcedUpdate(root);
    await writeFile(path.join(root, "new.ts"), "export const feature = true;");
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, { pages: [quickstart, moved] });
  });

  test("allows explicitly opting out of automatic reuse", async () => {
    const root = await initWiki();
    vi.stubEnv("OPENWIKI_PRESERVE_LAYOUT", "false");
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [quickstart, moved],
      deletePages: [guide.path],
    });
  });

  test("allows a new planning request to reorganize the wiki", async () => {
    const root = await initWiki();
    const run = await beginForcedUpdate(root, "Move auth to the top level.");
    await submitRepositoryPlan(run, {
      pages: [quickstart, moved],
      deletePages: [guide.path],
    });
  });

  test("can lock legacy paths even on changed source", async () => {
    const root = await createRepository([guide.path]);
    vi.stubEnv("OPENWIKI_PRESERVE_LAYOUT", "true");
    const run = await beginForcedUpdate(root);
    await expect(submitRepositoryPlan(run, { pages: [moved] })).rejects.toThrow(
      "/openwiki/auth.md",
    );
    await writeFile(path.join(root, "new.ts"), "export const feature = true;");
    vi.unstubAllEnvs();
    const resumed = await beginForcedUpdate(root);
    await expect(
      submitRepositoryPlan(resumed, { pages: [moved] }),
    ).rejects.toThrow("/openwiki/auth.md");
  });
});

describe("beginRepositoryRun", () => {
  test("rolls back fresh init and removes new run state after run-state persistence fails", async () => {
    const root = await createRepository(["old.md"]);
    const oldContent = await readFile(
      path.join(root, "openwiki", "old.md"),
      "utf8",
    );
    failureHarness.stateWrites = 1;

    await expect(
      beginRepositoryRun({
        root,
        mode: "init",
        actor: ACTOR,
        now: () => new Date(STARTED_AT),
      }),
    ).rejects.toThrow("injected run-state write failure");

    await expect(
      readFile(path.join(root, "openwiki", "old.md"), "utf8"),
    ).resolves.toBe(oldContent);
    await expect(readRepositoryRunState(root)).resolves.toBeNull();
    await expect(
      readFile(repositoryRunStatePath(root), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("returns a strict no-op only for clean updates without Claim issues", async () => {
    const root = await createRepository();
    await seedCurrentCoverage(root);

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });

    expect(result).not.toHaveProperty("run");
    expect(result.view).toMatchObject({
      status: "noop",
      mode: "update",
      wikiDirectory: "openwiki",
      language: "en",
      updatePreflight: { shouldSkip: true },
    });
    expect(await readRepositoryRunState(root)).toBeNull();
    await expect(
      readFile(repositoryRunStatePath(root), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("Claims preflight prevents a Git-clean update from skipping", async () => {
    const root = await createRepository();
    const store = new ClaimsStore(root);
    await store.writePage("/openwiki/quickstart.md", {
      schemaVersion: 1,
      pageVersion: await store.hashPage("/openwiki/quickstart.md"),
      claims: [
        {
          id: "claim_stale",
          statement: "The repository has a README.",
          evidence: [
            {
              resource: "repo://README.md",
              version: "repo-file-v1:sha256:outdated",
            },
          ],
        },
      ],
    });

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const run = requireActiveRun(result);

    expect(result.view).toMatchObject({
      status: "active",
      claimIssues: [
        {
          page: "/openwiki/quickstart.md",
          kind: "stale",
          claimId: "claim_stale",
        },
      ],
    });
    expect(run.state.plan).toBeUndefined();
    await expect(readRepositoryRunState(root)).resolves.toMatchObject({
      phase: "planning",
    });

    await expect(submitRepositoryPlan(run, { pages: [] })).resolves.toEqual({
      status: "accepted",
      totalPages: 1,
    });
    expect(run.state.plan?.pages).toEqual([
      expect.objectContaining({
        path: "/openwiki/quickstart.md",
        seedPaths: ["README.md"],
        status: "pending",
      }),
    ]);
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") throw new Error("Expected pending page.");
    expect(next.job).toMatchObject({
      existingClaimCount: 1,
      claimsRequiringAttention: [
        {
          id: "claim_stale",
          issue: { kind: "stale" },
        },
      ],
    });
    expect(inspectRepositoryPageClaims(run, next.job.id)).toMatchObject({
      page: "/openwiki/quickstart.md",
      claims: [{ id: "claim_stale" }],
    });
    expect(() => inspectRepositoryPageClaims(run, randomUUID())).toThrow(
      "Only a pending OpenWiki page job may be inspected",
    );
  });

  test("resumes across producers while rejecting mode and language conflicts", async () => {
    const root = await createRepository();
    const initial = await beginForcedUpdate(root, "Original context");
    expect(initial.state.targetGitHead).toBe(
      await git(root, ["rev-parse", "HEAD"]),
    );

    await expect(
      beginRepositoryRun({ root, mode: "init", actor: ACTOR }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      beginRepositoryRun({
        root,
        mode: "update",
        language: "fr",
        actor: ACTOR,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    const otherProducer = requireActiveRun(
      await beginRepositoryRun({
        root,
        mode: "update",
        actor: OTHER_ACTOR,
      }),
    );
    expect(otherProducer.state.runId).toBe(initial.state.runId);
    expect(otherProducer.state.actor).toEqual(OTHER_ACTOR);

    const resumedResult = await beginRepositoryRun({
      root,
      mode: "update",
      planningContext: "Replacement context",
      actor: { ...ACTOR, metadataModel: "replacement-model" },
    });
    const resumed = requireActiveRun(resumedResult);
    expect(resumedResult.view).toMatchObject({
      status: "active",
      resumed: true,
      runId: initial.state.runId,
    });
    expect(resumed.state.actor.metadataModel).toBe("replacement-model");
    expect(resumed.state.actor.producerActor).toBe(ACTOR.producerActor);
    expect(resumed.state.planningContext).toBe("Replacement context");
  });

  test("rejects an unrecognized language without starting a run", async () => {
    const root = await createRepository();

    await expect(
      beginRepositoryRun({
        root,
        mode: "update",
        force: true,
        language: "Korean",
        actor: ACTOR,
        now: () => new Date(STARTED_AT),
      }),
    ).rejects.toMatchObject({ code: "invalid_input" });

    await expect(
      beginRepositoryRun({
        root,
        mode: "update",
        force: true,
        language: "Korean",
        actor: ACTOR,
        now: () => new Date(STARTED_AT),
      }),
    ).rejects.toThrow("Korean");

    // Nothing durable may survive a rejected request. A run persisted at the
    // wrong language could not be corrected afterwards, because resume refuses
    // to change a started run's language.
    await expect(
      readFile(path.join(root, "openwiki", ".run.json"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });

    // The same call with a real code then succeeds, so the rejection costs the
    // caller nothing but a retry.
    const retried = await beginRepositoryRun({
      root,
      mode: "update",
      force: true,
      language: "ko",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    expect(retried.view).toMatchObject({ status: "active", language: "ko" });
  });

  test("rejects an unrecognized language on resume too", async () => {
    const root = await createRepository();
    const initial = await beginForcedUpdate(root);

    await expect(
      beginRepositoryRun({
        root,
        mode: "update",
        language: "한국어",
        actor: ACTOR,
      }),
    ).rejects.toMatchObject({ code: "invalid_input" });

    // The interrupted run is untouched and still resumable.
    const resumed = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
    });
    expect(requireActiveRun(resumed).state.runId).toBe(initial.state.runId);
  });

  test("attributes legacy completed work to its original run producer", async () => {
    const root = await createRepository();
    const initial = await beginForcedUpdate(root);
    await submitRepositoryPlan(initial, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the repository entry point.",
        },
      ],
    });
    await completeCurrentPage(initial, "Quickstart Updated");

    const legacyState = await readRepositoryRunState(root);
    if (!legacyState?.plan?.pages[0]) throw new Error("Expected run state.");
    delete legacyState.plan.pages[0].completedBy;
    await writeFile(
      repositoryRunStatePath(root),
      `${JSON.stringify(legacyState, null, 2)}\n`,
      "utf8",
    );
    const store = new ClaimsStore(root);
    const page = "/openwiki/quickstart.md";
    const sidecar = await store.loadPage(page);
    if (!sidecar?.coverage) throw new Error("Expected completed coverage.");
    delete sidecar.coverage.completedBy;
    delete sidecar.coverage.completedRunId;
    await store.writePage(page, sidecar);

    const resumed = requireActiveRun(
      await beginRepositoryRun({
        root,
        mode: "update",
        actor: OTHER_ACTOR,
      }),
    );
    expect(resumed.state.plan?.pages[0]?.completedBy).toBe(ACTOR.producerActor);
    await expect(readCoverage(root)).resolves.toMatchObject({
      pages: {
        "/openwiki/quickstart.md": { completedBy: ACTOR.producerActor },
      },
    });
  });

  test("backfills a legacy target HEAD and replaces it with paired drift state", async () => {
    const root = await createRepository();
    const initial = await beginForcedUpdate(root);
    await submitRepositoryPlan(initial, { pages: [] });
    const legacyState = JSON.parse(
      await readFile(repositoryRunStatePath(root), "utf8"),
    ) as Record<string, unknown>;
    delete legacyState.targetGitHead;
    await writeFile(
      repositoryRunStatePath(root),
      `${JSON.stringify(legacyState, null, 2)}\n`,
      "utf8",
    );

    const sameSource = requireActiveRun(
      await beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
    );
    expect(sameSource.state.targetGitHead).toBe(
      await git(root, ["rev-parse", "HEAD"]),
    );
    expect(sameSource.state.plan).toBeDefined();

    const persisted = JSON.parse(
      await readFile(repositoryRunStatePath(root), "utf8"),
    ) as Record<string, unknown>;
    delete persisted.targetGitHead;
    await writeFile(
      repositoryRunStatePath(root),
      `${JSON.stringify(persisted, null, 2)}\n`,
      "utf8",
    );
    await writeFile(path.join(root, "README.md"), "# Changed source\n", "utf8");
    await git(root, ["add", "README.md"]);
    await git(root, ["commit", "--quiet", "-m", "change source"]);
    const changedHead = await git(root, ["rev-parse", "HEAD"]);

    const drifted = requireActiveRun(
      await beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
    );
    expect(drifted.state.targetGitHead).toBe(changedHead);
    expect(drifted.state.plan).toBeUndefined();
    expect(drifted.state.phase).toBe("planning");
  });

  test("seeds only a verified successful legacy baseline", async () => {
    const completeRoot = await createRepository();
    const completeStore = new ClaimsStore(completeRoot);
    const page = "/openwiki/quickstart.md";
    const pageVersion = await completeStore.hashPage(page);
    await completeStore.writePage(page, {
      schemaVersion: 1,
      pageVersion,
      claims: [],
      verification: { by: "openwiki/test", at: STARTED_AT },
    });
    await git(completeRoot, ["add", "openwiki/.claims/quickstart.json"]);
    await git(completeRoot, ["commit", "--quiet", "-m", "add legacy claims"]);
    const completeHead = await git(completeRoot, ["rev-parse", "HEAD"]);
    const completeMetadataPath = path.join(
      completeRoot,
      "openwiki",
      ".last-update.json",
    );
    const completeMetadata = JSON.parse(
      await readFile(completeMetadataPath, "utf8"),
    ) as Record<string, unknown>;
    await writeFile(
      completeMetadataPath,
      `${JSON.stringify({ ...completeMetadata, gitHead: completeHead }, null, 2)}\n`,
      "utf8",
    );
    const completeResult = await beginRepositoryRun({
      root: completeRoot,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    expect(completeResult.view.status).toBe("active");
    await expectNoSharedCoverage(completeRoot);
    const completeManifest = await readCoverage(completeRoot);
    expect(completeManifest.pages[page]).toMatchObject({
      gitHead: completeHead,
      pageVersion,
    });

    const interruptedRoot = await createRepository();
    const interruptedStore = new ClaimsStore(interruptedRoot);
    await interruptedStore.writePage(page, {
      schemaVersion: 1,
      pageVersion: await interruptedStore.hashPage(page),
      claims: [],
      verification: { by: "openwiki/test", at: STARTED_AT },
    });
    const metadataPath = path.join(
      interruptedRoot,
      "openwiki",
      ".last-update.json",
    );
    const metadata = JSON.parse(await readFile(metadataPath, "utf8")) as Record<
      string,
      unknown
    >;
    await writeFile(
      metadataPath,
      `${JSON.stringify({ ...metadata, status: "interrupted" }, null, 2)}\n`,
      "utf8",
    );

    await beginForcedUpdate(interruptedRoot);

    await expect(readCoverage(interruptedRoot)).resolves.toEqual({
      schemaVersion: 1,
      pages: {},
    });
  });

  test("keeps every baseline after a docs-only Git commit", async () => {
    const root = await createRepository(["architecture.md"]);
    await seedCurrentCoverage(root);
    const baselineHead = await git(root, ["rev-parse", "HEAD"]);
    await writeWikiPage(root, "index.md", "# Generated index\n");
    await git(root, ["add", "openwiki/index.md"]);
    await git(root, ["commit", "--quiet", "-m", "update generated index"]);
    const currentHead = await git(root, ["rev-parse", "HEAD"]);
    expect(currentHead).not.toBe(baselineHead);

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });

    expect(result.view.status).toBe("noop");
    const manifest = await readCoverage(root);
    expect(Object.keys(manifest.pages)).toEqual([
      "/openwiki/architecture.md",
      "/openwiki/quickstart.md",
    ]);
    expect(
      Object.values(manifest.pages).every(
        (entry) =>
          entry.gitHead === baselineHead &&
          entry.sourceFingerprint?.startsWith("sha256:") === true,
      ),
    ).toBe(true);
  });

  test("queries a shared planning baseline once", async () => {
    const root = await createRepository(["architecture.md", "concepts.md"]);
    const baselineHead = await git(root, ["rev-parse", "HEAD"]);
    await writeWikiPage(root, "index.md", "# Generated index\n");
    await git(root, ["add", "openwiki/index.md"]);
    await git(root, ["commit", "--quiet", "-m", "update generated index"]);

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });

    expect(result.view.status).toBe("active");
    expect(
      failureHarness.changedPathLookups.filter(
        (baseline) => baseline === baselineHead,
      ),
    ).toHaveLength(1);
  });

  test("preserves both baselines when starting a later update", async () => {
    const root = await createRepository(["architecture.md"]);
    const oldBaseline = await git(root, ["rev-parse", "HEAD"]);
    await writeFile(
      path.join(root, "README.md"),
      "# Repository\n\nChanged after the old baseline.\n",
      "utf8",
    );
    await git(root, ["add", "README.md"]);
    await git(root, ["commit", "--quiet", "-m", "change source"]);
    const newBaseline = await git(root, ["rev-parse", "HEAD"]);
    const sourceFingerprint = `sha256:${"0".repeat(64)}`;
    await recordRepositoryPageCompletion(
      new ClaimsStore(root),
      "/openwiki/architecture.md",
      {
        sourceFingerprint,
        gitHead: oldBaseline,
      },
      {},
    );
    await recordRepositoryPageCompletion(
      new ClaimsStore(root),
      "/openwiki/quickstart.md",
      {
        sourceFingerprint,
        gitHead: newBaseline,
      },
      {},
    );
    await git(root, ["add", "openwiki"]);
    await git(root, ["commit", "--quiet", "-m", "update generated wiki"]);

    await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });

    const { pages } = await readCoverage(root);
    expect(pages["/openwiki/quickstart.md"]?.gitHead).toBe(newBaseline);
    expect(pages["/openwiki/architecture.md"]?.gitHead).toBe(oldBaseline);
  });

  test("does not fast-forward a page whose baseline is missing from a shallow clone", async () => {
    const root = await createRepository();
    const baselineHead = await git(root, ["rev-parse", "HEAD"]);
    await git(root, ["add", "openwiki/.last-update.json"]);
    await git(root, ["commit", "--quiet", "-m", "record update metadata"]);
    await writeFile(
      path.join(root, "README.md"),
      "# Repository\n\nChanged after the baseline.\n",
      "utf8",
    );
    await git(root, ["add", "README.md"]);
    await git(root, ["commit", "--quiet", "-m", "change source"]);
    const currentHead = await git(root, ["rev-parse", "HEAD"]);

    const shallowRoot = await mkdtemp(
      path.join(tmpdir(), "openwiki-shallow-checkout-"),
    );
    temporaryDirectories.push(shallowRoot);
    await git(root, [
      "clone",
      "--quiet",
      "--depth",
      "1",
      `file://${root}`,
      shallowRoot,
    ]);
    await expect(
      git(shallowRoot, ["cat-file", "-t", baselineHead]),
    ).rejects.toThrow();

    const result = await beginRepositoryRun({
      root: shallowRoot,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });

    expect(result.view).toMatchObject({
      status: "active",
      pageUpdateWindows: [
        {
          baseGitHead: baselineHead,
          pages: ["/openwiki/quickstart.md"],
          fullReview: true,
        },
      ],
    });
    const manifest = await readCoverage(shallowRoot);
    expect(manifest.pages["/openwiki/quickstart.md"]?.gitHead).toBe(
      baselineHead,
    );
    expect(manifest.pages["/openwiki/quickstart.md"]?.gitHead).not.toBe(
      currentHead,
    );
  });

  describe("commit context for the planner", () => {
    /**
     * Commits one file with a subject and optional body.
     *
     * @param root - Absolute temporary repository root.
     * @param file - Repository-relative file written for the commit.
     * @param subject - Commit subject.
     * @param body - Optional commit body.
     */
    async function commitChange(
      root: string,
      file: string,
      subject: string,
      body?: string,
    ): Promise<void> {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), `${subject}\n`, "utf8");
      await git(root, ["add", file]);
      await git(root, [
        "commit",
        "--quiet",
        "-m",
        subject,
        ...(body ? ["-m", body] : []),
      ]);
    }

    /**
     * Begins an update without forcing it, so the manifest baseline is used.
     *
     * @param root - Absolute temporary repository root.
     * @returns The update windows of the begin view.
     */
    async function beginWindows(root: string) {
      const result = await beginRepositoryRun({
        root,
        mode: "update",
        actor: ACTOR,
        now: () => new Date(STARTED_AT),
      });
      if (result.view.status !== "active") {
        throw new Error("Expected an active update.");
      }
      return result.view.pageUpdateWindows;
    }

    test("carries multi-line bodies and odd subjects intact", async () => {
      const root = await createRepository();
      const baseline = await git(root, ["rev-parse", "HEAD"]);
      const subject = 'fix: "quoted" | a;b <c> \u001e\u001f 🙂';
      await commitChange(
        root,
        "src/a.ts",
        subject,
        "First paragraph.\n\nSecond paragraph\nwith a wrapped line.",
      );
      await commitChange(root, "src/b.ts", "feat: second");
      await commitChange(root, "openwiki/index.md", "docs: update OpenWiki");

      const [window] = await beginWindows(root);

      expect(window?.baseGitHead).toBe(baseline);
      expect(window?.commits.map(({ subject: s }) => s)).toEqual([
        "feat: second",
        'fix: "quoted" | a;b <c>  🙂',
      ]);
      expect(window?.commits[1]?.body).toBe(
        "First paragraph.\n\nSecond paragraph\nwith a wrapped line.",
      );
      expect(window?.commits[0]?.body).toBe("");
      expect(window?.commits[0]?.sha).toBe(
        await git(root, ["rev-parse", "HEAD~1"]),
      );
    });

    test("lists merged commits without the merge commit itself", async () => {
      const root = await createRepository();
      const branch = await git(root, ["branch", "--show-current"]);
      await git(root, ["checkout", "--quiet", "-b", "side"]);
      await commitChange(root, "src/side.ts", "feat: side change");
      await git(root, ["checkout", "--quiet", branch]);
      await commitChange(root, "src/main.ts", "feat: main change");
      await git(root, [
        "merge",
        "--quiet",
        "--no-ff",
        "-m",
        "merge side",
        "side",
      ]);

      const [window] = await beginWindows(root);

      expect(window?.commits.map(({ subject }) => subject).sort()).toEqual([
        "feat: main change",
        "feat: side change",
      ]);
    });

    test("caps the commit count, subject, body and total size", async () => {
      const root = await createRepository();
      for (let index = 0; index < 25; index += 1) {
        await commitChange(
          root,
          `src/c${index}.ts`,
          `change ${index} ${"s".repeat(300)}`,
          "b".repeat(1000),
        );
      }

      const [window] = await beginWindows(root);
      const commits = window?.commits ?? [];

      expect(commits.length).toBeGreaterThan(0);
      expect(commits.length).toBeLessThanOrEqual(20);
      expect(commits[0]?.subject.startsWith("change 24 ")).toBe(true);
      for (const commit of commits) {
        expect(Array.from(commit.subject).length).toBeLessThanOrEqual(201);
        expect(Array.from(commit.body).length).toBeLessThanOrEqual(401);
      }
      const total = commits.reduce(
        (sum, { subject, body }) => sum + subject.length + body.length,
        0,
      );
      expect(total).toBeLessThanOrEqual(6000 + commits.length * 2);
    });

    test("has no commits for a full-review window", async () => {
      const root = await createRepository();
      await rm(path.join(root, "openwiki", ".claims", "quickstart.json"));
      await git(root, ["add", "openwiki/.claims/quickstart.json"]);
      await git(root, ["commit", "--quiet", "-m", "remove legacy claims"]);

      const [window] = await beginWindows(root);

      expect(window?.fullReview).toBe(true);
      expect(window?.commits).toEqual([]);
    });

    test("has no commits while .openwikiignore is active", async () => {
      const root = await createRepository();
      await writeFile(path.join(root, ".openwikiignore"), "secret/\n", "utf8");
      await git(root, ["add", ".openwikiignore"]);
      await git(root, ["commit", "--quiet", "-m", "add ignore file"]);
      await commitChange(root, "src/a.ts", "feat: touches secret/ internals");

      const [window] = await beginWindows(root);

      expect(window?.fullReview).toBe(false);
      expect(window?.changedPaths).toContain("src/a.ts");
      expect(window?.commits).toEqual([]);
    });

    test("returns an empty list when the history lookup fails", async () => {
      const root = await createRepository();
      const ignore = await OpenWikiIgnore.load(root);
      const missingBaseline = "0".repeat(40);

      await expect(
        getRepositoryCommitContext(root, ignore, missingBaseline),
      ).resolves.toEqual([]);
      await expect(
        getRepositoryCommitContext(
          path.join(root, "does-not-exist"),
          ignore,
          missingBaseline,
        ),
      ).resolves.toEqual([]);
    });
  });

  test("routes a clean page without manifest coverage to full review", async () => {
    const root = await createRepository();
    await rm(path.join(root, "openwiki", ".claims", "quickstart.json"));
    await git(root, ["add", "openwiki/.claims/quickstart.json"]);
    await git(root, ["commit", "--quiet", "-m", "remove legacy claims"]);

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });

    expect(result.view).toMatchObject({
      status: "active",
      pageUpdateWindows: [
        {
          pages: ["/openwiki/quickstart.md"],
          changedPaths: [],
          fullReview: true,
        },
      ],
    });
  });

  test("falls through to planning when source changes during the freshness check", async () => {
    const root = await createRepository();
    await seedCurrentCoverage(root);
    failureHarness.sourceMutationsDuringNoop = 1;

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });

    expect(result.view).toMatchObject({
      status: "active",
      changedPaths: ["README.md"],
    });
    await expect(readRepositoryRunState(root)).resolves.toMatchObject({
      phase: "planning",
    });
    await expectNoSharedCoverage(root);
  });

  test("preserves mixed page baselines in a fresh checkout after partial progress", async () => {
    const root = await createRepository(["second.md"]);
    const baselineHead = await git(root, ["rev-parse", "HEAD"]);
    await writeFile(
      path.join(root, "README.md"),
      "# Repository\n\nChanged for the partial update.\n",
      "utf8",
    );
    await git(root, ["add", "README.md"]);
    await git(root, ["commit", "--quiet", "-m", "change source"]);

    const partialResult = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const partialRun = requireActiveRun(partialResult);
    expect(partialResult.view).toMatchObject({
      pageUpdateWindows: [
        {
          baseGitHead: baselineHead,
          pages: ["/openwiki/quickstart.md", "/openwiki/second.md"],
          changedPaths: ["README.md"],
          fullReview: false,
        },
      ],
    });
    await submitRepositoryPlan(partialRun, {
      pages: [
        {
          path: "/openwiki/second.md",
          title: "Second",
          purpose: "Refresh the secondary guide.",
        },
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    await completeCurrentPage(partialRun, "Second");
    await rm(repositoryRunStatePath(root));
    await git(root, ["add", "openwiki"]);
    await git(root, ["commit", "--quiet", "-m", "merge partial progress"]);
    const completedBaseline = partialRun.state.targetGitHead;

    const freshRoot = await mkdtemp(
      path.join(tmpdir(), "openwiki-partial-checkout-"),
    );
    temporaryDirectories.push(freshRoot);
    await git(root, ["clone", "--quiet", root, freshRoot]);
    await expect(readRepositoryRunState(freshRoot)).resolves.toBeNull();

    const freshResult = await beginRepositoryRun({
      root: freshRoot,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const freshRun = requireActiveRun(freshResult);
    const windows =
      freshResult.view.status === "active"
        ? freshResult.view.pageUpdateWindows
        : [];
    const currentWindow = windows.find(
      ({ baseGitHead }) => baseGitHead === completedBaseline,
    );
    const pendingWindow = windows.find(
      ({ baseGitHead }) => baseGitHead === baselineHead,
    );

    expect(freshResult.view).toMatchObject({
      status: "active",
      resumed: false,
      changedPaths: ["README.md"],
    });
    expect(freshRun.state.plan).toBeUndefined();
    expect(currentWindow).toEqual({
      baseGitHead: completedBaseline,
      pages: ["/openwiki/second.md"],
      changedPaths: [],
      commits: [],
      fullReview: false,
    });
    expect(pendingWindow).toEqual({
      baseGitHead: baselineHead,
      pages: ["/openwiki/quickstart.md"],
      changedPaths: ["README.md"],
      commits: [expect.objectContaining({ subject: "change source" })],
      fullReview: false,
    });
    await expect(readCoverage(freshRoot)).resolves.toMatchObject({
      pages: {
        "/openwiki/second.md": {
          gitHead: completedBaseline,
          sourceFingerprint: partialRun.state.sourceFingerprint,
        },
        "/openwiki/quickstart.md": {
          gitHead: baselineHead,
        },
      },
    });
  });
});

describe("repository page queue", () => {
  test("resets an interrupted skipped job to pending on resume", async () => {
    const root = await createRepository(["second.md"]);
    const initial = await beginForcedUpdate(root);
    await submitRepositoryPlan(initial, {
      pages: [
        {
          path: "/openwiki/second.md",
          title: "Second",
          purpose: "Refresh the secondary guide.",
        },
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the repository entry point.",
        },
      ],
    });
    const next = await nextRepositoryPage(initial);
    if (next.status !== "pending") throw new Error("Expected pending page.");
    const snapshot = await captureRepositoryPageSnapshot(initial, next.job.id);
    await initial.backend.write(next.job.path, validPage("Partial"));
    await skipRepositoryPage(initial, snapshot);

    const resumed = requireActiveRun(
      await beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
    );

    expect(resumed.state.plan?.pages[0]?.status).toBe("pending");
    await expect(nextRepositoryPage(resumed)).resolves.toMatchObject({
      status: "pending",
      job: { id: next.job.id, path: next.job.path },
    });
  });

  test("keeps in-memory state unchanged until plan persistence succeeds", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    const originalState = run.state;
    failureHarness.stateWrites = 1;

    await expect(
      submitRepositoryPlan(run, {
        pages: [
          {
            path: "/openwiki/quickstart.md",
            title: "Quickstart",
            purpose: "Refresh the entry point.",
          },
        ],
      }),
    ).rejects.toThrow("injected run-state write failure");

    expect(run.state).toBe(originalState);
    expect((await readRepositoryRunState(root))?.plan).toBeUndefined();

    await expect(
      submitRepositoryPlan(run, {
        pages: [
          {
            path: "/openwiki/quickstart.md",
            title: "Quickstart",
            purpose: "Refresh the entry point.",
          },
        ],
      }),
    ).resolves.toEqual({ status: "accepted", totalPages: 1 });
    expect(run.state.plan?.pages[0]?.status).toBe("pending");

    await expect(
      submitRepositoryPlan(run, {
        pages: [
          {
            path: "/openwiki/quickstart.md",
            title: "Quickstart",
            purpose: "Refresh the entry point.",
          },
        ],
      }),
    ).resolves.toEqual({ status: "accepted", totalPages: 1 });
    await expect(
      submitRepositoryPlan(run, {
        pages: [
          {
            path: "/openwiki/quickstart.md",
            title: "Quickstart",
            purpose: "A different semantic plan.",
          },
        ],
      }),
    ).rejects.toThrow("already has a different persisted plan");
  });

  test("does not complete a page until Claims and checkpoint state are durable", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") throw new Error("Expected pending job.");
    await run.backend.write(next.job.path, validPage("Quickstart"));
    vi.spyOn(ClaimsStore.prototype, "writePage").mockRejectedValueOnce(
      new ClaimsPersistenceError("disk unavailable"),
    );

    await expect(
      submitRepositoryPage(run, {
        jobId: next.job.id,
        claims: [
          {
            statement: "The repository has a README.",
            evidence: [{ resource: "repo://README.md#L1-L1" }],
          },
        ],
      }),
    ).rejects.toThrow("disk unavailable");
    expect(run.state.plan?.pages[0]?.status).toBe("pending");
    expect((await readRepositoryRunState(root))?.plan?.pages[0]?.status).toBe(
      "pending",
    );

    await expect(
      submitRepositoryPage(run, {
        jobId: next.job.id,
        claims: [
          {
            statement: "The repository has a README.",
            evidence: [{ resource: "repo://README.md#L1-L1" }],
          },
        ],
      }),
    ).resolves.toEqual({
      status: "complete",
      page: "/openwiki/quickstart.md",
      remaining: 0,
    });
    await expect(readCoverage(root)).resolves.toMatchObject({
      pages: {
        "/openwiki/quickstart.md": {
          completedBy: ACTOR.producerActor,
          completedRunId: run.state.runId,
          sourceFingerprint: run.state.sourceFingerprint,
          gitHead: run.state.targetGitHead,
        },
      },
    });

    await expect(
      submitRepositoryPage(run, { jobId: next.job.id, claims: [] }),
    ).resolves.toMatchObject({ status: "complete", remaining: 0 });
  });

  test("leaves the queue pending when page-coverage persistence fails", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") throw new Error("Expected pending job.");
    await run.backend.write(next.job.path, validPage("Quickstart"));
    failureHarness.coverageWrites = 1;

    await expect(
      submitRepositoryPage(run, {
        jobId: next.job.id,
        claims: [
          {
            statement: "The repository has a README.",
            evidence: [{ resource: "repo://README.md#L1-L1" }],
          },
        ],
      }),
    ).rejects.toThrow("injected page-coverage write failure");

    expect(run.state.plan?.pages[0]?.status).toBe("pending");
    expect((await readRepositoryRunState(root))?.plan?.pages[0]?.status).toBe(
      "pending",
    );
    expect(
      (await readCoverage(root)).pages["/openwiki/quickstart.md"],
    ).toBeUndefined();
  });

  test("keeps a durably claimed page pending when completion checkpointing fails", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") throw new Error("Expected pending job.");
    await run.backend.write(next.job.path, validPage("Quickstart"));
    const claims = [
      {
        statement: "The repository has a README.",
        evidence: [{ resource: "repo://README.md#L1-L1" }],
      },
    ];
    failureHarness.stateWrites = 1;

    await expect(
      submitRepositoryPage(run, { jobId: next.job.id, claims }),
    ).rejects.toThrow("injected run-state write failure");
    expect(run.state.plan?.pages[0]?.status).toBe("pending");
    expect((await readRepositoryRunState(root))?.plan?.pages[0]?.status).toBe(
      "pending",
    );
    await expect(
      new ClaimsStore(root).loadPage("/openwiki/quickstart.md"),
    ).resolves.toMatchObject({
      claims: [expect.objectContaining({ statement: claims[0].statement })],
    });
    await expect(readCoverage(root)).resolves.toMatchObject({
      pages: {
        "/openwiki/quickstart.md": {
          sourceFingerprint: run.state.sourceFingerprint,
        },
      },
    });

    const resumed = requireActiveRun(
      await beginRepositoryRun({ root, mode: "update", actor: OTHER_ACTOR }),
    );
    expect(resumed.state.plan?.pages[0]?.status).toBe("complete");
    expect(resumed.state.plan?.pages[0]?.completedBy).toBe(ACTOR.producerActor);
    expect(resumed.state.actor).toEqual(OTHER_ACTOR);
    expect((await readRepositoryRunState(root))?.plan?.pages[0]?.status).toBe(
      "complete",
    );
  });

  test("does not promote a pending job from stale page coverage", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    const store = new ClaimsStore(root);
    const page = "/openwiki/quickstart.md";
    const sidecar = await store.loadPage(page);
    if (!sidecar) throw new Error("Expected page Claims.");
    await store.writePage(page, {
      ...sidecar,
      coverage: {
        schemaVersion: 1,
        sourceFingerprint: run.state.sourceFingerprint,
        gitHead: run.state.targetGitHead,
        pageVersion: `sha256:${"f".repeat(64)}`,
      },
    });

    const resumed = requireActiveRun(
      await beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
    );

    expect(resumed.state.plan?.pages[0]?.status).toBe("pending");
  });

  test("does not promote a pending job from another run's current coverage", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    const store = new ClaimsStore(root);
    await recordRepositoryPageCompletion(
      store,
      "/openwiki/quickstart.md",
      {
        sourceFingerprint: run.state.sourceFingerprint,
        gitHead: run.state.targetGitHead,
      },
      { completedBy: OTHER_ACTOR.producerActor, completedRunId: randomUUID() },
    );

    const resumed = requireActiveRun(
      await beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
    );

    expect(resumed.state.plan?.pages[0]).toMatchObject({
      status: "pending",
    });
    expect(resumed.state.plan?.pages[0]).not.toHaveProperty("completedBy");
  });

  test("rejects a completed job whose Markdown lost its durable proof", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart");
    await writeWikiPage(root, "quickstart.md", validPage("Edited Later"));

    await expect(
      beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });

  test("accepts any pending job by id and repairs invalid frontmatter", async () => {
    const root = await createRepository(["second.md"]);
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh quickstart.",
        },
        {
          path: "/openwiki/second.md",
          title: "Second",
          purpose: "Refresh the second page.",
        },
      ],
    });
    const jobs = run.state.plan?.pages ?? [];

    // Queue order is a resume discipline, not an ownership rule: a worker may
    // complete the later job while the earlier one is still owned elsewhere.
    await run.backend.write(jobs[1].path, validPage("Second"));
    await expect(
      submitRepositoryPage(run, {
        jobId: jobs[1].id,
        claims: [
          {
            statement: "The repository has a README.",
            evidence: [{ resource: "repo://README.md#L1-L1" }],
          },
        ],
      }),
    ).resolves.toMatchObject({ status: "complete", remaining: 1 });
    expect(run.state.plan?.pages.map(({ status }) => status)).toEqual([
      "pending",
      "complete",
    ]);
    await expect(
      submitRepositoryPage(run, { jobId: randomUUID(), claims: [] }),
    ).rejects.toThrow("Unknown OpenWiki page job");

    await run.backend.write(jobs[0].path, "# Missing frontmatter\n");
    await expect(
      submitRepositoryPage(run, {
        jobId: jobs[0].id,
        claims: [
          {
            statement: "The repository has a README.",
            evidence: [{ resource: "repo://README.md#L1-L1" }],
          },
        ],
      }),
    ).resolves.toMatchObject({ status: "complete" });
    const repaired = await readFile(
      path.join(root, jobs[0].path.replace(/^\//u, "")),
      "utf8",
    );
    expect(validateOkfFrontmatter(repaired)).toEqual({ valid: true });
    expect(repaired).toContain("# Missing frontmatter");
  });

  test("hands out distinct pending jobs to concurrent workers", async () => {
    const root = await createRepository(["second.md", "third.md"]);
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        { path: "/openwiki/quickstart.md", title: "Q", purpose: "Refresh." },
        { path: "/openwiki/second.md", title: "S", purpose: "Refresh." },
        { path: "/openwiki/third.md", title: "T", purpose: "Refresh." },
      ],
    });
    const jobs = run.state.plan?.pages ?? [];
    const claimed = new Set<string>();

    const first = await nextRepositoryPage(run, { exclude: claimed });
    if (first.status !== "pending") throw new Error("Expected first job.");
    claimed.add(first.job.id);
    const second = await nextRepositoryPage(run, { exclude: claimed });
    if (second.status !== "pending") throw new Error("Expected second job.");
    claimed.add(second.job.id);
    const third = await nextRepositoryPage(run, { exclude: claimed });
    if (third.status !== "pending") throw new Error("Expected third job.");
    claimed.add(third.job.id);

    expect(new Set([first.job.id, second.job.id, third.job.id]).size).toBe(3);
    expect(claimed).toEqual(new Set(jobs.map(({ id }) => id)));
    await expect(
      nextRepositoryPage(run, { exclude: claimed }),
    ).resolves.toEqual({ status: "complete" });
    // Without an exclusion list the queue still reports its first pending job.
    await expect(nextRepositoryPage(run)).resolves.toMatchObject({
      status: "pending",
      job: { id: jobs[0].id },
    });
  });

  test("serializes concurrent page submissions into one durable checkpoint", async () => {
    const root = await createRepository(["second.md", "third.md"]);
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        { path: "/openwiki/quickstart.md", title: "Q", purpose: "Refresh." },
        { path: "/openwiki/second.md", title: "S", purpose: "Refresh." },
        { path: "/openwiki/third.md", title: "T", purpose: "Refresh." },
      ],
    });
    const jobs = run.state.plan?.pages ?? [];
    for (const job of jobs) {
      await run.backend.write(job.path, validPage(job.title));
    }

    const results = await Promise.all(
      jobs.map((job, index) =>
        submitRepositoryPage(run, {
          jobId: job.id,
          claims: [
            {
              statement: `Statement ${index} about the README.`,
              evidence: [{ resource: "repo://README.md#L1-L1" }],
            },
          ],
        }),
      ),
    );

    expect(results.map(({ status }) => status)).toEqual([
      "complete",
      "complete",
      "complete",
    ]);
    expect(results.map(({ remaining }) => remaining).sort()).toEqual([0, 1, 2]);
    expect(run.state.plan?.pages.map(({ status }) => status)).toEqual([
      "complete",
      "complete",
      "complete",
    ]);
    expect(
      (await readRepositoryRunState(root))?.plan?.pages.map(
        ({ status }) => status,
      ),
    ).toEqual(["complete", "complete", "complete"]);
    const manifest = await readCoverage(root);
    for (const job of jobs) {
      expect(manifest.pages[job.path]).toMatchObject({
        completedRunId: run.state.runId,
        completedBy: ACTOR.producerActor,
      });
      const persisted = await new ClaimsStore(root).loadPage(job.path);
      expect(persisted?.claims.map(({ statement }) => statement)).toEqual([
        `Statement ${jobs.indexOf(job)} about the README.`,
      ]);
    }
    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
    });
  });

  test("leaves another pending job's page and sidecar untouched on submit", async () => {
    const root = await createRepository(["second.md"]);
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        { path: "/openwiki/quickstart.md", title: "Q", purpose: "Refresh." },
        { path: "/openwiki/second.md", title: "S", purpose: "Refresh." },
      ],
    });
    const jobs = run.state.plan?.pages ?? [];
    const headJob = jobs.find(({ path }) => path === "/openwiki/second.md");
    const tailJob = jobs.find(({ path }) => path === "/openwiki/quickstart.md");
    if (!headJob || !tailJob) throw new Error("Expected both plan jobs.");

    // A concurrent worker owns quickstart and has written partial content.
    const partial = "---\ntype: Guide\ntitle: Partial\n---\n\n# Half written\n";
    await run.backend.write(tailJob.path, partial);
    const sidecarPath = path.join(
      root,
      "openwiki",
      ".claims",
      "quickstart.json",
    );
    const sidecarBefore = await readFile(sidecarPath, "utf8");

    await run.backend.write(headJob.path, validPage("Second"));
    await submitRepositoryPage(run, {
      jobId: headJob.id,
      claims: [
        {
          statement: "The repository has a README.",
          evidence: [{ resource: "repo://README.md#L1-L1" }],
        },
      ],
    });

    // Neither the in-flight Markdown nor its sidecar was restamped by the
    // sibling's finalization; only the submitting page became durable.
    await expect(
      readFile(path.join(root, "openwiki", "quickstart.md"), "utf8"),
    ).resolves.toBe(partial);
    await expect(readFile(sidecarPath, "utf8")).resolves.toBe(sidecarBefore);
    expect(run.state.plan?.pages.map(({ status }) => status)).toEqual([
      "complete",
      "pending",
    ]);
  });

  test("skips one owned job while another worker completes its own", async () => {
    const root = await createRepository(["second.md"]);
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        { path: "/openwiki/quickstart.md", title: "Q", purpose: "Refresh." },
        { path: "/openwiki/second.md", title: "S", purpose: "Refresh." },
      ],
    });
    // The plan sorts quickstart last, so it is the non-head job here.
    const jobs = run.state.plan?.pages ?? [];
    const headJob = jobs.find(({ path }) => path === "/openwiki/second.md");
    const tailJob = jobs.find(({ path }) => path === "/openwiki/quickstart.md");
    if (!headJob || !tailJob) throw new Error("Expected both plan jobs.");
    expect(jobs.map(({ id }) => id)).toEqual([headJob.id, tailJob.id]);
    const original = await readFile(
      path.join(root, "openwiki", "quickstart.md"),
      "utf8",
    );

    // Both workers snapshot before starting; the tail job is not the queue
    // head, which the positional model used to reject.
    const headSnapshot = await captureRepositoryPageSnapshot(run, headJob.id);
    const tailSnapshot = await captureRepositoryPageSnapshot(run, tailJob.id);
    expect(headSnapshot.jobId).toBe(headJob.id);
    expect(tailSnapshot.jobId).toBe(tailJob.id);

    await run.backend.write(tailJob.path, "# Partial worker output\n");
    await run.backend.write(headJob.path, validPage("Second"));
    await Promise.all([
      skipRepositoryPage(run, tailSnapshot),
      submitRepositoryPage(run, {
        jobId: headJob.id,
        claims: [
          {
            statement: "The repository has a README.",
            evidence: [{ resource: "repo://README.md#L1-L1" }],
          },
        ],
      }),
    ]);

    expect(run.state.plan?.pages.map(({ status }) => status)).toEqual([
      "complete",
      "skipped",
    ]);
    expect(
      (await readRepositoryRunState(root))?.plan?.pages.map(
        ({ status }) => status,
      ),
    ).toEqual(["complete", "skipped"]);
    await expect(
      readFile(path.join(root, "openwiki", "quickstart.md"), "utf8"),
    ).resolves.toBe(original);
    await expect(skipRepositoryPage(run, tailSnapshot)).rejects.toThrow(
      "no longer owns a pending job",
    );
    await expect(
      finishRepositoryRun(run, { skippedPageSnapshots: [tailSnapshot] }),
    ).resolves.toEqual({ status: "complete" });
  });
});

describe("finishRepositoryRun", () => {
  test("only restamps pages a disjoint run actually regenerated", async () => {
    const root = await createRepository(["second.md"]);

    const first = await beginForcedUpdate(root);
    await submitRepositoryPlan(first, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    await completeCurrentPage(first, "Quickstart at run 1");
    await finishRepositoryRun(first);
    const quickstartAfterFirst = (await readCoverage(root)).pages[
      "/openwiki/quickstart.md"
    ];
    expect(quickstartAfterFirst).toBeDefined();

    // A disjoint run touching a different, unrelated page must not restamp
    // the page the first run already finished. Add a file quickstart.md
    // does not cite so the whole-repo sourceFingerprint changes without
    // dragging quickstart.md's own job back into this run's plan.
    await writeFile(path.join(root, "NOTES.md"), "# Notes\n", "utf8");
    await git(root, ["add", "NOTES.md"]);
    await git(root, ["commit", "--quiet", "-m", "unrelated source change"]);
    const second = await beginForcedUpdate(root);
    await submitRepositoryPlan(second, {
      pages: [
        {
          path: "/openwiki/second.md",
          title: "Second",
          purpose: "Refresh the secondary guide.",
        },
      ],
    });
    await completeCurrentPage(second, "Second at run 2");
    await finishRepositoryRun(second);

    const manifestAfterSecond = await readCoverage(root);
    expect(manifestAfterSecond.pages["/openwiki/quickstart.md"]).toEqual(
      quickstartAfterFirst,
    );
    expect(
      manifestAfterSecond.pages["/openwiki/second.md"]?.sourceFingerprint,
    ).toBe(second.state.sourceFingerprint);
    expect(
      manifestAfterSecond.pages["/openwiki/second.md"]?.sourceFingerprint,
    ).not.toBe(quickstartAfterFirst.sourceFingerprint);
  });

  test("surfaces frontmatter signals as a run-completion text event", async () => {
    const root = await createRepository();
    // No OKF front matter at all: the deterministic finalize pass migrates
    // this page and stamps it `openwiki_generated: true`, in addition to the
    // baseline `quickstart.md` page (from `createRepository`/`validPage`)
    // that already has no `description`. Both should be reported.
    await writeWikiPage(root, "legacy.md", "# Legacy\n\nBody.\n");
    await git(root, ["add", "."]);
    await git(root, ["commit", "--quiet", "-m", "add legacy page"]);

    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart");

    const events: OpenWikiRunEvent[] = [];
    await finishRepositoryRun(run, { onEvent: (event) => events.push(event) });

    const reportText = events
      .filter((event) => event.type === "text")
      .map((event) => event.text)
      .find((text) => text.includes("openwiki_generated"));

    expect(reportText).toBeDefined();
    expect(reportText).toContain("legacy.md");
    expect(reportText).toContain("no description yet");
    expect(reportText).toContain("quickstart.md");
  });

  test("refreshes Claims and manifest hashes when only a legacy link changes outside the plan", async () => {
    const root = await createRepository(["a/b/legacy.md"]);
    const page = "/openwiki/a/b/legacy.md";
    const store = new ClaimsStore(root);
    await writeWikiPage(
      root,
      "a/b/legacy.md",
      `${validPage("Legacy")}\n[Readme](/README.md)\n`,
    );
    const before = await store.hashPage(page);
    await store.writePage(page, {
      schemaVersion: 1,
      pageVersion: before,
      claims: [],
      verification: { by: "openwiki/test", at: STARTED_AT },
    });
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh.",
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart");
    await finishRepositoryRun(run);

    const version = await store.hashPage(page);
    expect(version).not.toBe(before);
    const markdown = await readFile(path.join(root, page), "utf8");
    expect(markdown).toContain("[Readme](../../../README.md)");
    expect(markdown).not.toContain("openwiki: broken internal link");
    expect((await store.loadPage(page))?.pageVersion).toBe(version);
    expect((await readCoverage(root)).pages[page]?.pageVersion).toBe(version);
  });

  test("refreshes an untouched page version changed by finalization", async () => {
    const root = await createRepository();

    const first = await beginForcedUpdate(root);
    await submitRepositoryPlan(first, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the entry point.",
        },
      ],
    });
    const next = await nextRepositoryPage(first);
    if (next.status !== "pending") throw new Error("Expected a pending job.");
    const write = await first.backend.write(
      next.job.path,
      `${validPage("Quickstart at run 1")}\n[README](repo://README.md#L1) [Second](/openwiki/second.md)\n`,
    );
    if (write.error) throw new Error(write.error);
    await submitRepositoryPage(first, {
      jobId: next.job.id,
      claims: [
        {
          statement: "The repository has a README.",
          evidence: [{ resource: "repo://README.md#L1-L1" }],
        },
      ],
    });
    await finishRepositoryRun(first);

    const quickstartAfterFirst = (await readCoverage(root)).pages[
      "/openwiki/quickstart.md"
    ];
    const store = new ClaimsStore(root);
    const version = await store.hashPage(next.job.path);
    expect(quickstartAfterFirst.pageVersion).toBe(version);
    const sidecar = await store.loadPage(next.job.path);
    expect(sidecar?.pageVersion).toBe(version);
    expect(sidecar?.claims[0].evidence[0].resource).toBe(
      "repo://README.md#L1-L1",
    );
    const markdown = await readFile(path.join(root, next.job.path), "utf8");
    expect(markdown).toContain("[README](../README.md#L1) [Second](second.md)");
    expect(markdown).toContain("openwiki: broken internal link [second.md]");

    await writeFile(path.join(root, "NOTES.md"), "# Notes\n", "utf8");
    await git(root, ["add", "NOTES.md"]);
    await git(root, ["commit", "--quiet", "-m", "unrelated source change"]);
    const second = await beginForcedUpdate(root);
    await submitRepositoryPlan(second, {
      pages: [
        {
          path: "/openwiki/second.md",
          title: "Second",
          purpose: "Add the linked guide.",
        },
      ],
    });
    await completeCurrentPage(second, "Second at run 2");
    await finishRepositoryRun(second);

    const quickstartAfterSecond = (await readCoverage(root)).pages[
      "/openwiki/quickstart.md"
    ];
    expect(
      await readFile(path.join(root, "openwiki/quickstart.md"), "utf8"),
    ).not.toContain("openwiki: broken internal link");
    expect(quickstartAfterSecond).toMatchObject({
      gitHead: quickstartAfterFirst.gitHead,
      sourceFingerprint: quickstartAfterFirst.sourceFingerprint,
    });
    expect(quickstartAfterSecond?.pageVersion).not.toBe(
      quickstartAfterFirst.pageVersion,
    );
    expect(quickstartAfterSecond?.pageVersion).toBe(
      await new ClaimsStore(root).hashPage("/openwiki/quickstart.md"),
    );
  });

  test("preserves per-page provenance across producer handoffs", async () => {
    const root = await createRepository(["second.md"]);
    const first = await beginForcedUpdate(root);
    await submitRepositoryPlan(first, {
      pages: [
        {
          path: "/openwiki/second.md",
          title: "Second",
          purpose: "Refresh the secondary guide.",
        },
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the repository entry point.",
        },
      ],
    });
    await completeCurrentPage(first, "Second");

    const second = requireActiveRun(
      await beginRepositoryRun({
        root,
        mode: "update",
        actor: OTHER_ACTOR,
      }),
    );
    expect(second.state.plan?.pages[0]).toMatchObject({
      path: "/openwiki/second.md",
      status: "complete",
      completedBy: ACTOR.producerActor,
    });
    await completeCurrentPage(second, "Quickstart Updated");
    await finishRepositoryRun(second);

    const secondPage = parseFrontmatterFields(
      await readFile(path.join(root, "openwiki", "second.md"), "utf8"),
    );
    const quickstart = parseFrontmatterFields(
      await readFile(path.join(root, "openwiki", "quickstart.md"), "utf8"),
    );
    expect(secondPage?.generated).toMatchObject({ by: ACTOR.producerActor });
    expect(quickstart?.generated).toMatchObject({
      by: OTHER_ACTOR.producerActor,
    });
    await expect(readCoverage(root)).resolves.toMatchObject({
      pages: {
        "/openwiki/second.md": { completedBy: ACTOR.producerActor },
        "/openwiki/quickstart.md": {
          completedBy: OTHER_ACTOR.producerActor,
        },
      },
    });
  });

  test("completes init with canonical bytes and final Claims durable", async () => {
    const root = await createRepository(["old.md"]);
    const result = await beginRepositoryRun({
      root,
      mode: "init",
      planningContext: "Document the public repository entry point.",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const run = requireActiveRun(result);
    expect(run.state.initialPages).toEqual([]);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Document the repository entry point.",
          instructions: ["Preserve the public context."],
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart", false);

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
    });

    expect(await readRepositoryRunState(root)).toBeNull();
    await expect(
      readFile(path.join(root, "openwiki", "old.md"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    const store = new ClaimsStore(root);
    const markdown = await readFile(
      path.join(root, "openwiki", "quickstart.md"),
      "utf8",
    );
    expect(markdown).toMatch(/[^\n]\n$/u);
    expect(markdown).toContain(
      `generated: { by: "${ACTOR.producerActor}", at: "${STARTED_AT}" }`,
    );
    const sidecar = await store.loadPage("/openwiki/quickstart.md");
    expect(sidecar?.pageVersion).toBe(
      await store.hashPage("/openwiki/quickstart.md"),
    );
    expect(sidecar?.verification).toEqual({
      by: OPENWIKI_PRODUCER_ACTOR,
      at: STARTED_AT,
    });
    const fields = parseFrontmatterFields(markdown);
    expect(fields?.verified).toContainEqual({
      by: OPENWIKI_PRODUCER_ACTOR,
      at: STARTED_AT,
    });
    expect(fields?.generated).toEqual({
      by: ACTOR.producerActor,
      at: STARTED_AT,
    });
    expect(fields?.sources).toEqual([
      expect.objectContaining({ resource: "repo://README.md" }),
    ]);
    await expect(
      readRepositoryLastUpdate(root, new RepositoryWikiPaths("openwiki")),
    ).resolves.toMatchObject({ status: "complete", model: "test-model" });
    await expectNoSharedCoverage(root);
  });

  test("finishes with multiline generated metadata instead of corrupting verification", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh quickstart.",
        },
      ],
    });
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") throw new Error("Expected page job.");
    await run.backend.write(
      next.job.path,
      '---\ntype: Guide\ntitle: Quickstart\ngenerated:\n  by: openwiki/0.4.0\n  at: "2026-08-23T12:00:00.000Z"\n---\n\n# Quickstart\n\nUpdated.\n',
    );
    await submitRepositoryPage(run, {
      jobId: next.job.id,
      claims: [
        {
          statement: "The repository has a README.",
          evidence: [{ resource: "repo://README.md#L1-L1" }],
        },
      ],
    });

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
    });

    const content = await readFile(
      path.join(root, "openwiki", "quickstart.md"),
      "utf8",
    );
    expect(parseFrontmatterFields(content)).toMatchObject({
      generated: { by: ACTOR.producerActor, at: STARTED_AT },
      verified: [{ by: OPENWIKI_PRODUCER_ACTOR, at: STARTED_AT }],
    });
  });

  test("finishes after deterministically degrading every invalid optional OKF family", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh quickstart.",
        },
      ],
    });
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") throw new Error("Expected page job.");
    await run.backend.write(
      next.job.path,
      "---\ntype: Guide\ntitle: 9\ndescription: []\nresource: {}\ntimestamp: []\ntags: [docs, 7]\ngenerated: someday\nverified: [{at: someday}]\nsources: [{id: missing-resource}]\nstatus: reviewed\nstale_after: later\nproducer_extension: keep\n---\n\n# Quickstart\n\nUpdated.\n",
    );
    await submitRepositoryPage(run, {
      jobId: next.job.id,
      claims: [
        {
          statement: "The repository has a README.",
          evidence: [{ resource: "repo://README.md#L1-L1" }],
        },
      ],
    });

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
    });

    const content = await readFile(
      path.join(root, "openwiki", "quickstart.md"),
      "utf8",
    );
    const fields = parseFrontmatterFields(content);
    expect(validateOkfFrontmatter(content)).toEqual({ valid: true });
    expect(fields).toMatchObject({
      generated: { by: ACTOR.producerActor, at: STARTED_AT },
      producer_extension: "keep",
      sources: [expect.objectContaining({ resource: "repo://README.md" })],
      status: "reviewed",
      tags: ["docs"],
      title: "Quickstart",
      type: "Guide",
      verified: [{ by: OPENWIKI_PRODUCER_ACTOR, at: STARTED_AT }],
    });
    for (const field of [
      "description",
      "resource",
      "timestamp",
      "stale_after",
    ]) {
      expect(fields).not.toHaveProperty(field);
    }
  });

  test("finalizes completed work once without advancing a drifted source", async () => {
    const root = await createRepository(["pre-existing.md"]);
    const run = await beginForcedUpdate(root, "Plan A context");
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/new-page.md",
          title: "New Page",
          purpose: "Document new work.",
        },
      ],
    });
    await completeCurrentPage(run, "New Page");
    await writeFile(
      path.join(root, "README.md"),
      "# Repository\nSource changed.\n",
      "utf8",
    );

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
      sourceChanged: true,
    });
    expect(await readRepositoryRunState(root)).toBeNull();

    await expect(
      readFile(path.join(root, "openwiki", "new-page.md"), "utf8"),
    ).resolves.toContain("# New Page");
    await expect(
      readFile(path.join(root, "openwiki", "pre-existing.md"), "utf8"),
    ).resolves.toContain("# pre-existing");
    await expectNoSharedCoverage(root);
    const manifest = await readCoverage(root);
    // Only the page this run actually regenerated is restamped with this
    // run's checkpoint; untouched pages keep their pre-existing seeded
    // baseline coverage (gitHead only, no sourceFingerprint).
    expect(manifest.pages["/openwiki/new-page.md"]).toMatchObject({
      gitHead: run.state.targetGitHead,
      sourceFingerprint: run.state.sourceFingerprint,
    });
    for (const page of [
      "/openwiki/quickstart.md",
      "/openwiki/pre-existing.md",
    ]) {
      expect(manifest.pages[page]?.sourceFingerprint).toBeUndefined();
    }
  });

  test("keeps finalized work resumable when run-state removal fails after source drift", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, { pages: [] });
    await writeFile(
      path.join(root, "README.md"),
      "# Repository\nSource changed.\n",
      "utf8",
    );
    failureHarness.stateRemovals = 1;

    await expect(finishRepositoryRun(run)).rejects.toThrow(
      "injected run-state removal failure",
    );
    expect((await readRepositoryRunState(root))?.plan).toBeDefined();

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
      sourceChanged: true,
    });
    expect(await readRepositoryRunState(root)).toBeNull();
  });

  test("rechecks source after deterministic finalization before completion", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, { pages: [] });
    const finalizeClaims = run.claimsRuntime.finalize.bind(run.claimsRuntime);
    vi.spyOn(run.claimsRuntime, "finalize").mockImplementation(async (at) => {
      await finalizeClaims(at);
      await writeFile(
        path.join(root, "README.md"),
        "# Repository\nChanged during finish.\n",
        "utf8",
      );
    });

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
      sourceChanged: true,
    });
    expect(await readRepositoryRunState(root)).toBeNull();
    await expectNoSharedCoverage(root);
  });

  test("retains original page coverage when source drifts during init", async () => {
    const root = await createRepository();
    await rm(path.join(root, "openwiki", ".last-update.json"));
    const run = requireActiveRun(
      await beginRepositoryRun({ root, mode: "init", actor: ACTOR }),
    );
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Document the repository entry point.",
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart");
    await writeFile(
      path.join(root, "README.md"),
      "# Repository\nSource changed during init.\n",
      "utf8",
    );

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
      sourceChanged: true,
    });

    await expectNoSharedCoverage(root);
    expect(
      (await readCoverage(root)).pages["/openwiki/quickstart.md"],
    ).toMatchObject({
      gitHead: run.state.targetGitHead,
      sourceFingerprint: run.state.sourceFingerprint,
    });
    expect(await getUpdateNoopStatus(root)).toMatchObject({
      shouldSkip: false,
    });
  });

  test("applies explicit existing-page deletions with Claims cleanup", async () => {
    const root = await createRepository(["delete-me.md", "keep-me.md"]);
    const keptBefore = await readFile(
      path.join(root, "openwiki", "keep-me.md"),
      "utf8",
    );
    const store = new ClaimsStore(root);
    await store.writePage("/openwiki/delete-me.md", {
      schemaVersion: 1,
      pageVersion: await store.hashPage("/openwiki/delete-me.md"),
      claims: [],
    });
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [],
      deletePages: ["/openwiki/delete-me.md"],
    });

    await finishRepositoryRun(run);

    await expect(
      readFile(path.join(root, "openwiki", "delete-me.md"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await expect(store.loadPage("/openwiki/delete-me.md")).resolves.toBeNull();
    await expect(
      readFile(path.join(root, "openwiki", "keep-me.md"), "utf8"),
    ).resolves.toBe(keptBefore);
    const manifest = await readCoverage(root);
    expect(manifest.pages).not.toHaveProperty("/openwiki/delete-me.md");
    expect(manifest.pages).toHaveProperty("/openwiki/keep-me.md");
    expect(manifest.pages).toHaveProperty("/openwiki/quickstart.md");
    // Neither surviving page was regenerated by this run (it only deleted a
    // page), so both keep their pre-existing seeded baseline coverage
    // (gitHead only, no sourceFingerprint) instead of being restamped with
    // this run's own checkpoint.
    expect(
      Object.values(manifest.pages).every(
        (entry) => entry.sourceFingerprint === undefined,
      ),
    ).toBe(true);
  });

  test("keeps the run resumable when coverage refresh fails", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh quickstart.",
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart");
    failureHarness.coverageRefreshes = 1;

    await expect(finishRepositoryRun(run)).rejects.toThrow(
      "injected coverage refresh failure",
    );

    await expect(readRepositoryRunState(root)).resolves.not.toBeNull();
    await expectNoSharedCoverage(root);
  });

  test("records drift when source changes during coverage finalization", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, { pages: [] });
    coverageRefreshRoot = root;
    failureHarness.sourceMutationsAfterCoverageRefresh = 1;

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
      sourceChanged: true,
    });

    await expect(readRepositoryRunState(root)).resolves.toBeNull();
    await expectNoSharedCoverage(root);
  });

  test("leaves a fully finalized run resumable when final state removal fails", async () => {
    const root = await createRepository();
    const run = await beginForcedUpdate(root);
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh quickstart.",
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart");
    failureHarness.stateRemovals = 1;

    await expect(finishRepositoryRun(run)).rejects.toThrow(
      "injected run-state removal failure",
    );
    await expect(readRepositoryRunState(root)).resolves.not.toBeNull();

    const resumed = requireActiveRun(
      await beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
    );
    expect(resumed.state.plan?.pages[0]?.status).toBe("complete");
    await expect(finishRepositoryRun(resumed)).resolves.toEqual({
      status: "complete",
    });
    expect(await readRepositoryRunState(root)).toBeNull();
  });
});

describe("update hardening", () => {
  test("creates a planned page for a new source file and completes it durably", async () => {
    const root = await createRepository();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "new-feature.ts"),
      "export const newFeature = true;\n",
      "utf8",
    );

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const run = requireActiveRun(result);
    expect(result.view).toMatchObject({
      status: "active",
      changedPaths: ["src/new-feature.ts"],
    });
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/new-feature.md",
          title: "New Feature",
          purpose: "Document the newly added feature source.",
          seedPaths: ["src/new-feature.ts"],
        },
      ],
    });
    const next = await nextRepositoryPage(run);
    if (next.status !== "pending") {
      throw new Error("Expected the new feature page job.");
    }
    expect(next.job).toMatchObject({
      path: "/openwiki/new-feature.md",
      existing: false,
      seedPaths: ["src/new-feature.ts"],
    });
    await run.backend.write(next.job.path, validPage("New Feature"));
    await submitRepositoryPage(run, {
      jobId: next.job.id,
      claims: [
        {
          statement: "The repository exports a new feature flag.",
          evidence: [{ resource: "repo://src/new-feature.ts#L1-L1" }],
        },
      ],
    });

    await expect(finishRepositoryRun(run)).resolves.toEqual({
      status: "complete",
    });
    await expect(
      readFile(path.join(root, "openwiki", "new-feature.md"), "utf8"),
    ).resolves.toContain("# New Feature");
    await expect(
      new ClaimsStore(root).loadPage("/openwiki/new-feature.md"),
    ).resolves.toMatchObject({
      claims: [
        expect.objectContaining({
          statement: "The repository exports a new feature flag.",
        }),
      ],
    });
  });

  test("queues the owning page when deleted source makes a Claim unresolved", async () => {
    const root = await createRepository();
    const store = new ClaimsStore(root);
    await store.writePage("/openwiki/quickstart.md", {
      schemaVersion: 1,
      pageVersion: await store.hashPage("/openwiki/quickstart.md"),
      claims: [
        {
          id: "claim_deleted_source",
          statement: "The repository has a README.",
          evidence: [
            {
              resource: "repo://README.md",
              version: "repo-file-v1:sha256:previous",
            },
          ],
        },
      ],
    });
    await rm(path.join(root, "README.md"));

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const run = requireActiveRun(result);
    expect(result.view).toMatchObject({
      changedPaths: ["README.md"],
      claimIssues: [
        {
          page: "/openwiki/quickstart.md",
          claimId: "claim_deleted_source",
          kind: "unresolved",
          resources: ["repo://README.md"],
        },
      ],
    });

    await expect(submitRepositoryPlan(run, { pages: [] })).resolves.toEqual({
      status: "accepted",
      totalPages: 1,
    });
    expect(run.state.plan?.pages).toEqual([
      expect.objectContaining({
        path: "/openwiki/quickstart.md",
        seedPaths: ["README.md"],
        status: "pending",
      }),
    ]);
  });

  test("adds every existing factual page to a language-change rewrite queue", async () => {
    const root = await createRepository(["architecture.md"]);

    const result = await beginRepositoryRun({
      root,
      mode: "update",
      language: "fr",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const run = requireActiveRun(result);
    expect(result.view).toMatchObject({
      status: "active",
      language: "fr",
      languageChanged: true,
    });
    await expect(submitRepositoryPlan(run, { pages: [] })).resolves.toEqual({
      status: "accepted",
      totalPages: 2,
    });
    expect(run.state.plan?.pages.map(({ path: page }) => page)).toEqual([
      "/openwiki/architecture.md",
      "/openwiki/quickstart.md",
    ]);
    expect(
      run.state.plan?.pages.every(({ purpose }) =>
        purpose.includes("target language"),
      ),
    ).toBe(true);

    await completeCurrentPage(run, "Architecture");
    await completeCurrentPage(run, "Quickstart");
    await finishRepositoryRun(run);

    await expect(
      readRepositoryLastUpdate(root, new RepositoryWikiPaths("openwiki")),
    ).resolves.toMatchObject({ status: "complete", language: "fr" });
    await expectNoSharedCoverage(root);
  });

  test("leaves an unaffected page byte-for-byte unchanged", async () => {
    const root = await createRepository(["unaffected.md"]);
    const unaffectedPath = path.join(root, "openwiki", "unaffected.md");
    const before = await readFile(unaffectedPath, "utf8");
    await writeFile(
      path.join(root, "README.md"),
      "# Repository\n\nUpdated source context.\n",
      "utf8",
    );
    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
      now: () => new Date(STARTED_AT),
    });
    const run = requireActiveRun(result);
    expect(result.view).toMatchObject({ changedPaths: ["README.md"] });
    await submitRepositoryPlan(run, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh only the repository entry point.",
        },
      ],
    });
    await completeCurrentPage(run, "Quickstart");
    await finishRepositoryRun(run);

    await expect(readFile(unaffectedPath, "utf8")).resolves.toBe(before);
  });

  test("finishes a focused update without changing unrelated stale Claims", async () => {
    const root = await createRepository(["unrelated.md"]);
    const unrelatedPath = path.join(root, "openwiki", "unrelated.md");
    await writeFile(
      unrelatedPath,
      (await readFile(unrelatedPath, "utf8")).replace(
        "---\n",
        "---\nverified:\n  - by: openwiki/0.7.0\n    at: 2026-08-23T12:00:00.000Z\n",
      ),
      "utf8",
    );
    const store = new ClaimsStore(root);
    await store.writePage("/openwiki/unrelated.md", {
      schemaVersion: 1,
      pageVersion: await store.hashPage("/openwiki/unrelated.md"),
      claims: [
        {
          id: "claim_unrelated",
          statement: "The repository has a README.",
          evidence: [
            {
              resource: "repo://README.md",
              version: "repo-file-v1:sha256:outdated",
            },
          ],
        },
      ],
    });
    const sidecarPath = path.join(
      root,
      "openwiki",
      ".claims",
      "unrelated.json",
    );
    const beforePage = await readFile(unrelatedPath, "utf8");
    const beforeClaims = await readFile(sidecarPath, "utf8");
    const run = await beginForcedUpdate(root);
    await expect(
      submitRepositoryPlan(run, {
        pages: [
          {
            path: "/openwiki/quickstart.md",
            title: "Quickstart",
            purpose: "Refresh the entry point.",
          },
        ],
        deferUnplannedClaimIssues: true,
      }),
    ).resolves.toEqual({ status: "accepted", totalPages: 1 });
    expect(run.state.plan?.deferredClaimPages).toEqual([
      "/openwiki/unrelated.md",
    ]);
    await completeCurrentPage(run, "Quickstart");
    await finishRepositoryRun(run);
    await expect(readFile(unrelatedPath, "utf8")).resolves.toBe(beforePage);
    await expect(readFile(sidecarPath, "utf8")).resolves.toBe(beforeClaims);
    await expectNoSharedCoverage(root);
  });

  test("resumes an interrupted update from its first pending page", async () => {
    const root = await createRepository(["second.md"]);
    const initial = await beginForcedUpdate(root);
    await submitRepositoryPlan(initial, {
      pages: [
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Refresh the repository entry point.",
        },
        {
          path: "/openwiki/second.md",
          title: "Second",
          purpose: "Refresh the secondary guide.",
        },
      ],
    });
    await completeCurrentPage(initial, "Second");
    const completedJobId = initial.state.plan?.pages[0]?.id;

    const resumedResult = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
    });
    const resumed = requireActiveRun(resumedResult);
    expect(resumedResult.view).toMatchObject({
      status: "active",
      phase: "generating",
      resumed: true,
      completedPages: 1,
      totalPages: 2,
    });
    const next = await nextRepositoryPage(resumed);
    if (next.status !== "pending") {
      throw new Error("Expected the remaining quickstart job.");
    }
    expect(next.job).toMatchObject({
      path: "/openwiki/quickstart.md",
      status: "pending",
    });
    expect(next.job.id).not.toBe(completedJobId);

    await completeCurrentPage(resumed, "Quickstart");
    await expect(nextRepositoryPage(resumed)).resolves.toEqual({
      status: "complete",
    });
    await expect(finishRepositoryRun(resumed)).resolves.toEqual({
      status: "complete",
    });
  });
});

describe("coverage across Git branches", () => {
  test("merges two disjoint updates with their original source baselines", async () => {
    const root = await createRepository(["architecture.md"]);
    const main = await git(root, ["branch", "--show-current"]);
    const initial = requireActiveRun(
      await beginRepositoryRun({ root, mode: "init", actor: ACTOR }),
    );
    await submitRepositoryPlan(initial, {
      pages: [
        {
          path: "architecture.md",
          title: "Architecture",
          purpose: "Explain architecture.",
        },
        {
          path: "quickstart.md",
          title: "Quickstart",
          purpose: "Explain setup.",
        },
      ],
    });
    await completeCurrentPage(initial, "Architecture");
    await completeCurrentPage(initial, "Quickstart");
    await finishRepositoryRun(initial);
    await git(root, ["add", "openwiki"]);
    await git(root, ["commit", "-m", "establish page coverage"]);
    const base = await git(root, ["rev-parse", "HEAD"]);

    const baselines = new Map<string, { gitHead: string; branch: string }>();
    for (const [branch, page, title, other] of [
      ["architecture-update", "architecture", "Architecture", "quickstart"],
      ["quickstart-update", "quickstart", "Quickstart", "architecture"],
    ]) {
      await git(root, ["switch", "-c", branch, base]);
      const otherSidecar = path.join(
        root,
        "openwiki",
        ".claims",
        `${other}.json`,
      );
      const bytes = await readFile(otherSidecar);
      await writeFile(
        path.join(root, `${branch}.ts`),
        `export const page = "${page}";\n`,
      );
      await git(root, ["add", `${branch}.ts`]);
      await git(root, ["commit", "-m", `source for ${page}`]);
      baselines.set(page, {
        branch,
        gitHead: await git(root, ["rev-parse", "HEAD"]),
      });

      const update = requireActiveRun(
        await beginRepositoryRun({ root, mode: "update", actor: ACTOR }),
      );
      await submitRepositoryPlan(update, {
        pages: [{ path: `${page}.md`, title, purpose: `Refresh ${page}.` }],
      });
      const next = await nextRepositoryPage(update);
      if (next.status !== "pending")
        throw new Error("Expected a pending page job.");
      const statement = `The ${branch} module exports the page name.`;
      const write = await update.backend.write(
        next.job.path,
        `${validPage(title)}\n${statement}\n`,
      );
      if (write.error) throw new Error(write.error);
      await submitRepositoryPage(update, {
        jobId: next.job.id,
        claims: [
          { statement, evidence: [{ resource: `repo://${branch}.ts#L1-L1` }] },
        ],
      });
      await finishRepositoryRun(update);
      expect(await readFile(otherSidecar)).toEqual(bytes);
      await expectNoSharedCoverage(root);
      await git(root, ["add", "openwiki"]);
      await git(root, ["commit", "-m", `update ${page} coverage`]);
    }

    await git(root, ["switch", main]);
    await git(root, ["merge", "--no-edit", "architecture-update"]);
    await git(root, ["merge", "--no-edit", "quickstart-update"]);
    const freshRoot = await mkdtemp(path.join(tmpdir(), "openwiki-merged-"));
    temporaryDirectories.push(freshRoot);
    await git(root, ["clone", "--quiet", root, freshRoot]);
    await expectNoSharedCoverage(freshRoot);
    expect(await readRepositoryRunState(freshRoot)).toBeNull();
    const coverage = await readCoverage(freshRoot);
    const store = new ClaimsStore(freshRoot);
    for (const [page, { gitHead, branch }] of baselines) {
      const wikiPage = `/openwiki/${page}.md`;
      expect(coverage.pages[wikiPage]).toMatchObject({
        gitHead,
        pageVersion: await store.hashPage(wikiPage),
      });
      expect(await store.readMarkdown(wikiPage)).toContain(
        `The ${branch} module`,
      );
      expect((await store.loadPage(wikiPage))?.claims).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            evidence: [
              expect.objectContaining({
                resource: `repo://${branch}.ts#L1-L1`,
              }),
            ],
          }),
        ]),
      );
    }
    expect(await git(freshRoot, ["status", "--porcelain"])).toBe("");
  });

  test("rejects a false noop after switching branches with completed legacy metadata", async () => {
    const root = await createRepository();
    const initialBranch = await git(root, ["branch", "--show-current"]);
    await seedCurrentCoverage(root);
    await git(root, ["add", "openwiki/.claims"]);
    await git(root, ["commit", "-m", "establish page coverage"]);

    await git(root, ["switch", "-c", "source-change"]);
    await writeFile(path.join(root, "README.md"), "# Branch-specific source\n");
    await git(root, ["add", "README.md"]);
    await git(root, ["commit", "-m", "change source"]);
    const newHead = await git(root, ["rev-parse", "HEAD"]);
    const legacyPath = path.join(root, "openwiki", ".last-update.json");
    const legacy = JSON.parse(await readFile(legacyPath, "utf8")) as object;
    await writeFile(
      legacyPath,
      JSON.stringify({ ...legacy, gitHead: newHead, status: "complete" }),
    );

    await git(root, ["switch", initialBranch]);
    await git(root, ["switch", "source-change"]);
    expect(await getUpdateNoopStatus(root)).toMatchObject({
      shouldSkip: false,
    });
    const result = await beginRepositoryRun({
      root,
      mode: "update",
      actor: ACTOR,
    });
    expect(result.view).toMatchObject({
      status: "active",
      changedPaths: ["README.md"],
    });
    await expectNoSharedCoverage(root);
  });
});
