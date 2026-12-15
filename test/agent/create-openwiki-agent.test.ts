import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ToolMessage, type BaseMessage } from "@langchain/core/messages";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { ChatOpenAICompletions } from "@langchain/openai";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createModel, createOpenWikiAgent } from "../../src/agent/index.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

function completionStream(
  id: string,
  deltas: object[],
  finishReason: string,
): Response {
  const chunks = [...deltas, {}].map((delta, index) => ({
    id,
    object: "chat.completion.chunk",
    created: 0,
    model: "local-model",
    choices: [
      {
        index: 0,
        delta,
        finish_reason: index === deltas.length ? finishReason : null,
      },
    ],
  }));
  return new Response(
    `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );
}

describe("createOpenWikiAgent", () => {
  test("executes tool calls after a roleless first streaming delta", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "openwiki-agent-"));
    temporaryDirectories.push(cwd);
    vi.stubEnv("OPENAI_COMPATIBLE_API_KEY", "test-key");
    vi.stubEnv("OPENAI_COMPATIBLE_BASE_URL", "https://gateway.example/v1");
    vi.stubEnv("OPENWIKI_OPENAI_COMPATIBLE_STREAMING", "true");
    vi.stubEnv("OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API", "false");
    // Tracing would consume the mocked fetch responses meant for the model.
    vi.stubEnv("LANGSMITH_TRACING", "false");
    vi.stubEnv("LANGCHAIN_TRACING_V2", "false");
    vi.spyOn(ChatOpenAICompletions.prototype, "getNumTokens").mockResolvedValue(
      1,
    );
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        completionStream(
          "chatcmpl-tool",
          [
            { reasoning_content: "List the wiki directory." },
            {
              role: "assistant",
              tool_calls: [
                {
                  index: 0,
                  id: "call_ls",
                  type: "function",
                  function: { name: "ls", arguments: '{"path":' },
                },
              ],
            },
            { tool_calls: [{ index: 0, function: { arguments: '"/"}' } }] },
          ],
          "tool_calls",
        ),
      )
      .mockResolvedValueOnce(
        completionStream(
          "chatcmpl-final",
          [{ reasoning_content: "Finished." }, { content: "Done." }],
          "stop",
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const agent = await createOpenWikiAgent({
      command: "init",
      cwd,
      model: createModel("openai-compatible", "local-model", 0),
      outputMode: "local-wiki",
    });

    const result = (await agent.invoke(
      { messages: [{ role: "user", content: "List the wiki directory." }] },
      { configurable: { thread_id: "roleless-stream-test" } },
    )) as { messages: BaseMessage[] };

    expect(result.messages.at(-1)?.content).toBe("Done.");
    expect(
      result.messages.find((message) => ToolMessage.isInstance(message)),
    ).toMatchObject({
      name: "ls",
      tool_call_id: "call_ls",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("requires an absolute runtime root", async () => {
    await expect(
      createOpenWikiAgent({
        command: "init",
        cwd: "relative-repository",
        model: new FakeListChatModel({ responses: ["done"] }),
        outputMode: "repository",
      }),
    ).rejects.toThrow("OpenWiki agent cwd must be an absolute path.");
  });

  test("rejects repository generation before constructing the legacy graph", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "openwiki-agent-"));
    temporaryDirectories.push(cwd);

    for (const command of ["init", "update"] as const) {
      await expect(
        createOpenWikiAgent({
          command,
          cwd,
          model: new FakeListChatModel({ responses: ["done"] }),
          outputMode: "repository",
        }),
      ).rejects.toThrow(
        "Repository init/update use the OpenWiki page-job runner",
      );
    }
  });

  test("constructs a graph from an initialized chat model", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "openwiki-agent-"));
    temporaryDirectories.push(cwd);

    const agent = await createOpenWikiAgent({
      command: "init",
      cwd,
      model: new FakeListChatModel({ responses: ["done"] }),
      outputMode: "local-wiki",
    });

    expect(agent).toHaveProperty("invoke");
    expect(agent).toHaveProperty("streamEvents");
  });
});
