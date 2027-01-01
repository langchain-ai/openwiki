import { scheduler } from "node:timers/promises";
import { ChatOpenAICompletions } from "@langchain/openai";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createModel } from "../../src/agent/index.js";

function streamReply(content: string, error?: Error): Response {
  const frame = {
    id: "chatcmpl-test",
    object: "chat.completion.chunk",
    model: "local-model",
    choices: [
      {
        index: 0,
        delta: { role: "assistant", content },
        finish_reason: error ? null : "stop",
      },
    ],
  };
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`),
      );
    },
    pull(controller) {
      if (error) return controller.error(error);
      controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream" },
  });
}

describe("OpenAI-compatible streaming retries", () => {
  beforeEach(() => {
    vi.stubEnv("OPENAI_COMPATIBLE_API_KEY", "test-key");
    vi.stubEnv("OPENAI_COMPATIBLE_BASE_URL", "https://gateway.example/v1");
    vi.stubEnv("OPENWIKI_OPENAI_COMPATIBLE_STREAMING", "true");
    vi.stubEnv("OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API", "false");
    vi.stubEnv("LANGSMITH_TRACING", "false");
    vi.stubEnv("LANGCHAIN_TRACING_V2", "false");
    vi.spyOn(ChatOpenAICompletions.prototype, "getNumTokens").mockResolvedValue(
      1,
    );
    vi.spyOn(scheduler, "wait").mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  test("restarts the same request and discards its partial answer", async () => {
    const error = new TypeError("terminated", {
      cause: { code: "UND_ERR_BODY_TIMEOUT" },
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(streamReply("partial", error))
      .mockResolvedValueOnce(streamReply("complete"));
    vi.stubGlobal("fetch", fetchMock);
    const model = createModel("openai-compatible", "local-model", 1);
    const reply = await model.invoke("Plan the wiki.");
    expect(reply.content).toBe("complete");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
      fetchMock.mock.calls[0]?.[1]?.body,
    );
  });

  test("stops after the configured number of retries", async () => {
    const error = new TypeError("terminated");
    const fetchMock = vi.fn(() =>
      Promise.resolve(streamReply("partial", error)),
    );
    vi.stubGlobal("fetch", fetchMock);
    const model = createModel("openai-compatible", "local-model", 2);
    await expect(model.invoke("Plan the wiki.")).rejects.toThrow(
      "stream interrupted after 3 attempts",
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("does not retry unrelated stream errors", async () => {
    const error = new TypeError("invalid response");
    const fetchMock = vi.fn(() =>
      Promise.resolve(streamReply("partial", error)),
    );
    vi.stubGlobal("fetch", fetchMock);
    const model = createModel("openai-compatible", "local-model", 2);
    await expect(model.invoke("Plan the wiki.")).rejects.toThrow(
      "invalid response",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("honors cancellation during backoff", async () => {
    const controller = new AbortController();
    vi.spyOn(scheduler, "wait").mockImplementationOnce(() => {
      controller.abort();
      return Promise.resolve();
    });
    const fetchMock = vi.fn(() =>
      Promise.resolve(streamReply("partial", new TypeError("terminated"))),
    );
    vi.stubGlobal("fetch", fetchMock);
    const model = createModel("openai-compatible", "local-model", 2);
    await expect(
      model.invoke("Plan the wiki.", { signal: controller.signal }),
    ).rejects.toThrow(/abort/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
