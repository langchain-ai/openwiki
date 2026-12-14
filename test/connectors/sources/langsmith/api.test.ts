import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

/**
 * Hoisted control surface for the mocked LangSmith SDK Client.
 */
const sdk = vi.hoisted(() => ({
  getProjectUrl: vi.fn(),
  queryArgs: [] as Record<string, unknown>[],
  readProject: vi.fn(),
  runs: [] as unknown[],
}));

vi.mock("langsmith", () => {
  // Sync generators suffice: the api layer consumes them via `for await`.
  class Client {
    constructor() {}

    runs = {
      *query(args: Record<string, unknown>) {
        sdk.queryArgs.push(args);
        yield* sdk.runs;
      },
    };

    readProject = sdk.readProject;
    getProjectUrl = sdk.getProjectUrl;
  }

  return { Client };
});

const { createLangSmithApi, isRateLimitError } =
  await import("../../../../src/connectors/sources/langsmith/api.ts");

beforeEach(() => {
  sdk.runs = [];
  sdk.queryArgs = [];
  sdk.getProjectUrl.mockReset();
  sdk.readProject.mockReset();
});

function api() {
  return createLangSmithApi("https://api.smith.langchain.com", "lsv2_test_key");
}

describe("resolveProject", () => {
  test("maps a project name to its UUID and URL", async () => {
    sdk.readProject.mockResolvedValue({ id: "proj-123" });
    sdk.getProjectUrl.mockResolvedValue(
      "https://smith.langchain.com/o/x/projects/p/proj-123",
    );

    const resolved = await api().resolveProject("my-project");

    expect(sdk.readProject).toHaveBeenCalledWith({ projectName: "my-project" });
    expect(sdk.getProjectUrl).toHaveBeenCalledWith({ projectId: "proj-123" });
    expect(resolved).toEqual({
      id: "proj-123",
      url: "https://smith.langchain.com/o/x/projects/p/proj-123",
    });
  });
});

describe("listRootRuns", () => {
  test("queries v2 root runs with lean fields, caps at limit, and sorts newest first", async () => {
    sdk.runs = [
      { id: "old", start_time: "2026-07-20T00:00:00.000Z" },
      { id: "new", start_time: "2026-07-22T00:00:00.000Z" },
      { id: "mid", start_time: "2026-07-21T00:00:00.000Z" },
      { id: "extra", start_time: "2026-07-23T00:00:00.000Z" },
    ];

    const runs = await api().listRootRuns("proj-1", {
      limit: 3,
      startTime: "2026-07-19T00:00:00.000Z",
    });

    expect(runs.map((run) => run.id)).toEqual(["new", "mid", "old"]);
    const args = sdk.queryArgs[0] ?? {};
    expect(args.is_root).toBe(true);
    expect(args.project_ids).toEqual(["proj-1"]);
    expect(args.include_subtree_usage).toBe(true);
    expect(args.min_start_time).toBe("2026-07-19T00:00:00.000Z");
    expect(args.selects).toContain("TRACE_ID");
    expect(args.selects).not.toContain("INPUTS");
    expect(args.selects).not.toContain("OUTPUTS");
  });

  test("bounds the query to the default lookback when there is no window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-21T00:00:00.000Z"));
    try {
      await api().listRootRuns("proj-1", { limit: 5 });
    } finally {
      vi.useRealTimers();
    }

    // v2 would otherwise silently default to the last 24 hours.
    expect(sdk.queryArgs[0]?.min_start_time).toBe("2026-07-07T00:00:00.000Z");
  });
});

describe("fetchTrace", () => {
  test("scopes to the trace, its project and root start, and caps at MAX_TRACE_RUNS", async () => {
    sdk.runs = Array.from({ length: 600 }, (_, i) => ({ id: `r-${i}` }));

    const runs = await api().fetchTrace("trace-1", {
      projectId: "proj-1",
      startTime: "2026-07-21T00:00:00.000Z",
    });

    const args = sdk.queryArgs[0] ?? {};
    expect(args.trace_id).toBe("trace-1");
    expect(args.project_ids).toEqual(["proj-1"]);
    expect(args.min_start_time).toBe("2026-07-21T00:00:00.000Z");
    expect(args.selects).toContain("PARENT_RUN_IDS");
    expect(args.selects).not.toContain("INPUTS");
    expect(runs).toHaveLength(500);
  });

  test("maps v2 ancestors onto parent_run_id", async () => {
    sdk.runs = [
      { id: "root", parent_run_ids: [] },
      { id: "child", parent_run_ids: ["root"] },
      { id: "grandchild", parent_run_ids: ["root", "child"] },
    ];

    const runs = await api().fetchTrace("root", { projectId: "proj-1" });

    expect(runs.map((run) => run.parent_run_id)).toEqual([
      undefined,
      "root",
      "child",
    ]);
    expect(runs[0]).not.toHaveProperty("parent_run_ids");
  });
});

describe("isRateLimitError", () => {
  test.each([
    [
      "an SDK 429 message",
      new Error(
        "Failed to fetch /runs/query. Received status [429]: Too Many Requests. Rate limit exceeded",
      ),
    ],
    ["a status property", { status: 429 }],
    ["a rate-limit phrase", new Error("Rate limit exceeded")],
  ])("detects %s", (_label, error) => {
    expect(isRateLimitError(error)).toBe(true);
  });

  test.each([
    ["a 500", new Error("Received status [500]")],
    ["a generic error", new Error("boom")],
    ["a 429-lookalike id", new Error("run 4290 not found")],
  ])("ignores %s", (_label, error) => {
    expect(isRateLimitError(error)).toBe(false);
  });
});

describe("rate-limit retry", () => {
  const rateLimit = () =>
    new Error(
      "Failed to fetch /sessions. Received status [429]: Too Many Requests. Rate limit exceeded",
    );

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("retries a 429 then succeeds", async () => {
    sdk.readProject
      .mockRejectedValueOnce(rateLimit())
      .mockResolvedValue({ id: "p-1" });
    sdk.getProjectUrl.mockResolvedValue("https://smith/p");

    const promise = api().resolveProject("proj");
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toEqual({
      id: "p-1",
      url: "https://smith/p",
    });
    expect(sdk.readProject).toHaveBeenCalledTimes(2);
  });

  test("gives up after the attempt cap and rethrows", async () => {
    sdk.readProject.mockRejectedValue(rateLimit());

    const settled = api()
      .resolveProject("proj")
      .catch((error: unknown) => error);
    await vi.runAllTimersAsync();

    expect(String(await settled)).toMatch(/429/u);
    expect(sdk.readProject).toHaveBeenCalledTimes(5); // MAX_RETRY_ATTEMPTS
  });

  test("does not retry a non-rate-limit error", async () => {
    sdk.readProject.mockRejectedValue(new Error("boom 500"));

    const settled = api()
      .resolveProject("proj")
      .catch((error: unknown) => error);
    await vi.runAllTimersAsync();

    expect(String(await settled)).toMatch(/boom/u);
    expect(sdk.readProject).toHaveBeenCalledTimes(1);
  });
});
