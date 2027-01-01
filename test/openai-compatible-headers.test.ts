import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createModel } from "../src/agent/index.ts";
import {
  OPENAI_COMPATIBLE_HEADERS_ENV_KEY,
  OPENAI_COMPATIBLE_USE_RESPONSES_API_ENV_KEY,
} from "../src/config/constants.ts";

describe("createModel OpenAI-compatible custom headers", () => {
  const modelId = "glm-5.3";
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "fake-openai-key");
    vi.stubEnv("OPENAI_COMPATIBLE_API_KEY", "fake-compatible-key");
    vi.stubEnv(
      "OPENAI_COMPATIBLE_BASE_URL",
      "https://opencode.ai/inference/go/openai/v1",
    );
    vi.stubEnv("OPENAI_COMPATIBLE_AUTH", undefined);
    vi.stubEnv(OPENAI_COMPATIBLE_HEADERS_ENV_KEY, undefined);
    vi.stubEnv("OPENWIKI_OPENAI_COMPATIBLE_STREAMING", undefined);
    vi.stubEnv(OPENAI_COMPATIBLE_USE_RESPONSES_API_ENV_KEY, undefined);
    vi.stubEnv(
      "OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED",
      undefined,
    );
    vi.stubEnv("OPENWIKI_REASONING_EFFORT", undefined);
    vi.stubEnv("OPENAI_CUSTOM_HEADERS", undefined);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "mock-chat-completion",
          object: "chat.completion",
          created: 0,
          model: modelId,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "OK" },
              finish_reason: "stop",
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test("forwards custom headers on Chat Completions requests", async () => {
    vi.stubEnv(
      OPENAI_COMPATIBLE_HEADERS_ENV_KEY,
      '{"x-opencode-session":"ses_openwiki_123","X-Custom-Tag":"openwiki"}',
    );

    const model = createModel("openai-compatible", modelId, 0);
    await model.invoke("Reply with OK");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const request = new Request(input, init);
    expect(request.url).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions",
    );
    expect(request.headers.get("x-opencode-session")).toBe("ses_openwiki_123");
    expect(request.headers.get("x-custom-tag")).toBe("openwiki");
  });

  test("forwards custom headers on Responses API requests", async () => {
    vi.stubEnv(OPENAI_COMPATIBLE_USE_RESPONSES_API_ENV_KEY, "true");
    vi.stubEnv(
      OPENAI_COMPATIBLE_HEADERS_ENV_KEY,
      '{"x-opencode-session":"ses_responses_456"}',
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "mock-response",
          object: "response",
          created_at: 0,
          status: "completed",
          model: modelId,
          output: [
            {
              id: "mock-message",
              type: "message",
              status: "completed",
              role: "assistant",
              content: [{ type: "output_text", text: "OK", annotations: [] }],
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );

    const model = createModel("openai-compatible", modelId, 0);
    await model.invoke("Reply with OK");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const request = new Request(input, init);
    expect(request.url).toBe(
      "https://opencode.ai/inference/go/openai/v1/responses",
    );
    expect(request.headers.get("x-opencode-session")).toBe("ses_responses_456");
  });

  test("omits custom headers when OPENAI_COMPATIBLE_HEADERS is unset or blank", async () => {
    vi.stubEnv(OPENAI_COMPATIBLE_HEADERS_ENV_KEY, "   ");

    const model = createModel("openai-compatible", modelId, 0);
    await model.invoke("Reply with OK");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const request = new Request(input, init);
    expect(request.headers.get("x-opencode-session")).toBeNull();
  });

  test("does not leak OPENAI_COMPATIBLE_HEADERS to the OpenAI provider", async () => {
    vi.stubEnv(
      OPENAI_COMPATIBLE_HEADERS_ENV_KEY,
      '{"x-opencode-session":"ses_openwiki_123"}',
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "mock-openai-response",
          object: "response",
          created_at: 0,
          status: "completed",
          model: "gpt-4.1",
          output: [
            {
              id: "mock-message",
              type: "message",
              status: "completed",
              role: "assistant",
              content: [{ type: "output_text", text: "OK", annotations: [] }],
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );

    const model = createModel("openai", "gpt-4.1", 0);
    await model.invoke("Reply with OK");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const request = new Request(input, init);
    expect(request.headers.get("x-opencode-session")).toBeNull();
  });

  test("throws a validation error on invalid OPENAI_COMPATIBLE_HEADERS before calling fetch", () => {
    vi.stubEnv(OPENAI_COMPATIBLE_HEADERS_ENV_KEY, "not-json");

    expect(() => createModel("openai-compatible", modelId, 0)).toThrow(
      /OPENAI_COMPATIBLE_HEADERS/u,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
