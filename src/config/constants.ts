export const OPEN_WIKI_DIR = "openwiki";
export const PAGE_MANIFEST_PATH = `${OPEN_WIKI_DIR}/.page-manifest.json`;
export const UPDATE_METADATA_PATH = `${OPEN_WIKI_DIR}/.last-update.json`;

export const BASETEN_API_KEY_ENV_KEY = "BASETEN_API_KEY";
export const BASETEN_BASE_URL_ENV_KEY = "BASETEN_BASE_URL";
export const BOB_API_KEY_ENV_KEY = "BOB_API_KEY";
export const BOB_BASE_URL_ENV_KEY = "BOB_BASE_URL";
export const COPILOT_API_KEY_ENV_KEY = "COPILOT_API_KEY";
export const COPILOT_BASE_URL_ENV_KEY = "COPILOT_BASE_URL";
export const FIREWORKS_API_KEY_ENV_KEY = "FIREWORKS_API_KEY";
export const FIREWORKS_BASE_URL_ENV_KEY = "FIREWORKS_BASE_URL";
export const MISTRAL_API_KEY_ENV_KEY = "MISTRAL_API_KEY";
export const MISTRAL_BASE_URL_ENV_KEY = "MISTRAL_BASE_URL";
export const NEBIUS_API_KEY_ENV_KEY = "NEBIUS_API_KEY";
export const NVIDIA_API_KEY_ENV_KEY = "NVIDIA_API_KEY";
export const NVIDIA_BASE_URL_ENV_KEY = "NVIDIA_BASE_URL";
export const OPENAI_API_KEY_ENV_KEY = "OPENAI_API_KEY";
export const OPENAI_BASE_URL_ENV_KEY = "OPENAI_BASE_URL";
export const OPENAI_COMPATIBLE_API_KEY_ENV_KEY = "OPENAI_COMPATIBLE_API_KEY";
export const OPENAI_COMPATIBLE_BASE_URL_ENV_KEY = "OPENAI_COMPATIBLE_BASE_URL";
export const OPENAI_COMPATIBLE_AUTH_ENV_KEY = "OPENAI_COMPATIBLE_AUTH";
export const OPENAI_COMPATIBLE_ENTRA_SCOPE_ENV_KEY =
  "OPENAI_COMPATIBLE_ENTRA_SCOPE";
/**
 * Azure OpenAI's standard Entra scope, used unless a gateway scope is configured.
 */
export const DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE =
  "https://cognitiveservices.azure.com/.default";
export const OPENAI_COMPATIBLE_STREAMING_ENV_KEY =
  "OPENWIKI_OPENAI_COMPATIBLE_STREAMING";
export const OPENAI_COMPATIBLE_USE_RESPONSES_API_ENV_KEY =
  "OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API";
export const OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_ENV_KEY =
  "OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED";
export const OPENAI_COMPATIBLE_STREAM_MESSAGES_ENV_KEY =
  "OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES";
export const OPENAI_CHATGPT_ACCESS_TOKEN_ENV_KEY =
  "OPENAI_CHATGPT_ACCESS_TOKEN";
export const OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY =
  "OPENAI_CHATGPT_REFRESH_TOKEN";
export const OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY = "OPENAI_CHATGPT_EXPIRES_AT";
export const OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY = "OPENAI_CHATGPT_ACCOUNT_ID";
export const OPENAI_CHATGPT_EMAIL_ENV_KEY = "OPENAI_CHATGPT_EMAIL";
export const OPENAI_CHATGPT_PLAN_ENV_KEY = "OPENAI_CHATGPT_PLAN";
export const ANTHROPIC_API_KEY_ENV_KEY = "ANTHROPIC_API_KEY";
export const ANTHROPIC_BASE_URL_ENV_KEY = "ANTHROPIC_BASE_URL";
export const OPENROUTER_API_KEY_ENV_KEY = "OPENROUTER_API_KEY";
export const OPENROUTER_BASE_URL_ENV_KEY = "OPENROUTER_BASE_URL";
export const OPENWIKI_OPENROUTER_PROVIDER_ONLY_ENV_KEY =
  "OPENWIKI_OPENROUTER_PROVIDER_ONLY";
export const OPENWIKI_OPENROUTER_MAX_TOKENS_ENV_KEY =
  "OPENWIKI_OPENROUTER_MAX_TOKENS";
export const OPENWIKI_BEDROCK_MAX_TOKENS_ENV_KEY =
  "OPENWIKI_BEDROCK_MAX_TOKENS";
export const BEDROCK_DEFAULT_MAX_TOKENS = 16000;
export const OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY = "OPENWIKI_MAX_OUTPUT_TOKENS";
export const OPENWIKI_MAX_INPUT_TOKENS_ENV_KEY = "OPENWIKI_MAX_INPUT_TOKENS";
export const BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY = "BEDROCK_AWS_ACCESS_KEY_ID";
export const BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY =
  "BEDROCK_AWS_SECRET_ACCESS_KEY";
export const BEDROCK_AWS_SESSION_TOKEN_ENV_KEY = "BEDROCK_AWS_SESSION_TOKEN";
export const BEDROCK_AWS_REGION_ENV_KEY = "BEDROCK_AWS_REGION";
export const AWS_ACCESS_KEY_ID_ENV_KEY = "AWS_ACCESS_KEY_ID";
export const AWS_SECRET_ACCESS_KEY_ENV_KEY = "AWS_SECRET_ACCESS_KEY";
export const AWS_SESSION_TOKEN_ENV_KEY = "AWS_SESSION_TOKEN";
export const AWS_REGION_ENV_KEY = "AWS_REGION";
export const AWS_DEFAULT_REGION_ENV_KEY = "AWS_DEFAULT_REGION";
export const AWS_ROLE_ARN_ENV_KEY = "AWS_ROLE_ARN";
export const AWS_WEB_IDENTITY_TOKEN_FILE_ENV_KEY =
  "AWS_WEB_IDENTITY_TOKEN_FILE";
export const AWS_BEARER_TOKEN_BEDROCK_ENV_KEY = "AWS_BEARER_TOKEN_BEDROCK";
export const GEMINI_API_KEY_ENV_KEY = "GEMINI_API_KEY";
export const GOOGLE_CLOUD_PROJECT_ENV_KEY = "GOOGLE_CLOUD_PROJECT";
export const GOOGLE_CLOUD_LOCATION_ENV_KEY = "GOOGLE_CLOUD_LOCATION";
export const GOOGLE_APPLICATION_CREDENTIALS_ENV_KEY =
  "GOOGLE_APPLICATION_CREDENTIALS";
export const DEFAULT_VERTEX_LOCATION = "global";
export const OPENWIKI_PROVIDER_ENV_KEY = "OPENWIKI_PROVIDER";
export const OPENWIKI_MODEL_ID_ENV_KEY = "OPENWIKI_MODEL_ID";
export const OPENWIKI_STREAM_IDLE_TIMEOUT_ENV_KEY =
  "OPENWIKI_STREAM_IDLE_TIMEOUT";
const MAX_STREAM_IDLE_TIMEOUT_MS = 2_147_483_647;
export const NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1/";
export const OPENWIKI_PROVIDER_RETRY_ATTEMPTS_ENV_KEY =
  "OPENWIKI_PROVIDER_RETRY_ATTEMPTS";
export const OPENWIKI_REASONING_EFFORT_ENV_KEY = "OPENWIKI_REASONING_EFFORT";
export const DEFAULT_PROVIDER_RETRY_ATTEMPTS = 3;
/**
 * Model retry count used when several page workers share one provider key and
 * no explicit `OPENWIKI_PROVIDER_RETRY_ATTEMPTS` override is set. Concurrent
 * workers make transient rate limits the common failure, so they get more
 * headroom than a single sequential worker.
 */
export const PARALLEL_PROVIDER_RETRY_ATTEMPTS = 5;
export const OPENWIKI_MAX_PAGE_MODEL_CALLS_ENV_KEY =
  "OPENWIKI_MAX_PAGE_MODEL_CALLS";
export const DEFAULT_MAX_PAGE_MODEL_CALLS = 100;
export const OPENWIKI_PAGE_CONCURRENCY_ENV_KEY = "OPENWIKI_PAGE_CONCURRENCY";
export const DEFAULT_PAGE_CONCURRENCY = 1;
/**
 * Upper bound on concurrent repository page workers. Beyond this a single
 * provider key is rate-limit bound and the progress view stops being readable.
 */
export const MAX_PAGE_CONCURRENCY = 8;
/**
 * Overrides the LangSmith thread one repository run's traces are grouped under,
 * so CI can name it after the change that caused the run.
 */
const OPENWIKI_TRACE_THREAD_ID_ENV_KEY = "OPENWIKI_TRACE_THREAD_ID";
const OPENWIKI_PRESERVE_LAYOUT_ENV_KEY = "OPENWIKI_PRESERVE_LAYOUT";
export const DEFAULT_ANTHROPIC_MAX_OUTPUT_TOKENS = 16_384;
const TRUE_ENV_VALUE = "true";
export const OPENWIKI_GOOGLE_ACCESS_TOKEN_ENV_KEY =
  "OPENWIKI_GOOGLE_ACCESS_TOKEN";
export const OPENWIKI_GOOGLE_CLIENT_ID_ENV_KEY = "OPENWIKI_GOOGLE_CLIENT_ID";
export const OPENWIKI_GOOGLE_CLIENT_SECRET_ENV_KEY =
  "OPENWIKI_GOOGLE_CLIENT_SECRET";
export const OPENWIKI_GOOGLE_REFRESH_TOKEN_ENV_KEY =
  "OPENWIKI_GOOGLE_REFRESH_TOKEN";
export const OPENWIKI_GMAIL_ACCESS_TOKEN_ENV_KEY =
  "OPENWIKI_GMAIL_ACCESS_TOKEN";
export const OPENWIKI_GMAIL_REFRESH_TOKEN_ENV_KEY =
  "OPENWIKI_GMAIL_REFRESH_TOKEN";
export const OPENWIKI_NOTION_MCP_ACCESS_TOKEN_ENV_KEY =
  "OPENWIKI_NOTION_MCP_ACCESS_TOKEN";
export const OPENWIKI_NOTION_MCP_CLIENT_ID_ENV_KEY =
  "OPENWIKI_NOTION_MCP_CLIENT_ID";
export const OPENWIKI_NOTION_MCP_REFRESH_TOKEN_ENV_KEY =
  "OPENWIKI_NOTION_MCP_REFRESH_TOKEN";
export const OPENWIKI_NOTION_TOKEN_ENV_KEY = "OPENWIKI_NOTION_TOKEN";
export const OPENWIKI_SLACK_BOT_TOKEN_ENV_KEY = "OPENWIKI_SLACK_BOT_TOKEN";
export const OPENWIKI_SLACK_CLIENT_ID_ENV_KEY = "OPENWIKI_SLACK_CLIENT_ID";
export const OPENWIKI_SLACK_CLIENT_SECRET_ENV_KEY =
  "OPENWIKI_SLACK_CLIENT_SECRET";
export const OPENWIKI_SLACK_USER_TOKEN_ENV_KEY = "OPENWIKI_SLACK_USER_TOKEN";
export const OPENWIKI_X_ACCESS_TOKEN_ENV_KEY = "OPENWIKI_X_ACCESS_TOKEN";
export const OPENWIKI_X_CLIENT_ID_ENV_KEY = "OPENWIKI_X_CLIENT_ID";
export const OPENWIKI_X_CLIENT_SECRET_ENV_KEY = "OPENWIKI_X_CLIENT_SECRET";
export const OPENWIKI_X_REFRESH_TOKEN_ENV_KEY = "OPENWIKI_X_REFRESH_TOKEN";
export const OPENWIKI_TAVILY_API_KEY_ENV_KEY = "TAVILY_API_KEY";
export const DEFAULT_PROVIDER = "openai";
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export type OpenWikiProvider =
  | "anthropic"
  | "baseten"
  | "bedrock"
  | "bob"
  | "copilot"
  | "fireworks"
  | "gemini"
  | "gemini-enterprise"
  | "mistral"
  | "nebius"
  | "nvidia"
  | "openai"
  | "openai-chatgpt"
  | "openai-compatible"
  | "openrouter";

/**
 * How a provider authenticates. Providers default to `"api-key"` (a pasted
 * secret persisted to a `*_API_KEY` env var); `"oauth"` providers instead run a
 * browser login flow and persist short-lived access/refresh tokens. `"aws-sdk"`
 * providers delegate authentication to the AWS SDK credential provider chain.
 */
export type ProviderAuthMethod =
  "api-key" | "aws-sdk" | "external-cli" | "oauth";

/**
 * A CLI that owns a provider credential and can perform its own interactive
 * login. The provider config only declares the adapter; its implementation
 * lives outside this declarative provider registry.
 */
export type ExternalCliAuthAdapter = "github-cli";

export type SelectableOpenWikiProvider = OpenWikiProvider;

export type ProviderModelOption = {
  id: string;
  label: string;
};

/**
 * Model options offered by OpenAI. The `openai-chatgpt` (OAuth login) provider
 * offers this list; the `openai` (API key) provider extends it with models the
 * ChatGPT-backed Codex endpoint rejects for ChatGPT accounts.
 */
const OPENAI_CHATGPT_MODEL_OPTIONS: ProviderModelOption[] = [
  { id: "gpt-5.6-terra", label: "5.6 Terra" },
  { id: "gpt-5.6-luna", label: "5.6 Luna" },
  { id: "gpt-5.6-sol", label: "5.6 Sol" },
  { id: "gpt-6.1-sol", label: "6.1 Sol" },
  { id: "gpt-6.1-terra", label: "6.1 Terra" },
  { id: "gpt-6-astra", label: "6 Astra" },
  { id: "gpt-6-sol", label: "6 Sol" },
  { id: "gpt-6-luna", label: "6 Luna" },
];

const OPENAI_MODEL_OPTIONS: ProviderModelOption[] = [
  ...OPENAI_CHATGPT_MODEL_OPTIONS,
  { id: "gpt-5.5", label: "5.5" },
  { id: "gpt-5.4-mini", label: "5.4 mini" },
];

/**
 * Google's own Gemini models. Offered by the `gemini` (AI Studio) provider and,
 * on Gemini Enterprise (Vertex AI), served over the native `generateContent`
 * surface. The `gemini-enterprise` provider additionally reaches Claude and
 * partner/open-weight Model Garden models by pasting those model IDs directly.
 */
const GEMINI_MODELS: ProviderModelOption[] = [
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
  { id: "gemini-4-argon", label: "Gemini 4 Argon" },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
  { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite" },
];

type ProviderConfig = {
  /**
   * Environment variable holding the provider's API key, or a legacy access
   * key override retained by a provider that otherwise delegates credentials.
   * Absent when the provider has no corresponding environment setting.
   */
  apiKeyEnvKey?: string;
  /**
   * Authentication method for the provider. Omitted entries are implicitly
   * {@link ProviderAuthMethod} `"api-key"`. `"oauth"` providers replace the
   * pasted-key setup step with a browser login and store tokens instead.
   */
  authMethod?: ProviderAuthMethod;
  /** Adapter used when {@link authMethod} is `"external-cli"`. */
  externalCliAuthAdapter?: ExternalCliAuthAdapter;
  baseURL?: string;
  /**
   * Environment variable that, when set, overrides {@link ProviderConfig.baseURL}
   * with an alternative base URL (e.g. a self-hosted or proxied endpoint).
   */
  baseUrlEnvKey?: string;
  /**
   * When true, the provider has no default endpoint and requires a base URL to
   * be supplied via {@link ProviderConfig.baseUrlEnvKey}.
   */
  requiresBaseUrl?: boolean;
  /**
   * Environment variable holding the cloud project identifier required to
   * run the provider (e.g. a Google Cloud project ID).
   */
  projectEnvKey?: string;
  /**
   * Environment variable that overrides {@link ProviderConfig.defaultLocation}
   * with an alternative cloud location/region.
   */
  locationEnvKey?: string;
  defaultLocation?: string;
  /**
   * When set, the provider always uses this model ID and the model-selection
   * step is skipped entirely. The value is used verbatim; it is not passed
   * through {@link normalizeModelId}.
   */
  fixedModel?: string;
  label: string;
  modelOptions: ProviderModelOption[];
  /**
   * Environment variable holding a paired secret (e.g. an AWS secret access
   * key paired with {@link ProviderConfig.apiKeyEnvKey}). Whether the pair is
   * required depends on the provider's authentication method.
   */
  secretKeyEnvKey?: string;
  /**
   * Environment variable holding the provider's region (e.g. an AWS region).
   * Only relevant when {@link ProviderConfig.requiresRegion} is true.
   */
  regionEnvKey?: string;
  /** Additional region variables checked after {@link regionEnvKey}. */
  regionFallbackEnvKeys?: readonly string[];
  /**
   * When true, the provider has no default region and requires one of its
   * supported region environment variables.
   */
  requiresRegion?: boolean;
  /**
   * Whether a model family is served through the OpenAI Responses API rather
   * than chat completions. `true` applies to every model; a pattern applies to
   * matching model IDs only.
   */
  responsesApi?: boolean | RegExp;
};

export const SELECTABLE_OPENWIKI_PROVIDERS = [
  "openai",
  "openai-chatgpt",
  "anthropic",
  "bob",
  "copilot",
  "gemini",
  "gemini-enterprise",
  "openrouter",
  "openai-compatible",
  "bedrock",
  "fireworks",
  "baseten",
  "nebius",
  "nvidia",
  "mistral",
] as const satisfies readonly SelectableOpenWikiProvider[];

export const PROVIDER_CONFIGS: Record<OpenWikiProvider, ProviderConfig> = {
  baseten: {
    apiKeyEnvKey: BASETEN_API_KEY_ENV_KEY,
    baseURL: "https://inference.baseten.co/v1",
    baseUrlEnvKey: BASETEN_BASE_URL_ENV_KEY,
    label: "Baseten",
    modelOptions: [
      { id: "zai-org/GLM-5.3", label: "GLM 5.3" },
      { id: "zai-org/GLM-5.2", label: "GLM 5.2" },
      { id: "moonshotai/Kimi-K3", label: "Kimi K3" },
    ],
  },
  bob: {
    apiKeyEnvKey: BOB_API_KEY_ENV_KEY,
    baseURL: "https://api.us-east.bob.ibm.com/inference/v1",
    baseUrlEnvKey: BOB_BASE_URL_ENV_KEY,
    fixedModel: "premium",
    label: "IBM Bob",
    modelOptions: [{ id: "premium", label: "Premium" }],
  },
  bedrock: {
    apiKeyEnvKey: BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY,
    authMethod: "aws-sdk",
    label: "AWS Bedrock",
    // Global cross-Region inference profiles are callable from every commercial
    // Region, unlike bare model IDs; GovCloud and data-residency setups paste a
    // geo profile ID instead, for example us-gov.anthropic.claude-sonnet-5-5.
    modelOptions: [
      { id: "global.anthropic.claude-haiku-5-5", label: "Claude Haiku 5.5" },
      { id: "global.anthropic.claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { id: "global.anthropic.claude-opus-5-5", label: "Claude Opus 5.5" },
      { id: "global.anthropic.claude-fable-5-2", label: "Claude Fable 5.2" },
      { id: "global.anthropic.claude-sonnet-5", label: "Claude Sonnet 5" },
      { id: "global.anthropic.claude-opus-5", label: "Claude Opus 5" },
      { id: "global.moonshotai.kimi-k3", label: "Kimi K3" },
      { id: "global.zai.glm-5.3", label: "GLM 5.3" },
    ],
    secretKeyEnvKey: BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY,
    regionEnvKey: BEDROCK_AWS_REGION_ENV_KEY,
    regionFallbackEnvKeys: [AWS_REGION_ENV_KEY, AWS_DEFAULT_REGION_ENV_KEY],
    requiresRegion: true,
  },
  copilot: {
    apiKeyEnvKey: COPILOT_API_KEY_ENV_KEY,
    authMethod: "external-cli",
    baseURL: "https://api.githubcopilot.com",
    baseUrlEnvKey: COPILOT_BASE_URL_ENV_KEY,
    externalCliAuthAdapter: "github-cli",
    label: "GitHub Copilot",
    modelOptions: [
      { id: "gpt-5.6-terra", label: "GPT 5.6 Terra" },
      { id: "gpt-5.6-luna", label: "GPT 5.6 Luna" },
      { id: "gpt-5.6-sol", label: "GPT 5.6 Sol" },
      { id: "gpt-6.1-sol", label: "GPT 6.1 Sol" },
      { id: "gpt-6.1-terra", label: "GPT 6.1 Terra" },
      { id: "gpt-6-astra", label: "GPT 6 Astra" },
      { id: "gpt-6-sol", label: "GPT 6 Sol" },
      { id: "gpt-6-luna", label: "GPT 6 Luna" },
      { id: "claude-opus-5.5", label: "Claude Opus 5.5" },
      { id: "claude-opus-5", label: "Claude Opus 5" },
      { id: "claude-opus-4.8", label: "Claude Opus 4.8" },
      { id: "claude-sonnet-5.5", label: "Claude Sonnet 5.5" },
      { id: "claude-sonnet-5", label: "Claude Sonnet 5" },
      { id: "claude-sonnet-4.6", label: "Claude Sonnet 4.6" },
      { id: "claude-haiku-5.5", label: "Claude Haiku 5.5" },
      { id: "claude-haiku-4.5", label: "Claude Haiku 4.5" },
      { id: "claude-fable-5.2", label: "Claude Fable 5.2" },
      { id: "claude-fable-5", label: "Claude Fable 5" },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
      { id: "gemini-4-argon", label: "Gemini 4 Argon" },
      { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
    ],
    responsesApi: /^gpt-[56]/u,
  },
  fireworks: {
    apiKeyEnvKey: FIREWORKS_API_KEY_ENV_KEY,
    baseURL: "https://api.fireworks.ai/inference/v1",
    baseUrlEnvKey: FIREWORKS_BASE_URL_ENV_KEY,
    label: "Fireworks",
    modelOptions: [
      { id: "accounts/fireworks/models/glm-5p3", label: "GLM 5.3" },
      { id: "accounts/fireworks/models/kimi-k3", label: "Kimi K3" },
    ],
  },
  mistral: {
    apiKeyEnvKey: MISTRAL_API_KEY_ENV_KEY,
    baseURL: "https://api.mistral.ai/v1",
    baseUrlEnvKey: MISTRAL_BASE_URL_ENV_KEY,
    label: "Mistral",
    // Mistral serves chat completions with tool calling on an OpenAI-compatible
    // surface, so it shares the ChatOpenAI branch with Fireworks and NVIDIA.
    // IDs are the active releases from docs.mistral.ai/models (Medium 3.5 and
    // Large 3 were deprecated on 2026-10-31); Mistral also exposes rolling
    // "*-latest" aliases that can be pasted directly as custom model IDs.
    modelOptions: [
      { id: "mistral-small-2603", label: "Mistral Small 4" },
      { id: "mistral-large-4", label: "Mistral Large 4" },
      { id: "codestral-2508", label: "Codestral" },
    ],
  },
  nebius: {
    apiKeyEnvKey: NEBIUS_API_KEY_ENV_KEY,
    baseURL: NEBIUS_BASE_URL,
    label: "Nebius Token Factory",
    modelOptions: [
      { id: "moonshotai/Kimi-K3", label: "Kimi K3" },
      { id: "zai-org/GLM-5.3", label: "GLM 5.3" },
    ],
  },
  nvidia: {
    apiKeyEnvKey: NVIDIA_API_KEY_ENV_KEY,
    baseURL: "https://integrate.api.nvidia.com/v1",
    baseUrlEnvKey: NVIDIA_BASE_URL_ENV_KEY,
    label: "NVIDIA NIM",
    modelOptions: [
      {
        id: "nvidia/nemotron-3-super-120b-a12b",
        label: "Nemotron 3 Super 120B A12B",
      },
      {
        id: "nvidia/nemotron-3-ultra-550b-a55b",
        label: "Nemotron 3 Ultra 550B A55B",
      },
      {
        id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
        label: "Nemotron 3 Nano Omni 30B A3B",
      },
      { id: "deepseek-ai/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
      { id: "moonshotai/kimi-k2.6", label: "Kimi K2.6" },
    ],
  },
  openai: {
    apiKeyEnvKey: OPENAI_API_KEY_ENV_KEY,
    baseUrlEnvKey: OPENAI_BASE_URL_ENV_KEY,
    label: "OpenAI",
    modelOptions: OPENAI_MODEL_OPTIONS,
    responsesApi: true,
  },
  "openai-chatgpt": {
    apiKeyEnvKey: OPENAI_CHATGPT_ACCESS_TOKEN_ENV_KEY,
    authMethod: "oauth",
    label: "OpenAI (ChatGPT login)",
    modelOptions: OPENAI_CHATGPT_MODEL_OPTIONS,
  },
  "openai-compatible": {
    apiKeyEnvKey: OPENAI_COMPATIBLE_API_KEY_ENV_KEY,
    baseUrlEnvKey: OPENAI_COMPATIBLE_BASE_URL_ENV_KEY,
    requiresBaseUrl: true,
    label: "OpenAI-compatible",
    modelOptions: [],
  },
  anthropic: {
    apiKeyEnvKey: ANTHROPIC_API_KEY_ENV_KEY,
    baseUrlEnvKey: ANTHROPIC_BASE_URL_ENV_KEY,
    label: "Anthropic",
    modelOptions: [
      { id: "claude-haiku-4-5", label: "Haiku" },
      { id: "claude-sonnet-5", label: "Sonnet" },
      { id: "claude-opus-5", label: "Opus" },
      { id: "claude-opus-4-8", label: "Opus 4.8" },
      { id: "claude-opus-5-5", label: "Opus 5.5" },
      { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
      { id: "claude-haiku-5-5", label: "Haiku 5.5" },
      { id: "claude-fable-5-2", label: "Fable 5.2" },
    ],
  },
  gemini: {
    apiKeyEnvKey: GEMINI_API_KEY_ENV_KEY,
    label: "Gemini (AI Studio)",
    modelOptions: GEMINI_MODELS,
  },
  "gemini-enterprise": {
    // Keyless: authenticated by Google Application Default Credentials against a
    // Cloud project + location, not an API key. Routes by model family to the
    // right Model Garden surface (Gemini, Claude, or OpenAI-compatible MaaS);
    // see createGeminiEnterpriseModel / resolveVertexSurface.
    projectEnvKey: GOOGLE_CLOUD_PROJECT_ENV_KEY,
    locationEnvKey: GOOGLE_CLOUD_LOCATION_ENV_KEY,
    defaultLocation: DEFAULT_VERTEX_LOCATION,
    label: "Gemini Enterprise (Vertex AI)",
    // Google's own Gemini models plus the curated Claude Model Garden IDs. Other
    // partner/open-weight (MaaS) models are reached by pasting their model ID.
    modelOptions: [
      ...GEMINI_MODELS,
      { id: "claude-haiku-4-5@20251001", label: "Claude Haiku" },
      { id: "claude-sonnet-5", label: "Claude Sonnet" },
      { id: "claude-opus-5", label: "Claude Opus" },
      { id: "claude-opus-4-8", label: "Claude Opus 4.8" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
      { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
    ],
  },
  openrouter: {
    apiKeyEnvKey: OPENROUTER_API_KEY_ENV_KEY,
    baseURL: OPENROUTER_BASE_URL,
    baseUrlEnvKey: OPENROUTER_BASE_URL_ENV_KEY,
    label: "OpenRouter",
    modelOptions: [
      { id: "z-ai/glm-5.2", label: "GLM 5.2" },
      { id: "openrouter/fusion", label: "OpenRouter Fusion" },
      { id: "moonshotai/kimi-k2.7-code", label: "Kimi K2.7 Code" },
      { id: "anthropic/claude-opus-4.8", label: "Claude Opus" },
      { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet" },
      { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5" },
      { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5" },
      { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5" },
      { id: "anthropic/claude-fable-5.2", label: "Claude Fable 5.2" },
      { id: "openai/gpt-6.1-sol", label: "GPT 6.1 Sol" },
      { id: "openai/gpt-6.1-terra", label: "GPT 6.1 Terra" },
      { id: "openai/gpt-6-astra", label: "GPT 6 Astra" },
      { id: "openai/gpt-6-sol", label: "GPT 6 Sol" },
      { id: "openai/gpt-6-luna", label: "GPT 6 Luna" },
      { id: "openai/gpt-5.4-mini", label: "GPT 5.4 mini" },
      { id: "openai/gpt-5.5", label: "GPT 5.5" },
    ],
  },
};

export const DEFAULT_MODEL_ID =
  PROVIDER_CONFIGS[DEFAULT_PROVIDER].modelOptions[0]?.id ?? "gpt-5.6-terra";

export const SUGGESTED_MODEL_IDS = PROVIDER_CONFIGS[
  DEFAULT_PROVIDER
].modelOptions.map((model) => model.id);

export function getProviderConfig(provider: OpenWikiProvider): ProviderConfig {
  return PROVIDER_CONFIGS[provider];
}

export function getProviderLabel(provider: OpenWikiProvider): string {
  return getProviderConfig(provider).label;
}

export function getProviderApiKeyEnvKey(
  provider: OpenWikiProvider,
): string | undefined {
  return getProviderConfig(provider).apiKeyEnvKey;
}

export function getProviderAuthMethod(
  provider: OpenWikiProvider,
): ProviderAuthMethod {
  return getProviderConfig(provider).authMethod ?? "api-key";
}

export function providerUsesOAuth(provider: OpenWikiProvider): boolean {
  return getProviderAuthMethod(provider) === "oauth";
}

export function providerUsesAwsSdkCredentials(
  provider: OpenWikiProvider,
): boolean {
  return getProviderAuthMethod(provider) === "aws-sdk";
}

export function providerUsesExternalCliAuth(
  provider: OpenWikiProvider,
): boolean {
  return getProviderAuthMethod(provider) === "external-cli";
}

export function getProviderExternalCliAuthAdapter(
  provider: OpenWikiProvider,
): ExternalCliAuthAdapter | undefined {
  return getProviderConfig(provider).externalCliAuthAdapter;
}

/**
 * Authentication mechanisms supported by the OpenAI-compatible provider.
 */
export type OpenAICompatibleAuthMode = "api-key" | "entra-id";

/**
 * Resolve the OpenAI-compatible authentication mode. A missing or blank value
 * retains API-key behavior; an invalid explicit value fails closed.
 */
export function resolveOpenAICompatibleAuthMode(
  env: NodeJS.ProcessEnv = process.env,
): OpenAICompatibleAuthMode {
  const mode = env[OPENAI_COMPATIBLE_AUTH_ENV_KEY]?.trim().toLowerCase();

  if (!mode || mode === "api-key") {
    return "api-key";
  }
  if (mode === "entra-id") {
    return mode;
  }

  throw new Error(
    `${OPENAI_COMPATIBLE_AUTH_ENV_KEY} must be one of: api-key, entra-id.`,
  );
}

/**
 * Resolve the Microsoft Entra token scope. Enterprise gateways normally use
 * their own application ID URI; Azure OpenAI uses the Cognitive Services scope.
 */
export function resolveOpenAICompatibleEntraScope(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return (
    env[OPENAI_COMPATIBLE_ENTRA_SCOPE_ENV_KEY]?.trim() ||
    DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE
  );
}

/**
 * Return whether this provider delegates authentication to Azure Identity.
 */
export function providerUsesEntraId(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    provider === "openai-compatible" &&
    resolveOpenAICompatibleAuthMode(env) === "entra-id"
  );
}

/**
 * Return whether a provider needs a static API key in the supplied environment.
 */
export function providerRequiresApiKey(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    !providerUsesEntraId(provider, env) &&
    getProviderAuthMethod(provider) === "api-key" &&
    getProviderConfig(provider).apiKeyEnvKey !== undefined
  );
}

export function providerUsesResponsesApi(
  provider: OpenWikiProvider,
  modelId: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (provider === "openai-compatible") {
    return resolveOpenAiCompatibleUseResponsesApi(env);
  }

  const setting = getProviderConfig(provider).responsesApi;

  return (
    setting === true || (setting instanceof RegExp && setting.test(modelId))
  );
}

export function providerUsesStreaming(provider: OpenWikiProvider): boolean {
  if (provider === "openai-compatible") {
    return resolveOpenAiCompatibleStreaming();
  }

  // The Copilot API serves non-GPT-5 models (Claude, Gemini) over the chat
  // completions transport. Like the Codex backend for openai-chatgpt, it
  // rejects or returns empty responses for non-streaming requests, which
  // causes repository workers to exit without calling submit_plan/submit_page.
  // Force the streaming transport for all Copilot models. For GPT-5 models
  // that use the Responses API (useResponsesApi: true), streaming: true is
  // redundant but harmless, matching the openai-chatgpt provider pattern.
  if (provider === "copilot") {
    return true;
  }

  // Long generations, such as planning a large repository, can outlast the Bob
  // endpoint's response timeout when sent as a single non-streaming completion.
  // Streaming returns output as it is produced, including tool calls.
  if (provider === "bob") {
    return true;
  }

  return false;
}

export function getProviderProjectEnvKey(
  provider: OpenWikiProvider,
): string | undefined {
  return getProviderConfig(provider).projectEnvKey;
}

export function getProviderLocationEnvKey(
  provider: OpenWikiProvider,
): string | undefined {
  return getProviderConfig(provider).locationEnvKey;
}

/**
 * Returns the first required-but-unset environment variable for a provider, or
 * `null` when the provider can proceed. AWS SDK providers accept an absent
 * legacy key pair, but reject partial or blank legacy and standard AWS key
 * pairs before credential-chain resolution. Base URL requirements are checked
 * separately via {@link providerRequiresBaseUrl}.
 */
export function getMissingProviderEnvKey(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const config = getProviderConfig(provider);

  if (providerUsesAwsSdkCredentials(provider)) {
    // @langchain/aws gives the Bedrock bearer token precedence over both
    // legacy keys and SigV4 credentials. Preserve that existing behavior.
    if (env[AWS_BEARER_TOKEN_BEDROCK_ENV_KEY]?.trim()) {
      return null;
    }

    const legacyPairState = inspectCredentialPair(
      env,
      config.apiKeyEnvKey,
      config.secretKeyEnvKey,
    );

    if (legacyPairState.missingEnvKey) {
      return legacyPairState.missingEnvKey;
    }

    // A complete legacy pair takes precedence inside @langchain/aws, so
    // unrelated standard AWS env variables cannot affect this provider run.
    if (legacyPairState.complete) {
      return null;
    }

    const standardPairState = inspectCredentialPair(
      env,
      AWS_ACCESS_KEY_ID_ENV_KEY,
      AWS_SECRET_ACCESS_KEY_ENV_KEY,
    );

    if (standardPairState.missingEnvKey) {
      return standardPairState.missingEnvKey;
    }

    return null;
  }

  if (
    !providerUsesEntraId(provider, env) &&
    config.apiKeyEnvKey &&
    !env[config.apiKeyEnvKey]
  ) {
    return config.apiKeyEnvKey;
  }

  if (config.projectEnvKey && !env[config.projectEnvKey]) {
    return config.projectEnvKey;
  }

  return null;
}

/**
 * Resolves the cloud location for a provider, preferring the provider's
 * configured environment variable over its built-in default. Returns
 * `undefined` for providers without a location concept.
 */
export function resolveProviderLocation(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const config = getProviderConfig(provider);
  const override = config.locationEnvKey
    ? env[config.locationEnvKey]
    : undefined;
  const trimmedOverride = override?.trim();

  if (trimmedOverride) {
    return trimmedOverride;
  }

  return config.defaultLocation;
}

/**
 * A human-readable hint for providers whose credentials live outside the
 * OpenWiki env file, appended to missing-credential error messages.
 */
export function getProviderCredentialHint(
  provider: OpenWikiProvider,
): string | null {
  if (provider === "openai-compatible") {
    return (
      "For Microsoft Entra ID authentication, set " +
      `${OPENAI_COMPATIBLE_AUTH_ENV_KEY}=entra-id and configure Azure Identity ` +
      "with az login, managed identity, workload identity, or environment credentials. " +
      `Set ${OPENAI_COMPATIBLE_ENTRA_SCOPE_ENV_KEY} to your gateway's token scope.`
    );
  }

  if (provider === "gemini-enterprise") {
    return (
      "Authenticate to Google Cloud with Application Default Credentials " +
      "(gcloud auth application-default login) or set " +
      `${GOOGLE_APPLICATION_CREDENTIALS_ENV_KEY} to a service account key file.`
    );
  }

  if (providerUsesAwsSdkCredentials(provider)) {
    return (
      "Configure the AWS SDK credential chain with OIDC/web identity, an IAM " +
      "role, AWS_PROFILE/SSO, or standard AWS environment credentials."
    );
  }

  if (providerUsesExternalCliAuth(provider)) {
    const adapter = getProviderExternalCliAuthAdapter(provider);

    return adapter === "github-cli"
      ? "Authenticate with the GitHub CLI (gh auth login) using a Copilot-enabled account, or set " +
          `${getProviderApiKeyEnvKey(provider)} for CI and other headless runs.`
      : null;
  }

  return null;
}

/**
 * Resolves the base URL for a provider, preferring an alternative base URL from
 * the provider's configured environment variable over the built-in default.
 * Returns `undefined` when neither is set, so callers fall back to the SDK's
 * own default endpoint.
 */
export function resolveProviderBaseUrl(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const config = getProviderConfig(provider);
  const override = config.baseUrlEnvKey ? env[config.baseUrlEnvKey] : undefined;
  const trimmedOverride = override?.trim();

  if (trimmedOverride) {
    return trimmedOverride;
  }

  return config.baseURL;
}

export function getProviderBaseUrlEnvKey(
  provider: OpenWikiProvider,
): string | undefined {
  return getProviderConfig(provider).baseUrlEnvKey;
}

export function providerRequiresBaseUrl(provider: OpenWikiProvider): boolean {
  return getProviderConfig(provider).requiresBaseUrl === true;
}

export function providerHasFixedModel(provider: OpenWikiProvider): boolean {
  return getProviderConfig(provider).fixedModel !== undefined;
}

export function getProviderFixedModel(
  provider: OpenWikiProvider,
): string | undefined {
  return getProviderConfig(provider).fixedModel;
}

export function getProviderSecretKeyEnvKey(
  provider: OpenWikiProvider,
): string | undefined {
  return getProviderConfig(provider).secretKeyEnvKey;
}

export function providerRequiresSecretKey(provider: OpenWikiProvider): boolean {
  return (
    !providerUsesAwsSdkCredentials(provider) &&
    getProviderConfig(provider).secretKeyEnvKey !== undefined
  );
}

export function getProviderRegionEnvKey(
  provider: OpenWikiProvider,
): string | undefined {
  return getProviderConfig(provider).regionEnvKey;
}

export function getProviderRegionEnvKeys(provider: OpenWikiProvider): string[] {
  const config = getProviderConfig(provider);

  return [config.regionEnvKey, ...(config.regionFallbackEnvKeys ?? [])].filter(
    (key): key is string => key !== undefined,
  );
}

export function providerRequiresRegion(provider: OpenWikiProvider): boolean {
  return getProviderConfig(provider).requiresRegion === true;
}

/**
 * Resolves the configured region for a provider from its supported region
 * environment variables, in provider-defined precedence order.
 */
export function resolveProviderRegion(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  for (const regionEnvKey of getProviderRegionEnvKeys(provider)) {
    const region = env[regionEnvKey]?.trim();

    if (region) {
      return region;
    }
  }

  return undefined;
}

export function isValidBaseUrl(value: string): boolean {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    return false;
  }

  try {
    const url = new URL(trimmed);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function getProviderBaseUrlWarnings(
  provider: OpenWikiProvider,
  value: string,
): string[] {
  if (!isValidBaseUrl(value)) {
    return ["invalid base URL"];
  }

  if (provider === "openai-compatible" && isChatCompletionsEndpointUrl(value)) {
    return ["use API root URL, not /chat/completions endpoint"];
  }

  return [];
}

export function isValidProviderBaseUrl(
  provider: OpenWikiProvider,
  value: string,
): boolean {
  return getProviderBaseUrlWarnings(provider, value).length === 0;
}

function isChatCompletionsEndpointUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    const normalizedPath = url.pathname.replace(/\/+$/u, "").toLowerCase();

    return normalizedPath.endsWith("/chat/completions");
  } catch {
    return false;
  }
}

export function getProviderModelOptions(
  provider: OpenWikiProvider,
): ProviderModelOption[] {
  return getProviderConfig(provider).modelOptions;
}

export function getDefaultModelId(provider: OpenWikiProvider): string {
  return getProviderModelOptions(provider)[0]?.id ?? DEFAULT_MODEL_ID;
}

// Returns the list of built-in providers whose known model options include the
// given model ID by exact match, excluding the provider passed in. Used to warn
// when a saved model plainly belongs to a different provider (e.g. an Anthropic
// model left over while the provider is now OpenAI). Exact matching avoids false
// positives from namespaced overlaps such as OpenRouter's "anthropic/claude-...".
// Returns an empty array for custom/unknown model IDs, so gateway and
// OpenAI-compatible model names are never flagged.
export function getProvidersForKnownModelId(
  modelId: string,
  excludeProvider: OpenWikiProvider,
): OpenWikiProvider[] {
  const normalized = normalizeModelId(modelId);
  const providers: OpenWikiProvider[] = [];

  for (const provider of Object.keys(PROVIDER_CONFIGS) as OpenWikiProvider[]) {
    if (provider === excludeProvider) {
      continue;
    }
    if (
      getProviderModelOptions(provider).some(
        (option) => option.id === normalized,
      )
    ) {
      providers.push(provider);
    }
  }

  return providers;
}

// True when the model ID is a known model of some other provider and is NOT a
// known model of the configured provider — a clear provider/model mismatch.
export function isModelIdForOtherProvider(
  modelId: string,
  provider: OpenWikiProvider,
): boolean {
  const normalized = normalizeModelId(modelId);
  const isKnownForProvider = getProviderModelOptions(provider).some(
    (option) => option.id === normalized,
  );

  if (isKnownForProvider) {
    return false;
  }

  return getProvidersForKnownModelId(normalized, provider).length > 0;
}

export function normalizeProvider(
  value: string | null | undefined,
): OpenWikiProvider | null {
  if (value === undefined || value === null) {
    return null;
  }

  const provider = value.trim().toLowerCase();

  return isValidProvider(provider) ? provider : null;
}

export function isValidProvider(value: string): value is OpenWikiProvider {
  return value in PROVIDER_CONFIGS;
}

export function resolveConfiguredProvider(
  env: NodeJS.ProcessEnv = process.env,
): OpenWikiProvider {
  return (
    normalizeProvider(env[OPENWIKI_PROVIDER_ENV_KEY]) ??
    (env[OPENAI_API_KEY_ENV_KEY]
      ? "openai"
      : env[OPENAI_COMPATIBLE_API_KEY_ENV_KEY]
        ? "openai-compatible"
        : env[OPENROUTER_API_KEY_ENV_KEY]
          ? "openrouter"
          : env[ANTHROPIC_API_KEY_ENV_KEY]
            ? "anthropic"
            : env[BASETEN_API_KEY_ENV_KEY]
              ? "baseten"
              : env[FIREWORKS_API_KEY_ENV_KEY]
                ? "fireworks"
                : env[NEBIUS_API_KEY_ENV_KEY]
                  ? "nebius"
                  : env[NVIDIA_API_KEY_ENV_KEY]
                    ? "nvidia"
                    : env[MISTRAL_API_KEY_ENV_KEY]
                      ? "mistral"
                      : hasNonEmptyEnvValue(
                            env,
                            BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY,
                          ) ||
                          hasNonEmptyEnvValue(
                            env,
                            BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY,
                          )
                        ? "bedrock"
                        : DEFAULT_PROVIDER)
  );
}

function hasNonEmptyEnvValue(
  env: NodeJS.ProcessEnv,
  key: string | undefined,
): boolean {
  return key !== undefined && Boolean(env[key]?.trim());
}

function inspectCredentialPair(
  env: NodeJS.ProcessEnv,
  accessKeyEnvKey: string | undefined,
  secretKeyEnvKey: string | undefined,
): { complete: boolean; missingEnvKey: string | null } {
  if (!accessKeyEnvKey || !secretKeyEnvKey) {
    return { complete: false, missingEnvKey: null };
  }

  const accessKey = env[accessKeyEnvKey];
  const secretKey = env[secretKeyEnvKey];
  const hasAccessKey = Boolean(accessKey?.trim());
  const hasSecretKey = Boolean(secretKey?.trim());

  if (accessKey !== undefined && !hasAccessKey) {
    return { complete: false, missingEnvKey: accessKeyEnvKey };
  }

  if (secretKey !== undefined && !hasSecretKey) {
    return { complete: false, missingEnvKey: secretKeyEnvKey };
  }

  if (hasAccessKey && !hasSecretKey) {
    return { complete: false, missingEnvKey: secretKeyEnvKey };
  }

  if (hasSecretKey && !hasAccessKey) {
    return { complete: false, missingEnvKey: accessKeyEnvKey };
  }

  return { complete: hasAccessKey && hasSecretKey, missingEnvKey: null };
}

export function resolveMaxOutputTokens(
  env: NodeJS.ProcessEnv = process.env,
): number | undefined {
  const rawMaxOutputTokens = env[OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY];

  if (rawMaxOutputTokens === undefined) {
    return undefined;
  }

  const maxOutputTokens = rawMaxOutputTokens.trim();

  if (!/^[1-9]\d*$/u.test(maxOutputTokens)) {
    throw new Error(
      `Invalid ${OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  const parsedMaxOutputTokens = Number(maxOutputTokens);

  if (!Number.isSafeInteger(parsedMaxOutputTokens)) {
    throw new Error(
      `Invalid ${OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  return parsedMaxOutputTokens;
}

export function resolveMaxInputTokens(
  env: NodeJS.ProcessEnv = process.env,
): number | undefined {
  const rawMaxInputTokens = env[OPENWIKI_MAX_INPUT_TOKENS_ENV_KEY];

  if (rawMaxInputTokens === undefined) {
    return undefined;
  }

  const maxInputTokens = rawMaxInputTokens.trim();

  if (!/^[1-9]\d*$/u.test(maxInputTokens)) {
    throw new Error(
      `Invalid ${OPENWIKI_MAX_INPUT_TOKENS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  const parsedMaxInputTokens = Number(maxInputTokens);

  if (!Number.isSafeInteger(parsedMaxInputTokens)) {
    throw new Error(
      `Invalid ${OPENWIKI_MAX_INPUT_TOKENS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  return parsedMaxInputTokens;
}

/** Milliseconds to wait for the first or next Bedrock stream chunk. 0 disables the watchdog. */
export function resolveStreamIdleTimeout(
  env: NodeJS.ProcessEnv = process.env,
): number | undefined {
  const rawStreamIdleTimeout = env[OPENWIKI_STREAM_IDLE_TIMEOUT_ENV_KEY];

  if (rawStreamIdleTimeout === undefined) {
    return undefined;
  }

  const streamIdleTimeout = rawStreamIdleTimeout.trim();

  if (!/^\d+$/u.test(streamIdleTimeout)) {
    throw new Error(
      `Invalid ${OPENWIKI_STREAM_IDLE_TIMEOUT_ENV_KEY}. Expected an integer from 0 to ${MAX_STREAM_IDLE_TIMEOUT_MS} milliseconds.`,
    );
  }

  const parsedStreamIdleTimeout = Number(streamIdleTimeout);

  if (
    !Number.isSafeInteger(parsedStreamIdleTimeout) ||
    parsedStreamIdleTimeout > MAX_STREAM_IDLE_TIMEOUT_MS
  ) {
    throw new Error(
      `Invalid ${OPENWIKI_STREAM_IDLE_TIMEOUT_ENV_KEY}. Expected an integer from 0 to ${MAX_STREAM_IDLE_TIMEOUT_MS} milliseconds.`,
    );
  }

  return parsedStreamIdleTimeout;
}

export function resolveStreamIdleTimeoutForProvider(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): number | undefined {
  return provider === "bedrock" ? resolveStreamIdleTimeout(env) : undefined;
}

export function resolvePreserveLayout(
  env: NodeJS.ProcessEnv = process.env,
): boolean | undefined {
  const value = env[OPENWIKI_PRESERVE_LAYOUT_ENV_KEY]?.trim().toLowerCase();
  if (!value) return undefined;
  if (value === TRUE_ENV_VALUE) return true;
  if (value === "false") return false;
  throw new Error(`${OPENWIKI_PRESERVE_LAYOUT_ENV_KEY} must be true or false.`);
}

/**
 * Resolves the LangSmith thread id shared by one repository run's planner and
 * page workers, so their separate traces group into one thread.
 *
 * @param runId - The durable run's id, stable across a resumed run.
 * @param env - Process environment to read.
 * @returns The trimmed override when set and non-empty, else `runId`.
 */
export function resolveTraceThreadId(
  runId: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const override = env[OPENWIKI_TRACE_THREAD_ID_ENV_KEY]?.trim();
  return override ? override : runId;
}

export function resolveMaxPageModelCalls(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const value = env[OPENWIKI_MAX_PAGE_MODEL_CALLS_ENV_KEY]?.trim();
  if (value === undefined) return DEFAULT_MAX_PAGE_MODEL_CALLS;
  const limit = Number(value);
  if (!/^[1-9]\d*$/u.test(value) || !Number.isSafeInteger(limit)) {
    throw new Error(
      `Invalid ${OPENWIKI_MAX_PAGE_MODEL_CALLS_ENV_KEY}. Expected a positive integer.`,
    );
  }
  return limit;
}

/**
 * Resolves how many repository page workers may run at once.
 *
 * @param env - Process environment to read.
 * @returns Integer from 1 to {@link MAX_PAGE_CONCURRENCY}; 1 when unset.
 */
export function resolvePageConcurrency(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const rawConcurrency = env[OPENWIKI_PAGE_CONCURRENCY_ENV_KEY];

  if (rawConcurrency === undefined) {
    return DEFAULT_PAGE_CONCURRENCY;
  }

  const concurrency = rawConcurrency.trim();
  const invalid = new Error(
    `Invalid ${OPENWIKI_PAGE_CONCURRENCY_ENV_KEY}. Expected an integer from 1 to ${MAX_PAGE_CONCURRENCY}.`,
  );

  if (!/^[1-9]\d*$/u.test(concurrency)) {
    throw invalid;
  }

  const parsedConcurrency = Number(concurrency);

  if (
    !Number.isSafeInteger(parsedConcurrency) ||
    parsedConcurrency > MAX_PAGE_CONCURRENCY
  ) {
    throw invalid;
  }

  return parsedConcurrency;
}

/**
 * Resolves the provider retry count for model calls.
 *
 * An explicit `OPENWIKI_PROVIDER_RETRY_ATTEMPTS` always wins. When unset, a
 * run with more than one page worker gets {@link PARALLEL_PROVIDER_RETRY_ATTEMPTS}
 * because concurrent workers make transient rate limits the common failure.
 *
 * @param env - Process environment to read.
 * @param options - Resolved page concurrency for the run, when known.
 * @returns Positive integer retry count.
 */
export function resolveProviderRetryAttempts(
  env: NodeJS.ProcessEnv = process.env,
  options: { pageConcurrency?: number } = {},
): number {
  const rawRetryAttempts = env[OPENWIKI_PROVIDER_RETRY_ATTEMPTS_ENV_KEY];

  if (rawRetryAttempts === undefined) {
    return (options.pageConcurrency ?? DEFAULT_PAGE_CONCURRENCY) > 1
      ? PARALLEL_PROVIDER_RETRY_ATTEMPTS
      : DEFAULT_PROVIDER_RETRY_ATTEMPTS;
  }

  const retryAttempts = rawRetryAttempts.trim();

  if (!/^[1-9]\d*$/u.test(retryAttempts)) {
    throw new Error(
      `Invalid ${OPENWIKI_PROVIDER_RETRY_ATTEMPTS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  const parsedRetryAttempts = Number(retryAttempts);

  if (!Number.isSafeInteger(parsedRetryAttempts)) {
    throw new Error(
      `Invalid ${OPENWIKI_PROVIDER_RETRY_ATTEMPTS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  return parsedRetryAttempts;
}

export function resolveOpenRouterProviderOnly(
  env: NodeJS.ProcessEnv = process.env,
): string[] | undefined {
  const rawProviderOnly = env[OPENWIKI_OPENROUTER_PROVIDER_ONLY_ENV_KEY];

  if (rawProviderOnly === undefined) {
    return undefined;
  }

  const providers = rawProviderOnly
    .split(",")
    .map((provider) => provider.trim())
    .filter((provider) => provider.length > 0);

  return providers.length > 0 ? providers : undefined;
}

export function resolveOpenAiCompatibleUseResponsesApi(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env[OPENAI_COMPATIBLE_USE_RESPONSES_API_ENV_KEY]?.trim().toLowerCase() ===
    TRUE_ENV_VALUE
  );
}

export function resolveOpenAiCompatibleReasoningEffortSupported(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env[
      OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_ENV_KEY
    ]?.trim().toLowerCase() === TRUE_ENV_VALUE
  );
}

// Opt-in to keep "messages" stream mode for openai-compatible endpoints.
//
// The "messages" stream mode makes @langchain/core route `.invoke()`
// through `_streamResponseChunks` chunk aggregation. Providers that emit
// reasoning deltas before the first `role: "assistant"` delta (z.ai GLM
// via https://api.z.ai/api/coding/paas/v4) aggregate to a
// ChatMessageChunk instead of an AIMessage, which the agent loop's
// wrapModelCall validator rejects ("expected AIMessage or Command, got
// object" — issue #659). Dropping "messages" forces the non-streaming
// `_generate` path, which returns a proper AIMessage at the cost of
// live token streaming in the TUI. Endpoints known to emit a
// role:"assistant" first delta can opt back in with the env below.
export function resolveOpenAiCompatibleStreamMessages(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env[OPENAI_COMPATIBLE_STREAM_MESSAGES_ENV_KEY]?.trim().toLowerCase() ===
    TRUE_ENV_VALUE
  );
}

// Some OpenAI-compatible gateways only serve the streaming transport: a
// non-streaming request either gets rejected ("Stream must be set to true") or
// returns HTTP 200 with empty content. DeepAgents' agent node issues
// non-streaming `.invoke()` calls internally, so those deployments fail
// silently — the run finishes with a blank wiki and no error. Opting in forces
// the streaming transport for every generation, the same transport override the
// openai-chatgpt provider hardcodes for the Codex backend.
//
// This is the HTTP transport, a different axis from the stream mode above:
// OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES controls how LangGraph surfaces a
// run in the TUI, while this controls whether the request itself is sent as SSE.
//
// It stays opt-in because this provider points at arbitrary third-party
// endpoints, where SSE is not guaranteed to survive proxies and load balancers.
export function resolveOpenAiCompatibleStreaming(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env[OPENAI_COMPATIBLE_STREAMING_ENV_KEY]?.trim().toLowerCase() ===
    TRUE_ENV_VALUE
  );
}

// Caps per-request output tokens for OpenRouter. Without a cap, OpenRouter's
// credit pre-check budgets for the model's full advertised output ceiling and
// rejects the request with 402 when the balance can't cover that worst case.
// Setting a cap trades those hard 402 failures for possible truncation
// (finish_reason "length") when a generation genuinely needs more tokens.
/**
 * Resolves the legacy OpenRouter-specific output-token cap.
 *
 * This setting remains supported so existing installations keep their
 * provider-specific credit limit. New configuration should use
 * {@link OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY} unless OpenRouter intentionally
 * needs a different cap from every other provider.
 *
 * @param env - Environment containing the optional legacy setting.
 * @returns The configured positive integer, or `undefined` when unset.
 */
export function resolveOpenRouterMaxTokens(
  env: NodeJS.ProcessEnv = process.env,
): number | undefined {
  return resolvePositiveIntegerSetting(
    OPENWIKI_OPENROUTER_MAX_TOKENS_ENV_KEY,
    env,
  );
}

/**
 * Resolves the per-request output-token cap for the selected provider.
 *
 * OpenWiki exposes one provider-neutral setting because a run constructs only
 * one model. The model factory translates the returned value to each SDK's
 * field name. OpenRouter's older provider-specific setting takes precedence on
 * OpenRouter runs so existing low-balance configurations remain unchanged.
 *
 * @param provider - Provider selected for the current run.
 * @param env - Environment containing optional output-token settings.
 * @returns The configured positive integer, or `undefined` when unset.
 */
export function resolveConfiguredMaxOutputTokens(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv = process.env,
): number | undefined {
  if (
    provider === "openrouter" &&
    env[OPENWIKI_OPENROUTER_MAX_TOKENS_ENV_KEY] !== undefined
  ) {
    return resolveOpenRouterMaxTokens(env);
  }

  const maxOutputTokens = resolveMaxOutputTokens(env);

  if (maxOutputTokens !== undefined) {
    return maxOutputTokens;
  }

  if (provider === "bedrock") {
    return resolveBedrockMaxTokens(env);
  }

  return undefined;
}

/**
 * Parses an optional positive-integer environment setting without accepting
 * alternate numeric spellings such as fractions, exponents, or hexadecimal.
 *
 * @param envKey - Environment variable being parsed for error reporting.
 * @param env - Environment containing the optional setting.
 * @returns The parsed safe integer, or `undefined` when unset.
 */
function resolvePositiveIntegerSetting(
  envKey: string,
  env: NodeJS.ProcessEnv,
): number | undefined {
  const rawMaxTokens = env[envKey];

  if (rawMaxTokens === undefined) {
    return undefined;
  }

  const maxTokens = rawMaxTokens.trim();

  if (!/^[1-9]\d*$/u.test(maxTokens)) {
    throw new Error(`Invalid ${envKey}. Expected a positive integer.`);
  }

  const parsedMaxTokens = Number(maxTokens);

  if (!Number.isSafeInteger(parsedMaxTokens)) {
    throw new Error(`Invalid ${envKey}. Expected a positive integer.`);
  }

  return parsedMaxTokens;
}

// Sets the per-request output-token ceiling for the Bedrock Converse API.
// Without an explicit maxTokens, Bedrock caps output at 4096 tokens by
// default, which truncates long wiki pages mid-write. The default of 16000
// matches @langchain/anthropic's built-in ceiling for Claude models.
// Override via OPENWIKI_BEDROCK_MAX_TOKENS for models with a lower ceiling.
export function resolveBedrockMaxTokens(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const rawMaxTokens = env[OPENWIKI_BEDROCK_MAX_TOKENS_ENV_KEY];

  if (rawMaxTokens === undefined) {
    return BEDROCK_DEFAULT_MAX_TOKENS;
  }

  const maxTokens = rawMaxTokens.trim();

  if (!/^[1-9]\d*$/u.test(maxTokens)) {
    throw new Error(
      `Invalid ${OPENWIKI_BEDROCK_MAX_TOKENS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  const parsedMaxTokens = Number(maxTokens);

  if (!Number.isSafeInteger(parsedMaxTokens)) {
    throw new Error(
      `Invalid ${OPENWIKI_BEDROCK_MAX_TOKENS_ENV_KEY}. Expected a positive integer.`,
    );
  }

  return parsedMaxTokens;
}

export function normalizeModelId(value: string): string {
  return value.trim();
}

export function isValidModelId(value: string): boolean {
  const modelId = normalizeModelId(value);

  return (
    modelId.length > 0 &&
    modelId.length <= 120 &&
    // Leading @ for Cloudflare Workers AI ids (@cf/...); interior @ for
    // Vertex AI @-versioned ids (e.g. claude-sonnet-4-5@20250929).
    /^[@A-Za-z0-9][A-Za-z0-9._:/@+,-]*$/u.test(modelId) &&
    !modelId.includes("://")
  );
}

// Derived at runtime from package.json (single source of truth) rather than
// hardcoded here; re-exported so existing importers of `OPENWIKI_VERSION` are
// unchanged.
export { OPENWIKI_VERSION } from "../version.js";
