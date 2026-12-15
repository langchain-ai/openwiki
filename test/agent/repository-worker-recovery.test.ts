import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { ChatExaone } from "langchain-exaone";
import { afterEach, describe, expect, test } from "vitest";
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

class StreamingExaoneWorkerModel extends ChatExaone {
  override async _generate(
    ...args: Parameters<ChatExaone["_generate"]>
  ): Promise<ChatResult> {
    let generation;
    for await (const chunk of this._streamResponseChunks(...args)) {
      generation = generation ? generation.concat(chunk) : chunk;
    }
    if (!generation) throw new Error("Expected an EXAONE stream result.");
    return { generations: [generation] };
  }
}

function mockExaoneWorker(responses: AIMessage[], streaming: boolean) {
  const calls: { stream?: boolean; messages?: { tool_call_id?: string }[] }[] =
    [];
  const Model = streaming ? StreamingExaoneWorkerModel : ChatExaone;
  const model = new Model({
    apiKey: "test-key",
    baseUrl: "https://example.test/v1",
    maxRetries: 0,
    fetch: (_url, init) => {
      if (typeof init?.body !== "string")
        throw new Error("Expected a JSON request body.");
      const body = JSON.parse(init.body) as (typeof calls)[number];
      calls.push(body);
      const response = responses[calls.length - 1];
      if (!response) throw new Error("Unexpected model call");
      const valid = response.tool_calls ?? [];
      const invalid = response.invalid_tool_calls ?? [];
      const toolCalls = [...valid, ...invalid].map((call, index) => ({
        index,
        id: call.id,
        type: "function",
        function: {
          name: call.name,
          arguments:
            typeof call.args === "string"
              ? call.args
              : JSON.stringify(call.args),
        },
      }));
      const finish =
        response.response_metadata.stop_reason === "max_tokens"
          ? "length"
          : toolCalls.length
            ? "tool_calls"
            : "stop";
      const delta = {
        role: "assistant",
        content: response.text || null,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      };
      const envelope = { id: "completion", model: "k-exaone" };
      if (!body.stream)
        return Promise.resolve(
          Response.json({
            ...envelope,
            choices: [{ index: 0, message: delta, finish_reason: finish }],
          }),
        );
      const frames = [
        { ...envelope, choices: [{ index: 0, delta, finish_reason: null }] },
        {
          ...envelope,
          choices: [{ index: 0, delta: {}, finish_reason: finish }],
        },
      ];
      return Promise.resolve(
        new Response(
          frames
            .map((frame) => "data: " + JSON.stringify(frame) + "\n\n")
            .join("") + "data: [DONE]\n\n",
          {
            headers: { "Content-Type": "text/event-stream" },
          },
        ),
      );
    },
  });
  return { model, calls };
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
    await Promise.all(
      tempDirs
        .splice(0)
        .map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  test.each(["scripted", "exaone", "exaone SSE"] as const)(
    "recovers planner truncation and page malformed tool calls with %s",
    async (kind) => {
      const root = await createTempGitRepo();
      tempDirs.push(root);

      const responses = [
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
      ];
      const scripted = new ScriptedToolCallingModel(responses);
      const exaone = mockExaoneWorker(responses, kind === "exaone SSE");
      const model = kind === "scripted" ? scripted : exaone.model;

      const result = await runNativeRepositoryGeneration({
        root,
        mode: "init",
        language: "en",
        modelId: "scripted-model",
        model,
      });

      expect(result).toEqual({ skipped: false });
      if (kind === "scripted") {
        expect(scripted.recordedMessages).toHaveLength(7);
      } else {
        expect(exaone.calls).toHaveLength(7);
        if (kind === "exaone SSE")
          expect(exaone.calls.every((call) => call.stream === true)).toBe(true);
        const wire = JSON.stringify(exaone.calls);
        expect(wire).not.toContain("call_plan_truncated");
        expect(wire).not.toContain("call_page_malformed");
        expect(wire).toContain('"tool_call_id":"call_plan_ok"');
        expect(wire).toContain('"tool_call_id":"call_page_ok"');
      }
      const quickstart = await readFile(
        path.join(root, "openwiki/quickstart.md"),
        "utf8",
      );
      expect(quickstart).toContain("# Quickstart");
    },
  );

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
