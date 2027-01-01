import {
  AIMessage,
  AIMessageChunk,
  type BaseMessage,
  ChatMessage,
  ChatMessageChunk,
  HumanMessage,
  ToolMessage,
} from "@langchain/core/messages";
import {
  ThrottlingException,
  ValidationException,
} from "@aws-sdk/client-bedrock-runtime";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { RepositoryWikiLocation } from "../../src/repository-wiki/config.ts";
import { RepositoryWikiPaths } from "../../src/repository-wiki/paths.ts";

type HarnessPage = {
  id: string;
  path: string;
  title: string;
  purpose: string;
  seedPaths: string[];
  relatedPages: string[];
  instructions: string[];
  status: "pending" | "skipped" | "complete";
};

type HarnessPlan = {
  pages: HarnessPage[];
  deletePages: string[];
};

type HarnessRun = {
  root: string;
  location: RepositoryWikiLocation;
  wikiPaths: RepositoryWikiPaths;
  state: {
    phase: "planning" | "generating";
    mode: "update";
    language: string;
    runId: string;
    planningContext?: string;
    plan?: HarnessPlan;
  };
};

type CompletionTool = {
  name: string;
  invoke(input: unknown): Promise<unknown>;
};

type ModelToolRequest = {
  tools: Array<{ name: string }>;
  messages?: BaseMessage[];
};

type CapturedMiddleware = {
  name?: string;
  wrapModelCall?: (
    request: ModelToolRequest,
    handler: (request: ModelToolRequest) => Promise<unknown>,
  ) => Promise<unknown>;
};

type CapturedAgentOptions = {
  name?: string;
  tools: CompletionTool[];
  systemPrompt: unknown;
  subagents: unknown[];
  middleware: CapturedMiddleware[];
};

type HarnessPlanInput = {
  pages: Array<{
    path: string;
    title: string;
    purpose: string;
    instructions?: string[];
  }>;
  deletePages?: string[];
};

const HARNESS_RUN_ID = vi.hoisted(() => "00000000-0000-4000-8000-000000000001");

/**
 * Resolves one repository runner harness wiki location.
 *
 * @param directory - Repository-relative wiki directory.
 * @returns Option-sourced location below the fixed harness repository.
 */
function createHarnessWikiLocation(directory: string): RepositoryWikiLocation {
  return {
    directory,
    root: `/repo/${directory}`,
    source: "option",
  };
}

const harness = vi.hoisted(() => ({
  agentOptions: [] as CapturedAgentOptions[],
  beginCalls: 0,
  changedPaths: ["README.md"],
  currentRun: undefined as HarnessRun | undefined,
  differentDuplicatePlanSubmission: false,
  differentDuplicatePlanToolResults: [] as unknown[],
  driftOnce: false,
  emitFrontmatterSignal: false,
  duplicatePlanSubmission: false,
  duplicatePlanToolResults: [] as unknown[],
  filesystemTools: [] as string[][],
  finishCalls: 0,
  invalidPageSubmissions: 0,
  invalidPlanSubmissions: 0,
  noop: false,
  pageSubmissionCalls: 0,
  pageToolResults: [] as unknown[],
  pageWorkerFailures: 0,
  pageWorkerFailureError: undefined as Error | undefined,
  pageGate: undefined as Promise<void> | undefined,
  gatedPage: undefined as string | undefined,
  fatalPageSubmissions: [] as string[],
  nextPageCalls: 0,
  nextPageGate: undefined as Promise<void> | undefined,
  nextPageGateAfter: Number.POSITIVE_INFINITY,
  pageWorkerPostSubmitFailures: 0,
  planSubmissionCalls: 0,
  planToolResults: [] as unknown[],
  planPaths: ["/openwiki/quickstart.md", "/openwiki/architecture.md"],
  resumed: false,
  pageRestoreCalls: 0,
  restoreCalls: 0,
  streamConfigs: [] as Array<{ configurable?: Record<string, unknown> }>,
  workerExitsWithoutSubmit: 0,
  beforeCompletion: undefined as
    ((options: CapturedAgentOptions) => Promise<void>) | undefined,
}));

vi.mock("deepagents", async (importOriginal) => {
  const actual = await importOriginal<typeof import("deepagents")>();
  return {
    ...actual,
    createFilesystemMiddleware(
      options: NonNullable<
        Parameters<typeof actual.createFilesystemMiddleware>[0]
      >,
    ) {
      harness.filesystemTools.push([...(options.tools ?? [])]);
      return actual.createFilesystemMiddleware(options);
    },
    createDeepAgent(options: CapturedAgentOptions) {
      harness.agentOptions.push(options);
      const completionTool = options.tools.find(({ name }) =>
        ["submit_plan", "submit_page"].includes(name),
      );
      if (!completionTool) {
        throw new Error("Expected one repository completion tool.");
      }
      const toolName = completionTool.name;
      if (toolName !== "submit_plan" && toolName !== "submit_page") {
        throw new Error(`Unexpected completion tool: ${toolName}`);
      }
      const page =
        toolName === "submit_page"
          ? String(options.systemPrompt).match(
              /You own exactly ([^\n]+)\./u,
            )?.[1]
          : undefined;
      const stream = vi.fn(() =>
        Promise.resolve({
          async *[Symbol.asyncIterator]() {
            await harness.beforeCompletion?.(options);
            yield [
              [],
              "tools",
              {
                event: "on_tool_start",
                input: { path: "/README.md" },
                name: "read_file",
                toolCallId: `${toolName}-read`,
              },
            ];
            yield [
              [],
              "messages",
              { text: "worker narration must stay hidden" },
            ];
            yield [
              [],
              "tools",
              {
                event: "on_tool_end",
                name: "read_file",
                toolCallId: `${toolName}-read`,
              },
            ];

            if (toolName === "submit_page") {
              yield [
                [],
                "tools",
                {
                  event: "on_tool_start",
                  input: { path: page, content: "private worker content" },
                  name: "write_file",
                  toolCallId: `${toolName}-write-${page}`,
                },
              ];
              yield [
                [],
                "tools",
                {
                  event: "on_tool_end",
                  name: "write_file",
                  toolCallId: `${toolName}-write-${page}`,
                },
              ];
            }

            if (
              toolName === "submit_page" &&
              harness.invalidPageSubmissions > 0
            ) {
              const rejection = await completionTool.invoke({
                name: toolName,
                id: `${toolName}-invalid`,
                type: "tool_call",
                args: {
                  claims: [
                    {
                      statement: "The repository has an agent runtime.",
                      evidence: [{ resource: "src/agent/index.ts" }],
                    },
                  ],
                },
              });
              harness.pageToolResults.push(rejection);
            }
            if (
              toolName === "submit_plan" &&
              harness.invalidPlanSubmissions > 0
            ) {
              const rejection = await completionTool.invoke({
                name: toolName,
                id: `${toolName}-invalid`,
                type: "tool_call",
                args: {
                  pages: [
                    {
                      path: "/openwiki/_plan.md",
                      title: "Invalid",
                      purpose: "Exercise plan correction.",
                    },
                  ],
                },
              });
              harness.planToolResults.push(rejection);
            }

            if (
              toolName === "submit_page" &&
              harness.pageGate &&
              (harness.gatedPage === undefined || harness.gatedPage === page)
            ) {
              await harness.pageGate;
            }

            if (toolName === "submit_page" && harness.pageWorkerFailures > 0) {
              harness.pageWorkerFailures -= 1;
              throw (
                harness.pageWorkerFailureError ??
                new Error("injected page worker failure")
              );
            }

            const input =
              toolName === "submit_plan"
                ? {
                    pages: harness.planPaths.map((path) => ({
                      path,
                      title: path.split("/").at(-1)?.replace(".md", "") ?? path,
                      purpose: `Document ${path}`,
                      instructions: ["Keep the page focused."],
                    })),
                  }
                : {
                    claims: [
                      {
                        statement: "The repository has a README.",
                        evidence: [{ resource: "repo://README.md#L1-L1" }],
                      },
                    ],
                  };
            const exitWithoutSubmit =
              toolName === "submit_page" &&
              harness.workerExitsWithoutSubmit > 0;
            if (exitWithoutSubmit) {
              harness.workerExitsWithoutSubmit -= 1;
            } else {
              await completionTool.invoke(input);
              if (
                toolName === "submit_plan" &&
                harness.duplicatePlanSubmission
              ) {
                const duplicate = await completionTool.invoke(input);
                harness.duplicatePlanToolResults.push(duplicate);
              }
              if (
                toolName === "submit_plan" &&
                harness.differentDuplicatePlanSubmission
              ) {
                const duplicate = await completionTool.invoke({
                  name: toolName,
                  id: `${toolName}-different-duplicate`,
                  type: "tool_call",
                  args: {
                    ...input,
                    pages: input.pages.map((page) => ({
                      ...page,
                      purpose: `${page.purpose} with a conflicting revision`,
                    })),
                  },
                });
                harness.differentDuplicatePlanToolResults.push(duplicate);
              }
              if (
                toolName === "submit_page" &&
                harness.pageWorkerPostSubmitFailures > 0
              ) {
                harness.pageWorkerPostSubmitFailures -= 1;
                throw new Error("injected post-submit worker failure");
              }
            }
          },
        }),
      );
      return {
        stream(
          input: unknown,
          config: { configurable?: Record<string, unknown> },
        ) {
          harness.streamConfigs.push(config);
          return stream(input, config);
        },
      };
    },
  };
});

vi.mock("../../src/generation/repository-run.js", () => ({
  captureRepositoryPageSnapshot(_run: HarnessRun, jobId: string) {
    return Promise.resolve({
      jobId,
      path: "/openwiki/snapshot.md",
      markdown: "original\n",
      claims: null,
    });
  },
  restoreRepositoryPage() {
    harness.pageRestoreCalls += 1;
    return Promise.resolve();
  },
  skipRepositoryPage(run: HarnessRun, snapshot: { jobId: string }) {
    harness.restoreCalls += 1;
    const job = run.state.plan?.pages.find(({ id }) => id === snapshot.jobId);
    if (!job) throw new Error("Expected skipped harness page job.");
    job.status = "skipped";
    return Promise.resolve();
  },
  beginRepositoryRun(options: { wikiLocation: RepositoryWikiLocation }) {
    harness.beginCalls += 1;
    if (harness.noop) {
      return Promise.resolve({
        view: {
          status: "noop",
          root: "/repo",
          mode: "update",
          language: "en",
          updatePreflight: { shouldSkip: true },
        },
      });
    }

    if (!harness.currentRun) {
      harness.currentRun = {
        root: "/repo",
        location: options.wikiLocation,
        wikiPaths: new RepositoryWikiPaths(options.wikiLocation.directory),
        state: {
          phase: "planning",
          mode: "update",
          language: "en",
          runId: HARNESS_RUN_ID,
          planningContext: "User and connector context",
        },
      };
    }
    const run = harness.currentRun;
    return Promise.resolve({
      run,
      view: {
        status: "active",
        runId: HARNESS_RUN_ID,
        root: "/repo",
        mode: "update",
        language: "en",
        languageChanged: false,
        phase: run.state.phase,
        resumed: harness.resumed || harness.beginCalls > 1,
        lastUpdate: null,
        changedPaths: [...harness.changedPaths],
        pageUpdateWindows: [
          {
            pages: [],
            changedPaths: [...harness.changedPaths],
            commits: [],
            fullReview: true,
          },
        ],
        claimIssues: [],
        completedPages:
          run.state.plan?.pages.filter(({ status }) => status === "complete")
            .length ?? 0,
        ...(run.state.plan ? { totalPages: run.state.plan.pages.length } : {}),
      },
    });
  },
  async submitRepositoryPlan(run: HarnessRun, input: HarnessPlanInput) {
    harness.planSubmissionCalls += 1;
    if (harness.invalidPlanSubmissions > 0) {
      harness.invalidPlanSubmissions -= 1;
      const { RepositoryRunError } =
        await import("../../src/generation/errors.js");
      throw new RepositoryRunError(
        "invalid_input",
        "Invalid or reserved OpenWiki page path: /openwiki/_plan.md",
      );
    }
    if (run.state.plan) {
      const proposed = {
        pages: input.pages.map((page) => ({
          path: page.path,
          title: page.title,
          purpose: page.purpose,
          seedPaths: [],
          relatedPages: [],
          instructions: page.instructions ?? [],
        })),
        deletePages: input.deletePages ?? [],
      };
      const current = {
        pages: run.state.plan.pages.map(
          ({
            path,
            title,
            purpose,
            seedPaths,
            relatedPages,
            instructions,
          }) => ({
            path,
            title,
            purpose,
            seedPaths,
            relatedPages,
            instructions,
          }),
        ),
        deletePages: run.state.plan.deletePages,
      };
      if (JSON.stringify(proposed) !== JSON.stringify(current)) {
        const { RepositoryRunError } =
          await import("../../src/generation/errors.js");
        throw new RepositoryRunError(
          "invalid_state",
          "This OpenWiki run already has a different persisted plan.",
        );
      }
      return Promise.resolve({
        status: "accepted",
        totalPages: run.state.plan.pages.length,
      });
    }
    run.state.phase = "generating";
    run.state.plan = {
      pages: input.pages.map((page, index) => ({
        id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
        seedPaths: [],
        relatedPages: [],
        instructions: [],
        status: "pending",
        ...page,
      })),
      deletePages: input.deletePages ?? [],
    };
    return Promise.resolve({
      status: "accepted",
      totalPages: run.state.plan.pages.length,
    });
  },
  nextRepositoryPage(
    run: HarnessRun,
    options: { exclude?: ReadonlySet<string> } = {},
  ) {
    harness.nextPageCalls += 1;
    const next = () => {
      const exclude = options.exclude ?? new Set<string>();
      const job = run.state.plan?.pages.find(
        ({ id, status }) => status === "pending" && !exclude.has(id),
      );
      return job
        ? {
            status: "pending" as const,
            job: {
              ...job,
              mode: run.state.mode,
              existing: false,
              existingClaimCount: 0,
              claimsRequiringAttention: [],
            },
          }
        : { status: "complete" as const };
    };
    if (
      harness.nextPageGate !== undefined &&
      harness.nextPageCalls >= harness.nextPageGateAfter
    ) {
      return harness.nextPageGate.then(next);
    }
    return Promise.resolve(next());
  },
  async submitRepositoryPage(run: HarnessRun, input: { jobId: string }) {
    harness.pageSubmissionCalls += 1;
    if (harness.invalidPageSubmissions > 0) {
      harness.invalidPageSubmissions -= 1;
      const { RepositoryRunError } =
        await import("../../src/generation/errors.js");
      throw new RepositoryRunError(
        "invalid_input",
        "Unsupported evidence resource: src/agent/index.ts",
      );
    }
    const job = run.state.plan?.pages.find(({ id }) => id === input.jobId);
    if (!job) throw new Error("Expected the current harness page job.");
    if (harness.fatalPageSubmissions.includes(job.path)) {
      const { RepositoryRunError } =
        await import("../../src/generation/errors.js");
      throw new RepositoryRunError(
        "invalid_state",
        `injected fatal submission failure for ${job.path}`,
      );
    }
    job.status = "complete";
    return Promise.resolve({
      status: "complete",
      page: job.path,
      remaining: 0,
    });
  },
  finishRepositoryRun(
    _run: unknown,
    options?: { onEvent?: (event: OpenWikiRunEvent) => void },
  ) {
    harness.finishCalls += 1;
    if (harness.emitFrontmatterSignal) {
      options?.onEvent?.({
        type: "text",
        source: "main",
        text: "1 OpenWiki page(s) still carry code-derived frontmatter (openwiki_generated: true): legacy.md\n",
      });
    }
    if (harness.driftOnce && harness.finishCalls === 1) {
      return { status: "complete", sourceChanged: true };
    }
    return { status: "complete" };
  },
}));

import {
  boundTranscriptMessages,
  createTranscriptBoundingMiddleware,
  DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT,
  isRateLimitError,
  parseWorkerToolEvent,
  PLANNER_AGENT_NAME,
  runNativeRepositoryGeneration,
  workerAgentName,
} from "../../src/agent/repository-runner.ts";
import type { OpenWikiRunEvent } from "../../src/agent/types.ts";

/**
 * Runs the native repository worker harness and captures public events.
 *
 * @returns Complete ordered event stream emitted by the runner.
 */
async function runHarness(
  options: { pageConcurrency?: number; wikiDirectory?: string } = {},
): Promise<OpenWikiRunEvent[]> {
  const events: OpenWikiRunEvent[] = [];
  const wikiLocation = createHarnessWikiLocation(
    options.wikiDirectory ?? "openwiki",
  );
  await runNativeRepositoryGeneration({
    root: "/repo",
    mode: "update",
    wikiLocation,
    modelId: "test-model",
    model: {} as never,
    planningContext: "User and connector context",
    onEvent: (event) => events.push(event),
    ...(options.pageConcurrency === undefined
      ? {}
      : {
          pageConcurrency: options.pageConcurrency,
          workerStartStaggerMs: 0,
        }),
  });
  return events;
}

/**
 * Creates a gate that holds every page worker before its submission.
 *
 * @returns The gate promise installed on the harness and its release.
 */
function holdPageWorkers(page?: string): () => void {
  let release: () => void = () => undefined;
  harness.pageGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.gatedPage = page;
  return () => {
    release();
    harness.pageGate = undefined;
    harness.gatedPage = undefined;
  };
}

function holdNextPageAcquisition(after: number): () => void {
  let release: () => void = () => undefined;
  harness.nextPageGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.nextPageGateAfter = after;
  return () => {
    release();
    harness.nextPageGate = undefined;
    harness.nextPageGateAfter = Number.POSITIVE_INFINITY;
  };
}

function pagePrompt(index: number): string {
  return String(harness.agentOptions[index]?.systemPrompt);
}

async function getNoDelegationWrapModelCall(): Promise<
  NonNullable<CapturedMiddleware["wrapModelCall"]>
> {
  await runHarness();
  const wrapModelCall =
    harness.agentOptions[0]?.middleware.at(-1)?.wrapModelCall;
  if (!wrapModelCall) {
    throw new Error("Expected the no-delegation model-call middleware.");
  }
  return wrapModelCall;
}

function recoveryWrapModelCall(
  options: CapturedAgentOptions,
): NonNullable<CapturedMiddleware["wrapModelCall"]> {
  const middleware = options.middleware.find(({ name }) =>
    name?.startsWith("OpenWikiWorkerToolCallRecovery["),
  );
  if (!middleware?.wrapModelCall) {
    throw new Error("Expected the worker tool-call recovery middleware.");
  }
  return middleware.wrapModelCall;
}

async function getToolCallRecoveryWrapModelCall(
  agentIndex = 0,
): Promise<NonNullable<CapturedMiddleware["wrapModelCall"]>> {
  await runHarness();
  const options = harness.agentOptions[agentIndex];
  if (!options) throw new Error(`Expected agent ${agentIndex}.`);
  return recoveryWrapModelCall(options);
}

beforeEach(() => {
  harness.agentOptions = [];
  harness.streamConfigs = [];
  harness.beginCalls = 0;
  harness.changedPaths = ["README.md"];
  harness.currentRun = undefined;
  harness.differentDuplicatePlanSubmission = false;
  harness.differentDuplicatePlanToolResults = [];
  harness.driftOnce = false;
  harness.emitFrontmatterSignal = false;
  harness.duplicatePlanSubmission = false;
  harness.duplicatePlanToolResults = [];
  harness.filesystemTools = [];
  harness.finishCalls = 0;
  harness.invalidPageSubmissions = 0;
  harness.invalidPlanSubmissions = 0;
  harness.noop = false;
  harness.pageSubmissionCalls = 0;
  harness.pageToolResults = [];
  harness.pageWorkerFailures = 0;
  harness.pageWorkerFailureError = undefined;
  harness.pageGate = undefined;
  harness.gatedPage = undefined;
  harness.fatalPageSubmissions = [];
  harness.nextPageCalls = 0;
  harness.nextPageGate = undefined;
  harness.nextPageGateAfter = Number.POSITIVE_INFINITY;
  harness.pageWorkerPostSubmitFailures = 0;
  harness.planSubmissionCalls = 0;
  harness.planToolResults = [];
  harness.planPaths = ["/openwiki/quickstart.md", "/openwiki/architecture.md"];
  harness.resumed = false;
  harness.restoreCalls = 0;
  harness.pageRestoreCalls = 0;
  harness.workerExitsWithoutSubmit = 0;
  harness.beforeCompletion = undefined;
});

describe("runNativeRepositoryGeneration", () => {
  test("uses exact shell-free tool surfaces and a fresh worker per page", async () => {
    const events = await runHarness();

    expect(harness.filesystemTools).toEqual([
      ["read_file", "ls", "glob", "grep"],
      ["read_file", "ls", "glob", "grep", "write_file", "edit_file"],
      ["read_file", "ls", "glob", "grep", "write_file", "edit_file"],
    ]);
    expect(harness.filesystemTools.flat()).not.toContain("execute");
    expect(harness.filesystemTools.flat()).not.toContain("task");
    expect(harness.agentOptions).toHaveLength(3);
    expect(harness.agentOptions.map(({ subagents }) => subagents)).toEqual([
      [],
      [],
      [],
    ]);
    expect(String(harness.agentOptions[0]?.systemPrompt)).toContain(
      "User and connector context",
    );
    expect(String(harness.agentOptions[1]?.systemPrompt)).toContain(
      "You own exactly /openwiki/quickstart.md",
    );
    expect(String(harness.agentOptions[2]?.systemPrompt)).toContain(
      "You own exactly /openwiki/architecture.md",
    );
    expect(harness.agentOptions[1]?.tools.map(({ name }) => name)).toEqual([
      "inspect_claims",
      "submit_page",
    ]);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "repository_progress",
        stage: "generating",
        page: "/openwiki/architecture.md",
        pageIndex: 2,
        pageCount: 2,
      }),
    );
    expect(events.some((event) => event.type === "text")).toBe(false);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "tool_start", name: "write_file" }),
    );
  });

  test("threads a configured wiki directory through planner and page workers", async () => {
    harness.planPaths = ["/docs/quickstart.md", "/docs/architecture.md"];

    await runHarness({ wikiDirectory: "docs" });

    expect(harness.currentRun?.location).toEqual(
      createHarnessWikiLocation("docs"),
    );
    expect(String(harness.agentOptions[0]?.systemPrompt)).toContain(
      "below /docs/",
    );
    expect(String(harness.agentOptions[0]?.systemPrompt)).not.toContain(
      "/openwiki/",
    );
    expect(String(harness.agentOptions[1]?.systemPrompt)).toContain(
      "You own exactly /docs/quickstart.md",
    );
    expect(String(harness.agentOptions[2]?.systemPrompt)).toContain(
      "You own exactly /docs/architecture.md",
    );
  });

  test("maps a newly changed source path through planning into a new page job", async () => {
    harness.changedPaths = ["src/new-feature.ts"];
    harness.planPaths = ["/openwiki/new-feature.md"];

    await runHarness();

    expect(String(harness.agentOptions[0]?.systemPrompt)).toContain(
      "src/new-feature.ts",
    );
    expect(String(harness.agentOptions[1]?.systemPrompt)).toContain(
      "You own exactly /openwiki/new-feature.md",
    );
  });

  test("returns invalid page submissions as tool errors for correction and retry", async () => {
    harness.invalidPageSubmissions = 1;
    harness.planPaths = ["/openwiki/agent-runtime.md"];

    await expect(runHarness()).resolves.toBeDefined();

    expect(harness.pageSubmissionCalls).toBe(2);
    const [rejection] = harness.pageToolResults;
    expect(ToolMessage.isInstance(rejection)).toBe(true);
    if (!ToolMessage.isInstance(rejection)) {
      throw new Error("Expected submit_page to return a ToolMessage.");
    }
    expect(rejection.name).toBe("submit_page");
    expect(rejection.status).toBe("error");
    expect(rejection.tool_call_id).toBe("submit_page-invalid");
    expect(rejection.text).toContain(
      '"message":"Unsupported evidence resource: src/agent/index.ts"',
    );
    expect(rejection.text).toContain(
      '"retry":"Correct the assigned page or sparse Claim decisions and call submit_page again."',
    );
    expect(harness.finishCalls).toBe(1);
  });

  test("returns invalid plans as tool errors for correction and retry", async () => {
    harness.invalidPlanSubmissions = 1;
    harness.planPaths = ["/openwiki/quickstart.md"];

    await expect(runHarness()).resolves.toBeDefined();

    expect(harness.planSubmissionCalls).toBe(2);
    const [rejection] = harness.planToolResults;
    expect(ToolMessage.isInstance(rejection)).toBe(true);
    if (!ToolMessage.isInstance(rejection)) {
      throw new Error("Expected submit_plan to return a ToolMessage.");
    }
    expect(rejection.name).toBe("submit_plan");
    expect(rejection.status).toBe("error");
    expect(rejection.tool_call_id).toBe("submit_plan-invalid");
    expect(rejection.text).toContain(
      '"message":"Invalid or reserved OpenWiki page path: /openwiki/_plan.md"',
    );
    expect(rejection.text).toContain(
      '"retry":"Correct the plan and call submit_plan again."',
    );
    expect(harness.finishCalls).toBe(1);
  });

  test("continues when the planner repeats the same accepted plan", async () => {
    harness.duplicatePlanSubmission = true;
    harness.planPaths = ["/openwiki/quickstart.md"];

    await expect(runHarness()).resolves.toBeDefined();

    expect(harness.planSubmissionCalls).toBe(2);
    expect(harness.duplicatePlanToolResults).toEqual([
      '{"status":"accepted","totalPages":1}',
    ]);
    expect(harness.pageSubmissionCalls).toBe(1);
    expect(harness.currentRun?.state.plan?.pages[0]?.status).toBe("complete");
    expect(harness.finishCalls).toBe(1);
  });

  test("keeps the accepted plan when the planner submits a different plan", async () => {
    harness.differentDuplicatePlanSubmission = true;
    harness.planPaths = ["/openwiki/quickstart.md"];

    await expect(runHarness()).resolves.toBeDefined();

    expect(harness.planSubmissionCalls).toBe(2);
    const [rejection] = harness.differentDuplicatePlanToolResults;
    expect(ToolMessage.isInstance(rejection)).toBe(true);
    if (!ToolMessage.isInstance(rejection)) {
      throw new Error(
        "Expected duplicate submit_plan to return a ToolMessage.",
      );
    }
    expect(rejection.name).toBe("submit_plan");
    expect(rejection.status).toBe("error");
    expect(rejection.text).toContain(
      '"message":"This OpenWiki run already has a different persisted plan."',
    );
    expect(rejection.text).toContain(
      '"retry":"A plan is already installed. Stop planning and do not call submit_plan again."',
    );
    expect(harness.currentRun?.state.plan?.pages[0]?.purpose).toBe(
      "Document /openwiki/quickstart.md",
    );
    expect(harness.pageSubmissionCalls).toBe(1);
    expect(harness.finishCalls).toBe(1);
  });

  test("retries a failed page worker once before completing the page", async () => {
    harness.pageWorkerFailures = 1;
    harness.planPaths = ["/openwiki/flaky.md", "/openwiki/later.md"];

    await expect(runHarness()).resolves.toBeDefined();

    // The first attempt threw, so its page was reset to the pre-run snapshot
    // and the page was retried rather than skipped.
    expect(harness.pageRestoreCalls).toBe(1);
    expect(harness.restoreCalls).toBe(0);
    expect(harness.currentRun?.state.plan?.pages[0]?.status).toBe("complete");
    expect(harness.currentRun?.state.plan?.pages[1]?.status).toBe("complete");
    expect(harness.finishCalls).toBe(1);
  });

  test("skips a page worker that fails every attempt and continues the queue", async () => {
    harness.pageWorkerFailures = 2;
    harness.planPaths = ["/openwiki/failed.md", "/openwiki/later.md"];

    await expect(runHarness()).resolves.toBeDefined();

    expect(harness.pageRestoreCalls).toBe(1);
    expect(harness.restoreCalls).toBe(1);
    expect(harness.currentRun?.state.plan?.pages[0]?.status).toBe("skipped");
    expect(harness.currentRun?.state.plan?.pages[1]?.status).toBe("complete");
    expect(harness.finishCalls).toBe(1);
  });

  test("keeps a durably completed page after a later worker failure", async () => {
    harness.pageWorkerPostSubmitFailures = 1;
    harness.planPaths = ["/openwiki/completed.md"];

    await expect(runHarness()).resolves.toBeDefined();

    expect(harness.restoreCalls).toBe(0);
    expect(harness.currentRun?.state.plan?.pages[0]?.status).toBe("complete");
    expect(harness.finishCalls).toBe(1);
  });

  test("caps completion-tool calls per worker", async () => {
    await runHarness();

    expect(
      harness.agentOptions.map(({ middleware }) =>
        middleware
          .map(({ name }) => name)
          .filter((name) => name?.startsWith("ToolCallLimitMiddleware")),
      ),
    ).toEqual([
      ["ToolCallLimitMiddleware[submit_plan]"],
      ["ToolCallLimitMiddleware[submit_page]"],
      ["ToolCallLimitMiddleware[submit_page]"],
    ]);
  });

  test("filters DeepAgents' automatic task capability at the model boundary", async () => {
    const wrapModelCall = await getNoDelegationWrapModelCall();
    const request = {
      tools: [{ name: "read_file" }, { name: "task" }, { name: "submit_plan" }],
    };
    const filtered = await wrapModelCall(request, (next) =>
      Promise.resolve(next),
    );

    expect(
      (filtered as ModelToolRequest).tools.map(({ name }) => name),
    ).toEqual(["read_file", "submit_plan"]);
  });

  test("coerces roleless generic streaming aggregates before LangChain validates wrapModelCall", async () => {
    const wrapModelCall = await getNoDelegationWrapModelCall();
    const request = {
      tools: [{ name: "read_file" }, { name: "task" }, { name: "submit_plan" }],
    };
    const genericAggregate = new ChatMessageChunk({
      additional_kwargs: {
        reasoning_content: "thinking before assistant role",
        tool_calls: [
          {
            id: "call_submit_plan",
            index: 0,
            function: {
              name: "submit_plan",
              arguments: '{"pages":[]}',
            },
          },
        ],
      },
      content: "planning complete",
      response_metadata: { model_provider: "openai" },
      role: undefined as unknown as string,
    });

    const coerced = await wrapModelCall(request, (next) => {
      expect(next.tools.map(({ name }) => name)).toEqual([
        "read_file",
        "submit_plan",
      ]);
      return Promise.resolve(genericAggregate);
    });

    expect(AIMessage.isInstance(coerced)).toBe(true);
    expect(coerced).toBeInstanceOf(AIMessageChunk);
    const aiResponse = coerced as AIMessageChunk;
    expect(aiResponse.text).toBe("planning complete");
    expect(aiResponse.additional_kwargs.reasoning_content).toBe(
      "thinking before assistant role",
    );
    expect(aiResponse.tool_calls).toEqual([
      {
        args: { pages: [] },
        id: "call_submit_plan",
        name: "submit_plan",
        type: "tool_call",
      },
    ]);
  });

  test("coerces generic assistant messages before LangChain validates wrapModelCall", async () => {
    const wrapModelCall = await getNoDelegationWrapModelCall();
    const genericMessage = new ChatMessage({
      additional_kwargs: {
        tool_calls: [
          {
            id: "call_submit_plan",
            function: {
              name: "submit_plan",
              arguments: '{"pages":[]}',
            },
          },
        ],
      },
      content: "planning complete",
      role: "assistant",
    });

    const coerced = await wrapModelCall({ tools: [] }, () =>
      Promise.resolve(genericMessage),
    );

    expect(AIMessage.isInstance(coerced)).toBe(true);
    expect(coerced).toBeInstanceOf(AIMessage);
    const aiResponse = coerced as AIMessage;
    expect(aiResponse.text).toBe("planning complete");
    expect(aiResponse.tool_calls).toEqual([
      {
        args: { pages: [] },
        id: "call_submit_plan",
        name: "submit_plan",
      },
    ]);
  });

  test("leaves non-assistant generic model responses untouched", async () => {
    const wrapModelCall = await getNoDelegationWrapModelCall();
    const genericUserResponse = new ChatMessageChunk({
      content: "not assistant output",
      role: "user",
    });
    const response = await wrapModelCall({ tools: [] }, () =>
      Promise.resolve(genericUserResponse),
    );

    expect(response).toBe(genericUserResponse);
    expect(AIMessage.isInstance(response)).toBe(false);
  });

  function mountedTranscriptBounding(): string[][] {
    return harness.agentOptions.map(({ middleware }) =>
      middleware
        .map(({ name }) => name)
        .filter((name) => name === "OpenWikiTranscriptBounding"),
    );
  }

  test("keeps every tool result in full when no prompt budget is set", async () => {
    await runHarness();

    expect(mountedTranscriptBounding()).toEqual([[], [], []]);
  });

  test("mounts transcript bounding on planning and page workers when OPENWIKI_MAX_INPUT_TOKENS is set", async () => {
    vi.stubEnv("OPENWIKI_MAX_INPUT_TOKENS", "60000");
    try {
      await runHarness();
    } finally {
      vi.unstubAllEnvs();
    }

    expect(mountedTranscriptBounding()).toEqual([
      ["OpenWikiTranscriptBounding"],
      ["OpenWikiTranscriptBounding"],
      ["OpenWikiTranscriptBounding"],
    ]);
  });

  /** One worker turn: an assistant tool call and its result. */
  function toolTurn(
    id: string,
    result: string,
    args: Record<string, unknown> = { path: `src/${id}.ts` },
  ): [AIMessage, ToolMessage] {
    return [
      new AIMessage({
        content: "",
        tool_calls: [{ id, name: "read_file", args }],
      }),
      new ToolMessage({ tool_call_id: id, name: "read_file", content: result }),
    ];
  }

  function contentOf(message: BaseMessage | undefined): string {
    const content = message?.content ?? "";
    return typeof content === "string" ? content : JSON.stringify(content);
  }

  test("leaves the transcript unchanged while it fits the budget", () => {
    const messages = [
      new HumanMessage("Document the page."),
      ...toolTurn("a", "A".repeat(5_000)),
      ...toolTurn("b", "B".repeat(5_000)),
    ];

    const bounded = boundTranscriptMessages(messages, {
      maxInputTokens: 10_000,
    });

    expect(bounded).toEqual(messages);
  });

  test("cuts earlier tool results oldest first down to half the budget", () => {
    const messages = [
      new HumanMessage("Document the page."),
      ...["a", "b", "c", "d", "e", "f"].flatMap((id) =>
        toolTurn(id, id.repeat(10_000)),
      ),
    ];
    // About 60,600 estimated characters against a 15,000-token (60,000
    // character) budget: cutting the four oldest results gets under 30,000.
    const bounded = boundTranscriptMessages(messages, {
      maxInputTokens: 15_000,
    });

    for (const [position, id] of ["a", "b", "c", "d"].entries()) {
      const result = bounded[2 + 2 * position];
      expect(contentOf(result)).toBe(
        `${id.repeat(DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT)}\n\n[... Omitted 8000 characters of this earlier tool result to keep the prompt within OPENWIKI_MAX_INPUT_TOKENS. Read the source again if you need the full result.]`,
      );
      expect(result).toMatchObject({ name: "read_file", tool_call_id: id });
    }
    expect(contentOf(bounded[10])).toBe("e".repeat(10_000));
    expect(contentOf(bounded[12])).toBe("f".repeat(10_000));
  });

  test("never cuts the current turn's tool results", () => {
    const messages = [
      new HumanMessage("Document the page."),
      ...toolTurn("a", "A".repeat(5_000)),
      ...toolTurn("b", "B".repeat(5_000)),
    ];

    const bounded = boundTranscriptMessages(messages, { maxInputTokens: 1 });

    expect(contentOf(bounded[2])).toContain("Omitted 3000 characters");
    expect(contentOf(bounded[4])).toBe("B".repeat(5_000));
  });

  test("keeps earlier cuts identical as the transcript grows", () => {
    const firstTurns = [
      new HumanMessage("Document the page."),
      ...toolTurn("a", "A".repeat(5_000)),
      ...toolTurn("b", "B".repeat(5_000)),
      ...toolTurn("c", "C".repeat(5_000)),
    ];
    const options = { maxInputTokens: 3_200 };
    const before = boundTranscriptMessages(firstTurns, options);
    const after = boundTranscriptMessages(
      [...firstTurns, ...toolTurn("d", "D".repeat(5_000))],
      options,
    );

    // Everything sent before is sent again unchanged, except results that
    // are newly cut, which come after every earlier cut.
    expect(after.slice(0, 3).map(contentOf)).toEqual(
      before.slice(0, 3).map(contentOf),
    );
    expect(contentOf(after[4])).toContain("Omitted 3000 characters");
    expect(contentOf(after[8])).toBe("D".repeat(5_000));
  });

  test("rewrites the prompt already sent on few turns, not on every turn", () => {
    const options = { maxInputTokens: 20_000 };
    const messages: BaseMessage[] = [new HumanMessage("Document the page.")];
    let sent = boundTranscriptMessages(messages, options).map(contentOf);
    let rewrites = 0;
    let cutTurns = 0;

    for (let turn = 1; turn <= 20; turn += 1) {
      messages.push(...toolTurn(`t${turn}`, "T".repeat(8_000)));
      const next = boundTranscriptMessages(messages, options).map(contentOf);
      if (next.some((content) => content.includes("[... Omitted"))) {
        cutTurns += 1;
      }
      // A provider's prompt cache serves the next request only when it starts
      // with the previous one.
      if (sent.some((content, index) => content !== next[index])) {
        rewrites += 1;
      }
      sent = next;
    }

    expect(cutTurns).toBeGreaterThanOrEqual(10);
    expect(rewrites).toBeLessThanOrEqual(cutTurns / 2);
  });

  test("counts the system prompt and tool-call arguments toward the budget", () => {
    const messages = [
      new HumanMessage("Document the page."),
      ...toolTurn("a", "A".repeat(5_000)),
      ...toolTurn("write", "Wrote the page.", {
        path: "/openwiki/page.md",
        content: "P".repeat(5_000),
      }),
    ];

    expect(
      contentOf(
        boundTranscriptMessages(messages, { maxInputTokens: 2_500 })[2],
      ),
    ).toContain("Omitted 3000 characters");
    expect(
      contentOf(
        boundTranscriptMessages(messages.slice(0, 3), {
          maxInputTokens: 1_500,
          systemPrompt: "S".repeat(5_000),
        })[2],
      ),
    ).toBe("A".repeat(5_000));
    expect(
      contentOf(
        boundTranscriptMessages(
          [...messages.slice(0, 3), new AIMessage("Done.")],
          { maxInputTokens: 2_500, systemPrompt: "S".repeat(5_000) },
        )[2],
      ),
    ).toContain("Omitted 3000 characters");
  });

  test("cuts earlier tool results made of content blocks", () => {
    const [call, result] = toolTurn("a", "");
    const blockResult = new ToolMessage({
      tool_call_id: result.tool_call_id,
      name: "read_file",
      content: [
        { type: "text", text: "X".repeat(3_000) },
        { type: "text", text: "Y".repeat(3_000) },
      ],
    });
    const messages = [
      new HumanMessage("Document the page."),
      call,
      blockResult,
      new AIMessage("Done."),
    ];

    const bounded = boundTranscriptMessages(messages, { maxInputTokens: 1 });

    expect(contentOf(bounded[2])).toBe(
      `${"X".repeat(2_000)}\n\n[... Omitted 4000 characters of this earlier tool result to keep the prompt within OPENWIKI_MAX_INPUT_TOKENS. Read the source again if you need the full result.]`,
    );
  });

  test("bounds the transcript the middleware sends using the request's system prompt", async () => {
    const middleware = createTranscriptBoundingMiddleware(2_500) as {
      wrapModelCall?: (
        request: unknown,
        handler: (request: { messages: BaseMessage[] }) => Promise<unknown>,
      ) => Promise<unknown>;
    };
    const messages = [
      new HumanMessage("Document the page."),
      ...toolTurn("a", "A".repeat(5_000)),
      new AIMessage("Done."),
    ];
    let seen: BaseMessage[] = [];

    await middleware.wrapModelCall?.(
      { messages, systemPrompt: "S".repeat(5_000), tools: [] },
      (next) => {
        seen = next.messages;
        return Promise.resolve(new AIMessage("ok"));
      },
    );

    expect(contentOf(seen[2])).toContain("Omitted 3000 characters");
    expect(contentOf(messages[2])).toBe("A".repeat(5_000));
  });

  test("registers tool-call recovery middleware on planner and page workers", async () => {
    await runHarness();

    expect(
      harness.agentOptions.map(({ middleware }) =>
        middleware
          .map(({ name }) => name)
          .filter((name) =>
            name?.startsWith("OpenWikiWorkerToolCallRecovery["),
          ),
      ),
    ).toEqual([
      ["OpenWikiWorkerToolCallRecovery[submit_plan]"],
      ["OpenWikiWorkerToolCallRecovery[submit_page]"],
      ["OpenWikiWorkerToolCallRecovery[submit_page]"],
    ]);
  });

  test("retries malformed invalid_tool_calls without echoing truncated args", async () => {
    const wrapModelCall = await getToolCallRecoveryWrapModelCall(0);
    const seenRequests: ModelToolRequest[] = [];
    const malformedArgs =
      '{"deletePages":["/openwiki/a.md"], "pages" string="false">[]}}';
    const validResponse = new AIMessage({
      content: "",
      tool_calls: [
        {
          id: "call_valid_plan",
          name: "submit_plan",
          args: { pages: [] },
        },
      ],
    });

    const response = await wrapModelCall(
      {
        tools: [{ name: "submit_plan" }],
        messages: [new HumanMessage("Plan this repository wiki now.")],
      },
      (next) => {
        seenRequests.push(next);
        if (seenRequests.length === 1) {
          return Promise.resolve(
            new AIMessage({
              content: "",
              tool_calls: [],
              invalid_tool_calls: [
                {
                  id: "call_bad_plan",
                  name: "submit_plan",
                  args: malformedArgs,
                  error: "Malformed args.",
                  type: "invalid_tool_call",
                },
              ],
            }),
          );
        }
        return Promise.resolve(validResponse);
      },
    );

    expect(response).toBe(validResponse);
    expect(seenRequests).toHaveLength(2);
    const retryMessages = seenRequests[1]?.messages ?? [];
    expect(retryMessages).toHaveLength(2);
    const retryText = retryMessages[1]?.text ?? "";
    expect(retryText).toContain("submit_plan: Malformed args.");
    expect(retryText).not.toContain(malformedArgs);
  });

  test("retries responses cut off at the output-token limit even when tool_calls holds empty fallback args", async () => {
    const wrapModelCall = await getToolCallRecoveryWrapModelCall(0);
    const seenRequests: ModelToolRequest[] = [];
    const validResponse = new AIMessage({
      content: "",
      tool_calls: [
        {
          id: "call_concise_plan",
          name: "submit_plan",
          args: { pages: [] },
        },
      ],
    });

    const response = await wrapModelCall(
      {
        tools: [{ name: "submit_plan" }],
        messages: [new HumanMessage("Plan this repository wiki now.")],
      },
      (next) => {
        seenRequests.push(next);
        if (seenRequests.length === 1) {
          return Promise.resolve(
            new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_truncated_empty",
                  name: "submit_plan",
                  args: {},
                },
              ],
              response_metadata: { stop_reason: "max_tokens" },
            }),
          );
        }
        return Promise.resolve(validResponse);
      },
    );

    expect(response).toBe(validResponse);
    expect(seenRequests).toHaveLength(2);
    const retryText = seenRequests[1]?.messages?.at(-1)?.text ?? "";
    expect(retryText).toContain("output-token limit");
    expect(retryText).toContain("submit_plan");
    expect(retryText).toContain("more concise plan");
  });

  test("throws an actionable error when invalid_tool_calls exhaust recovery retries", async () => {
    const wrapModelCall = await getToolCallRecoveryWrapModelCall(0);
    const rawContentSecret = '{"path":"/openwiki/secret-payload.md"}';
    let calls = 0;

    await expect(
      wrapModelCall(
        {
          tools: [{ name: "submit_plan" }],
          messages: [new HumanMessage("Plan this repository wiki now.")],
        },
        () => {
          calls += 1;
          return Promise.resolve(
            new AIMessage({
              content: "",
              tool_calls: [],
              invalid_tool_calls: [
                {
                  id: "call_bad",
                  name: "submit_plan",
                  args: rawContentSecret,
                  error: "Malformed args.",
                  type: "invalid_tool_call",
                },
              ],
            }),
          );
        },
      ),
    ).rejects.toThrow(
      "Repository planning worker produced invalid tool calls without a valid tool call (submit_plan: Malformed args.).",
    );
    expect(calls).toBe(3);
  });

  test("throws an actionable error when output-token truncation exhausts recovery retries on a page worker", async () => {
    const wrapModelCall = await getToolCallRecoveryWrapModelCall(1);
    let calls = 0;

    await expect(
      wrapModelCall(
        {
          tools: [{ name: "write_file" }, { name: "submit_page" }],
          messages: [new HumanMessage("Document the assigned page.")],
        },
        () => {
          calls += 1;
          return Promise.resolve(
            new AIMessage({
              content: "",
              tool_calls: [],
              invalid_tool_calls: [
                {
                  id: "call_cut",
                  name: "write_file",
                  args: '{"content":"# partial',
                  error: "Unexpected end of JSON input",
                  type: "invalid_tool_call",
                },
              ],
              response_metadata: { finish_reason: "length" },
            }),
          );
        },
      ),
    ).rejects.toThrow(
      "Repository page worker stopped at the output-token limit without a valid tool call (write_file). If this keeps happening, raise OPENWIKI_MAX_OUTPUT_TOKENS.",
    );
    expect(calls).toBe(3);
  });

  test("does not intercept a normal plain-text completion without invalid tool calls or output truncation", async () => {
    const wrapModelCall = await getToolCallRecoveryWrapModelCall(0);
    const finalMessage = new AIMessage({
      content: "Plan is already installed.",
      tool_calls: [],
      invalid_tool_calls: [],
      response_metadata: { stop_reason: "end_turn" },
    });

    const response = await wrapModelCall(
      {
        tools: [{ name: "submit_plan" }],
        messages: [new HumanMessage("Stop planning.")],
      },
      () => Promise.resolve(finalMessage),
    );

    expect(response).toBe(finalMessage);
  });

  test("reminds a planner that ends in plain text before any plan was accepted", async () => {
    const seenRequests: ModelToolRequest[] = [];
    let response: unknown;
    harness.beforeCompletion = async (options) => {
      if (options.name !== PLANNER_AGENT_NAME) return;
      const wrapModelCall = recoveryWrapModelCall(options);
      const validResponse = new AIMessage({
        content: "",
        tool_calls: [
          { id: "call_plan", name: "submit_plan", args: { pages: [] } },
        ],
      });
      response = await wrapModelCall(
        {
          tools: [{ name: "submit_plan" }],
          messages: [new HumanMessage("Plan this repository wiki now.")],
        },
        (next) => {
          seenRequests.push(next);
          return Promise.resolve(
            seenRequests.length === 1
              ? new AIMessage({
                  content: "Here is the plan: a quickstart page.",
                  response_metadata: { stop_reason: "end_turn" },
                })
              : validResponse,
          );
        },
      );
      expect(response).toBe(validResponse);
    };

    await runHarness();

    expect(seenRequests).toHaveLength(2);
    expect(seenRequests[1]?.messages?.at(-1)?.text).toContain(
      "You ended your turn without calling submit_plan.",
    );
  });

  test("names the missing submit_plan when a planner keeps ending in plain text", async () => {
    let calls = 0;
    let failure: unknown;
    harness.beforeCompletion = async (options) => {
      if (options.name !== PLANNER_AGENT_NAME) return;
      failure = await recoveryWrapModelCall(options)(
        {
          tools: [{ name: "submit_plan" }],
          messages: [new HumanMessage("Plan this repository wiki now.")],
        },
        () => {
          calls += 1;
          return Promise.resolve(new AIMessage("I think the plan is done."));
        },
      ).catch((error: unknown) => error);
    };

    await runHarness();

    expect(calls).toBe(3);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      "Repository planning worker ended its turn without calling submit_plan, even after 2 reminders.",
    );
  });

  test("bounds empty replies before page submission and accepts a nonempty reply", async () => {
    harness.planPaths = ["/openwiki/quickstart.md"];
    const replies = vi.fn(() => Promise.resolve(new AIMessage("  ")));
    harness.beforeCompletion = async (options) => {
      if (options.name === PLANNER_AGENT_NAME) return;
      const recover = recoveryWrapModelCall(options);
      const request = { tools: [{ name: "submit_page" }] };
      await expect(recover(request, replies)).rejects.toThrow(
        "without calling submit_page, even after 2 reminders",
      );
      const text = new AIMessage("Nothing to change on this page.");
      await expect(recover(request, () => Promise.resolve(text))).resolves.toBe(
        text,
      );
    };
    await runHarness();
    expect(replies).toHaveBeenCalledTimes(3);
  });

  test("retries a page worker whose tool call leaked as plain text", async () => {
    harness.planPaths = ["/openwiki/quickstart.md"];
    // Captured from a real run: the provider returned DeepSeek DSML markup as
    // text with finish_reason "stop" and no structured tool_calls.
    const leaked = new AIMessage({
      content:
        '\n\n<｜DSML｜ calls>\n｜DSML｜ invoke name="read_file">\n<｜DSML｜ parameter name="file_path" string="true">/openwiki/quickstart.md</｜DSML｜ parameter>\n</｜DSML｜ invoke>\n</｜DSML｜ calls>',
      response_metadata: { finish_reason: "stop" },
    });
    const valid = new AIMessage({
      content: "",
      tool_calls: [
        {
          id: "call_read",
          name: "read_file",
          args: { file_path: "/openwiki/quickstart.md" },
        },
      ],
    });
    const seenRequests: ModelToolRequest[] = [];
    harness.beforeCompletion = async (options) => {
      if (options.name === PLANNER_AGENT_NAME) return;
      const response = await recoveryWrapModelCall(options)(
        { tools: [{ name: "submit_page" }], messages: [] },
        (next) => {
          seenRequests.push(next);
          return Promise.resolve(seenRequests.length === 1 ? leaked : valid);
        },
      );
      expect(response).toBe(valid);
    };

    await runHarness();

    expect(seenRequests).toHaveLength(2);
    expect(seenRequests[1]?.messages?.at(-1)?.text).toContain(
      "wrote a tool call as plain text",
    );
  });

  test.each([
    '<tool_call>\n{"name": "submit_page", "arguments": {}}\n</tool_call>',
    '[TOOL_CALLS][{"name": "submit_page", "arguments": {}}]',
    '<function_calls>\n<invoke name="submit_page">\n</invoke>\n</function_calls>',
  ])("names leaked tool-call markup once retries run out: %s", async (text) => {
    harness.planPaths = ["/openwiki/quickstart.md"];
    const replies = vi.fn(() => Promise.resolve(new AIMessage(text)));
    harness.beforeCompletion = async (options) => {
      if (options.name === PLANNER_AGENT_NAME) return;
      await expect(
        recoveryWrapModelCall(options)(
          { tools: [{ name: "submit_page" }] },
          replies,
        ),
      ).rejects.toThrow("kept writing tool calls as plain text");
    };
    await runHarness();
    expect(replies).toHaveBeenCalledTimes(3);
  });

  test("lets a page worker end after submission without a reminder", async () => {
    const wrapModelCall = await getToolCallRecoveryWrapModelCall(1);
    const finalMessage = new AIMessage("");
    let calls = 0;

    const response = await wrapModelCall(
      {
        tools: [{ name: "submit_page" }],
        messages: [new HumanMessage("Document the page.")],
      },
      () => {
        calls += 1;
        return Promise.resolve(finalMessage);
      },
    );

    expect(response).toBe(finalMessage);
    expect(calls).toBe(1);
  });

  test("resumes a durable queue without recreating the planner", async () => {
    harness.resumed = true;
    harness.currentRun = {
      root: "/repo",
      location: createHarnessWikiLocation("openwiki"),
      wikiPaths: new RepositoryWikiPaths("openwiki"),
      state: {
        phase: "generating",
        mode: "update",
        language: "en",
        plan: {
          pages: [
            {
              id: "00000000-0000-4000-8000-000000000001",
              path: "/openwiki/resumed.md",
              title: "Resumed",
              purpose: "Resume work.",
              seedPaths: [],
              relatedPages: [],
              instructions: [],
              status: "pending",
            },
          ],
          deletePages: [],
        },
      },
    };

    const events = await runHarness();

    expect(harness.agentOptions).toHaveLength(1);
    expect(String(harness.agentOptions[0]?.systemPrompt)).toContain(
      "You own exactly /openwiki/resumed.md",
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "repository_progress",
        stage: "generating",
        resumed: true,
      }),
    );
  });

  test("finalizes once and warns after finish-time source drift", async () => {
    harness.driftOnce = true;
    harness.planPaths = ["/openwiki/quickstart.md"];

    const events = await runHarness();

    expect(harness.beginCalls).toBe(1);
    expect(harness.finishCalls).toBe(1);
    expect(harness.agentOptions).toHaveLength(2);
    expect(
      events.filter(
        (event) =>
          event.type === "repository_progress" && event.stage === "planning",
      ),
    ).toHaveLength(1);
    expect(
      events.some(
        (event) =>
          event.type === "text" &&
          event.text.includes("finalized without advancing"),
      ),
    ).toBe(true);
  });

  test("forwards its own onEvent to finishRepositoryRun so frontmatter signals surface", async () => {
    // finishRepositoryRun computes the real frontmatter report (covered in
    // generation/repository-run.test.ts); here the mock simulates it emitting
    // a signal through the onEvent it was handed, proving
    // runNativeRepositoryGeneration forwards its caller's onEvent through
    // rather than swallowing it.
    harness.emitFrontmatterSignal = true;

    const events = await runHarness();

    expect(
      events.some(
        (event) =>
          event.type === "text" && event.text.includes("openwiki_generated"),
      ),
    ).toBe(true);
  });

  test("retries once when a worker exits without submitting and completes the page", async () => {
    harness.workerExitsWithoutSubmit = 1;
    harness.planPaths = ["/openwiki/testing.md", "/openwiki/later.md"];

    const events = await runHarness();

    expect(harness.pageRestoreCalls).toBe(1);
    expect(harness.restoreCalls).toBe(0);
    expect(harness.finishCalls).toBe(1);
    expect(harness.currentRun?.state.plan?.pages[0]?.status).toBe("complete");
    expect(harness.currentRun?.state.plan?.pages[1]?.status).toBe("complete");
    // One planner, one worker per page, and one extra for the retry.
    expect(harness.agentOptions).toHaveLength(4);
    // Count by owner rather than position: the retry can be scheduled after a
    // sibling page, so the two owners are what identify it as a retry.
    const prompts = harness.agentOptions.map((option) =>
      String(option.systemPrompt),
    );
    // The first page got two workers (attempt + retry); its sibling got one.
    expect(
      prompts.filter((prompt) =>
        prompt.includes("You own exactly /openwiki/testing.md."),
      ),
    ).toHaveLength(2);
    expect(
      prompts.filter((prompt) =>
        prompt.includes("You own exactly /openwiki/later.md."),
      ),
    ).toHaveLength(1);
    // The page was recovered by the retry, so the skip warning must not fire.
    expect(
      events.some(
        (event) =>
          event.type === "text" &&
          event.text.includes("reconsidered on the next update"),
      ),
    ).toBe(false);
  });

  test("reports strict no-op without constructing a worker", async () => {
    harness.noop = true;

    const events = await runHarness();

    expect(harness.agentOptions).toHaveLength(0);
    expect(events).toEqual([{ type: "repository_progress", stage: "noop" }]);
  });
});

describe("runNativeRepositoryGeneration with concurrent page workers", () => {
  test("keeps the sequential event shape when concurrency is one", async () => {
    const events = await runHarness({ pageConcurrency: 1 });

    const progress = events.filter(
      (event) =>
        event.type === "repository_progress" && event.stage === "generating",
    );
    expect(progress).toHaveLength(2);
    for (const event of progress) {
      expect(event).not.toHaveProperty("inFlightPages");
      expect(event).not.toHaveProperty("completedCount");
    }
  });

  test("runs distinct pages at once and writes quickstart last", async () => {
    harness.planPaths = [
      "/openwiki/quickstart.md",
      "/openwiki/a.md",
      "/openwiki/b.md",
      "/openwiki/c.md",
      "/openwiki/d.md",
    ];
    const release = holdPageWorkers();

    const running = runHarness({ pageConcurrency: 3 });
    await vi.waitFor(() => expect(harness.agentOptions).toHaveLength(4));

    // Planner plus three page workers exist before any page is submitted, and
    // none of them owns quickstart.
    expect(harness.pageSubmissionCalls).toBe(0);
    const firstWave = [1, 2, 3].map(
      (index) => pagePrompt(index).match(/You own exactly ([^\n]+)\./u)?.[1],
    );
    expect(new Set(firstWave).size).toBe(3);
    expect(firstWave).not.toContain("/openwiki/quickstart.md");

    release();
    const events = await running;

    expect(harness.agentOptions).toHaveLength(6);
    expect(pagePrompt(5)).toContain("You own exactly /openwiki/quickstart.md");
    expect(
      harness.currentRun?.state.plan?.pages.map(({ status }) => status),
    ).toEqual(["complete", "complete", "complete", "complete", "complete"]);
    expect(harness.finishCalls).toBe(1);

    const inFlightCounts = events
      .filter(
        (
          event,
        ): event is Extract<
          OpenWikiRunEvent,
          { type: "repository_progress" }
        > => event.type === "repository_progress",
      )
      .map((event) => event.inFlightPages?.length ?? 0);
    expect(Math.max(...inFlightCounts)).toBe(3);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "repository_progress",
        stage: "generating",
        page: "/openwiki/quickstart.md",
        completedCount: 4,
        inFlightPages: ["/openwiki/quickstart.md"],
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "tool_start",
        name: "write_file",
        page: "/openwiki/a.md",
      }),
    );
    expect(
      events.some(
        (event) =>
          (event.type === "tool_start" || event.type === "tool_end") &&
          event.name === "read_file" &&
          event.page === undefined,
      ),
    ).toBe(true);
  });

  test("lowers concurrency after a rate-limited worker and continues", async () => {
    harness.planPaths = [
      "/openwiki/a.md",
      "/openwiki/b.md",
      "/openwiki/c.md",
      "/openwiki/d.md",
      "/openwiki/e.md",
    ];
    harness.pageWorkerFailures = 1;
    harness.pageWorkerFailureError = Object.assign(
      new Error("Request failed with status code 429"),
      { status: 429 },
    );

    const events = await runHarness({ pageConcurrency: 3 });

    // A rate limit is surfaced to the pool instead of being retried, so the
    // failed page costs exactly one attempt and no page reset.
    expect(harness.pageRestoreCalls).toBe(0);

    // Which of the first three concurrent workers reaches the injected
    // failure first depends on scheduling, so assert on counts, not positions.
    expect(harness.restoreCalls).toBe(1);
    const statuses =
      harness.currentRun?.state.plan?.pages.map(({ status }) => status) ?? [];
    expect(statuses.filter((status) => status === "skipped")).toHaveLength(1);
    expect(statuses.filter((status) => status === "complete")).toHaveLength(4);
    expect(harness.finishCalls).toBe(1);
    expect(
      events.filter(
        (event) =>
          event.type === "text" &&
          event.text.includes("Reduced page concurrency to 2"),
      ),
    ).toHaveLength(1);
  });

  test("lowers concurrency after a Bedrock token-quota throttle", async () => {
    harness.planPaths = [
      "/openwiki/a.md",
      "/openwiki/b.md",
      "/openwiki/c.md",
      "/openwiki/d.md",
      "/openwiki/e.md",
    ];
    harness.pageWorkerFailures = 1;
    harness.pageWorkerFailureError = new ThrottlingException({
      message: "Too many tokens, please wait before trying again.",
      $metadata: { httpStatusCode: 429 },
    });

    const events = await runHarness({ pageConcurrency: 3 });

    // Same handling as any other 429: no immediate retry of the throttled
    // page, and one fewer worker for the rest of the run.
    expect(harness.pageRestoreCalls).toBe(0);
    expect(harness.restoreCalls).toBe(1);
    expect(
      events.filter(
        (event) =>
          event.type === "text" &&
          event.text.includes("Reduced page concurrency to 2"),
      ),
    ).toHaveLength(1);
  });

  test("does not lower concurrency for an ordinary worker failure", async () => {
    harness.planPaths = ["/openwiki/a.md", "/openwiki/b.md", "/openwiki/c.md"];
    harness.pageWorkerFailures = 1;

    const events = await runHarness({ pageConcurrency: 2 });

    // One retryable throw with no rate-limit signal: reset and retry, then the
    // page completes and the pool keeps its concurrency.
    expect(harness.pageRestoreCalls).toBe(1);
    expect(harness.restoreCalls).toBe(0);
    expect(harness.finishCalls).toBe(1);
    expect(
      events.some(
        (event) =>
          event.type === "text" &&
          event.text.includes("Reduced page concurrency"),
      ),
    ).toBe(false);
  });

  test("lets in-flight workers settle before rethrowing a fatal submission", async () => {
    harness.planPaths = ["/openwiki/fatal.md", "/openwiki/other.md"];
    harness.fatalPageSubmissions = ["/openwiki/fatal.md"];
    const release = holdPageWorkers();

    const running = runHarness({ pageConcurrency: 2 });
    await vi.waitFor(() => expect(harness.agentOptions).toHaveLength(3));
    release();

    await expect(running).rejects.toThrow(
      "injected fatal submission failure for /openwiki/fatal.md",
    );
    expect(harness.finishCalls).toBe(0);
    expect(harness.restoreCalls).toBe(0);
    expect(
      harness.currentRun?.state.plan?.pages.map(({ path, status }) => [
        path,
        status,
      ]),
    ).toEqual([
      ["/openwiki/fatal.md", "pending"],
      ["/openwiki/other.md", "complete"],
    ]);
  });

  test("does not start a newly acquired page after a sibling fails fatally", async () => {
    harness.planPaths = [
      "/openwiki/fatal.md",
      "/openwiki/other.md",
      "/openwiki/later.md",
    ];
    harness.fatalPageSubmissions = ["/openwiki/fatal.md"];
    const releaseFatal = holdPageWorkers("/openwiki/fatal.md");
    // The third acquisition belongs to the worker that completed `other`.
    const releaseAcquisition = holdNextPageAcquisition(3);

    const running = runHarness({ pageConcurrency: 2 });
    await vi.waitFor(() => expect(harness.agentOptions).toHaveLength(3));
    await vi.waitFor(() => expect(harness.nextPageCalls).toBe(3));

    releaseFatal();
    await vi.waitFor(() => expect(harness.pageSubmissionCalls).toBe(2));
    releaseAcquisition();

    await expect(running).rejects.toThrow(
      "injected fatal submission failure for /openwiki/fatal.md",
    );
    expect(harness.agentOptions).toHaveLength(3);
    expect(
      harness.currentRun?.state.plan?.pages.map(({ path, status }) => [
        path,
        status,
      ]),
    ).toEqual([
      ["/openwiki/fatal.md", "pending"],
      ["/openwiki/other.md", "complete"],
      ["/openwiki/later.md", "pending"],
    ]);
  });
});

describe("isRateLimitError", () => {
  test("recognizes status fields, codes, messages, and causes", () => {
    expect(
      isRateLimitError(Object.assign(new Error("x"), { status: 429 })),
    ).toBe(true);
    expect(
      isRateLimitError(Object.assign(new Error("x"), { statusCode: 429 })),
    ).toBe(true);
    expect(
      isRateLimitError(
        Object.assign(new Error("x"), { code: "rate_limit_exceeded" }),
      ),
    ).toBe(true);
    expect(isRateLimitError(new Error("429 Too Many Requests"))).toBe(true);
    expect(isRateLimitError(new Error("Rate limit reached for gpt"))).toBe(
      true,
    );
    expect(
      isRateLimitError(
        new Error("wrapped", {
          cause: Object.assign(new Error("inner"), { status: 429 }),
        }),
      ),
    ).toBe(true);
  });

  test("recognizes Bedrock throttling from the AWS SDK", () => {
    // Converse: HTTP 429, status only in $metadata.
    expect(
      isRateLimitError(
        new ThrottlingException({
          message: "Too many tokens, please wait before trying again.",
          $metadata: { httpStatusCode: 429 },
        }),
      ),
    ).toBe(true);
    // ConverseStream: the throttle arrives as a stream event with no HTTP
    // status, so only the exception name identifies it.
    expect(
      isRateLimitError(
        new ThrottlingException({
          message: "Too many tokens, please wait before trying again.",
          $metadata: {},
        }),
      ),
    ).toBe(true);
    expect(
      isRateLimitError(
        new ValidationException({
          message: "Input is too long for requested model.",
          $metadata: { httpStatusCode: 400 },
        }),
      ),
    ).toBe(false);
  });

  test("ignores unrelated failures and non-objects", () => {
    expect(isRateLimitError(new Error("injected page worker failure"))).toBe(
      false,
    );
    expect(
      isRateLimitError(Object.assign(new Error("x"), { status: 500 })),
    ).toBe(false);
    expect(isRateLimitError("429")).toBe(false);
    expect(isRateLimitError(undefined)).toBe(false);
    const circular: { cause?: unknown; message: string } = { message: "loop" };
    circular.cause = circular;
    expect(isRateLimitError(circular)).toBe(false);
  });
});

describe("parseWorkerToolEvent", () => {
  test("forwards only approved tool lifecycle events", () => {
    expect(
      parseWorkerToolEvent([
        [],
        "tools",
        {
          event: "on_tool_start",
          name: "read_file",
          toolCallId: "read-1",
          input: { path: "/README.md" },
        },
      ]),
    ).toMatchObject({ type: "tool_start", name: "read_file", id: "read-1" });
    expect(
      parseWorkerToolEvent([
        [],
        "tools",
        { event: "on_tool_start", name: "execute", toolCallId: "shell" },
      ]),
    ).toBeNull();
    expect(
      parseWorkerToolEvent([
        [],
        "tools",
        { event: "on_tool_start", name: "task", toolCallId: "delegate" },
      ]),
    ).toBeNull();
    expect(
      parseWorkerToolEvent([[], "messages", { text: "private narration" }]),
    ).toBeNull();
  });
});

describe("LangSmith thread grouping", () => {
  test("tags the planner and every concurrent page worker with the run's thread id", async () => {
    await runHarness({ pageConcurrency: 2 });

    // One planner plus one worker per planned page, each its own root trace.
    expect(harness.streamConfigs).toHaveLength(1 + harness.planPaths.length);
    for (const config of harness.streamConfigs) {
      expect(config.configurable).toEqual({ thread_id: HARNESS_RUN_ID });
    }
  });

  test("uses OPENWIKI_TRACE_THREAD_ID when CI sets it", async () => {
    vi.stubEnv("OPENWIKI_TRACE_THREAD_ID", " ingest-3280b3e ");
    try {
      await runHarness();
    } finally {
      vi.unstubAllEnvs();
    }

    expect(harness.streamConfigs.length).toBeGreaterThan(0);
    for (const config of harness.streamConfigs) {
      expect(config.configurable).toEqual({ thread_id: "ingest-3280b3e" });
    }
  });
});

describe("LangSmith trace names", () => {
  test("names the planner and each page worker after its page", async () => {
    await runHarness({ pageConcurrency: 2 });

    const [planner, ...workers] = harness.agentOptions.map(({ name }) => name);
    expect(planner).toBe(PLANNER_AGENT_NAME);
    // Order is the pool's (concurrent workers write the quickstart last).
    expect(workers.sort()).toEqual(
      harness.planPaths.map((path) => workerAgentName(path)).sort(),
    );
    expect(workerAgentName("/openwiki/coverage/forms/ho-3.md")).toBe(
      "worker agent: coverage/forms/ho-3",
    );
  });
});
