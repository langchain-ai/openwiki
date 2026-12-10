import {
  OPENWIKI_REASONING_EFFORT_ENV_KEY,
  providerUsesResponsesApi,
  resolveOpenAiCompatibleReasoningEffortSupported,
  type OpenWikiProvider,
} from "./constants.js";

export const REASONING_EFFORT_VALUES = [
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORT_VALUES)[number];

export type ReasoningTransport =
  | "responses-reasoning"
  | "chat-completions-reasoning-effort"
  | "gemini-thinking-level";

export type ReasoningCapability = {
  transport: ReasoningTransport;
  values: readonly ReasoningEffort[];
};

export type ResolvedReasoningConfig = {
  effort: ReasoningEffort;
  transport: ReasoningTransport;
};

export type ResolveReasoningConfigOptions = {
  useResponsesApi?: boolean;
};

const OPENAI_GPT_56_REASONING_CAPABILITY = {
  transport: "responses-reasoning",
  values: REASONING_EFFORT_VALUES,
} as const satisfies ReasoningCapability;

const GEMINI_THINKING_LEVEL_REASONING_CAPABILITY = {
  transport: "gemini-thinking-level",
  values: ["low", "medium", "high"],
} as const satisfies ReasoningCapability;

const REASONING_CAPABILITIES: Partial<
  Record<OpenWikiProvider, Readonly<Record<string, ReasoningCapability>>>
> = {
  openai: {
    "gpt-5.6-terra": OPENAI_GPT_56_REASONING_CAPABILITY,
    "gpt-5.6-luna": OPENAI_GPT_56_REASONING_CAPABILITY,
    "gpt-5.6-sol": OPENAI_GPT_56_REASONING_CAPABILITY,
  },
  "openai-chatgpt": {
    "gpt-5.6-terra": OPENAI_GPT_56_REASONING_CAPABILITY,
    "gpt-5.6-luna": OPENAI_GPT_56_REASONING_CAPABILITY,
    "gpt-5.6-sol": OPENAI_GPT_56_REASONING_CAPABILITY,
  },
  exaone: {
    "k-exaone": {
      transport: "chat-completions-reasoning-effort",
      values: ["low", "high", "max"],
    },
    "k-exaone_v2.5": {
      transport: "chat-completions-reasoning-effort",
      values: ["low", "medium", "high", "max"],
    },
  },
  nvidia: {
    "nvidia/nemotron-3-super-120b-a12b": {
      transport: "chat-completions-reasoning-effort",
      values: ["none", "low", "high"],
    },
  },
  gemini: {
    "gemini-3.6-flash": GEMINI_THINKING_LEVEL_REASONING_CAPABILITY,
  },
};

export function getReasoningCapability(
  provider: OpenWikiProvider,
  modelId: string,
  env: NodeJS.ProcessEnv = process.env,
): ReasoningCapability | undefined {
  if (provider === "openai-compatible") {
    return getOpenAiCompatibleReasoningCapability(modelId, env);
  }

  return REASONING_CAPABILITIES[provider]?.[modelId];
}

export function isReasoningEffort(value: string): value is ReasoningEffort {
  return (REASONING_EFFORT_VALUES as readonly string[]).includes(value);
}

export function resolveReasoningConfig(
  provider: OpenWikiProvider,
  modelId: string,
  env: NodeJS.ProcessEnv = process.env,
  options: ResolveReasoningConfigOptions = {},
): ResolvedReasoningConfig | undefined {
  const rawEffort = env[OPENWIKI_REASONING_EFFORT_ENV_KEY];

  if (rawEffort === undefined) {
    return undefined;
  }

  const effort = rawEffort.trim();

  if (!isReasoningEffort(effort)) {
    throw new Error(
      `Invalid ${OPENWIKI_REASONING_EFFORT_ENV_KEY}. Expected one of: ${REASONING_EFFORT_VALUES.join(", ")}.`,
    );
  }

  const capability =
    provider === "openai-compatible"
      ? getOpenAiCompatibleReasoningCapability(
          modelId,
          env,
          options.useResponsesApi,
        )
      : getReasoningCapability(provider, modelId, env);

  if (capability === undefined) {
    throw new Error(
      `${OPENWIKI_REASONING_EFFORT_ENV_KEY} is not supported for provider "${provider}" and model "${modelId}".`,
    );
  }

  if (!capability.values.includes(effort)) {
    throw new Error(
      `Invalid ${OPENWIKI_REASONING_EFFORT_ENV_KEY} value "${effort}" for provider "${provider}" and model "${modelId}". Supported values: ${capability.values.join(", ")}.`,
    );
  }

  return { effort, transport: capability.transport };
}

function getOpenAiCompatibleReasoningCapability(
  modelId: string,
  env: NodeJS.ProcessEnv,
  useResponsesApi = providerUsesResponsesApi("openai-compatible", modelId, env),
): ReasoningCapability | undefined {
  if (!resolveOpenAiCompatibleReasoningEffortSupported(env)) {
    return undefined;
  }

  return {
    transport: useResponsesApi
      ? "responses-reasoning"
      : "chat-completions-reasoning-effort",
    values: REASONING_EFFORT_VALUES,
  };
}
