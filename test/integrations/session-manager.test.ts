import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type {
  ActiveBeginView,
  NextRepositoryPageResult,
} from "../../src/generation/repository-run.ts";
import {
  HOST_BEGIN_PATH_LIMIT,
  type HostActiveBeginView,
} from "../../src/integrations/core/begin-view.ts";
import { readRepositoryRunState } from "../../src/generation/run-state.ts";
import { HostSessionManager } from "../../src/integrations/core/session-manager.ts";

const RUN_TIMESTAMP = "2026-08-24T12:00:00.000Z";
const temporaryRoots: string[] = [];

/**
 * Creates an isolated Git repository containing one evidence file.
 *
 * @returns Absolute temporary repository root.
 */
async function createRepository(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "openwiki-session-"));
  temporaryRoots.push(root);
  execFileSync("git", ["init", "--quiet", root]);
  await writeFile(path.join(root, "README.md"), "# Repository\n", "utf8");
  execFileSync("git", ["-C", root, "add", "README.md"]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=OpenWiki Test",
    "-c",
    "user.email=openwiki@example.test",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  ]);
  return root;
}

/**
 * Creates a host manager with a deterministic lifecycle clock.
 *
 * @param host - Stable host identity for the manager.
 * @returns Validated empty host manager.
 */
function createManager(host = "codex"): HostSessionManager {
  return HostSessionManager.create({
    host,
    now: () => new Date(RUN_TIMESTAMP),
  });
}

/**
 * Renders a valid factual page for lifecycle smoke tests.
 *
 * @returns Complete OKF Markdown page.
 */
function quickstartPage(): string {
  return [
    "---",
    "type: Guide",
    "title: Quickstart",
    "description: Repository quickstart.",
    "---",
    "",
    "# Quickstart",
    "",
    "The repository is introduced by its README.",
    "",
  ].join("\n");
}

/**
 * Begins an init run and installs its required one-page plan.
 *
 * @param manager - Host manager that owns the run.
 * @param root - Absolute temporary repository root.
 * @returns Active begin view and first pending job.
 */
async function beginPlannedInit(
  manager: HostSessionManager,
  root: string,
): Promise<{ view: ActiveBeginView; page: NextRepositoryPageResult }> {
  const view = (await manager.begin({ root, mode: "init" })) as ActiveBeginView;
  await manager.submitPlan({
    runId: view.runId,
    pages: [
      {
        path: "/openwiki/quickstart.md",
        title: "Quickstart",
        purpose: "Orient repository readers.",
        seedPaths: ["README.md"],
      },
    ],
  });
  const page = (await manager.nextPage({
    runId: view.runId,
  })) as NextRepositoryPageResult;
  return { view, page };
}

/**
 * Completes and finishes the planned one-page init fixture.
 *
 * @param manager - Host manager that owns the run.
 * @param root - Absolute temporary repository root.
 * @param view - Active run view returned by begin.
 * @param page - Pending page result returned by next-page.
 */
async function completePlannedInit(
  manager: HostSessionManager,
  root: string,
  view: ActiveBeginView,
  page: NextRepositoryPageResult,
): Promise<void> {
  if (page.status !== "pending") {
    throw new Error("Expected the init fixture to contain a pending page.");
  }
  await writeFile(
    path.join(root, "openwiki/quickstart.md"),
    quickstartPage(),
    "utf8",
  );
  await manager.submitPage({
    runId: view.runId,
    jobId: page.job.id,
    claims: [
      {
        statement: "The repository is introduced by its README.",
        evidence: [{ resource: "repo://README.md#L1-L1" }],
      },
    ],
  });
  await expect(manager.nextPage({ runId: view.runId })).resolves.toEqual({
    status: "complete",
  });
  await expect(manager.finish({ runId: view.runId })).resolves.toEqual({
    status: "complete",
  });
}

/**
 * Commits all pending changes in a fixture repository.
 *
 * @param root - Absolute temporary repository root.
 * @param message - Commit message.
 */
function commitAll(root: string, message: string): void {
  execFileSync("git", ["-C", root, "add", "--all"]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=OpenWiki Test",
    "-c",
    "user.email=openwiki@example.test",
    "commit",
    "--quiet",
    "-m",
    message,
  ]);
}

/**
 * Lists paths changed since a baseline the way a host recovers them.
 *
 * @param root - Absolute temporary repository root.
 * @param baseGitHead - Window baseline reported by begin.
 * @returns Sorted changed paths outside the generated wiki, from native Git.
 */
function gitChangedPaths(
  root: string,
  baseGitHead: string | undefined,
): string[] {
  const listed = [
    ["diff", "--name-only", `${baseGitHead}..HEAD`],
    ["diff", "--name-only", "HEAD"],
    ["ls-files", "--others", "--exclude-standard"],
  ].flatMap((args) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).split(
      "\n",
    ),
  );
  return [...new Set(listed)]
    .filter((file) => file && !file.startsWith("openwiki/"))
    .sort();
}

/**
 * Creates a repository with a finished wiki and committed source drift.
 *
 * @param driftedFiles - Number of source files added after the wiki baseline.
 * @returns Absolute temporary repository root.
 */
async function createDriftedRepository(driftedFiles: number): Promise<string> {
  const root = await createRepository();
  const initializer = createManager();
  const initialized = await beginPlannedInit(initializer, root);
  await completePlannedInit(
    initializer,
    root,
    initialized.view,
    initialized.page,
  );
  commitAll(root, "generated wiki");
  await mkdir(path.join(root, "src"), { recursive: true });
  await Promise.all(
    Array.from({ length: driftedFiles }, (_, index) =>
      writeFile(
        path.join(root, `src/file-${index}.ts`),
        "export {};\n",
        "utf8",
      ),
    ),
  );
  commitAll(root, "drift");
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("HostSessionManager", () => {
  test("resumes one durable queue across different hosts", async () => {
    const root = await createRepository();
    const codex = createManager("codex");
    const started = (await codex.begin({
      root,
      mode: "init",
    })) as ActiveBeginView;
    await codex.submitPlan({
      runId: started.runId,
      pages: [
        {
          path: "/openwiki/architecture.md",
          title: "Architecture",
          purpose: "Document the repository architecture.",
          seedPaths: ["README.md"],
        },
        {
          path: "/openwiki/quickstart.md",
          title: "Quickstart",
          purpose: "Orient repository readers.",
          seedPaths: ["README.md"],
        },
      ],
    });
    const first = (await codex.nextPage({
      runId: started.runId,
    })) as NextRepositoryPageResult;
    if (first.status !== "pending") throw new Error("Expected first page.");
    await writeFile(
      path.join(root, "openwiki/architecture.md"),
      quickstartPage().replaceAll("Quickstart", "Architecture"),
      "utf8",
    );
    await codex.submitPage({
      runId: started.runId,
      jobId: first.job.id,
      claims: [
        {
          statement: "The repository is introduced by its README.",
          evidence: [{ resource: "repo://README.md#L1-L1" }],
        },
      ],
    });

    const claude = createManager("claude-code");
    const resumed = (await claude.begin({
      root,
      mode: "init",
    })) as ActiveBeginView;
    expect(resumed).toMatchObject({
      runId: started.runId,
      resumed: true,
      completedPages: 1,
      totalPages: 2,
    });
    await expect(
      claude.nextPage({ runId: resumed.runId }),
    ).resolves.toMatchObject({
      status: "pending",
      job: { path: "/openwiki/quickstart.md" },
    });
  });

  test("exposes retrieval before the ordered lifecycle tools", () => {
    expect(
      createManager()
        .tools()
        .map(({ name }) => name),
    ).toEqual([
      "openwiki_list_workspaces",
      "openwiki_list_wikis",
      "openwiki_search",
      "openwiki_read",
      "openwiki_begin",
      "openwiki_submit_plan",
      "openwiki_next_page",
      "openwiki_inspect_page_claims",
      "openwiki_submit_page",
      "openwiki_finish",
    ]);
  });

  test("searches and reads wiki sections without an active generation run", async () => {
    const root = await createRepository();
    await mkdir(path.join(root, "openwiki"), { recursive: true });
    await writeFile(
      path.join(root, "openwiki/runtime.md"),
      [
        "---",
        "type: guide",
        "title: Runtime",
        "description: Runtime startup and validation.",
        "---",
        "",
        "# Runtime",
        "",
        "## Startup validation",
        "",
        "Configuration is validated before the worker starts.",
        "",
      ].join("\n"),
      "utf8",
    );
    const tools = new Map(
      createManager()
        .tools()
        .map((tool) => [tool.name, tool]),
    );

    await expect(
      tools.get("openwiki_search")?.handle({
        root,
        query: "worker startup validation",
      }),
    ).resolves.toMatchObject({
      results: [{ ref: ["openwiki/runtime.md#startup-validation"] }],
    });
    await expect(
      tools.get("openwiki_read")?.handle({
        root,
        page: "openwiki/runtime.md",
        sections: ["startup-validation"],
      }),
    ).resolves.toEqual({
      page: "openwiki/runtime.md",
      sections: [
        {
          section: "startup-validation",
          content:
            "## Startup validation\n\nConfiguration is validated before the worker starts.",
        },
      ],
    });
    await expect(
      tools.get("openwiki_read")?.handle({
        root,
        page: "openwiki/missing.md",
        sections: ["missing"],
      }),
    ).rejects.toMatchObject({
      name: "HostIntegrationError",
      code: "invalid_input",
      message: "The requested OpenWiki page does not exist.",
    });
  });

  test("records the host version in the producer actor", async () => {
    const root = await createRepository();
    const manager = HostSessionManager.create({
      host: "claude",
      producerActor: "claude-code",
      producerVersion: () => "2.1.0",
      now: () => new Date(RUN_TIMESTAMP),
    });
    const { view, page } = await beginPlannedInit(manager, root);
    expect((await readRepositoryRunState(root))?.actor.producerActor).toBe(
      "claude-code/2.1.0",
    );

    await completePlannedInit(manager, root, view, page);
    const written = await readFile(
      path.join(root, "openwiki/quickstart.md"),
      "utf8",
    );
    expect(written).toMatch(/generated:.*by: "?claude-code\/2\.1\.0"?/u);
  });

  test.each([
    ["absent", undefined],
    ["empty", ""],
    ["not a version token", "2.1 (beta)"],
  ])(
    "leaves the producer actor unversioned when the host version is %s",
    async (_label, version) => {
      const root = await createRepository();
      const manager = HostSessionManager.create({
        host: "claude",
        producerActor: "claude-code",
        producerVersion: () => version,
        now: () => new Date(RUN_TIMESTAMP),
      });
      await manager.begin({ root, mode: "init" });
      expect((await readRepositoryRunState(root))?.actor.producerActor).toBe(
        "claude-code",
      );
    },
  );

  test("validates host and producer identities", () => {
    expect(() => HostSessionManager.create({ host: "Codex Agent" })).toThrow(
      expect.objectContaining({ code: "invalid_input" }),
    );
    expect(() =>
      HostSessionManager.create({
        host: "codex",
        producerActor: "Claude Code",
      }),
    ).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });

  test("resolves a nested path to the canonical Git root", async () => {
    const root = await createRepository();
    const nested = path.join(root, "src/nested");
    await mkdir(nested, { recursive: true });

    const view = (await createManager().begin({
      root: nested,
      mode: "init",
    })) as ActiveBeginView;

    expect(view.root).toBe(await realpath(root));
    expect(view.phase).toBe("planning");
    expect(view.wikiDirectory).toBe("openwiki");
  });

  test("returns and assigns the configured physical wiki directory", async () => {
    const root = await createRepository();
    await writeFile(
      path.join(root, ".openwiki.json"),
      '{"wikiDirectory":"docs"}\n',
      "utf8",
    );
    const manager = createManager();
    const view = (await manager.begin({
      root,
      mode: "init",
    })) as ActiveBeginView;

    expect(view.wikiDirectory).toBe("docs");
    await manager.submitPlan({
      runId: view.runId,
      pages: [
        {
          path: "/docs/quickstart.md",
          title: "Quickstart",
          purpose: "Orient repository readers.",
          seedPaths: ["README.md"],
        },
      ],
    });
    await expect(
      manager.nextPage({ runId: view.runId }),
    ).resolves.toMatchObject({
      status: "pending",
      job: { path: "/docs/quickstart.md" },
    });
  });

  test("persists an explicitly requested custom wiki directory", async () => {
    const root = await createRepository();
    const view = (await createManager().begin({
      root,
      mode: "init",
      wikiDirectory: "docs/wiki",
    })) as ActiveBeginView;

    expect(view.wikiDirectory).toBe("docs/wiki");
    await expect(
      readFile(path.join(root, ".openwiki.json"), "utf8"),
    ).resolves.toBe('{\n  "wikiDirectory": "docs/wiki"\n}\n');
  });

  test("rejects a requested directory that conflicts with configuration", async () => {
    const root = await createRepository();
    await writeFile(
      path.join(root, ".openwiki.json"),
      '{"wikiDirectory":"docs"}\n',
      "utf8",
    );

    try {
      await createManager().begin({
        root,
        mode: "init",
        wikiDirectory: "wiki",
      });
      throw new Error("Expected the conflicting directory to be rejected.");
    } catch (error) {
      expect(error).toMatchObject({
        name: "HostIntegrationError",
        code: "invalid_input",
      });
      if (!(error instanceof Error)) throw error;
      expect(error.message).toContain(
        "Moving a repository wiki is not supported",
      );
    }
  });

  test("does not persist a directory when another wiki run is active", async () => {
    const root = await createRepository();
    const manager = createManager();
    await manager.begin({ root, mode: "init" });

    try {
      await manager.begin({ root, mode: "init", wikiDirectory: "docs" });
      throw new Error("Expected the active directory change to be rejected.");
    } catch (error) {
      expect(error).toMatchObject({
        name: "HostIntegrationError",
        code: "invalid_state",
      });
      if (!(error instanceof Error)) throw error;
      expect(error.message).toContain("finish it before selecting");
    }
    await expect(
      readFile(path.join(root, ".openwiki.json"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("does not persist a directory for an invalid language request", async () => {
    const root = await createRepository();

    await expect(
      createManager().begin({
        root,
        mode: "init",
        wikiDirectory: "docs",
        language: "Korean",
      }),
    ).rejects.toMatchObject({
      name: "HostIntegrationError",
      code: "invalid_input",
    });
    await expect(
      readFile(path.join(root, ".openwiki.json"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("rejects an unsafe requested directory before persistence", async () => {
    const root = await createRepository();

    await expect(
      createManager().begin({
        root,
        mode: "init",
        wikiDirectory: "../docs",
      }),
    ).rejects.toMatchObject({
      name: "HostIntegrationError",
      code: "invalid_input",
    });
    await expect(
      readFile(path.join(root, ".openwiki.json"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("requires the exact active run ID", async () => {
    const root = await createRepository();
    const manager = createManager();
    const view = (await manager.begin({
      root,
      mode: "init",
    })) as ActiveBeginView;

    await expect(
      manager.nextPage({ runId: "123e4567-e89b-42d3-a456-426614174000" }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    await expect(manager.nextPage({ runId: view.runId })).rejects.toMatchObject(
      { code: "invalid_state" },
    );
  });

  test("maps begin conflicts and retains the prior active run", async () => {
    const root = await createRepository();
    const manager = createManager();
    const view = (await manager.begin({
      root,
      mode: "init",
    })) as ActiveBeginView;

    await expect(manager.begin({ root, mode: "update" })).rejects.toMatchObject(
      {
        name: "HostIntegrationError",
        code: "conflict",
      },
    );
    await expect(manager.nextPage({ runId: view.runId })).rejects.toMatchObject(
      { code: "invalid_state" },
    );
  });

  test("rejects overlapping lifecycle operations and releases the guard", async () => {
    const root = await createRepository();
    const manager = createManager();
    const first = manager.begin({ root, mode: "init" });

    await expect(manager.begin({ root, mode: "update" })).rejects.toMatchObject(
      {
        code: "invalid_state",
        message: "Another OpenWiki lifecycle operation is already in progress.",
      },
    );
    const view = (await first) as ActiveBeginView;
    await expect(manager.nextPage({ runId: view.runId })).rejects.toMatchObject(
      { code: "invalid_state" },
    );
  });

  test("maps repository lifecycle failures to bounded host errors", async () => {
    const root = await createRepository();
    const manager = createManager();
    const { view } = await beginPlannedInit(manager, root);

    await expect(
      manager.submitPage({
        runId: view.runId,
        jobId: "123e4567-e89b-42d3-a456-426614174000",
        claims: [
          {
            statement: "The repository has a README.",
            evidence: [{ resource: "repo://README.md#L1-L1" }],
          },
        ],
      }),
    ).rejects.toMatchObject({
      name: "HostIntegrationError",
      code: "invalid_input",
      message: "Unknown OpenWiki page job.",
    });
  });

  test("retains active state after finish fails", async () => {
    const root = await createRepository();
    const manager = createManager();
    const { view, page } = await beginPlannedInit(manager, root);

    await expect(manager.finish({ runId: view.runId })).rejects.toMatchObject({
      code: "invalid_state",
    });
    await expect(manager.nextPage({ runId: view.runId })).resolves.toEqual(
      page,
    );
  });

  test("clears active state only after successful durable finish", async () => {
    const root = await createRepository();
    const manager = createManager();
    const { view, page } = await beginPlannedInit(manager, root);

    await completePlannedInit(manager, root, view, page);

    await expect(manager.nextPage({ runId: view.runId })).rejects.toMatchObject(
      {
        code: "invalid_state",
      },
    );
  });

  test("clears an older process-local run after a proven update no-op", async () => {
    const completeRoot = await createRepository();
    const initializer = createManager();
    const initialized = await beginPlannedInit(initializer, completeRoot);
    await completePlannedInit(
      initializer,
      completeRoot,
      initialized.view,
      initialized.page,
    );
    execFileSync("git", ["-C", completeRoot, "add", "--all"]);
    execFileSync("git", [
      "-C",
      completeRoot,
      "-c",
      "user.name=OpenWiki Test",
      "-c",
      "user.email=openwiki@example.test",
      "commit",
      "--quiet",
      "-m",
      "generated wiki",
    ]);
    const settler = createManager();
    const settling = (await settler.begin({
      root: completeRoot,
      mode: "update",
      force: true,
    })) as ActiveBeginView;
    await settler.submitPlan({ runId: settling.runId, pages: [] });
    await settler.finish({ runId: settling.runId });

    const activeRoot = await createRepository();
    const manager = createManager();
    const active = (await manager.begin({
      root: activeRoot,
      mode: "init",
    })) as ActiveBeginView;
    const noop = await manager.begin({ root: completeRoot, mode: "update" });

    expect(noop).toMatchObject({
      status: "noop",
      mode: "update",
      wikiDirectory: "openwiki",
    });
    await expect(
      manager.nextPage({ runId: active.runId }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });

  test("bounds begin path lists above the limit and keeps exact totals", async () => {
    const drifted = HOST_BEGIN_PATH_LIMIT + 50;
    const root = await createDriftedRepository(drifted);
    await writeFile(
      path.join(root, "src/untracked.ts"),
      "export {};\n",
      "utf8",
    );

    const view = (await createManager().begin({
      root,
      mode: "update",
    })) as HostActiveBeginView;

    const recovered = gitChangedPaths(
      root,
      view.pageUpdateWindows[0]?.baseGitHead,
    );
    expect(recovered.length).toBeGreaterThanOrEqual(drifted);
    expect(view.changedPathCount).toBe(recovered.length);
    expect(view.changedPaths).toEqual(
      recovered.slice(0, HOST_BEGIN_PATH_LIMIT),
    );
    expect(view.changedPathsTruncated).toBe(true);
    expect(view.changedPaths).toHaveLength(HOST_BEGIN_PATH_LIMIT);
    expect(view.pageUpdateWindows).toHaveLength(1);
    const [window] = view.pageUpdateWindows;
    expect(window).toMatchObject({
      pages: ["/openwiki/quickstart.md"],
      changedPathCount: recovered.length,
      changedPathsTruncated: true,
      fullReview: false,
    });
    expect(window?.baseGitHead).toMatch(/^[0-9a-f]{40}$/u);
    expect(window?.changedPaths).toHaveLength(HOST_BEGIN_PATH_LIMIT);
    expect(view).toMatchObject({ status: "active", mode: "update" });
  });

  test("keeps every begin path at or below the limit", async () => {
    const root = await createDriftedRepository(HOST_BEGIN_PATH_LIMIT - 10);

    const view = (await createManager().begin({
      root,
      mode: "update",
    })) as HostActiveBeginView;

    expect(view.changedPathsTruncated).toBe(false);
    const recovered = gitChangedPaths(
      root,
      view.pageUpdateWindows[0]?.baseGitHead,
    );
    expect(recovered.length).toBeLessThanOrEqual(HOST_BEGIN_PATH_LIMIT);
    expect(recovered.length).toBeGreaterThan(HOST_BEGIN_PATH_LIMIT - 10);
    expect(view.changedPaths).toEqual(recovered);
    expect(view.changedPathCount).toBe(recovered.length);
    expect(view.pageUpdateWindows[0]).toMatchObject({
      changedPathCount: recovered.length,
      changedPathsTruncated: false,
    });
    expect(view.pageUpdateWindows[0]?.changedPaths).toEqual(view.changedPaths);
  });

  test("accepts a plan submitted after a truncated begin", async () => {
    const root = await createDriftedRepository(HOST_BEGIN_PATH_LIMIT + 50);
    const manager = createManager();
    const view = (await manager.begin({
      root,
      mode: "update",
    })) as HostActiveBeginView;
    expect(view.changedPathsTruncated).toBe(true);

    await expect(
      manager.submitPlan({
        runId: view.runId,
        pages: [
          {
            path: "/openwiki/quickstart.md",
            title: "Quickstart",
            purpose: "Orient repository readers.",
            seedPaths: ["README.md"],
          },
        ],
      }),
    ).resolves.toMatchObject({ totalPages: 1 });
  });
});
