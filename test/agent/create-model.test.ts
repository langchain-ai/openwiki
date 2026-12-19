import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatGoogle } from "@langchain/google/node";
import { ChatOpenAI } from "@langchain/openai";
import { createModel } from "../../src/agent/index.ts";

// Constructing a LangChain chat model makes no network calls (auth/clients
// resolve lazily on first request), so these assert the gemini-enterprise
// surface dispatch and the project-id guard without needing GCP credentials.

const PROJECT_KEY = "GOOGLE_CLOUD_PROJECT";
const LOCATION_KEY = "GOOGLE_CLOUD_LOCATION";
const GEMINI_KEY = "GEMINI_API_KEY";
const MAX_OUTPUT_TOKENS_KEY = "OPENWIKI_MAX_OUTPUT_TOKENS";
const REASONING_EFFORT_KEY = "OPENWIKI_REASONING_EFFORT";
const OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_KEY =
  "OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED";
const OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY =
  "OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API";
const OPENAI_COMPATIBLE_STREAMING_KEY = "OPENWIKI_OPENAI_COMPATIBLE_STREAMING";
const CHATGPT_TOKEN_KEYS = [
  "OPENAI_CHATGPT_ACCESS_TOKEN",
  "OPENAI_CHATGPT_REFRESH_TOKEN",
  "OPENAI_CHATGPT_ACCOUNT_ID",
] as const;

function modelName(model: unknown): string | undefined {
  return (model as { model?: string }).model;
}

function googleMaxOutputTokens(model: ChatGoogle): number | undefined {
  return (
    model.invocationParams({}) as {
      generationConfig?: { maxOutputTokens?: number };
    }
  ).generationConfig?.maxOutputTokens;
}

function googleThinkingLevel(model: ChatGoogle): string | undefined {
  return (
    model.invocationParams({}) as {
      generationConfig?: {
        thinkingConfig?: { thinkingLevel?: string };
      };
    }
  ).generationConfig?.thinkingConfig?.thinkingLevel;
}

describe("createModel gemini-enterprise surface dispatch", () => {
  let savedProject: string | undefined;
  let savedLocation: string | undefined;
  let savedMaxOutputTokens: string | undefined;

  beforeEach(() => {
    savedProject = process.env[PROJECT_KEY];
    savedLocation = process.env[LOCATION_KEY];
    savedMaxOutputTokens = process.env[MAX_OUTPUT_TOKENS_KEY];
    process.env[PROJECT_KEY] = "test-project";
    process.env[LOCATION_KEY] = "us-central1";
    delete process.env[MAX_OUTPUT_TOKENS_KEY];
  });

  afterEach(() => {
    restoreEnv(PROJECT_KEY, savedProject);
    restoreEnv(LOCATION_KEY, savedLocation);
    restoreEnv(MAX_OUTPUT_TOKENS_KEY, savedMaxOutputTokens);
  });

  test("routes Claude IDs to ChatAnthropic and strips the publisher path", () => {
    const model = createModel(
      "gemini-enterprise",
      "publishers/anthropic/models/claude-sonnet-4-5@20250929",
      0,
    );

    expect(model).toBeInstanceOf(ChatAnthropic);
    expect(modelName(model)).toBe("claude-sonnet-4-5@20250929");
    expect((model as ChatAnthropic).maxTokens).toBe(16_384);
  });

  test("routes MaaS IDs to ChatOpenAI and normalizes to publisher/model", () => {
    const model = createModel(
      "gemini-enterprise",
      "publishers/meta/models/llama-3.3-70b-instruct-maas",
      0,
    );

    expect(model).toBeInstanceOf(ChatOpenAI);
    expect(model).not.toBeInstanceOf(ChatGoogle);
    expect(modelName(model)).toBe("meta/llama-3.3-70b-instruct-maas");
  });

  test("routes Gemini IDs to ChatGoogle", () => {
    const model = createModel("gemini-enterprise", "gemini-3.1-pro", 0);

    expect(model).toBeInstanceOf(ChatGoogle);
    expect(modelName(model)).toBe("gemini-3.1-pro");
  });

  test("routes Gemma IDs to ChatGoogle (default surface)", () => {
    const model = createModel("gemini-enterprise", "gemma-3-27b-it", 0);

    expect(model).toBeInstanceOf(ChatGoogle);
    expect(modelName(model)).toBe("gemma-3-27b-it");
  });

  test("strips the publisher path on the Gemini surface", () => {
    const model = createModel(
      "gemini-enterprise",
      "publishers/google/models/gemini-3-pro",
      0,
    );

    expect(model).toBeInstanceOf(ChatGoogle);
    expect(modelName(model)).toBe("gemini-3-pro");
  });

  test("maps an explicit limit across all Vertex model surfaces", () => {
    process.env[MAX_OUTPUT_TOKENS_KEY] = "10000";

    const anthropic = createModel(
      "gemini-enterprise",
      "claude-sonnet-5",
      0,
    ) as ChatAnthropic;
    const maas = createModel(
      "gemini-enterprise",
      "publishers/meta/models/llama-3.3-70b-instruct-maas",
      0,
    ) as ChatOpenAI;
    const gemini = createModel(
      "gemini-enterprise",
      "gemini-3.1-pro",
      0,
    ) as ChatGoogle;

    expect(anthropic.maxTokens).toBe(10_000);
    expect(maas.maxTokens).toBe(10_000);
    expect(googleMaxOutputTokens(gemini)).toBe(10_000);
  });

  test("resolves the global endpoint for the MaaS surface when location is unset", () => {
    delete process.env[LOCATION_KEY];

    const model = createModel(
      "gemini-enterprise",
      "publishers/meta/models/llama-3.3-70b-instruct-maas",
      0,
    );

    // The global endpoint uses the unprefixed host (not global-aiplatform…).
    const baseURL = (model as { clientConfig?: { baseURL?: string } })
      .clientConfig?.baseURL;
    expect(baseURL).toBe(
      "https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/endpoints/openapi",
    );
  });

  test("throws a clear error when the project ID is missing", () => {
    delete process.env[PROJECT_KEY];

    expect(() => createModel("gemini-enterprise", "gemini-3.1-pro", 0)).toThrow(
      /GOOGLE_CLOUD_PROJECT is required/u,
    );
  });
});

describe("createModel gemini (AI Studio)", () => {
  let savedGeminiKey: string | undefined;
  let savedMaxOutputTokens: string | undefined;
  let savedReasoningEffort: string | undefined;

  beforeEach(() => {
    savedGeminiKey = process.env[GEMINI_KEY];
    savedMaxOutputTokens = process.env[MAX_OUTPUT_TOKENS_KEY];
    savedReasoningEffort = process.env[REASONING_EFFORT_KEY];
    process.env[GEMINI_KEY] = "test-gemini-key";
    delete process.env[MAX_OUTPUT_TOKENS_KEY];
    delete process.env[REASONING_EFFORT_KEY];
  });

  afterEach(() => {
    restoreEnv(GEMINI_KEY, savedGeminiKey);
    restoreEnv(MAX_OUTPUT_TOKENS_KEY, savedMaxOutputTokens);
    restoreEnv(REASONING_EFFORT_KEY, savedReasoningEffort);
  });

  test("builds a ChatGoogle AI Studio client with v0 output pinned", () => {
    const model = createModel("gemini", "gemini-3.1-pro", 0);

    expect(model).toBeInstanceOf(ChatGoogle);
    expect(modelName(model)).toBe("gemini-3.1-pro");

    // Thought-signature workaround: streaming disabled + v0 output, on the AI
    // Studio ("gai") platform. (The API key is stored privately by ChatGoogle
    // and is asserted via the constructor mock in gemini-retry.test.ts.)
    const config = model as {
      _platform?: string;
      disableStreaming?: boolean;
      outputVersion?: string;
    };
    expect(config.disableStreaming).toBe(true);
    expect(config.outputVersion).toBe("v0");
    expect(config._platform).toBe("gai");
  });

  test("maps the provider-neutral limit to maxOutputTokens", () => {
    process.env[MAX_OUTPUT_TOKENS_KEY] = "12000";

    const model = createModel("gemini", "gemini-3.1-pro", 0) as ChatGoogle;

    expect(googleMaxOutputTokens(model)).toBe(12_000);
  });

  test("maps reasoning effort to Gemini thinkingLevel", () => {
    process.env[REASONING_EFFORT_KEY] = "high";

    const model = createModel("gemini", "gemini-3.6-flash", 0) as ChatGoogle;

    expect(googleThinkingLevel(model)).toBe("HIGH");
  });
});

describe("createModel Anthropic output-token limit", () => {
  const ANTHROPIC_KEY = "ANTHROPIC_API_KEY";
  let savedApiKey: string | undefined;
  let savedMaxOutputTokens: string | undefined;

  beforeEach(() => {
    savedApiKey = process.env[ANTHROPIC_KEY];
    savedMaxOutputTokens = process.env[MAX_OUTPUT_TOKENS_KEY];
    process.env[ANTHROPIC_KEY] = "test-key";
    delete process.env[MAX_OUTPUT_TOKENS_KEY];
  });

  afterEach(() => {
    restoreEnv(ANTHROPIC_KEY, savedApiKey);
    restoreEnv(MAX_OUTPUT_TOKENS_KEY, savedMaxOutputTokens);
  });

  test("raises LangChain's fallback for modern Claude aliases", () => {
    const model = createModel("anthropic", "claude-sonnet-5", 0);

    expect(model.maxTokens).toBe(16_384);
  });

  test("honors an explicit limit for any Anthropic model", () => {
    process.env[MAX_OUTPUT_TOKENS_KEY] = "24000";

    const model = createModel("anthropic", "custom-claude-model", 0);

    expect(model.maxTokens).toBe(24_000);
  });

  test("streams requests so a large explicit limit is not rejected by the SDK", async () => {
    // The Anthropic SDK refuses non-streaming requests whose max_tokens implies
    // more than 10 minutes (above ~21,333 tokens) before sending anything.
    process.env[MAX_OUTPUT_TOKENS_KEY] = "64000";
    const sse = [
      {
        type: "message_start",
        message: {
          id: "msg_test",
          type: "message",
          role: "assistant",
          model: "claude-sonnet-5",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      },
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "ok" },
      },
      { type: "content_block_stop", index: 0 },
      {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 1 },
      },
      { type: "message_stop" },
    ]
      .map(
        (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
      )
      .join("");
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(sse, {
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const model = createModel("anthropic", "claude-sonnet-5", 0);
      const result = await model.invoke("hi");

      expect(result.content).toBe("ok");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] as unknown as [
        string | URL,
        RequestInit,
      ];
      const body = JSON.parse(init.body as string) as {
        stream?: boolean;
        max_tokens?: number;
      };
      expect(body.stream).toBe(true);
      expect(body.max_tokens).toBe(64_000);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("createModel OpenAI-compatible transport selection", () => {
  test.each([undefined, null, "assistant", "user"])(
    "only treats assistant or roleless non-streaming tool calls as executable (role: %s)",
    async (role) => {
      vi.stubEnv("OPENAI_COMPATIBLE_API_KEY", "test-compatible-key");
      vi.stubEnv("OPENAI_COMPATIBLE_BASE_URL", "https://gateway.example/v1");
      vi.stubEnv(OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY, "false");
      vi.stubEnv(OPENAI_COMPATIBLE_STREAMING_KEY, "false");
      const call = {
        id: "call_page",
        type: "function",
        function: { name: "submit_page", arguments: '{"claims":[]}' },
      };
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
        Response.json({
          id: "chatcmpl-test",
          object: "chat.completion",
          model: "local-model",
          choices: [
            {
              index: 0,
              message: { role, content: null, tool_calls: [call] },
              finish_reason: "tool_calls",
            },
          ],
        }),
      );
      vi.stubGlobal("fetch", fetchMock);
      try {
        const model = createModel("openai-compatible", "local-model", 0);
        const result = await model.invoke("Submit the page.");
        expect(result.tool_calls).toMatchObject(
          role === "user"
            ? []
            : [{ id: "call_page", name: "submit_page", args: { claims: [] } }],
        );
      } finally {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
      }
    },
  );

  test("normalizes redundant OpenAI-compatible content array wrappers before Chat Completions", async () => {
    const savedApiKey = process.env.OPENAI_COMPATIBLE_API_KEY;
    const savedBaseUrl = process.env.OPENAI_COMPATIBLE_BASE_URL;
    const savedUseResponsesApi =
      process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
    const savedStreaming = process.env[OPENAI_COMPATIBLE_STREAMING_KEY];
    process.env.OPENAI_COMPATIBLE_API_KEY = "test-compatible-key";
    process.env.OPENAI_COMPATIBLE_BASE_URL = "https://vllm.example/v1";
    delete process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
    delete process.env[OPENAI_COMPATIBLE_STREAMING_KEY];
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            id: "chatcmpl-test",
            object: "chat.completion",
            created: 0,
            model: "local-model",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "ok" },
                finish_reason: "stop",
              },
            ],
          }),
          { headers: { "content-type": "application/json" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const model = createModel("openai-compatible", "local-model", 0);

      await model.invoke([
        {
          role: "user",
          content: [[[{ type: "text", text: "     1\t# Tech Stack" }]]],
        },
      ]);

      const [url, init] = fetchMock.mock.calls[0] as [
        string | URL,
        { body: string },
      ];
      expect(String(url)).toBe("https://vllm.example/v1/chat/completions");
      expect(JSON.parse(init.body)).toMatchObject({
        messages: [
          {
            content: [{ type: "text", text: "     1\t# Tech Stack" }],
          },
        ],
      });
    } finally {
      restoreEnv("OPENAI_COMPATIBLE_API_KEY", savedApiKey);
      restoreEnv("OPENAI_COMPATIBLE_BASE_URL", savedBaseUrl);
      restoreEnv(OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY, savedUseResponsesApi);
      restoreEnv(OPENAI_COMPATIBLE_STREAMING_KEY, savedStreaming);
      vi.unstubAllGlobals();
    }
  });

  test("does not install content normalization for other ChatOpenAI providers", () => {
    const savedApiKey = process.env.NVIDIA_API_KEY;
    process.env.NVIDIA_API_KEY = "test-nvidia-key";

    try {
      const model = createModel(
        "nvidia",
        "nvidia/nemotron-3-super-120b-a12b",
        0,
      ) as { clientConfig?: { fetch?: typeof fetch } };

      expect(model.clientConfig?.fetch).toBeUndefined();
    } finally {
      restoreEnv("NVIDIA_API_KEY", savedApiKey);
    }
  });

  test("passes through non-target OpenAI-compatible fetch bodies unchanged", async () => {
    const savedApiKey = process.env.OPENAI_COMPATIBLE_API_KEY;
    const savedBaseUrl = process.env.OPENAI_COMPATIBLE_BASE_URL;
    const savedUseResponsesApi =
      process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
    process.env.OPENAI_COMPATIBLE_API_KEY = "test-compatible-key";
    process.env.OPENAI_COMPATIBLE_BASE_URL = "https://vllm.example/v1";
    delete process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response("{}", { headers: { "content-type": "application/json" } }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const model = createModel("openai-compatible", "local-model", 0) as {
        clientConfig?: { fetch?: typeof fetch };
      };
      const compatibleFetch = model.clientConfig?.fetch;

      expect(compatibleFetch).toBeTypeOf("function");
      if (!compatibleFetch) {
        throw new Error(
          "Expected openai-compatible to install a fetch wrapper.",
        );
      }

      const nonChatBody = JSON.stringify({
        messages: [{ content: [[{ type: "text", text: "non-chat request" }]] }],
      });
      const validContentBody = JSON.stringify({
        messages: [{ content: [{ type: "text", text: "already flat" }] }],
      });
      const multimodalBody = JSON.stringify({
        messages: [
          {
            content: [
              [
                {
                  type: "image_url",
                  image_url: { url: "data:image/png;base64,a" },
                },
              ],
            ],
          },
        ],
      });

      await compatibleFetch("https://vllm.example/v1/models", {
        body: nonChatBody,
        method: "POST",
      });
      await compatibleFetch("https://vllm.example/v1/chat/completions", {
        body: "not json",
        method: "POST",
      });
      await compatibleFetch("https://vllm.example/v1/chat/completions", {
        body: validContentBody,
        method: "POST",
      });
      await compatibleFetch("https://vllm.example/v1/chat/completions", {
        body: multimodalBody,
        method: "POST",
      });

      expect(
        fetchMock.mock.calls.map(
          ([, init]) => (init as { body: string } | undefined)?.body,
        ),
      ).toEqual([nonChatBody, "not json", validContentBody, multimodalBody]);
    } finally {
      restoreEnv("OPENAI_COMPATIBLE_API_KEY", savedApiKey);
      restoreEnv("OPENAI_COMPATIBLE_BASE_URL", savedBaseUrl);
      restoreEnv(OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY, savedUseResponsesApi);
      vi.unstubAllGlobals();
    }
  });

  test("does not normalize chat-completions bodies for OpenAI-compatible Responses API requests", async () => {
    const savedApiKey = process.env.OPENAI_COMPATIBLE_API_KEY;
    const savedBaseUrl = process.env.OPENAI_COMPATIBLE_BASE_URL;
    const savedUseResponsesApi =
      process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
    process.env.OPENAI_COMPATIBLE_API_KEY = "test-compatible-key";
    process.env.OPENAI_COMPATIBLE_BASE_URL = "https://vllm.example/v1";
    process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY] = "true";
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response("{}", { headers: { "content-type": "application/json" } }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const model = createModel("openai-compatible", "local-model", 0) as {
        clientConfig?: { fetch?: typeof fetch };
        useResponsesApi?: boolean;
      };

      expect(model.useResponsesApi).toBe(true);

      const body = JSON.stringify({
        messages: [{ content: [{ type: "text", text: "hi" }] }],
      });
      await model.clientConfig?.fetch?.(
        "https://vllm.example/v1/chat/completions",
        { method: "POST", body },
      );

      const [, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        { body: string },
      ];
      expect(init.body).toBe(body);
    } finally {
      restoreEnv("OPENAI_COMPATIBLE_API_KEY", savedApiKey);
      restoreEnv("OPENAI_COMPATIBLE_BASE_URL", savedBaseUrl);
      restoreEnv(OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY, savedUseResponsesApi);
      vi.unstubAllGlobals();
    }
  });

  test("routes Copilot GPT-5 models through the Responses API", () => {
    const model = createModel("copilot", "gpt-5.5", 0) as {
      useResponsesApi?: boolean;
    };

    expect(model.useResponsesApi).toBe(true);
  });

  test("keeps non-GPT-5 Copilot models on chat completions", () => {
    const model = createModel("copilot", "claude-sonnet-5", 0) as {
      useResponsesApi?: boolean;
    };

    expect(model.useResponsesApi).toBe(false);
  });

  test("forces streaming transport for Claude Copilot models", () => {
    // The Copilot API rejects non-streaming requests for Claude models,
    // causing repository workers to exit without calling submit_plan or
    // submit_page. streaming: true must be set so DeepAgents internal
    // .invoke() calls reach the streaming transport.
    const model = createModel("copilot", "claude-sonnet-4.6", 0) as {
      streaming?: boolean;
    };

    expect(model.streaming).toBe(true);
  });

  test("forces streaming transport for Copilot GPT-5 models too", () => {
    // GPT-5 models use the Responses API (useResponsesApi: true). Having
    // streaming: true alongside is harmless and matches the openai-chatgpt
    // pattern.
    const model = createModel("copilot", "gpt-5.5", 0) as {
      streaming?: boolean;
    };

    expect(model.streaming).toBe(true);
  });
});

describe("createModel OpenAI-compatible custom headers", () => {
  const HEADERS_KEY = "OPENAI_COMPATIBLE_HEADERS";
  let savedApiKey: string | undefined;
  let savedBaseUrl: string | undefined;
  let savedHeaders: string | undefined;

  beforeEach(() => {
    savedApiKey = process.env.OPENAI_COMPATIBLE_API_KEY;
    savedBaseUrl = process.env.OPENAI_COMPATIBLE_BASE_URL;
    savedHeaders = process.env[HEADERS_KEY];
    process.env.OPENAI_COMPATIBLE_API_KEY = "test-compatible-key";
    process.env.OPENAI_COMPATIBLE_BASE_URL = "https://vllm.example/v1";
  });

  afterEach(() => {
    restoreEnv("OPENAI_COMPATIBLE_API_KEY", savedApiKey);
    restoreEnv("OPENAI_COMPATIBLE_BASE_URL", savedBaseUrl);
    restoreEnv(HEADERS_KEY, savedHeaders);
    vi.unstubAllGlobals();
  });

  test("merges configured headers into chat-completions requests", async () => {
    process.env[HEADERS_KEY] =
      '{"x-portkey-api-key":"pk-123","x-portkey-config":"pc-abc"}';
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response("{}", { headers: { "content-type": "application/json" } }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const model = createModel("openai-compatible", "local-model", 0) as {
      clientConfig?: { fetch?: typeof fetch };
    };
    const compatibleFetch = model.clientConfig?.fetch;

    if (!compatibleFetch) {
      throw new Error("Expected openai-compatible to install a fetch wrapper.");
    }

    await compatibleFetch("https://vllm.example/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ content: [{ type: "text", text: "hi" }] }],
      }),
      headers: { Authorization: "Bearer placeholder" },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, { headers: Headers }];
    expect(init.headers.get("x-portkey-api-key")).toBe("pk-123");
    expect(init.headers.get("x-portkey-config")).toBe("pc-abc");
    // Headers the client already set are preserved alongside the extras.
    expect(init.headers.get("Authorization")).toBe("Bearer placeholder");
  });

  test("merges configured headers into non-chat-completions requests too", async () => {
    process.env[HEADERS_KEY] = '{"x-portkey-config":"pc-abc"}';
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response("{}", { headers: { "content-type": "application/json" } }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const model = createModel("openai-compatible", "local-model", 0) as {
      clientConfig?: { fetch?: typeof fetch };
    };
    const compatibleFetch = model.clientConfig?.fetch;

    if (!compatibleFetch) {
      throw new Error("Expected openai-compatible to install a fetch wrapper.");
    }

    await compatibleFetch("https://vllm.example/v1/models", { method: "GET" });

    const [, init] = fetchMock.mock.calls[0] as [string, { headers: Headers }];
    expect(init.headers.get("x-portkey-config")).toBe("pc-abc");
  });

  test("leaves headers untouched when unset", async () => {
    delete process.env[HEADERS_KEY];
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response("{}", { headers: { "content-type": "application/json" } }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const model = createModel("openai-compatible", "local-model", 0) as {
      clientConfig?: { fetch?: typeof fetch };
    };
    const compatibleFetch = model.clientConfig?.fetch;

    if (!compatibleFetch) {
      throw new Error("Expected openai-compatible to install a fetch wrapper.");
    }

    await compatibleFetch("https://vllm.example/v1/models", { method: "GET" });

    const [, init] = fetchMock.mock.calls[0] as [
      string,
      { headers?: unknown } | undefined,
    ];
    expect(init?.headers).toBeUndefined();
  });

  test("merges configured headers into Responses API requests", async () => {
    process.env[HEADERS_KEY] = '{"x-portkey-api-key":"pk-123"}';
    const savedUseResponsesApi =
      process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
    process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY] = "true";
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response("{}", { headers: { "content-type": "application/json" } }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const model = createModel("openai-compatible", "local-model", 0) as {
        clientConfig?: { fetch?: typeof fetch };
        useResponsesApi?: boolean;
      };
      const compatibleFetch = model.clientConfig?.fetch;

      expect(model.useResponsesApi).toBe(true);

      if (!compatibleFetch) {
        throw new Error(
          "Expected openai-compatible to install a fetch wrapper.",
        );
      }

      await compatibleFetch("https://vllm.example/v1/responses", {
        method: "POST",
        body: "{}",
      });

      const [, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        { headers: Headers },
      ];
      expect(init.headers.get("x-portkey-api-key")).toBe("pk-123");
    } finally {
      restoreEnv(OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY, savedUseResponsesApi);
    }
  });

  test.each([
    ["a name with a space", '{"x portkey":"a"}'],
    ["an empty name", '{"":"a"}'],
    ["a value with a newline", '{"x-ok":"line1\\nline2"}'],
  ])("fails fast on %s without echoing the value", (_label, value) => {
    process.env[HEADERS_KEY] = value;

    expect(() => createModel("openai-compatible", "local-model", 0)).toThrow(
      "OPENAI_COMPATIBLE_HEADERS contains an invalid HTTP header name or value",
    );
    expect(() =>
      createModel("openai-compatible", "local-model", 0),
    ).not.toThrow(/line1/u);
  });

  test("fails fast on malformed header JSON", () => {
    process.env[HEADERS_KEY] = "{not json";

    expect(() => createModel("openai-compatible", "local-model", 0)).toThrow(
      "OPENAI_COMPATIBLE_HEADERS must be a JSON object of header names to string values",
    );
  });
});

describe("createModel provider-neutral maxTokens mapping", () => {
  const OPENAI_KEY = "OPENAI_API_KEY";
  const BEDROCK_REGION_KEY = "BEDROCK_AWS_REGION";
  let savedApiKey: string | undefined;
  let savedBedrockRegion: string | undefined;
  let savedMaxOutputTokens: string | undefined;

  beforeEach(() => {
    savedApiKey = process.env[OPENAI_KEY];
    savedBedrockRegion = process.env[BEDROCK_REGION_KEY];
    savedMaxOutputTokens = process.env[MAX_OUTPUT_TOKENS_KEY];
    process.env[OPENAI_KEY] = "test-key";
    process.env[BEDROCK_REGION_KEY] = "us-east-1";
    process.env[MAX_OUTPUT_TOKENS_KEY] = "14000";
  });

  afterEach(() => {
    restoreEnv(OPENAI_KEY, savedApiKey);
    restoreEnv(BEDROCK_REGION_KEY, savedBedrockRegion);
    restoreEnv(MAX_OUTPUT_TOKENS_KEY, savedMaxOutputTokens);
  });

  test("passes the limit to ChatOpenAI for Responses API routing", () => {
    const model = createModel("openai", "gpt-5.5", 0) as ChatOpenAI;

    expect(model.useResponsesApi).toBe(true);
    expect(model.maxTokens).toBe(14_000);
  });

  test("passes the limit to Bedrock Converse", () => {
    const model = createModel("bedrock", "anthropic.claude-sonnet-5", 0) as {
      maxTokens?: number;
    };

    expect(model.maxTokens).toBe(14_000);
  });
});

describe("createModel reasoning configuration", () => {
  let savedReasoningEffort: string | undefined;
  let savedOpenAiCompatibleReasoningEffortSupported: string | undefined;
  let savedOpenAiCompatibleUseResponsesApi: string | undefined;
  let savedChatGptTokens: Record<string, string | undefined>;

  beforeEach(() => {
    savedReasoningEffort = process.env[REASONING_EFFORT_KEY];
    savedOpenAiCompatibleReasoningEffortSupported =
      process.env[OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_KEY];
    savedOpenAiCompatibleUseResponsesApi =
      process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
    savedChatGptTokens = Object.fromEntries(
      CHATGPT_TOKEN_KEYS.map((key) => [key, process.env[key]]),
    );
    delete process.env[OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_KEY];
    delete process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY];
  });

  afterEach(() => {
    restoreEnv(REASONING_EFFORT_KEY, savedReasoningEffort);
    restoreEnv(
      OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_KEY,
      savedOpenAiCompatibleReasoningEffortSupported,
    );
    restoreEnv(
      OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY,
      savedOpenAiCompatibleUseResponsesApi,
    );
    for (const key of CHATGPT_TOKEN_KEYS) {
      restoreEnv(key, savedChatGptTokens[key]);
    }
    vi.unstubAllGlobals();
  });

  test("maps OpenAI GPT-5.6 effort to the Responses reasoning payload", () => {
    process.env[REASONING_EFFORT_KEY] = "max";

    const model = createModel("openai", "gpt-5.6-luna", 0) as {
      reasoning?: { effort?: string };
    };

    expect(model.reasoning).toEqual({ effort: "max" });
  });

  test("serializes OpenAI GPT-5.6 effort in the Responses request", async () => {
    const savedOpenAiKey = process.env.OPENAI_API_KEY;
    process.env[REASONING_EFFORT_KEY] = "max";
    process.env.OPENAI_API_KEY = "test-openai-key";
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            id: "resp-test",
            object: "response",
            created_at: 0,
            status: "completed",
            model: "gpt-5.6-luna",
            output: [
              {
                id: "msg-test",
                type: "message",
                status: "completed",
                role: "assistant",
                content: [
                  {
                    type: "output_text",
                    text: "ok",
                    annotations: [],
                  },
                ],
              },
            ],
            usage: {
              input_tokens: 1,
              output_tokens: 1,
              output_tokens_details: { reasoning_tokens: 0 },
              total_tokens: 2,
            },
          }),
          { headers: { "content-type": "application/json" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const model = createModel("openai", "gpt-5.6-luna", 0);

      await model.invoke("hello");

      const [url, init] = fetchMock.mock.calls[0] as [
        string | URL,
        { body: string },
      ];
      expect(String(url)).toBe("https://api.openai.com/v1/responses");
      expect(JSON.parse(init.body)).toMatchObject({
        model: "gpt-5.6-luna",
        reasoning: { effort: "max" },
      });
    } finally {
      restoreEnv("OPENAI_API_KEY", savedOpenAiKey);
    }
  });

  test("maps ChatGPT OAuth GPT-5.6 effort to the Responses reasoning payload", () => {
    process.env[REASONING_EFFORT_KEY] = "high";
    process.env.OPENAI_CHATGPT_ACCESS_TOKEN = "test-access-token";
    process.env.OPENAI_CHATGPT_REFRESH_TOKEN = "test-refresh-token";
    process.env.OPENAI_CHATGPT_ACCOUNT_ID = "test-account-id";

    const model = createModel("openai-chatgpt", "gpt-5.6-luna", 0) as {
      reasoning?: { effort?: string };
    };

    expect(model.reasoning).toEqual({ effort: "high" });
  });

  test("maps NVIDIA NIM effort to the Chat Completions request field", () => {
    process.env[REASONING_EFFORT_KEY] = "high";

    const model = createModel(
      "nvidia",
      "nvidia/nemotron-3-super-120b-a12b",
      0,
    ) as { modelKwargs?: Record<string, unknown> };

    expect(model.modelKwargs).toMatchObject({ reasoning_effort: "high" });
  });

  test("rejects OpenAI-compatible effort without the explicit opt-in", () => {
    process.env[REASONING_EFFORT_KEY] = "high";

    expect(() =>
      createModel("openai-compatible", "Qwen/Qwen3.7-235B", 0),
    ).toThrow(/not supported/u);
  });

  test("maps opted-in OpenAI-compatible effort to chat completions", () => {
    process.env[REASONING_EFFORT_KEY] = "high";
    process.env[OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_KEY] = "true";

    const model = createModel("openai-compatible", "Qwen/Qwen3.7-235B", 0) as {
      modelKwargs?: Record<string, unknown>;
      reasoning?: { effort?: string };
      useResponsesApi?: boolean;
    };

    expect(model.useResponsesApi).toBe(false);
    expect(model.modelKwargs).toMatchObject({ reasoning_effort: "high" });
    expect(model.reasoning).toBeUndefined();
  });

  test("maps opted-in OpenAI-compatible effort to Responses API reasoning", () => {
    process.env[REASONING_EFFORT_KEY] = "max";
    process.env[OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_KEY] = "true";
    process.env[OPENAI_COMPATIBLE_USE_RESPONSES_API_KEY] = "true";

    const model = createModel("openai-compatible", "Qwen/Qwen3.7-235B", 0) as {
      modelKwargs?: Record<string, unknown>;
      reasoning?: { effort?: string };
      useResponsesApi?: boolean;
    };

    expect(model.useResponsesApi).toBe(true);
    expect(model.reasoning).toEqual({ effort: "max" });
    expect(model.modelKwargs?.reasoning_effort).toBeUndefined();
  });

  test("serializes NVIDIA NIM effort in the Chat Completions request", async () => {
    const savedNvidiaKey = process.env.NVIDIA_API_KEY;
    process.env[REASONING_EFFORT_KEY] = "high";
    process.env.NVIDIA_API_KEY = "test-nvidia-key";
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            id: "chatcmpl-test",
            object: "chat.completion",
            model: "nvidia/nemotron-3-super-120b-a12b",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "ok" },
                finish_reason: "stop",
              },
            ],
          }),
          { headers: { "content-type": "application/json" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const model = createModel(
        "nvidia",
        "nvidia/nemotron-3-super-120b-a12b",
        0,
      );

      await model.invoke("hello");

      const [url, init] = fetchMock.mock.calls[0] as [
        string | URL,
        { body: string },
      ];
      expect(String(url)).toBe(
        "https://integrate.api.nvidia.com/v1/chat/completions",
      );
      expect(JSON.parse(init.body)).toMatchObject({
        model: "nvidia/nemotron-3-super-120b-a12b",
        reasoning_effort: "high",
      });
    } finally {
      restoreEnv("NVIDIA_API_KEY", savedNvidiaKey);
    }
  });
});

describe("createModel openrouter output-token cap", () => {
  const OPENROUTER_KEY = "OPENROUTER_API_KEY";
  const MAX_TOKENS_KEY = "OPENWIKI_OPENROUTER_MAX_TOKENS";
  let savedApiKey: string | undefined;
  let savedMaxTokens: string | undefined;
  let savedMaxOutputTokens: string | undefined;

  beforeEach(() => {
    savedApiKey = process.env[OPENROUTER_KEY];
    savedMaxTokens = process.env[MAX_TOKENS_KEY];
    savedMaxOutputTokens = process.env[MAX_OUTPUT_TOKENS_KEY];
    process.env[OPENROUTER_KEY] = "test-key";
    delete process.env[MAX_TOKENS_KEY];
    delete process.env[MAX_OUTPUT_TOKENS_KEY];
  });

  afterEach(() => {
    restoreEnv(OPENROUTER_KEY, savedApiKey);
    restoreEnv(MAX_TOKENS_KEY, savedMaxTokens);
    restoreEnv(MAX_OUTPUT_TOKENS_KEY, savedMaxOutputTokens);
  });

  test("leaves maxTokens unset by default", () => {
    const model = createModel("openrouter", "z-ai/glm-4.7-flash", 0) as {
      maxTokens?: number;
    };

    expect(model.maxTokens).toBeUndefined();
  });

  test("passes the configured cap through to ChatOpenRouter", () => {
    process.env[MAX_TOKENS_KEY] = "4096";

    const model = createModel("openrouter", "z-ai/glm-4.7-flash", 0) as {
      maxTokens?: number;
    };

    expect(model.maxTokens).toBe(4096);
  });

  test("accepts the provider-neutral output-token limit", () => {
    process.env[MAX_OUTPUT_TOKENS_KEY] = "12288";

    const model = createModel("openrouter", "z-ai/glm-4.7-flash", 0) as {
      maxTokens?: number;
    };

    expect(model.maxTokens).toBe(12_288);
  });

  test("rejects an invalid cap with a clear error", () => {
    process.env[MAX_TOKENS_KEY] = "lots";

    expect(() => createModel("openrouter", "z-ai/glm-4.7-flash", 0)).toThrow(
      /OPENWIKI_OPENROUTER_MAX_TOKENS/u,
    );
  });
});

describe("createModel openrouter base URL", () => {
  beforeEach(() => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("uses the default OpenRouter endpoint when no override is set", () => {
    vi.stubEnv("OPENROUTER_BASE_URL", undefined);

    const model = createModel("openrouter", "z-ai/glm-4.7-flash", 0) as {
      baseURL?: string;
    };

    expect(model.baseURL).toBe("https://openrouter.ai/api/v1");
  });

  test("passes OPENROUTER_BASE_URL through to ChatOpenRouter", () => {
    vi.stubEnv("OPENROUTER_BASE_URL", "https://us.openrouter.ai/api/v1");

    const model = createModel("openrouter", "z-ai/glm-4.7-flash", 0) as {
      baseURL?: string;
    };

    expect(model.baseURL).toBe("https://us.openrouter.ai/api/v1");
  });
});

describe("createModel Mistral credential isolation", () => {
  const modelId = "mistral-small-2603";
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "fake-openai-provider-key");
    vi.stubEnv("MISTRAL_API_KEY", "fake-mistral-provider-key");
    vi.stubEnv("MISTRAL_BASE_URL", undefined);
    vi.stubEnv("OPENAI_CUSTOM_HEADERS", undefined);
    vi.stubEnv(REASONING_EFFORT_KEY, undefined);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "mock-mistral-only",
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

  test.each([undefined, "", " \t\n "])(
    "rejects a missing or blank Mistral key before OpenAI fallback (%j)",
    (apiKey) => {
      vi.stubEnv("MISTRAL_API_KEY", apiKey);

      expect(() => createModel("mistral", modelId, 0, 32)).toThrow(
        "MISTRAL_API_KEY is required for the Mistral provider.",
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  test("uses the Mistral key and preserves the endpoint and output cap", async () => {
    const model = createModel("mistral", modelId, 0, 32) as ChatOpenAI;

    await model.invoke("Reply exactly OK.");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const request = new Request(input, init);
    expect(request.url).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(
      request.headers.get("authorization") ===
        "Bearer fake-mistral-provider-key",
    ).toBe(true);
    expect(JSON.parse(await request.text())).toMatchObject({
      model: modelId,
      max_tokens: 32,
    });
  });

  test.each([
    "Authorization: Bearer fake-custom-key",
    "X-API-Key: fake-custom-key",
  ])(
    "rejects ambient custom headers without exposing their values",
    (headers) => {
      vi.stubEnv("OPENAI_CUSTOM_HEADERS", headers);
      let failure: unknown;

      try {
        createModel("mistral", modelId, 0, 32);
      } catch (error) {
        failure = error;
      }

      expect(
        failure instanceof Error &&
          failure.message ===
            "Remove OPENAI_CUSTOM_HEADERS when using the Mistral provider.",
      ).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  test.each([undefined, "", " \t\n "])(
    "allows absent or blank custom headers without mutating the environment",
    async (headers) => {
      vi.stubEnv("OPENAI_CUSTOM_HEADERS", headers);
      const model = createModel("mistral", modelId, 0, 32);

      await model.invoke("Reply exactly OK.");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(process.env.OPENAI_CUSTOM_HEADERS).toBe(headers);
    },
  );

  test("preserves custom-header behavior for the OpenAI provider", async () => {
    vi.stubEnv("OPENAI_CUSTOM_HEADERS", "X-API-Key: fake-openai-custom-key");
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "mock-openai-only",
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

    const model = createModel("openai", "gpt-4.1", 0, 32);

    await model.invoke("Reply exactly OK.");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const request = new Request(input, init);
    expect(request.url).toBe("https://api.openai.com/v1/responses");
    expect(request.headers.get("x-api-key") === "fake-openai-custom-key").toBe(
      true,
    );
  });

  test("does not retry a failed request when the retry limit is zero", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "mock failure" } }), {
        status: 503,
        headers: { "content-type": "application/json" },
      }),
    );
    const model = createModel("mistral", modelId, 0, 32);

    await expect(model.invoke("Reply exactly OK.")).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}
