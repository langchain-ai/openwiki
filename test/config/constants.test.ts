import { describe, expect, test } from "vitest";
import {
  BASETEN_BASE_URL_ENV_KEY,
  BOB_BASE_URL_ENV_KEY,
  BEDROCK_DEFAULT_MAX_TOKENS,
  DEFAULT_MODEL_ID,
  DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE,
  DEFAULT_PAGE_CONCURRENCY,
  DEFAULT_PROVIDER_RETRY_ATTEMPTS,
  MAX_PAGE_CONCURRENCY,
  PARALLEL_PROVIDER_RETRY_ATTEMPTS,
  DEFAULT_PROVIDER,
  DEFAULT_VERTEX_LOCATION,
  getDefaultModelId,
  getProviderBaseUrlWarnings,
  getMissingProviderEnvKey,
  getProviderApiKeyEnvKey,
  getProviderAuthMethod,
  getProviderCredentialHint,
  getProviderModelOptions,
  getProviderRegionEnvKey,
  FIREWORKS_BASE_URL_ENV_KEY,
  getProviderSecretKeyEnvKey,
  getProvidersForKnownModelId,
  isModelIdForOtherProvider,
  isValidBaseUrl,
  isValidProviderBaseUrl,
  isValidModelId,
  isValidProvider,
  MISTRAL_BASE_URL_ENV_KEY,
  NEBIUS_BASE_URL,
  NVIDIA_BASE_URL_ENV_KEY,
  normalizeModelId,
  normalizeProvider,
  providerRequiresApiKey,
  providerUsesEntraId,
  providerRequiresRegion,
  providerRequiresSecretKey,
  providerUsesAwsSdkCredentials,
  resolveBedrockMaxTokens,
  resolveConfiguredMaxOutputTokens,
  providerUsesStreaming,
  resolveConfiguredProvider,
  resolveMaxOutputTokens,
  resolveOpenAiCompatibleReasoningEffortSupported,
  resolveOpenAiCompatibleStreaming,
  resolveOpenAiCompatibleUseResponsesApi,
  resolveOpenAICompatibleAuthMode,
  resolveOpenAICompatibleEntraScope,
  resolveOpenRouterMaxTokens,
  resolveOpenRouterProviderOnly,
  resolveProviderBaseUrl,
  resolveProviderLocation,
  resolveProviderRegion,
  resolvePageConcurrency,
  resolveMaxPageModelCalls,
  resolveTraceThreadId,
  resolveProviderRetryAttempts,
  resolveStreamIdleTimeout,
  resolveStreamIdleTimeoutForProvider,
} from "../../src/config/constants.ts";
import {
  getReasoningCapability,
  resolveReasoningConfig,
} from "../../src/config/reasoning.ts";

describe("isValidModelId", () => {
  test("accepts normal provider/model ids", () => {
    expect(isValidModelId("claude-opus-4-8")).toBe(true);
    expect(isValidModelId("z-ai/glm-5.2")).toBe(true);
    expect(isValidModelId("accounts/fireworks/models/glm-5p2")).toBe(true);
    expect(isValidModelId("gpt-5.4-mini")).toBe(true);
    expect(isValidModelId("claude-sonnet-5")).toBe(true);
    expect(isValidModelId("nvidia/nemotron-3-super-120b-a12b")).toBe(true);
    expect(isValidModelId("mistral-medium-3-5")).toBe(true);
  });

  test("accepts comma-bearing gateway/proxy routing ids", () => {
    // Routing layers such as claude-code-router encode the target as
    // `provider,model-id`; the comma is passed verbatim to the gateway, so it
    // must survive validation rather than being treated as a delimiter here.
    expect(isValidModelId("deepseek,deepseek-v4-pro")).toBe(true);
  });

  test("accepts Cloudflare Workers AI model ids with leading '@'", () => {
    expect(isValidModelId("@cf/meta/llama-3-8b-instruct")).toBe(true);
    expect(isValidModelId("@cf/moonshotai/kimi-k2.7-code")).toBe(true);
    expect(isValidModelId("@cf/qwen/qwen1.5-14b-chat-awq")).toBe(true);
  });

  test("rejects empty, whitespace-only, and over-long ids", () => {
    expect(isValidModelId("")).toBe(false);
    expect(isValidModelId("   ")).toBe(false);
    expect(isValidModelId("a".repeat(121))).toBe(false);
    expect(isValidModelId("a".repeat(120))).toBe(true);
  });

  test("rejects ids containing a scheme (://)", () => {
    expect(isValidModelId("http://evil.example/model")).toBe(false);
  });

  test("accepts @-versioned Vertex AI model ids", () => {
    expect(isValidModelId("claude-haiku-4-5@20251001")).toBe(true);
  });

  test("rejects ids starting with a disallowed non-alphanumeric character", () => {
    expect(isValidModelId("-leading-dash")).toBe(false);
    expect(isValidModelId("/leading-slash")).toBe(false);
    // A leading "@" is intentionally allowed for Cloudflare Workers AI ids
    // (covered above), so it is not rejected here.
  });

  test("normalizeModelId trims surrounding whitespace", () => {
    expect(normalizeModelId("  claude-opus-4-8  ")).toBe("claude-opus-4-8");
  });
});

describe("normalizeProvider / isValidProvider", () => {
  test("normalizes case and whitespace to a known provider", () => {
    expect(normalizeProvider("  Anthropic ")).toBe("anthropic");
    expect(normalizeProvider("OPENROUTER")).toBe("openrouter");
    expect(normalizeProvider(" Nebius ")).toBe("nebius");
    expect(normalizeProvider(" Gemini-Enterprise ")).toBe("gemini-enterprise");
  });

  test("returns null for unknown or nullish providers", () => {
    expect(normalizeProvider("bogus")).toBeNull();
    expect(normalizeProvider(null)).toBeNull();
    expect(normalizeProvider(undefined)).toBeNull();
  });

  test("isValidProvider is a type guard over the known set", () => {
    expect(isValidProvider("anthropic")).toBe(true);
    expect(isValidProvider("nebius")).toBe(true);
    expect(isValidProvider("openai-compatible")).toBe(true);
    expect(isValidProvider("copilot")).toBe(true);
    expect(isValidProvider("nvidia")).toBe(true);
    expect(isValidProvider("mistral")).toBe(true);
    expect(isValidProvider("gemini")).toBe(true);
    expect(isValidProvider("gemini-enterprise")).toBe(true);
    expect(isValidProvider("nope")).toBe(false);
  });
});

describe("resolveConfiguredProvider", () => {
  test("honors an explicit OPENWIKI_PROVIDER", () => {
    expect(resolveConfiguredProvider({ OPENWIKI_PROVIDER: "anthropic" })).toBe(
      "anthropic",
    );
  });

  test("honors an explicit gemini / gemini-enterprise provider", () => {
    expect(resolveConfiguredProvider({ OPENWIKI_PROVIDER: "gemini" })).toBe(
      "gemini",
    );
    expect(
      resolveConfiguredProvider({ OPENWIKI_PROVIDER: "gemini-enterprise" }),
    ).toBe("gemini-enterprise");
  });

  test("does NOT auto-select gemini from GEMINI_API_KEY alone", () => {
    // The Google providers are explicit-only (like the removed vertex provider);
    // a bare GEMINI_API_KEY falls through to the default rather than selecting
    // gemini. Pinned so a future change can't silently flip it.
    expect(resolveConfiguredProvider({ GEMINI_API_KEY: "x" })).toBe(
      DEFAULT_PROVIDER,
    );
  });

  test("falls back to openrouter when only an OpenRouter key is present", () => {
    expect(resolveConfiguredProvider({ OPENROUTER_API_KEY: "x" })).toBe(
      "openrouter",
    );
  });

  test("falls back to nvidia when only an NVIDIA key is present", () => {
    expect(resolveConfiguredProvider({ NVIDIA_API_KEY: "x" })).toBe("nvidia");
  });

  test("falls back to mistral when only a Mistral key is present", () => {
    expect(resolveConfiguredProvider({ MISTRAL_API_KEY: "x" })).toBe("mistral");
  });

  test("falls back to bedrock when a complete legacy key pair is present", () => {
    expect(
      resolveConfiguredProvider({
        BEDROCK_AWS_ACCESS_KEY_ID: "access",
        BEDROCK_AWS_SECRET_ACCESS_KEY: "secret",
      }),
    ).toBe("bedrock");
  });

  test("auto-selects bedrock from partial legacy config for repair", () => {
    expect(
      resolveConfiguredProvider({ BEDROCK_AWS_ACCESS_KEY_ID: "access" }),
    ).toBe("bedrock");
    expect(
      resolveConfiguredProvider({ BEDROCK_AWS_SECRET_ACCESS_KEY: "secret" }),
    ).toBe("bedrock");
  });

  test("does not auto-select bedrock from ambient AWS config", () => {
    expect(
      resolveConfiguredProvider({
        AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/openwiki",
        AWS_WEB_IDENTITY_TOKEN_FILE: "/var/run/secrets/aws/token",
      }),
    ).toBe(DEFAULT_PROVIDER);
  });

  test("falls back to the default provider when nothing is configured", () => {
    expect(resolveConfiguredProvider({})).toBe(DEFAULT_PROVIDER);
  });

  test("ignores an invalid OPENWIKI_PROVIDER value", () => {
    expect(resolveConfiguredProvider({ OPENWIKI_PROVIDER: "bogus" })).toBe(
      DEFAULT_PROVIDER,
    );
  });
});

describe("resolveProviderBaseUrl", () => {
  test("returns the built-in default when no override is set", () => {
    expect(resolveProviderBaseUrl("openrouter", {})).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(resolveProviderBaseUrl("copilot", {})).toBe(
      "https://api.githubcopilot.com",
    );
    expect(resolveProviderBaseUrl("nebius", {})).toBe(NEBIUS_BASE_URL);
    expect(resolveProviderBaseUrl("nvidia", {})).toBe(
      "https://integrate.api.nvidia.com/v1",
    );
    expect(resolveProviderBaseUrl("mistral", {})).toBe(
      "https://api.mistral.ai/v1",
    );
  });

  test("prefers a non-empty env override over the default", () => {
    expect(
      resolveProviderBaseUrl("anthropic", {
        ANTHROPIC_BASE_URL: "https://gateway.example/anthropic",
      }),
    ).toBe("https://gateway.example/anthropic");
    expect(
      resolveProviderBaseUrl("copilot", {
        COPILOT_BASE_URL: "https://tenant.ghe.com/api/copilot",
      }),
    ).toBe("https://tenant.ghe.com/api/copilot");
    expect(
      resolveProviderBaseUrl("openrouter", {
        OPENROUTER_BASE_URL: "https://us.openrouter.ai/api/v1",
      }),
    ).toBe("https://us.openrouter.ai/api/v1");
  });

  test("prefers hosted OpenAI-compatible provider base URL overrides", () => {
    expect(
      resolveProviderBaseUrl("baseten", {
        [BASETEN_BASE_URL_ENV_KEY]: "https://gateway.example/baseten/v1",
      }),
    ).toBe("https://gateway.example/baseten/v1");
    expect(
      resolveProviderBaseUrl("bob", {
        [BOB_BASE_URL_ENV_KEY]: "https://gateway.example/bob/v1",
      }),
    ).toBe("https://gateway.example/bob/v1");
    expect(
      resolveProviderBaseUrl("fireworks", {
        [FIREWORKS_BASE_URL_ENV_KEY]: "https://gateway.example/fireworks/v1",
      }),
    ).toBe("https://gateway.example/fireworks/v1");
    expect(
      resolveProviderBaseUrl("nvidia", {
        [NVIDIA_BASE_URL_ENV_KEY]: "https://gateway.example/nvidia/v1",
      }),
    ).toBe("https://gateway.example/nvidia/v1");
    expect(
      resolveProviderBaseUrl("mistral", {
        [MISTRAL_BASE_URL_ENV_KEY]: "https://gateway.example/mistral/v1",
      }),
    ).toBe("https://gateway.example/mistral/v1");
  });

  test("ignores a whitespace-only override", () => {
    // anthropic has no built-in default, so a blank override resolves to undefined.
    expect(
      resolveProviderBaseUrl("anthropic", { ANTHROPIC_BASE_URL: "   " }),
    ).toBeUndefined();
    expect(
      resolveProviderBaseUrl("baseten", { [BASETEN_BASE_URL_ENV_KEY]: "   " }),
    ).toBe("https://inference.baseten.co/v1");
    expect(
      resolveProviderBaseUrl("fireworks", {
        [FIREWORKS_BASE_URL_ENV_KEY]: "   ",
      }),
    ).toBe("https://api.fireworks.ai/inference/v1");
    expect(
      resolveProviderBaseUrl("nvidia", { [NVIDIA_BASE_URL_ENV_KEY]: "   " }),
    ).toBe("https://integrate.api.nvidia.com/v1");
    expect(
      resolveProviderBaseUrl("mistral", { [MISTRAL_BASE_URL_ENV_KEY]: "   " }),
    ).toBe("https://api.mistral.ai/v1");
    expect(
      resolveProviderBaseUrl("openrouter", { OPENROUTER_BASE_URL: "   " }),
    ).toBe("https://openrouter.ai/api/v1");
  });

  test("returns undefined for a provider with no default and no override", () => {
    expect(resolveProviderBaseUrl("openai", {})).toBeUndefined();
  });
});

describe("resolveTraceThreadId", () => {
  test("defaults to the run id", () => {
    expect(resolveTraceThreadId("run-1", {})).toBe("run-1");
  });

  test("prefers a trimmed OPENWIKI_TRACE_THREAD_ID", () => {
    expect(
      resolveTraceThreadId("run-1", {
        OPENWIKI_TRACE_THREAD_ID: " ingest-a1 ",
      }),
    ).toBe("ingest-a1");
  });

  test("ignores a blank override", () => {
    expect(
      resolveTraceThreadId("run-1", { OPENWIKI_TRACE_THREAD_ID: "   " }),
    ).toBe("run-1");
  });
});

describe("resolveMaxPageModelCalls", () => {
  test("defaults to 100 calls and accepts a positive override", () => {
    expect(resolveMaxPageModelCalls({})).toBe(100);
    expect(
      resolveMaxPageModelCalls({ OPENWIKI_MAX_PAGE_MODEL_CALLS: " 20 " }),
    ).toBe(20);
  });

  test.each(["", "0", "-1", "2.5", "10abc", "9007199254740992"])(
    "rejects %j",
    (value) => {
      expect(() =>
        resolveMaxPageModelCalls({ OPENWIKI_MAX_PAGE_MODEL_CALLS: value }),
      ).toThrow(
        "Invalid OPENWIKI_MAX_PAGE_MODEL_CALLS. Expected a positive integer.",
      );
    },
  );
});

describe("resolvePageConcurrency", () => {
  test("defaults to one sequential worker", () => {
    expect(resolvePageConcurrency({})).toBe(DEFAULT_PAGE_CONCURRENCY);
    expect(DEFAULT_PAGE_CONCURRENCY).toBe(1);
  });

  test("accepts integers up to the cap and trims whitespace", () => {
    expect(resolvePageConcurrency({ OPENWIKI_PAGE_CONCURRENCY: "1" })).toBe(1);
    expect(resolvePageConcurrency({ OPENWIKI_PAGE_CONCURRENCY: " 4 " })).toBe(
      4,
    );
    expect(
      resolvePageConcurrency({
        OPENWIKI_PAGE_CONCURRENCY: String(MAX_PAGE_CONCURRENCY),
      }),
    ).toBe(MAX_PAGE_CONCURRENCY);
  });

  test("rejects values outside 1 to the cap", () => {
    for (const value of [
      "",
      "   ",
      "0",
      "-1",
      "1.5",
      "abc",
      "1e1",
      String(MAX_PAGE_CONCURRENCY + 1),
    ]) {
      expect(() =>
        resolvePageConcurrency({ OPENWIKI_PAGE_CONCURRENCY: value }),
      ).toThrow(
        `Invalid OPENWIKI_PAGE_CONCURRENCY. Expected an integer from 1 to ${MAX_PAGE_CONCURRENCY}.`,
      );
    }
  });
});

describe("resolveProviderRetryAttempts", () => {
  test("raises the default for concurrent page workers unless overridden", () => {
    expect(resolveProviderRetryAttempts({}, { pageConcurrency: 1 })).toBe(
      DEFAULT_PROVIDER_RETRY_ATTEMPTS,
    );
    expect(resolveProviderRetryAttempts({}, { pageConcurrency: 2 })).toBe(
      PARALLEL_PROVIDER_RETRY_ATTEMPTS,
    );
    expect(PARALLEL_PROVIDER_RETRY_ATTEMPTS).toBeGreaterThan(
      DEFAULT_PROVIDER_RETRY_ATTEMPTS,
    );
    expect(
      resolveProviderRetryAttempts(
        { OPENWIKI_PROVIDER_RETRY_ATTEMPTS: "2" },
        { pageConcurrency: 4 },
      ),
    ).toBe(2);
  });

  test("uses the OpenWiki default when no override is set", () => {
    expect(resolveProviderRetryAttempts({})).toBe(
      DEFAULT_PROVIDER_RETRY_ATTEMPTS,
    );
  });

  test("accepts positive integer retry counts", () => {
    expect(
      resolveProviderRetryAttempts({
        OPENWIKI_PROVIDER_RETRY_ATTEMPTS: "1",
      }),
    ).toBe(1);
    expect(
      resolveProviderRetryAttempts({
        OPENWIKI_PROVIDER_RETRY_ATTEMPTS: " 3 ",
      }),
    ).toBe(3);
  });

  test("rejects invalid retry counts", () => {
    for (const value of ["", "   ", "0", "-1", "1.5", "abc", "1e2"]) {
      expect(() =>
        resolveProviderRetryAttempts({
          OPENWIKI_PROVIDER_RETRY_ATTEMPTS: value,
        }),
      ).toThrow(/OPENWIKI_PROVIDER_RETRY_ATTEMPTS/u);
    }
  });
});

describe("resolveMaxOutputTokens", () => {
  test("uses no explicit limit when no override is set", () => {
    expect(resolveMaxOutputTokens({})).toBeUndefined();
  });

  test("accepts positive integer output token limits", () => {
    expect(
      resolveMaxOutputTokens({
        OPENWIKI_MAX_OUTPUT_TOKENS: "1",
      }),
    ).toBe(1);
    expect(
      resolveMaxOutputTokens({
        OPENWIKI_MAX_OUTPUT_TOKENS: " 8192 ",
      }),
    ).toBe(8192);
  });

  test("rejects invalid output token limits", () => {
    for (const value of [
      "",
      "   ",
      "0",
      "-1",
      "1.5",
      "abc",
      "1e2",
      "9007199254740992",
    ]) {
      expect(() =>
        resolveMaxOutputTokens({
          OPENWIKI_MAX_OUTPUT_TOKENS: value,
        }),
      ).toThrow(/OPENWIKI_MAX_OUTPUT_TOKENS/u);
    }
  });
});

describe("resolveStreamIdleTimeout", () => {
  test("uses the provider default when no override is set", () => {
    expect(resolveStreamIdleTimeout({})).toBeUndefined();
  });

  test("accepts zero to disable the watchdog and positive millisecond values", () => {
    expect(
      resolveStreamIdleTimeout({
        OPENWIKI_STREAM_IDLE_TIMEOUT: " 0 ",
      }),
    ).toBe(0);
    expect(
      resolveStreamIdleTimeout({
        OPENWIKI_STREAM_IDLE_TIMEOUT: "300000",
      }),
    ).toBe(300000);
    expect(
      resolveStreamIdleTimeout({
        OPENWIKI_STREAM_IDLE_TIMEOUT: "2147483647",
      }),
    ).toBe(2147483647);
  });

  test("rejects invalid stream idle timeouts", () => {
    for (const value of [
      "",
      "   ",
      "-1",
      "1.5",
      "abc",
      "1e2",
      "2147483648",
      "9007199254740992",
    ]) {
      expect(() =>
        resolveStreamIdleTimeout({
          OPENWIKI_STREAM_IDLE_TIMEOUT: value,
        }),
      ).toThrow(/OPENWIKI_STREAM_IDLE_TIMEOUT/u);
    }
  });
});

describe("resolveStreamIdleTimeoutForProvider", () => {
  test("ignores a stale Bedrock timeout for other providers", () => {
    expect(
      resolveStreamIdleTimeoutForProvider("openai", {
        OPENWIKI_STREAM_IDLE_TIMEOUT: "invalid",
      }),
    ).toBeUndefined();
  });

  test("validates the timeout when Bedrock is active", () => {
    expect(
      resolveStreamIdleTimeoutForProvider("bedrock", {
        OPENWIKI_STREAM_IDLE_TIMEOUT: "300000",
      }),
    ).toBe(300000);
    expect(() =>
      resolveStreamIdleTimeoutForProvider("bedrock", {
        OPENWIKI_STREAM_IDLE_TIMEOUT: "invalid",
      }),
    ).toThrow(/OPENWIKI_STREAM_IDLE_TIMEOUT/u);
  });
});

describe("reasoning capabilities", () => {
  const GEMINI_REASONING_MODEL = "gemini-3.6-flash";
  const GEMINI_REASONING_VALUES = ["low", "medium", "high"] as const;

  test("returns the configured capability for the initial OpenAI, Gemini, and NVIDIA models", () => {
    expect(getReasoningCapability("openai", "gpt-5.6-luna")).toEqual({
      transport: "responses-reasoning",
      values: ["none", "low", "medium", "high", "xhigh", "max"],
    });
    expect(getReasoningCapability("openai", "gpt-6-astra")).toEqual({
      transport: "responses-reasoning",
      values: ["low", "medium", "high", "xhigh", "max"],
    });
    expect(getReasoningCapability("openai", "gpt-6.1-terra")).toEqual({
      transport: "responses-reasoning",
      values: ["none", "low", "medium", "high", "xhigh", "max"],
    });
    expect(getReasoningCapability("openai", "gpt-6-luna")).toEqual({
      transport: "responses-reasoning",
      values: ["none", "low", "medium", "high", "xhigh", "max"],
    });
    expect(getReasoningCapability("gemini", GEMINI_REASONING_MODEL)).toEqual({
      transport: "gemini-thinking-level",
      values: GEMINI_REASONING_VALUES,
    });
    for (const modelId of [
      "gemini-3.8-flash",
      "gemini-4-argon",
      "gemini-4-carbon",
    ]) {
      expect(getReasoningCapability("gemini", modelId)).toEqual({
        transport: "gemini-thinking-level",
        values: GEMINI_REASONING_VALUES,
      });
    }
    expect(
      getReasoningCapability("nvidia", "nvidia/nemotron-3-super-120b-a12b"),
    ).toEqual({
      transport: "chat-completions-reasoning-effort",
      values: ["none", "low", "high"],
    });
  });

  test("shares one reasoning capability table between openai and openai-chatgpt", () => {
    for (const modelId of [
      "gpt-6.1-sol",
      "gpt-6.1-terra",
      "gpt-6-astra",
      "gpt-6-sol",
      "gpt-6-luna",
    ]) {
      expect(getReasoningCapability("openai-chatgpt", modelId)).toEqual(
        getReasoningCapability("openai", modelId),
      );
    }
  });

  test("omits the none effort only for gpt-6.1-sol and gpt-6-astra", () => {
    for (const provider of ["openai", "openai-chatgpt"] as const) {
      for (const modelId of ["gpt-6.1-sol", "gpt-6-astra"]) {
        expect(getReasoningCapability(provider, modelId)?.values).not.toContain(
          "none",
        );
        expect(() =>
          resolveReasoningConfig(provider, modelId, {
            OPENWIKI_REASONING_EFFORT: "none",
          }),
        ).toThrow(/Supported values: low, medium, high, xhigh, max/u);
      }

      for (const modelId of ["gpt-6.1-terra", "gpt-6-sol", "gpt-6-luna"]) {
        expect(
          resolveReasoningConfig(provider, modelId, {
            OPENWIKI_REASONING_EFFORT: "none",
          }),
        ).toEqual({ effort: "none", transport: "responses-reasoning" });
      }
    }
  });

  test("leaves reasoning unset when the environment variable is absent", () => {
    expect(
      resolveReasoningConfig("openai", "gpt-5.6-luna", {}),
    ).toBeUndefined();
  });

  test("keeps OpenAI-compatible reasoning unsupported unless explicitly opted in", () => {
    expect(
      getReasoningCapability("openai-compatible", "Qwen/Qwen3.7-235B", {}),
    ).toBeUndefined();
    expect(() =>
      resolveReasoningConfig("openai-compatible", "Qwen/Qwen3.7-235B", {
        OPENWIKI_REASONING_EFFORT: "high",
      }),
    ).toThrow(/not supported/u);
  });

  test("resolves supported values for OpenAI, Gemini, and NVIDIA NIM", () => {
    expect(
      resolveReasoningConfig("openai-chatgpt", "gpt-5.6-luna", {
        OPENWIKI_REASONING_EFFORT: " max ",
      }),
    ).toEqual({ effort: "max", transport: "responses-reasoning" });
    expect(
      resolveReasoningConfig("gemini", GEMINI_REASONING_MODEL, {
        OPENWIKI_REASONING_EFFORT: "medium",
      }),
    ).toEqual({
      effort: "medium",
      transport: "gemini-thinking-level",
    });
    expect(
      resolveReasoningConfig("nvidia", "nvidia/nemotron-3-super-120b-a12b", {
        OPENWIKI_REASONING_EFFORT: "high",
      }),
    ).toEqual({
      effort: "high",
      transport: "chat-completions-reasoning-effort",
    });
  });

  test("resolves OpenAI-compatible reasoning to chat completions when opted in", () => {
    expect(
      getReasoningCapability("openai-compatible", "Qwen/Qwen3.7-235B", {
        OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED: "true",
      }),
    ).toEqual({
      transport: "chat-completions-reasoning-effort",
      values: ["none", "low", "medium", "high", "xhigh", "max"],
    });
    expect(
      resolveReasoningConfig("openai-compatible", "Qwen/Qwen3.7-235B", {
        OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED: "true",
        OPENWIKI_REASONING_EFFORT: " high ",
      }),
    ).toEqual({
      effort: "high",
      transport: "chat-completions-reasoning-effort",
    });
  });

  test("resolves OpenAI-compatible reasoning to Responses when both opt-ins are set", () => {
    expect(
      resolveReasoningConfig("openai-compatible", "Qwen/Qwen3.7-235B", {
        OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED: "true",
        OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API: "true",
        OPENWIKI_REASONING_EFFORT: "max",
      }),
    ).toEqual({ effort: "max", transport: "responses-reasoning" });
  });

  test("rejects invalid or unsupported reasoning effort settings before a request", () => {
    expect(() =>
      resolveReasoningConfig("openai", "gpt-5.6-luna", {
        OPENWIKI_REASONING_EFFORT: "fast",
      }),
    ).toThrow(/Invalid OPENWIKI_REASONING_EFFORT/u);
    expect(() =>
      resolveReasoningConfig("nvidia", "nvidia/nemotron-3-super-120b-a12b", {
        OPENWIKI_REASONING_EFFORT: "max",
      }),
    ).toThrow(/Supported values: none, low, high/u);
    expect(() =>
      resolveReasoningConfig("gemini", GEMINI_REASONING_MODEL, {
        OPENWIKI_REASONING_EFFORT: "max",
      }),
    ).toThrow(/Supported values: low, medium, high/u);
    expect(() =>
      resolveReasoningConfig("nvidia", "openai/gpt-oss-120b", {
        OPENWIKI_REASONING_EFFORT: "high",
      }),
    ).toThrow(/not supported/u);
  });
});

describe("resolveOpenRouterProviderOnly", () => {
  test("returns undefined when no provider pin is configured", () => {
    expect(resolveOpenRouterProviderOnly({})).toBeUndefined();
    expect(
      resolveOpenRouterProviderOnly({
        OPENWIKI_OPENROUTER_PROVIDER_ONLY: "   ",
      }),
    ).toBeUndefined();
  });

  test("normalizes a single provider name", () => {
    expect(
      resolveOpenRouterProviderOnly({
        OPENWIKI_OPENROUTER_PROVIDER_ONLY: "  Novita  ",
      }),
    ).toEqual(["Novita"]);
  });

  test("normalizes a comma-separated provider allowlist", () => {
    expect(
      resolveOpenRouterProviderOnly({
        OPENWIKI_OPENROUTER_PROVIDER_ONLY: "Novita, Fireworks,, Together",
      }),
    ).toEqual(["Novita", "Fireworks", "Together"]);
  });
});

describe("resolveOpenAiCompatibleUseResponsesApi", () => {
  test("defaults to chat completions compatibility", () => {
    expect(resolveOpenAiCompatibleUseResponsesApi({})).toBe(false);
  });

  test("only enables responses API for an explicit true opt-in", () => {
    expect(
      resolveOpenAiCompatibleUseResponsesApi({
        OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API: "true",
      }),
    ).toBe(true);
    expect(
      resolveOpenAiCompatibleUseResponsesApi({
        OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API: " TRUE ",
      }),
    ).toBe(true);
    expect(
      resolveOpenAiCompatibleUseResponsesApi({
        OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API: "false",
      }),
    ).toBe(false);
  });
});

describe("resolveOpenAiCompatibleReasoningEffortSupported", () => {
  test("requires an explicit true opt-in", () => {
    expect(resolveOpenAiCompatibleReasoningEffortSupported({})).toBe(false);
    expect(
      resolveOpenAiCompatibleReasoningEffortSupported({
        OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED: "true",
      }),
    ).toBe(true);
    expect(
      resolveOpenAiCompatibleReasoningEffortSupported({
        OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED: " TRUE ",
      }),
    ).toBe(true);
    expect(
      resolveOpenAiCompatibleReasoningEffortSupported({
        OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED: "false",
      }),
    ).toBe(false);
    expect(
      resolveOpenAiCompatibleReasoningEffortSupported({
        OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED: "yes",
      }),
    ).toBe(false);
  });
});

describe("resolveOpenAiCompatibleStreaming", () => {
  test("leaves the transport at the client default", () => {
    expect(resolveOpenAiCompatibleStreaming({})).toBe(false);
  });

  test("only forces streaming for an explicit true opt-in", () => {
    expect(
      resolveOpenAiCompatibleStreaming({
        OPENWIKI_OPENAI_COMPATIBLE_STREAMING: "true",
      }),
    ).toBe(true);
    expect(
      resolveOpenAiCompatibleStreaming({
        OPENWIKI_OPENAI_COMPATIBLE_STREAMING: " TRUE ",
      }),
    ).toBe(true);
    expect(
      resolveOpenAiCompatibleStreaming({
        OPENWIKI_OPENAI_COMPATIBLE_STREAMING: "false",
      }),
    ).toBe(false);
  });
});

describe("providerUsesStreaming", () => {
  test("stays off for openai-compatible without the opt-in", () => {
    delete process.env.OPENWIKI_OPENAI_COMPATIBLE_STREAMING;

    expect(providerUsesStreaming("openai-compatible")).toBe(false);
  });

  test("forces streaming for openai-compatible when opted in", () => {
    process.env.OPENWIKI_OPENAI_COMPATIBLE_STREAMING = "true";

    try {
      expect(providerUsesStreaming("openai-compatible")).toBe(true);
    } finally {
      delete process.env.OPENWIKI_OPENAI_COMPATIBLE_STREAMING;
    }
  });

  test("always forces streaming for copilot regardless of the opt-in", () => {
    delete process.env.OPENWIKI_OPENAI_COMPATIBLE_STREAMING;

    expect(providerUsesStreaming("copilot")).toBe(true);
  });

  test("always forces streaming for bob", () => {
    delete process.env.OPENWIKI_OPENAI_COMPATIBLE_STREAMING;

    expect(providerUsesStreaming("bob")).toBe(true);
  });

  test("never applies to the other providers sharing the ChatOpenAI branch", () => {
    process.env.OPENWIKI_OPENAI_COMPATIBLE_STREAMING = "true";

    try {
      for (const provider of [
        "openai",
        "baseten",
        "fireworks",
        "mistral",
        "nebius",
        "nvidia",
      ] as const) {
        expect(providerUsesStreaming(provider)).toBe(false);
      }
    } finally {
      delete process.env.OPENWIKI_OPENAI_COMPATIBLE_STREAMING;
    }
  });
});

describe("resolveOpenRouterMaxTokens", () => {
  test("returns undefined when no cap is configured", () => {
    expect(resolveOpenRouterMaxTokens({})).toBeUndefined();
  });

  test("parses a positive integer cap", () => {
    expect(
      resolveOpenRouterMaxTokens({ OPENWIKI_OPENROUTER_MAX_TOKENS: "4096" }),
    ).toBe(4096);
    expect(
      resolveOpenRouterMaxTokens({ OPENWIKI_OPENROUTER_MAX_TOKENS: " 512 " }),
    ).toBe(512);
  });

  test("rejects zero, negative, fractional, and non-numeric values", () => {
    for (const value of ["0", "-1", "1.5", "abc", "", "  ", "1e3", "0x10"]) {
      expect(() =>
        resolveOpenRouterMaxTokens({ OPENWIKI_OPENROUTER_MAX_TOKENS: value }),
      ).toThrow(/OPENWIKI_OPENROUTER_MAX_TOKENS/u);
    }
  });
});

describe("resolveBedrockMaxTokens", () => {
  test("returns the default ceiling (16000) when env var is unset", () => {
    expect(resolveBedrockMaxTokens({})).toBe(BEDROCK_DEFAULT_MAX_TOKENS);
    expect(resolveBedrockMaxTokens({})).toBe(16000);
  });

  test("parses a valid positive integer override", () => {
    expect(
      resolveBedrockMaxTokens({ OPENWIKI_BEDROCK_MAX_TOKENS: "8192" }),
    ).toBe(8192);
    expect(
      resolveBedrockMaxTokens({ OPENWIKI_BEDROCK_MAX_TOKENS: " 4096 " }),
    ).toBe(4096);
  });

  test("rejects zero, negative, fractional, and non-numeric values", () => {
    for (const value of ["0", "-1", "1.5", "abc", "", "  ", "1e3", "0x10"]) {
      expect(() =>
        resolveBedrockMaxTokens({ OPENWIKI_BEDROCK_MAX_TOKENS: value }),
      ).toThrow(/OPENWIKI_BEDROCK_MAX_TOKENS/u);
    }
  });
});

describe("resolveConfiguredMaxOutputTokens", () => {
  test("returns undefined when no provider-neutral limit is configured", () => {
    expect(resolveConfiguredMaxOutputTokens("anthropic", {})).toBeUndefined();
  });

  test("parses one provider-neutral limit for any selected provider", () => {
    const env = { OPENWIKI_MAX_OUTPUT_TOKENS: " 16384 " };

    expect(resolveConfiguredMaxOutputTokens("anthropic", env)).toBe(16_384);
    expect(resolveConfiguredMaxOutputTokens("gemini", env)).toBe(16_384);
    expect(resolveConfiguredMaxOutputTokens("openai", env)).toBe(16_384);
    expect(resolveConfiguredMaxOutputTokens("bedrock", env)).toBe(16_384);
  });

  test("uses the Bedrock default when no provider-neutral limit is configured", () => {
    expect(resolveConfiguredMaxOutputTokens("bedrock", {})).toBe(
      BEDROCK_DEFAULT_MAX_TOKENS,
    );
  });

  test("uses the Bedrock-specific override when no provider-neutral limit is configured", () => {
    expect(
      resolveConfiguredMaxOutputTokens("bedrock", {
        OPENWIKI_BEDROCK_MAX_TOKENS: "8192",
      }),
    ).toBe(8192);
  });

  test("prefers the provider-neutral limit over the Bedrock-specific override", () => {
    expect(
      resolveConfiguredMaxOutputTokens("bedrock", {
        OPENWIKI_MAX_OUTPUT_TOKENS: "12288",
        OPENWIKI_BEDROCK_MAX_TOKENS: "8192",
      }),
    ).toBe(12_288);
  });

  test("preserves the OpenRouter-specific override precedence", () => {
    expect(
      resolveConfiguredMaxOutputTokens("openrouter", {
        OPENWIKI_MAX_OUTPUT_TOKENS: "16384",
        OPENWIKI_OPENROUTER_MAX_TOKENS: "8192",
      }),
    ).toBe(8192);
  });

  test("rejects invalid provider-neutral limits", () => {
    for (const value of ["0", "-1", "1.5", "abc", "", "1e3"]) {
      expect(() =>
        resolveConfiguredMaxOutputTokens("openai", {
          OPENWIKI_MAX_OUTPUT_TOKENS: value,
        }),
      ).toThrow(/OPENWIKI_MAX_OUTPUT_TOKENS/u);
    }
  });
});

describe("isValidBaseUrl", () => {
  test("accepts http and https URLs", () => {
    expect(isValidBaseUrl("https://api.example.com/v1")).toBe(true);
    expect(isValidBaseUrl("http://localhost:8080")).toBe(true);
  });

  test("rejects blank, non-URL, and non-http(s) schemes", () => {
    expect(isValidBaseUrl("")).toBe(false);
    expect(isValidBaseUrl("   ")).toBe(false);
    expect(isValidBaseUrl("not a url")).toBe(false);
    expect(isValidBaseUrl("ftp://example.com")).toBe(false);
  });
});

describe("isValidProviderBaseUrl", () => {
  test("accepts OpenAI-compatible API root URLs", () => {
    expect(
      isValidProviderBaseUrl(
        "openai-compatible",
        "https://gateway.example.com/v1",
      ),
    ).toBe(true);
  });

  test("rejects OpenAI-compatible chat completions endpoint URLs", () => {
    expect(
      isValidProviderBaseUrl(
        "openai-compatible",
        "https://gateway.example.com/v1/chat/completions",
      ),
    ).toBe(false);
    expect(
      getProviderBaseUrlWarnings(
        "openai-compatible",
        "https://gateway.example.com/v1/chat/completions/",
      ),
    ).toContain("use API root URL, not /chat/completions endpoint");
  });

  test("keeps generic http URL validation for other provider base URLs", () => {
    expect(isValidProviderBaseUrl("anthropic", "not a url")).toBe(false);
    expect(
      getProviderBaseUrlWarnings("anthropic", "https://proxy.example.com"),
    ).toEqual([]);
  });
});

describe("getProviderModelOptions", () => {
  test("returns OpenAI models in display order", () => {
    expect(getProviderModelOptions("openai")).toEqual([
      { id: "gpt-5.6-terra", label: "5.6 Terra" },
      { id: "gpt-5.6-luna", label: "5.6 Luna" },
      { id: "gpt-5.6-sol", label: "5.6 Sol" },
      { id: "gpt-6.1-sol", label: "6.1 Sol" },
      { id: "gpt-6.1-terra", label: "6.1 Terra" },
      { id: "gpt-6-astra", label: "6 Astra" },
      { id: "gpt-6-sol", label: "6 Sol" },
      { id: "gpt-6-luna", label: "6 Luna" },
      { id: "gpt-5.5", label: "5.5" },
      { id: "gpt-5.4-mini", label: "5.4 mini" },
    ]);
  });
});

describe("bedrock provider (AWS SDK credentials + region)", () => {
  test("uses the AWS SDK credential chain instead of required static keys", () => {
    expect(getProviderAuthMethod("bedrock")).toBe("aws-sdk");
    expect(providerUsesAwsSdkCredentials("bedrock")).toBe(true);
    expect(providerRequiresApiKey("bedrock")).toBe(false);
    expect(providerRequiresSecretKey("bedrock")).toBe(false);
    expect(providerRequiresRegion("bedrock")).toBe(true);
    expect(providerUsesAwsSdkCredentials("anthropic")).toBe(false);
    expect(providerRequiresSecretKey("anthropic")).toBe(false);
    expect(providerRequiresRegion("anthropic")).toBe(false);
  });

  test("retains the legacy AWS env-key metadata for compatibility", () => {
    expect(getProviderApiKeyEnvKey("bedrock")).toBe(
      "BEDROCK_AWS_ACCESS_KEY_ID",
    );
    expect(getProviderSecretKeyEnvKey("bedrock")).toBe(
      "BEDROCK_AWS_SECRET_ACCESS_KEY",
    );
    expect(getProviderRegionEnvKey("bedrock")).toBe("BEDROCK_AWS_REGION");
  });

  test("resolves and trims Bedrock region env vars in precedence order", () => {
    expect(
      resolveProviderRegion("bedrock", {
        BEDROCK_AWS_REGION: " us-east-1 ",
        AWS_REGION: "us-west-2",
        AWS_DEFAULT_REGION: "eu-west-1",
      }),
    ).toBe("us-east-1");
    expect(
      resolveProviderRegion("bedrock", {
        BEDROCK_AWS_REGION: "   ",
        AWS_REGION: " us-west-2 ",
        AWS_DEFAULT_REGION: "eu-west-1",
      }),
    ).toBe("us-west-2");
    expect(
      resolveProviderRegion("bedrock", {
        AWS_REGION: "   ",
        AWS_DEFAULT_REGION: " eu-west-1 ",
      }),
    ).toBe("eu-west-1");
    expect(resolveProviderRegion("bedrock", {})).toBeUndefined();
  });

  test("offers only global cross-Region inference profile IDs, defaulting to Haiku 5.5", () => {
    const ids = getProviderModelOptions("bedrock").map((option) => option.id);

    expect(getDefaultModelId("bedrock")).toBe(
      "global.anthropic.claude-haiku-5-5",
    );
    expect(ids).toContain("global.anthropic.claude-fable-5-2");
    expect(ids).toContain("global.anthropic.claude-opus-5-5");
    expect(ids.every((id) => id.startsWith("global."))).toBe(true);
  });
});

describe("providerRequiresApiKey / getProviderApiKeyEnvKey", () => {
  test("gemini-enterprise authenticates without an API key", () => {
    expect(providerRequiresApiKey("gemini-enterprise")).toBe(false);
    expect(getProviderApiKeyEnvKey("gemini-enterprise")).toBeUndefined();
  });

  test("key-based providers still require one", () => {
    expect(providerRequiresApiKey("anthropic")).toBe(true);
    expect(providerRequiresApiKey("openrouter")).toBe(true);
    expect(getProviderApiKeyEnvKey("anthropic")).toBe("ANTHROPIC_API_KEY");
  });

  test("Entra removes only the OpenAI-compatible static-key requirement", () => {
    const entraEnv = { OPENAI_COMPATIBLE_AUTH: "entra-id" };
    expect(providerRequiresApiKey("openai-compatible", {})).toBe(true);
    expect(providerRequiresApiKey("openai-compatible", entraEnv)).toBe(false);
    expect(providerRequiresApiKey("anthropic", entraEnv)).toBe(true);
    expect(providerUsesEntraId("openai-compatible", entraEnv)).toBe(true);
    expect(providerUsesEntraId("anthropic", entraEnv)).toBe(false);
  });
});

describe("OpenAI-compatible authentication configuration", () => {
  test("defaults missing or blank auth mode to the existing API-key mode", () => {
    expect(resolveOpenAICompatibleAuthMode({})).toBe("api-key");
    expect(
      resolveOpenAICompatibleAuthMode({ OPENAI_COMPATIBLE_AUTH: "  " }),
    ).toBe("api-key");
    expect(
      resolveOpenAICompatibleAuthMode({ OPENAI_COMPATIBLE_AUTH: " API-KEY " }),
    ).toBe("api-key");
  });

  test("accepts Entra mode case-insensitively", () => {
    expect(
      resolveOpenAICompatibleAuthMode({ OPENAI_COMPATIBLE_AUTH: " EnTrA-Id " }),
    ).toBe("entra-id");
  });

  test("rejects an invalid mode even if a static key is present", () => {
    const env = {
      OPENAI_COMPATIBLE_AUTH: "entra",
      OPENAI_COMPATIBLE_API_KEY: "existing-key",
    };
    expect(() => resolveOpenAICompatibleAuthMode(env)).toThrow(
      "OPENAI_COMPATIBLE_AUTH must be one of: api-key, entra-id.",
    );
    expect(() => providerRequiresApiKey("openai-compatible", env)).toThrow();
    expect(() => getMissingProviderEnvKey("openai-compatible", env)).toThrow();
  });

  test("trims a custom scope and defaults a missing or blank scope", () => {
    expect(resolveOpenAICompatibleEntraScope({})).toBe(
      DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE,
    );
    expect(
      resolveOpenAICompatibleEntraScope({
        OPENAI_COMPATIBLE_ENTRA_SCOPE: "  ",
      }),
    ).toBe(DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE);
    expect(
      resolveOpenAICompatibleEntraScope({
        OPENAI_COMPATIBLE_ENTRA_SCOPE: " api://gateway/.default ",
      }),
    ).toBe("api://gateway/.default");
  });

  test("explains how to configure Entra credentials and gateway scope", () => {
    expect(getProviderCredentialHint("openai-compatible")).toContain(
      "OPENAI_COMPATIBLE_AUTH=entra-id",
    );
    expect(getProviderCredentialHint("openai-compatible")).toContain(
      "OPENAI_COMPATIBLE_ENTRA_SCOPE",
    );
  });
});

describe("getMissingProviderEnvKey", () => {
  test("requires a key by default, but not in Entra mode", () => {
    expect(getMissingProviderEnvKey("openai-compatible", {})).toBe(
      "OPENAI_COMPATIBLE_API_KEY",
    );
    expect(
      getMissingProviderEnvKey("openai-compatible", {
        OPENAI_COMPATIBLE_AUTH: "entra-id",
      }),
    ).toBeNull();
    expect(
      getMissingProviderEnvKey("anthropic", {
        OPENAI_COMPATIBLE_AUTH: "entra-id",
      }),
    ).toBe("ANTHROPIC_API_KEY");
  });

  test("reports the missing API key for key-based providers", () => {
    expect(getMissingProviderEnvKey("anthropic", {})).toBe("ANTHROPIC_API_KEY");
    expect(
      getMissingProviderEnvKey("anthropic", { ANTHROPIC_API_KEY: "k" }),
    ).toBeNull();
  });

  test("reports the missing GCP project for gemini-enterprise", () => {
    expect(getMissingProviderEnvKey("gemini-enterprise", {})).toBe(
      "GOOGLE_CLOUD_PROJECT",
    );
    expect(
      getMissingProviderEnvKey("gemini-enterprise", {
        GOOGLE_CLOUD_PROJECT: "proj",
      }),
    ).toBeNull();
  });

  test("does not require the optional gemini-enterprise location", () => {
    expect(
      getMissingProviderEnvKey("gemini-enterprise", {
        GOOGLE_CLOUD_PROJECT: "proj",
        GOOGLE_CLOUD_LOCATION: undefined,
      }),
    ).toBeNull();
  });

  test("allows Bedrock to delegate credentials to the AWS SDK", () => {
    expect(getMissingProviderEnvKey("bedrock", {})).toBeNull();
    expect(
      getMissingProviderEnvKey("bedrock", {
        AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/openwiki",
        AWS_WEB_IDENTITY_TOKEN_FILE: "/var/run/secrets/aws/token",
      }),
    ).toBeNull();
    expect(
      getMissingProviderEnvKey("bedrock", {
        BEDROCK_AWS_ACCESS_KEY_ID: "access",
        BEDROCK_AWS_SECRET_ACCESS_KEY: "secret",
      }),
    ).toBeNull();
  });

  test("rejects either half of a legacy Bedrock key pair", () => {
    expect(
      getMissingProviderEnvKey("bedrock", {
        BEDROCK_AWS_ACCESS_KEY_ID: "access",
      }),
    ).toBe("BEDROCK_AWS_SECRET_ACCESS_KEY");
    expect(
      getMissingProviderEnvKey("bedrock", {
        BEDROCK_AWS_SECRET_ACCESS_KEY: "secret",
      }),
    ).toBe("BEDROCK_AWS_ACCESS_KEY_ID");
  });

  test("treats blank legacy Bedrock values as incomplete configuration", () => {
    expect(
      getMissingProviderEnvKey("bedrock", {
        BEDROCK_AWS_ACCESS_KEY_ID: "   ",
        BEDROCK_AWS_SECRET_ACCESS_KEY: "   ",
      }),
    ).toBe("BEDROCK_AWS_ACCESS_KEY_ID");
    expect(
      getMissingProviderEnvKey("bedrock", {
        BEDROCK_AWS_ACCESS_KEY_ID: "access",
        BEDROCK_AWS_SECRET_ACCESS_KEY: "   ",
      }),
    ).toBe("BEDROCK_AWS_SECRET_ACCESS_KEY");
  });

  test("rejects partial standard AWS environment credentials", () => {
    expect(
      getMissingProviderEnvKey("bedrock", {
        AWS_ACCESS_KEY_ID: "access",
      }),
    ).toBe("AWS_SECRET_ACCESS_KEY");
    expect(
      getMissingProviderEnvKey("bedrock", {
        AWS_SECRET_ACCESS_KEY: "secret",
      }),
    ).toBe("AWS_ACCESS_KEY_ID");
    expect(
      getMissingProviderEnvKey("bedrock", {
        AWS_ACCESS_KEY_ID: "access",
        AWS_SECRET_ACCESS_KEY: "secret",
        AWS_SESSION_TOKEN: "session",
      }),
    ).toBeNull();
  });

  test("rejects blank standard credentials but ignores an orphan session token", () => {
    expect(
      getMissingProviderEnvKey("bedrock", {
        AWS_ACCESS_KEY_ID: "   ",
        AWS_SECRET_ACCESS_KEY: "secret",
      }),
    ).toBe("AWS_ACCESS_KEY_ID");
    expect(
      getMissingProviderEnvKey("bedrock", {
        AWS_SESSION_TOKEN: "session",
      }),
    ).toBeNull();
  });

  test("preserves Bedrock bearer-token precedence", () => {
    expect(
      getMissingProviderEnvKey("bedrock", {
        AWS_BEARER_TOKEN_BEDROCK: "bearer-token",
        BEDROCK_AWS_ACCESS_KEY_ID: "partial-legacy-access",
      }),
    ).toBeNull();
  });

  test("ignores partial standard AWS credentials when legacy keys take precedence", () => {
    expect(
      getMissingProviderEnvKey("bedrock", {
        BEDROCK_AWS_ACCESS_KEY_ID: "legacy-access",
        BEDROCK_AWS_SECRET_ACCESS_KEY: "legacy-secret",
        AWS_ACCESS_KEY_ID: "ambient-access-without-secret",
      }),
    ).toBeNull();
  });
});

describe("resolveProviderLocation", () => {
  test("defaults gemini-enterprise to the global endpoint", () => {
    expect(resolveProviderLocation("gemini-enterprise", {})).toBe(
      DEFAULT_VERTEX_LOCATION,
    );
  });

  test("prefers a trimmed env override over the default", () => {
    expect(
      resolveProviderLocation("gemini-enterprise", {
        GOOGLE_CLOUD_LOCATION: " europe-west1 ",
      }),
    ).toBe("europe-west1");
  });

  test("ignores a whitespace-only override", () => {
    expect(
      resolveProviderLocation("gemini-enterprise", {
        GOOGLE_CLOUD_LOCATION: "   ",
      }),
    ).toBe(DEFAULT_VERTEX_LOCATION);
  });

  test("returns undefined for providers without a location concept", () => {
    expect(resolveProviderLocation("openai", {})).toBeUndefined();
  });
});

describe("getProviderModelOptions", () => {
  test("gemini-enterprise offers the Claude 5.5 and Fable 5.2 Model Garden IDs", () => {
    const ids = getProviderModelOptions("gemini-enterprise").map(
      (model) => model.id,
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        "claude-opus-5-5",
        "claude-sonnet-5-5",
        "claude-haiku-5-5",
        "claude-fable-5-2",
      ]),
    );
  });

  test("offers the Claude 5.5, Fable 5.2, and GPT-6 models on the providers that serve them", () => {
    const idsOf = (provider: Parameters<typeof getProviderModelOptions>[0]) =>
      getProviderModelOptions(provider).map((model) => model.id);

    expect(idsOf("anthropic")).toEqual(
      expect.arrayContaining([
        "claude-opus-5-5",
        "claude-sonnet-5-5",
        "claude-haiku-5-5",
        "claude-fable-5-2",
      ]),
    );
    expect(idsOf("copilot")).toEqual(
      expect.arrayContaining([
        "gpt-6.1-sol",
        "gpt-6.1-terra",
        "gpt-6-astra",
        "gpt-6-sol",
        "gpt-6-luna",
        "claude-opus-5.5",
        "claude-sonnet-5.5",
        "claude-haiku-5.5",
        "claude-fable-5.2",
        "gemini-4-argon",
        "gemini-4-carbon",
      ]),
    );
    expect(idsOf("copilot")).not.toEqual(expect.arrayContaining(["gpt-5.5"]));
    expect(idsOf("copilot")).not.toEqual(
      expect.arrayContaining(["gemini-2.5-pro"]),
    );
    expect(idsOf("openrouter")).toEqual(
      expect.arrayContaining([
        "openai/gpt-6.1-sol",
        "openai/gpt-6.1-terra",
        "openai/gpt-6-astra",
        "openai/gpt-6-sol",
        "openai/gpt-6-luna",
        "anthropic/claude-opus-5.5",
        "anthropic/claude-sonnet-5.5",
        "anthropic/claude-haiku-5.5",
        "anthropic/claude-fable-5.2",
      ]),
    );
  });

  test("offers the latest Gemini models on both Gemini providers", () => {
    const expectedModels = [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
      { id: "gemini-4-argon", label: "Gemini 4 Argon" },
      { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
      { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview" },
    ];

    for (const provider of ["gemini", "gemini-enterprise"] as const) {
      expect(getProviderModelOptions(provider)).toEqual(
        expect.arrayContaining(expectedModels),
      );
    }
  });
});

describe("getDefaultModelId", () => {
  test("returns the first model option for a provider", () => {
    expect(getDefaultModelId("anthropic")).toBe("claude-haiku-4-5");
    expect(getDefaultModelId("copilot")).toBe("gpt-5.6-terra");
    expect(getDefaultModelId("nebius")).toBe("moonshotai/Kimi-K3");
    expect(getDefaultModelId("nvidia")).toBe(
      "nvidia/nemotron-3-super-120b-a12b",
    );
    expect(getDefaultModelId("mistral")).toBe("mistral-small-2603");
    expect(getDefaultModelId("gemini")).toBe("gemini-3.8-flash");
    expect(getDefaultModelId("gemini-enterprise")).toBe("gemini-3.8-flash");
    expect(getDefaultModelId(DEFAULT_PROVIDER)).toBe(DEFAULT_MODEL_ID);
  });

  test(
    "openai-compatible has no presets, so it falls back to the global " +
      "DEFAULT_MODEL_ID (a known cross-provider quirk documented here)",
    () => {
      // This asserts CURRENT behavior: openai-compatible has an empty
      // modelOptions list, so getDefaultModelId yields an OpenRouter id.
      // If this ever changes intentionally, update this test.
      expect(getDefaultModelId("openai-compatible")).toBe(DEFAULT_MODEL_ID);
    },
  );
});

describe("getProvidersForKnownModelId", () => {
  test("finds the provider(s) whose known models include the id", () => {
    // claude-opus-4-8 is a known model of both anthropic and the
    // gemini-enterprise gateway, which also serves Claude models.
    expect(getProvidersForKnownModelId("claude-opus-4-8", "openai")).toEqual([
      "anthropic",
      "gemini-enterprise",
    ]);
  });

  test("excludes the provider passed in", () => {
    // Excluding anthropic still leaves gemini-enterprise, which also lists it.
    expect(getProvidersForKnownModelId("claude-opus-4-8", "anthropic")).toEqual(
      ["gemini-enterprise"],
    );
  });

  test("uses exact matching, so namespaced overlaps do not false-match", () => {
    // Anthropic's bare "claude-opus-4-8" must not match OpenRouter's
    // namespaced "anthropic/claude-opus-4-8" or vice versa.
    expect(
      getProvidersForKnownModelId("anthropic/claude-opus-4.8", "openai"),
    ).toEqual(["openrouter"]);
    expect(
      getProvidersForKnownModelId("anthropic/claude-opus-4.8", "openrouter"),
    ).toEqual([]);
    expect(
      getProvidersForKnownModelId("anthropic/claude-opus-4-8", "openai"),
    ).toEqual([]);
  });

  test("returns empty for custom / unknown model ids", () => {
    expect(
      getProvidersForKnownModelId("my-gateway-model", "openai-compatible"),
    ).toEqual([]);
  });
});

describe("isModelIdForOtherProvider", () => {
  test("flags a model that clearly belongs to a different provider", () => {
    expect(isModelIdForOtherProvider("claude-opus-4-8", "openai")).toBe(true);
  });

  test("does not flag a model that is valid for the configured provider", () => {
    expect(isModelIdForOtherProvider("claude-opus-4-8", "anthropic")).toBe(
      false,
    );
  });

  test("does not flag Claude Opus 5 on the providers that serve Claude", () => {
    // Opus 5 was listed only under copilot, so both providers that serve Claude
    // directly warned that it "belongs to GitHub Copilot" on every run.
    expect(isModelIdForOtherProvider("claude-opus-5", "anthropic")).toBe(false);
    expect(
      isModelIdForOtherProvider("claude-opus-5", "gemini-enterprise"),
    ).toBe(false);
  });

  test("does not flag shared OpenAI models across openai / openai-chatgpt", () => {
    const [firstOpenAiModel] = getProviderModelOptions("openai");
    if (firstOpenAiModel) {
      expect(
        isModelIdForOtherProvider(firstOpenAiModel.id, "openai-chatgpt"),
      ).toBe(false);
    }
  });

  test("does not flag custom / unknown model ids", () => {
    expect(
      isModelIdForOtherProvider("my-gateway-model", "openai-compatible"),
    ).toBe(false);
  });

  test("trims whitespace before comparing", () => {
    expect(isModelIdForOtherProvider("  claude-opus-4-8  ", "openai")).toBe(
      true,
    );
  });
});
