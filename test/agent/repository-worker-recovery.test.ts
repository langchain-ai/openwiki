import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  BaseChatModel,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import {
  AIMessage,
  ToolMessage,
  type BaseMessage,
} from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { OpenWikiLocalShellBackend } from "../../src/agent/docs-only-backend.ts";
import { runNativeRepositoryGeneration } from "../../src/agent/repository-runner.ts";
import type { RepositoryGenerationProgressEvent } from "../../src/agent/types.ts";
import { appendRunLogEvent } from "../../src/cli/run-log/reducer.ts";
import {
  findRunSummary,
  formatRunCompletionTitle,
} from "../../src/cli/run-log/summary.ts";
import type { RunLogItem } from "../../src/cli/run-log/types.ts";
import { prepareRepositoryWikiLocation } from "../../src/repository-wiki/preparation.ts";

const execFileAsync = promisify(execFile);

class ScriptedToolCallingModel extends BaseChatModel {
  private index = 0;
  private offeredTools: string[] = [];
  readonly recordedTools: string[][] = [];
  readonly recordedMessages: BaseMessage[][] = [];

  constructor(private readonly responses: AIMessage[]) {
    super({});
  }

  _llmType(): string {
    return "scripted-tool-calling";
  }

  bindTools(tools: BindToolsInput[]) {
    this.offeredTools = tools.flatMap((tool) =>
      "name" in tool && typeof tool.name === "string" ? [tool.name] : [],
    );
    return this;
  }

  _generate(messages: BaseMessage[]): Promise<ChatResult> {
    this.recordedTools.push(this.offeredTools);
    this.recordedMessages.push([...messages]);
    const response = this.responses[this.index];
    if (!response) {
      return Promise.reject(
        new Error(`Unexpected model call #${this.index + 1}.`),
      );
    }
    this.index += 1;
    return Promise.resolve({
      generations: [{ text: response.text, message: response }],
    });
  }
}

async function createTempGitRepo(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "openwiki-worker-recovery-"));
  await execFileAsync("git", ["init", "-q"], { cwd: root });
  await execFileAsync("git", ["config", "user.name", "OpenWiki Test"], {
    cwd: root,
  });
  await execFileAsync("git", ["config", "user.email", "test@example.com"], {
    cwd: root,
  });
  await writeFile(
    path.join(root, "README.md"),
    "# Test Repo\n\nEntry point for repository recovery tests.\n",
    "utf8",
  );
  await mkdir(path.join(root, "docs", "guide"), { recursive: true });
  await writeFile(path.join(root, "docs", "guide", "start.md"), "# Start\n");
  await execFileAsync("git", ["add", "README.md", "docs"], { cwd: root });
  await execFileAsync("git", ["commit", "-q", "-m", "init"], { cwd: root });
  return root;
}

describe("repository worker recovery against ReactAgent", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await Promise.all(
      tempDirs
        .splice(0)
        .map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  test("recovers planner truncation, empty page replies and malformed calls without losing edits", async () => {
    const root = await createTempGitRepo();
    tempDirs.push(root);

    const model = new ScriptedToolCallingModel([
      new AIMessage({
        content: "",
        tool_calls: [],
        invalid_tool_calls: [
          {
            id: "call_plan_truncated",
            name: "submit_plan",
            args: '{"pages":[{"path":"/openwiki/quickstart.md"',
            error: "Unexpected end of JSON input",
            type: "invalid_tool_call",
          },
        ],
        response_metadata: { stop_reason: "max_tokens" },
      }),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call_plan_ok",
            name: "submit_plan",
            args: {
              pages: [
                {
                  path: "/openwiki/quickstart.md",
                  title: "Quickstart",
                  purpose: "Route new readers to repository entrypoints.",
                  seedPaths: ["README.md"],
                },
              ],
            },
          },
        ],
      }),
      new AIMessage({ content: "Plan accepted.", tool_calls: [] }),
      call("read_file", { file_path: "/README.md" }),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call_write_quickstart",
            name: "write_file",
            args: {
              file_path: "/openwiki/quickstart.md",
              content:
                "---\ntitle: Quickstart\ndescription: Entry guide\ntype: guide\n---\n\n# Quickstart\n\nStart with [README.md](../README.md).\n",
            },
          },
        ],
      }),
      new AIMessage({
        content: "",
        response_metadata: { finish_reason: "stop" },
      }),
      new AIMessage({
        content: "",
        tool_calls: [],
        invalid_tool_calls: [
          {
            id: "call_page_malformed",
            name: "submit_page",
            args: '{"claims": [broken]}',
            error: "Malformed args.",
            type: "invalid_tool_call",
          },
        ],
      }),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call_page_ok",
            name: "submit_page",
            args: {
              claims: [
                {
                  statement: "README.md is the repository entry point.",
                  evidence: [{ resource: "repo://README.md#L1-L3" }],
                },
              ],
            },
          },
        ],
      }),
      new AIMessage({ content: "Page submitted.", tool_calls: [] }),
    ]);

    let finalizing: RepositoryGenerationProgressEvent | undefined;
    const result = await runNativeRepositoryGeneration({
      root,
      mode: "init",
      language: "en",
      modelId: "scripted-model",
      model,
      onEvent: (event) => {
        if (
          event.type === "repository_progress" &&
          event.stage === "finalizing"
        ) {
          finalizing = event;
        }
      },
    });

    expect(result).toEqual({ skipped: false });
    expect(finalizing).toEqual({
      type: "repository_progress",
      stage: "finalizing",
      resumed: false,
      pageCount: 1,
    });
    expect(model.recordedMessages).toHaveLength(9);
    expect(model.recordedMessages[6]?.at(-1)?.text).toContain(
      "without calling submit_page",
    );
    const quickstart = await readFile(
      path.join(root, "openwiki/quickstart.md"),
      "utf8",
    );
    expect(quickstart).toContain("# Quickstart");
  });

  const page = "/openwiki/quickstart.md";
  const call = (name: string, args: Record<string, unknown>, id = name) =>
    new AIMessage({ content: "", tool_calls: [{ id, name, args }] });
  const plan = (seedPaths: string[] = []) => [
    call("ls", { path: "/" }),
    call("submit_plan", {
      pages: [
        { path: page, title: "Quickstart", purpose: "Get started.", seedPaths },
      ],
    }),
    new AIMessage("Plan accepted."),
  ];

  const submit = (id: string, resource = "repo://README.md#L1-L3") =>
    call(
      "submit_page",
      {
        claims: [
          {
            statement: "Start with README.md.",
            evidence: [{ resource }],
          },
        ],
      },
      id,
    );

  test.each([
    {
      requestedDirectory: undefined,
      submitQuickstart: false,
      title: "Generated 0 OpenWiki pages in 3s (3 skipped)",
    },
    {
      requestedDirectory: "docs/wiki",
      submitQuickstart: true,
      title: "Generated 1 OpenWiki page in 3s (2 skipped)",
    },
  ])(
    "reports '$title' after rolling back drafts",
    async ({ requestedDirectory, submitQuickstart, title }) => {
      vi.stubEnv("OPENWIKI_MAX_PAGE_MODEL_CALLS", "10");
      const root = await createTempGitRepo();
      tempDirs.push(root);
      const { location } = await prepareRepositoryWikiLocation(root, {
        mode: "init",
        requestedDirectory,
      });
      const quickstart = `/${location.directory}/quickstart.md`;
      const topicPages = [
        `/${location.directory}/draft guide.md`,
        `/${location.directory}/worker_notes.md`,
      ];
      const pages = [...topicPages, quickstart];
      const skippedPages = submitQuickstart ? topicPages : pages;
      const writeDraft = (filePath: string, id: string) =>
        call(
          "write_file",
          {
            file_path: filePath,
            content:
              "---\ntitle: Worker draft\ndescription: Fixture page\ntype: guide\n---\n\n# Worker draft\n",
          },
          id,
        );
      const abandonDrafts = skippedPages.flatMap((filePath, index) => [
        writeDraft(filePath, `draft-${index}-1`),
        new AIMessage("Leaving this draft unsubmitted."),
        writeDraft(filePath, `draft-${index}-2`),
        new AIMessage("Leaving this draft unsubmitted again."),
      ]);
      const model = new ScriptedToolCallingModel([
        call("submit_plan", {
          pages: pages.map((filePath) => ({
            path: filePath,
            title: path.basename(filePath),
            purpose: "Document this repository.",
          })),
        }),
        new AIMessage("Plan accepted."),
        ...abandonDrafts,
        ...(submitQuickstart
          ? [
              writeDraft(quickstart, "write-quickstart"),
              submit("submit-quickstart"),
              new AIMessage("Page submitted."),
            ]
          : []),
      ]);

      let log: RunLogItem[] = [];
      let draftsBeforeFinalizing: string[] | undefined;
      const observedWrites: string[] = [];
      const ref = { current: 0 };
      await runNativeRepositoryGeneration({
        root,
        mode: "init",
        wikiLocation: location,
        modelId: "scripted-model",
        model,
        onEvent: (event) => {
          if (
            event.type === "tool_end" &&
            event.name === "write_file" &&
            event.status === "finished" &&
            event.page &&
            existsSync(path.join(root, event.page))
          ) {
            observedWrites.push(event.page);
          }
          if (
            event.type === "repository_progress" &&
            event.stage === "finalizing"
          ) {
            draftsBeforeFinalizing = findRunSummary(log)?.writtenPaths;
          }
          log = appendRunLogEvent(log, event, ref, location.directory);
        },
      });

      expect(observedWrites).toEqual([
        ...skippedPages.flatMap((filePath) => [filePath, filePath]),
        ...(submitQuickstart ? [quickstart] : []),
      ]);
      expect(draftsBeforeFinalizing).toEqual(
        pages.map((filePath) => filePath.slice(1)),
      );
      expect(findRunSummary(log)?.writtenPaths).toEqual(
        submitQuickstart ? [quickstart.slice(1)] : [],
      );
      expect(
        log.find((item) => item.type === "repository_progress")?.skippedPages,
      ).toEqual(skippedPages.map((filePath) => filePath.slice(1)));
      expect(formatRunCompletionTitle("init", log, 3_000)).toBe(title);
      const notices = log.filter((item) => item.type === "notice");
      expect(notices).toHaveLength(skippedPages.length);
      for (const [index, filePath] of skippedPages.entries()) {
        expect(notices[index]?.content).toContain(
          `${filePath} was restored after its worker exited without submitting.`,
        );
        await expect(readFile(path.join(root, filePath))).rejects.toMatchObject(
          { code: "ENOENT" },
        );
      }
      if (submitQuickstart) {
        expect(await readFile(path.join(root, quickstart), "utf8")).toContain(
          "# Worker draft",
        );
      }
    },
  );

  async function runResearch(
    research: AIMessage[],
    limit = 100,
    afterWrite: AIMessage[] = [],
    seedPaths: string[] = [],
  ) {
    vi.stubEnv("OPENWIKI_MAX_PAGE_MODEL_CALLS", String(limit));
    const root = await createTempGitRepo();
    tempDirs.push(root);
    const planning = plan(seedPaths);
    const model = new ScriptedToolCallingModel([
      ...planning,
      ...research,
      call("write_file", {
        file_path: page,
        content:
          "---\ntitle: Quickstart\ndescription: Entry guide\ntype: guide\n---\n\n# Quickstart\n\nStart with README.md.\n",
      }),
      ...afterWrite,
      submit("final"),
      new AIMessage("Page submitted."),
    ]);
    await runNativeRepositoryGeneration({
      root,
      mode: "init",
      modelId: "scripted-model",
      model,
    });
    expect(await readFile(path.join(root, page), "utf8")).toContain(
      "# Quickstart",
    );
    const messages = model.recordedMessages.slice(planning.length);
    return {
      prompts: messages.map((turn) => turn.at(-1)?.text),
      tools: model.recordedTools.slice(planning.length),
      results: messages
        .at(-1)
        ?.filter((message) => ToolMessage.isInstance(message)),
    };
  }

  test("retries whole-file evidence with a range and completes the same page", async () => {
    const { results, prompts } = await runResearch([], 100, [
      submit("whole-file", "repo://README.md"),
    ]);

    const rejection = results?.find(
      ({ tool_call_id }) => tool_call_id === "whole-file",
    );
    expect(rejection?.status).toBe("error");
    expect(rejection?.text).toContain("Whole-file evidence: repo://README.md");
    expect(rejection?.text).toContain("call submit_page again");
    expect(results?.at(-1)?.text).toContain('"status":"complete"');
    expect(prompts).toHaveLength(4);
  });

  test("rejects unread seeds only once, counting successful reads across writes", async () => {
    const { results } = await runResearch(
      [
        call("read_file", { file_path: "/README.md" }, "read"),
        call("read_file", { file_path: "/missing.md" }, "failed"),
      ],
      16,
      [submit("early")],
      ["README.md", "missing.md", "other.md"],
    );
    const rejection = results?.find(
      (message) => message.tool_call_id === "early",
    );
    expect(rejection?.status).toBe("error");
    expect(rejection?.text).toContain('"status":"rejected"');
    expect(rejection?.text).toContain("missing.md");
    expect(rejection?.text).toContain("other.md");
    expect(rejection?.text).not.toContain("README.md");
    expect(rejection?.text).toContain("call submit_page again");
    expect(
      results?.find((message) => message.tool_call_id === "final")?.status,
    ).toBe("success");
  });

  test("covers ancestor directories but not partial prefixes or sibling files", async () => {
    const { results } = await runResearch(
      [call("read_file", { file_path: "/docs/guide/start.md" })],
      100,
      [submit("early")],
      ["docs", "./docs/guide/", "doc", "docs/guide/other.md"],
    );
    const rejection = results?.find(
      (message) => message.tool_call_id === "early",
    );
    expect(JSON.parse(rejection?.text ?? "{}")).toMatchObject({
      message: 'Unread seed paths: ["doc","docs/guide/other.md"]',
    });
  });

  test("accepts the first submission when all seeds were read before drafting", async () => {
    const { results } = await runResearch(
      [call("read_file", { file_path: "/README.md" })],
      100,
      [],
      ["./README.md"],
    );
    expect(
      results?.find((message) => message.tool_call_id === "final")?.status,
    ).toBe("success");
  });

  test("accepts unread seeds with ten calls left", async () => {
    const { results } = await runResearch([], 12, [], ["README.md"]);
    expect(
      results?.find((message) => message.tool_call_id === "final")?.status,
    ).toBe("success");
  });

  test("accepts unread seeds while tools are restricted even with more than ten calls left", async () => {
    const { tools, results } = await runResearch(
      Array.from({ length: 13 }, (_, i) =>
        call("glob", { pattern: `file${i}` }, `glob_${i}`),
      ),
      26,
      [],
      ["README.md"],
    );
    expect(tools[14]).not.toContain("glob");
    expect(
      results?.find((message) => message.tool_call_id === "final")?.status,
    ).toBe("success");
  });

  test("nudges after repeated searches even with intervening calls and a failed write", async () => {
    const grep = vi.spyOn(OpenWikiLocalShellBackend.prototype, "grep");
    const { prompts, results } = await runResearch([
      call("grep", { pattern: "entry", path: "/" }, "a"),
      call("ls", { path: "/" }),
      call("grep", { path: "/", pattern: "entry" }, "b"),
      call(
        "write_file",
        { file_path: "/other.md", content: "wrong page" },
        "blocked",
      ),
      call("grep", { pattern: "entry", path: "/" }, "c"),
    ]);
    expect(grep).toHaveBeenCalledTimes(1);
    const duplicate = results?.find((result) => result.tool_call_id === "b");
    expect(duplicate?.status).toBe("error");
    expect(duplicate?.text).toContain("Reuse");
    expect(prompts.slice(0, 5).join(" ")).not.toContain("repeating");
    expect(prompts[5]).toBe(
      "You are repeating the same search or read. Reuse the results.",
    );
    expect(prompts[6]).not.toContain("repeating");
  });

  test("successful page writes and edits reset the search history", async () => {
    const glob = vi.spyOn(OpenWikiLocalShellBackend.prototype, "glob");
    const search = (id: string) => call("glob", { pattern: "*.md" }, id);
    const { prompts, results } = await runResearch(
      [search("a"), search("b")],
      100,
      [
        search("c"),
        search("d"),
        call("edit_file", {
          file_path: page,
          old_string: "Entry guide",
          new_string: "Repository entry guide",
        }),
        search("e"),
        search("f"),
        search("g"),
      ],
    );
    expect(glob).toHaveBeenCalledTimes(3);
    expect(prompts.slice(0, 9).join(" ")).not.toContain("repeating");
    expect(prompts[9]).toContain("repeating");
    expect(prompts[10]).not.toContain("repeating");
    expect(results?.find((result) => result.tool_call_id === "b")?.status).toBe(
      "error",
    );
    expect(
      results?.find((result) => result.tool_call_id === "c")?.text,
    ).toContain("README.md");
  });

  test("distinguishes paginated reads from rereading the same range", async () => {
    const read = vi.spyOn(OpenWikiLocalShellBackend.prototype, "read");
    const { prompts } = await runResearch(
      [0, 1, 2, 0, 0].map((offset, i) =>
        call(
          "read_file",
          { file_path: "/README.md", offset, limit: 1 },
          `read_${i}`,
        ),
      ),
    );
    expect(prompts.slice(0, 5).join(" ")).not.toContain("repeating");
    expect(prompts[5]).toContain("repeating");
    expect(read).toHaveBeenCalledTimes(3);
  });

  test("allows rereading a trimmed result but still skips a visible lookup", async () => {
    vi.stubEnv("OPENWIKI_MAX_INPUT_TOKENS", "1");
    const read = vi
      .spyOn(OpenWikiLocalShellBackend.prototype, "read")
      .mockResolvedValue({
        content:
          "A long line of source evidence.\n".repeat(90) + "end of source",
      });
    const glob = vi.spyOn(OpenWikiLocalShellBackend.prototype, "glob");
    const { prompts, results } = await runResearch([
      call("read_file", { file_path: "/README.md" }, "first"),
      call("glob", { pattern: "*.md" }, "short"),
      call("glob", { pattern: "*.md" }, "duplicate"),
      call("read_file", { file_path: "/README.md" }, "reread"),
    ]);
    expect(prompts[1]).toContain("end of source");
    expect(
      results?.find((result) => result.tool_call_id === "first")?.text,
    ).toContain("Read the source again");
    expect(prompts[4]).toContain("end of source");
    expect(read).toHaveBeenCalledTimes(2);
    expect(glob).toHaveBeenCalledTimes(1);
  });

  test("retries a failed lookup before suppressing duplicates", async () => {
    const read = vi
      .spyOn(OpenWikiLocalShellBackend.prototype, "read")
      .mockResolvedValueOnce({ error: "Transient read error" });
    const { results } = await runResearch(
      ["a", "b", "c"].map((id) =>
        call("read_file", { file_path: "/README.md" }, id),
      ),
    );
    expect(read).toHaveBeenCalledTimes(2);
    expect(
      results?.find((result) => result.tool_call_id === "b")?.text,
    ).toContain("Test Repo");
  });

  test("allows retries when ls reports a directory error as text", async () => {
    const ls = vi
      .spyOn(OpenWikiLocalShellBackend.prototype, "ls")
      .mockResolvedValue({ error: "Directory unavailable" });
    const { results } = await runResearch(
      ["a", "b"].map((id) => call("ls", { path: "/src" }, id)),
    );
    expect(ls.mock.calls.filter(([dir]) => dir === "/src")).toHaveLength(2);
    expect(
      results?.find((result) => result.tool_call_id === "b")?.text,
    ).toContain("Directory unavailable");
  });

  test("suppresses parallel duplicates and keeps them blocked across reminders", async () => {
    const glob = vi.spyOn(OpenWikiLocalShellBackend.prototype, "glob");
    const args = { pattern: "*.md" };
    await runResearch([
      new AIMessage({
        content: "",
        tool_calls: ["a", "b", "c"].map((id) => ({ name: "glob", args, id })),
      }),
      call("glob", args, "d"),
    ]);
    expect(glob).toHaveBeenCalledTimes(1);
  });

  test("narrows both advertised and executable tools after half a budget without writing", async () => {
    const glob = vi.spyOn(OpenWikiLocalShellBackend.prototype, "glob");
    const read = vi.spyOn(OpenWikiLocalShellBackend.prototype, "read");
    const { tools, results } = await runResearch(
      [
        ...Array.from({ length: 7 }, (_, i) =>
          call("glob", { pattern: `file${i}` }, `glob_${i}`),
        ),
        call(
          "write_file",
          { file_path: "/other.md", content: "wrong page" },
          "failed",
        ),
        call("glob", { pattern: "blocked" }, "late_glob"),
        call("read_file", { file_path: "/README.md" }, "verify"),
      ],
      16,
      [
        call("glob", { pattern: "still blocked" }, "after_write"),
        call("read_file", { file_path: "/README.md", offset: 1 }, "late_read"),
        call("inspect_claims", {}),
      ],
    );
    const finish = ["edit_file", "inspect_claims", "submit_page", "write_file"];
    expect(tools[7]).toContain("glob");
    expect([...tools[8]].sort()).toEqual([...finish, "read_file"].sort());
    expect(tools[11]).not.toContain("glob");
    expect([...tools[12]].sort()).toEqual(finish);
    expect(glob).toHaveBeenCalledTimes(7);
    expect(read).toHaveBeenCalledTimes(1);
    for (const id of ["late_glob", "after_write", "late_read"]) {
      expect(results).toContainEqual(
        expect.objectContaining({ tool_call_id: id, status: "error" }),
      );
    }
  });

  test("keeps discovery available for a worker that drafted early", async () => {
    const { tools } = await runResearch(
      [],
      8,
      Array.from({ length: 5 }, (_, i) =>
        call("glob", { pattern: `file${i}` }, `glob_${i}`),
      ),
    );
    expect(tools[5]).toContain("glob");
  });

  test("asks for a write and continued research after 12 distinct lookups", async () => {
    const { prompts } = await runResearch(
      Array.from({ length: 12 }, (_, i) =>
        call("glob", { pattern: `file${i}.*` }, `glob_${i}`),
      ),
    );
    expect(prompts.slice(0, 12).join(" ")).not.toContain(
      "Write what you have verified",
    );
    expect(prompts[12]).toContain(
      "Write what you have verified into the page now, then continue with the next uncovered seed path or gap",
    );
    expect(prompts[12]).toContain(
      "Submit only when the seed paths are covered or deliberately excluded",
    );
    expect(prompts[12]).not.toContain("If ready, call submit_page now");
    expect(prompts[13]).not.toContain("Write what you have verified");
  });

  test("prioritizes finishing when the research window ends at tool restriction", async () => {
    const { prompts } = await runResearch(
      Array.from({ length: 8 }, (_, i) =>
        call("glob", { pattern: `file${i}.*` }, `glob_${i}`),
      ),
      16,
    );
    expect(prompts[8]).toContain("Broad searches are disabled");
    expect(prompts[8]).not.toContain("then continue");
  });

  async function exhaustAttempts(attempt: () => AIMessage[]) {
    vi.stubEnv("OPENWIKI_MAX_PAGE_MODEL_CALLS", "6");
    const root = await createTempGitRepo();
    tempDirs.push(root);
    const model = new ScriptedToolCallingModel([
      ...plan(),
      ...attempt(),
      ...attempt(),
    ]);
    const warnings: string[] = [];
    await runNativeRepositoryGeneration({
      root,
      mode: "init",
      modelId: "scripted-model",
      model,
      onEvent: (event) => {
        if (event.type === "text") warnings.push(event.text);
      },
    });

    expect(model.recordedMessages).toHaveLength(15);
    expect(model.recordedMessages[3]?.at(-1)?.text).not.toContain(
      "Stop searching",
    );
    expect(model.recordedMessages[4]?.at(-1)?.text).toContain("5 model calls");
    expect(
      warnings.filter((message) =>
        message.includes("OPENWIKI_MAX_PAGE_MODEL_CALLS=6"),
      ),
    ).toHaveLength(2);
    expect(warnings.join(" ")).toContain("skipped");
    await expect(readFile(path.join(root, page))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }

  test("stops repeated searches after two bounded attempts without submitting a page", async () => {
    await exhaustAttempts(() =>
      Array.from({ length: 6 }, (_, i) =>
        call("ls", { path: "/" }, `search_${i}`),
      ),
    );
  });

  test("alternating writes and reads reset lookups but not the model call cap", async () => {
    const read = vi.spyOn(OpenWikiLocalShellBackend.prototype, "read");
    const lookup = (id: string) =>
      call("read_file", { file_path: "/README.md" }, id);
    const edit = (from: string, to: string) =>
      call(
        "edit_file",
        { file_path: page, old_string: from, new_string: to },
        `edit_${to}`,
      );
    await exhaustAttempts(() => [
      call("write_file", { file_path: page, content: "Draft one" }),
      lookup("read_1"),
      edit("one", "two"),
      lookup("read_2"),
      edit("two", "three"),
      lookup("read_3"),
    ]);
    expect(read).toHaveBeenCalledTimes(6);
  });

  test("counts in-turn recovery, resets the page budget on retry and accepts a last-call submission", async () => {
    vi.stubEnv("OPENWIKI_MAX_PAGE_MODEL_CALLS", "2");
    const root = await createTempGitRepo();
    tempDirs.push(root);
    const model = new ScriptedToolCallingModel([
      ...plan(),
      call("read_file", { file_path: "/README.md" }),
      new AIMessage({
        content: "",
        response_metadata: { stop_reason: "max_tokens" },
      }),
      call("write_file", {
        file_path: page,
        content:
          "---\ntitle: Quickstart\ndescription: Entry guide\ntype: guide\n---\n\n# Quickstart\n\nStart with [README.md](../README.md).\n",
      }),
      call("submit_page", {
        claims: [
          {
            statement: "Start with README.md.",
            evidence: [{ resource: "repo://README.md#L1-L3" }],
          },
        ],
      }),
    ]);

    await runNativeRepositoryGeneration({
      root,
      mode: "init",
      modelId: "scripted-model",
      model,
    });

    expect(model.recordedMessages).toHaveLength(7);
    const prompts = model.recordedMessages.map(
      (messages) => messages.at(-1)?.text,
    );
    expect(prompts.slice(0, 3).join(" ")).not.toContain("model call");
    expect(prompts[3]).toContain("2 model calls");
    expect(prompts[3]).toContain("submit_page");
    expect(prompts[4]).toContain("1 model call");
    expect(prompts[5]).toEqual(prompts[3]);
    expect(prompts[6]).toContain("1 model call");
    expect(model.recordedTools[4]).not.toContain("glob");
    expect(model.recordedTools[5]).toContain("glob");
    expect(await readFile(path.join(root, page), "utf8")).toContain(
      "# Quickstart",
    );
  });

  test("surfaces the root cause when planner invalid_tool_calls exhaust retries", async () => {
    const root = await createTempGitRepo();
    tempDirs.push(root);

    const invalidPlanResponse = () =>
      new AIMessage({
        content: "",
        tool_calls: [],
        invalid_tool_calls: [
          {
            id: "call_bad",
            name: "submit_plan",
            args: '{"deletePages":[], "pages" string="false">[]}}',
            error: "Malformed args.",
            type: "invalid_tool_call",
          },
        ],
      });

    const model = new ScriptedToolCallingModel([
      invalidPlanResponse(),
      invalidPlanResponse(),
      invalidPlanResponse(),
    ]);

    await expect(
      runNativeRepositoryGeneration({
        root,
        mode: "init",
        language: "en",
        modelId: "scripted-model",
        model,
      }),
    ).rejects.toThrow(
      "Repository planning worker produced invalid tool calls without a valid tool call (submit_plan: Malformed args.).",
    );
    expect(model.recordedMessages).toHaveLength(3);
  });
});
