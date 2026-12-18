import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { runNativeRepositoryGeneration } from "../../src/agent/repository-runner.ts";

const execFileAsync = promisify(execFile);

class ScriptedToolCallingModel extends BaseChatModel {
  private index = 0;
  readonly recordedMessages: BaseMessage[][] = [];

  constructor(private readonly responses: AIMessage[]) {
    super({});
  }

  _llmType(): string {
    return "scripted-tool-calling";
  }

  bindTools() {
    return this;
  }

  _generate(messages: BaseMessage[]): Promise<ChatResult> {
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
  await execFileAsync("git", ["add", "README.md"], { cwd: root });
  await execFileAsync("git", ["commit", "-q", "-m", "init"], { cwd: root });
  return root;
}

describe("repository worker recovery against ReactAgent", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(
      tempDirs
        .splice(0)
        .map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  test("recovers planner truncation and page malformed tool calls without silent graph exit", async () => {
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

    const result = await runNativeRepositoryGeneration({
      root,
      mode: "init",
      language: "en",
      modelId: "scripted-model",
      model,
    });

    expect(result).toEqual({ skipped: false });
    expect(model.recordedMessages).toHaveLength(7);
    const quickstart = await readFile(
      path.join(root, "openwiki/quickstart.md"),
      "utf8",
    );
    expect(quickstart).toContain("# Quickstart");
  });

  const page = "/openwiki/quickstart.md";
  const call = (name: string, args: Record<string, unknown>, id = name) =>
    new AIMessage({ content: "", tool_calls: [{ id, name, args }] });
  const plan = () => [
    call("ls", { path: "/" }),
    call("submit_plan", {
      pages: [{ path: page, title: "Quickstart", purpose: "Get started." }],
    }),
    new AIMessage("Plan accepted."),
  ];

  async function runResearch(
    research: AIMessage[],
    limit = 100,
    afterWrite: AIMessage[] = [],
  ) {
    vi.stubEnv("OPENWIKI_MAX_PAGE_MODEL_CALLS", String(limit));
    const root = await createTempGitRepo();
    tempDirs.push(root);
    const planning = plan();
    const model = new ScriptedToolCallingModel([
      ...planning,
      ...research,
      call("write_file", {
        file_path: page,
        content:
          "---\ntitle: Quickstart\ndescription: Entry guide\ntype: guide\n---\n\n# Quickstart\n\nStart with README.md.\n",
      }),
      ...afterWrite,
      call("submit_page", {
        claims: [
          {
            statement: "Start with README.md.",
            evidence: [{ resource: "repo://README.md" }],
          },
        ],
      }),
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
    return model.recordedMessages
      .slice(planning.length)
      .map((messages) => messages.at(-1)?.text);
  }

  test("nudges after repeated searches even with intervening calls and a failed write", async () => {
    const prompts = await runResearch([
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
    expect(prompts.slice(0, 5).join(" ")).not.toContain("repeating");
    expect(prompts[5]).toContain("repeating");
    expect(prompts[5]).toContain("submit_page");
    expect(prompts[6]).not.toContain("repeating");
  });

  test("successful page writes and edits reset the search history", async () => {
    const search = (id: string) => call("ls", { path: "/" }, id);
    const prompts = await runResearch([search("a"), search("b")], 100, [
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
    ]);
    expect(prompts.slice(0, 9).join(" ")).not.toContain("repeating");
    expect(prompts[9]).toContain("repeating");
    expect(prompts[10]).not.toContain("Draft or refine");
  });

  test("distinguishes paginated reads from rereading the same range", async () => {
    const prompts = await runResearch(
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
  });

  test.each([
    [100, 12],
    [16, 8],
  ])(
    "encourages a draft after distinct searches with a budget of %i",
    async (limit, threshold) => {
      const prompts = await runResearch(
        Array.from({ length: threshold }, (_, i) =>
          call("glob", { pattern: `file${i}.*` }, `glob_${i}`),
        ),
        limit,
      );
      expect(prompts.slice(0, threshold).join(" ")).not.toContain(
        "Draft or refine",
      );
      expect(prompts[threshold]).toContain("Draft or refine");
      expect(prompts[threshold]).not.toContain("Stop searching");
      expect(prompts[threshold + 1]).not.toContain("Draft or refine");
    },
  );

  test("stops repeated searches after two bounded attempts without submitting a page", async () => {
    vi.stubEnv("OPENWIKI_MAX_PAGE_MODEL_CALLS", "6");
    const root = await createTempGitRepo();
    tempDirs.push(root);
    const model = new ScriptedToolCallingModel([
      ...plan(),
      ...Array.from({ length: 12 }, (_, i) =>
        call("ls", { path: "/" }, `search_${i}`),
      ),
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
            evidence: [{ resource: "repo://README.md" }],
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
    expect(prompts.slice(5)).toEqual(prompts.slice(3, 5));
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
