---
type: architecture
title: Agent Runtime, Models, and Middleware
description: How OpenWiki builds and runs its DeepAgents documentation agent — resolving a model provider and model id, instantiating the right LangChain chat model, mounting a sandboxed docs-only filesystem backend, running the OKF, translation, and crash-guard middleware, and parsing the agent graph stream into display events.
tags:
  - agent-runtime
  - model-providers
  - middleware
  - stream-parsing
  - deepagents
  - filesystem-sandbox
  - langchain
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
sources:
  - id: openwiki-source-0ad86abe7202c4e4d6897f34
    resource: repo://src/agent/agent-backend.ts
  - id: openwiki-source-f8b008ed89162a0e204fc02d
    resource: repo://src/agent/bob.ts
  - id: openwiki-source-fcb06f91f699f462b4d84a90
    resource: repo://src/agent/crash-guard.ts
  - id: openwiki-source-12c17ed8ca9c89ec61f28df7
    resource: repo://src/agent/docs-only-backend.ts
  - id: openwiki-source-049f71d42424ecd8987d5e9f
    resource: repo://src/agent/entra-auth.ts
  - id: openwiki-source-a953060a04ccefcf777de48e
    resource: repo://src/agent/index.ts
  - id: openwiki-source-6fd9c8ed42336141de43b3c2
    resource: repo://src/agent/okf-middleware.ts
  - id: openwiki-source-8bf337d8927152d7d30230b4
    resource: repo://src/agent/prompt.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-73e36256f612bf9dbe62d127
    resource: repo://src/agent/translation-middleware.ts
  - id: openwiki-source-06902db4574f065a9a6ad95d
    resource: repo://src/agent/vertex-surface.ts
  - id: openwiki-source-adcadc660c1888613ec50f9a
    resource: repo://src/agent/wiki-finalizer.ts
  - id: openwiki-source-0a92e09462f540e5e005c7e4
    resource: repo://src/agent/wiki-link-validator.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-f1dd0edb129e50f253618ff4
    resource: repo://src/config/reasoning.ts
  - id: openwiki-source-ada7fcb0bef11e183302d637
    resource: repo://src/integrations/core/begin-view.ts
  - id: openwiki-source-58835b77ce38a0dd1fed8d09
    resource: repo://src/integrations/core/session-manager.ts
  - id: openwiki-source-6f06cc988142430d18f2233e
    resource: repo://src/integrations/mcp/stdio.ts
  - id: openwiki-source-ebe194cbeaa2594a6699f9a1
    resource: repo://src/model-availability.ts
  - id: openwiki-source-242af4858d26d1fea5f91cd7
    resource: repo://src/repository-wiki/config.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
  - id: openwiki-source-21fe6d4741a8225393c37599
    resource: repo://test/agent/create-model.test.ts
  - id: openwiki-source-6e76d6023798412a72871e94
    resource: repo://test/agent/entra-auth.test.ts
  - id: openwiki-source-d485c898eb60ebb173072eab
    resource: repo://test/agent/stream-redaction.test.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
---

# Agent Runtime, Models, and Middleware

OpenWiki drives documentation generation through a [DeepAgents](https://github.com/langchain-ai/deepagents) agent graph built on LangChain chat models. The runtime is responsible for turning a user command into a configured agent: it resolves which provider and model to use, instantiates the correct LangChain client for that provider, wraps the filesystem in a sandboxed docs-only backend, and mounts the middleware that keeps the wiki OKF-conformant and (on updates) in the right language. A separate crash guard records and stamps runs that die outside every normal `catch`.

`runOpenWikiAgent` is the top-level entrypoint for a run. It loads persisted environment, resolves the run configuration, builds the model and agent, opens the graph stream, and consumes it while a run record is registered with the crash guard.

For provider setup and credentials see [Model Providers](../concepts/model-providers.md) and [Configuration](../operations/configuration.md); for the repository init/update flow that bypasses the shared agent graph see [Repository Generation](../workflows/repository-generation.md).

## Two execution paths

`runOpenWikiAgent` splits on output mode and command. Repository `init`/`update` runs are recognized as "repository generation" and delegated to `runNativeRepositoryGeneration` (the OpenWiki page-job runner), which builds the model directly and never constructs the shared DeepAgent graph. Everything else — chat in any mode, and personal/local-wiki commands — runs through `runOpenWikiAgentCore`, which builds and streams the DeepAgent graph described on this page.

The shared graph factory `createOpenWikiAgentGraph` refuses to build for repository `init`/`update`, and the prompt builders throw for that combination too, so those commands are structurally forced down the native page-job path rather than the agent-graph path.

```mermaid
flowchart TD
  Start["runOpenWikiAgent(command, cwd, options)"] --> Load["loadOpenWikiEnv and syncBundledSkills"]
  Load --> Wiki["resolveRepositoryWikiLocation: config, --wiki-dir, or default → RepositoryWikiPaths"]
  Wiki --> Repo{"repository init or update"}
  Repo -->|yes| Native["resolveRunConfig then createModel then runNativeRepositoryGeneration"]
  Repo -->|no| Core["runOpenWikiAgentCore"]
  Core --> Cfg["resolveRunConfig: provider, credentials, modelId, limits, concurrency"]
  Cfg --> Model["createModel builds LangChain chat model"]
  Model --> Graph["createOpenWikiAgentGraph: backend, middleware, prompt, checkpointer"]
  Graph --> Stream["agent.stream with messages or updates mode"]
  Stream --> Register["registerActiveRun for the stream window"]
  Register --> Consume["consume chunks, emit events, finalize metadata"]
```

Control flow from the entrypoint to either the native page-job runner or the shared DeepAgent graph stream.

## Configurable wiki directory threading

Before any model is built, `runOpenWikiAgent` resolves where the repository wiki lives. For repository output mode it resolves a `RepositoryWikiLocation` via `resolveRepositoryWikiLocation(runtimeCwd)`, which composes three sources in priority order: the repository-root `.openwiki.json` config file (`wikiDirectory`), an explicit `--wiki-dir` option (`options.wikiLocation`, set by the caller from `--wiki-dir`), and the `DEFAULT_REPOSITORY_WIKI_DIRECTORY` (`openwiki`) fallback. The resolved `directory` is a slash-normalized repository-relative path, and the `source` field records which axis selected it (`config`, `option`, or `default`). A config file and an explicit option that disagree fail closed rather than silently picking one. The caller (`options.wikiLocation`) is itself the result of `prepareRepositoryWikiLocation`, which validates and physically prepares the directory; when `options.wikiLocation` is already supplied `runOpenWikiAgent` uses it directly so the same prepared location threads through the whole run.

From the resolved location a `RepositoryWikiPaths` is constructed once at the top of `runOpenWikiAgent` (using `wikiLocation?.directory ?? DEFAULT_REPOSITORY_WIKI_DIRECTORY` so personal/local-wiki runs still get a default policy). It carries the canonical quickstart path (`<canonicalRoot>/quickstart.md`), the instructions path (`<canonicalRoot>/INSTRUCTIONS.md`), the root-absolute `canonicalRoot` (`/<directory>`), and path normalization/containment methods that the docs-only backend, prompt builders, and index middleware all share so every component refers to the same wiki tree. This single `wikiPaths` is threaded through both execution paths: into `runNativeRepositoryGeneration` (via `requireRepositoryWikiLocation(wikiLocation)` which narrows the optional to a required location for repository runs) for the durable lifecycle, and into `runOpenWikiAgentCore` and `createOpenWikiAgentGraph` for the shared graph, where the backend uses it for docs-only confinement and `referencesClaimsState`, the prompt uses it for `REPOSITORY_WIKI_DIRECTORY`/`REPOSITORY_WIKI_ROOT`/`REPOSITORY_QUICKSTART_PATH`/`REPOSITORY_INSTRUCTIONS_PATH` substitution, and the OKF middleware uses it for index and containment checks.

## Resolving the run configuration

`resolveRunConfig` performs all pre-build resolution and tags any throw with the `config` stage for failure telemetry. It resolves the provider first and reports it immediately through `onProviderResolved`, so a failure later in resolution is still attributed to the right provider.

Provider selection is `resolveConfiguredProvider`: an explicit `OPENWIKI_PROVIDER` wins, otherwise the provider is inferred from whichever provider API-key (or Bedrock AWS credential) environment variable is present, in a fixed precedence order, falling back to a default provider. After the provider is known, resolution loads any external-CLI credential, validates and ensures the provider's credentials, base URL, secret key, and region, and — for `openai-chatgpt` — refreshes the ChatGPT OAuth tokens before the model is built so `createModel` can stay synchronous.

The model id comes from `resolveModelId`: it prefers an explicit option or `OPENWIKI_MODEL_ID`, else the provider's default; a provider with no built-in model options requires the id to be set. The id is normalized and validated, and if it is a known model of a different provider a non-fatal mismatch warning is emitted (the run still proceeds, since a custom gateway may serve it). Resolution also queries `getSelectedModelAvailability`, which aborts the run when a model is provably `unavailable`, but treats an `unknown` result as fine — a catalogue lookup failure is not proof a model cannot be invoked, and only the direct `openai` provider (with an API key and no custom base URL) is actually checked.

After model resolution, `resolveRunConfig` resolves five provider-neutral operational settings that flow into `createModel` and, for the native runner, into the page-worker pool: the page-worker concurrency (`resolvePageConcurrency`, `OPENWIKI_PAGE_CONCURRENCY`, an integer from 1 to `MAX_PAGE_CONCURRENCY` = 8, defaulting to 1), the retry count (`OPENWIKI_PROVIDER_RETRY_ATTEMPTS`, which itself defaults to `PARALLEL_PROVIDER_RETRY_ATTEMPTS` = 5 when more than one worker shares a provider key, versus `DEFAULT_PROVIDER_RETRY_ATTEMPTS` = 3 for a single worker), the per-request output-token cap via `resolveConfiguredMaxOutputTokens` (`OPENWIKI_MAX_OUTPUT_TOKENS` translated to each SDK's field name, with Bedrock falling back to a 16,000-token default when the neutral setting is unset), the estimated prompt-budget cap via `resolveMaxInputTokens` (`OPENWIKI_MAX_INPUT_TOKENS`, a positive integer or unset), and — for `bedrock` only — the stream idle-timeout watchdog (`OPENWIKI_STREAM_IDLE_TIMEOUT`). Only the Bedrock idle-timeout is bound into `createModel`; `maxInputTokens` is not consumed by `createModel` at all but is threaded from `resolveRunConfig` into `runNativeRepositoryGeneration` and on into the transcript-bounding middleware described below. These are reported through the debug log so a run's effective limits are observable.

## The provider matrix and model instantiation

`createModel` maps the resolved provider and model id onto a concrete LangChain chat model. The provider enum spans direct API-key providers (`anthropic`, `openai`, `gemini`, the IBM `bob` inference gateway, `mistral`, plus OpenAI-compatible gateways `baseten`/`fireworks`/`nebius`/`nvidia`/`openai-compatible`), OAuth (`openai-chatgpt`, `copilot`), AWS-SDK (`bedrock`), a routing gateway (`openrouter`), and Google Vertex (`gemini-enterprise`).

Each branch constructs a purpose-built client:

- **Anthropic** builds `ChatAnthropic`, applying a modern-Claude default output-token limit (raised to `DEFAULT_ANTHROPIC_MAX_OUTPUT_TOKENS` = 16,384, above LangChain's 4,096 fallback, only for known Claude 4/5 families matching `claude-(haiku|sonnet|opus)-(4|5)`) unless an explicit provider-neutral limit is set. Streaming is forced because the Anthropic SDK rejects non-streaming requests whose `max_tokens` implies more than ~10 minutes.
- **Gemini (AI Studio)** builds `ChatGoogle` with `platformType: "gai"`, disabling streaming and pinning `outputVersion: "v0"` so Gemini 3.x thought-signatures round-trip correctly across tool-calling turns; when `gemini-3.6-flash` declares a reasoning capability, the resolved effort is passed as `ChatGoogle`'s `thinkingLevel` option.
- **Gemini Enterprise (Vertex)** delegates to `createGeminiEnterpriseModel`, which picks the client from the model family: Claude via the Anthropic Vertex SDK, partner/open-weight models over Vertex's OpenAI-compatible MaaS surface, and Gemini/Gemma over native `generateContent`. Auth is uniform ADC + project + region; only the transport differs.
- **ChatGPT OAuth** reuses `ChatOpenAI` against the Codex Responses backend with `useResponsesApi`, `zdrEnabled` (forcing `store: false`), forced streaming, and the account/originator/beta headers the Codex backend requires.
- **OpenRouter** builds `ChatOpenRouter` with `baseURL` set to `resolveProviderBaseUrl(provider)` — so it honors an `OPENROUTER_BASE_URL` override (e.g. a regional endpoint such as `https://us.openrouter.ai/api/v1`) and otherwise falls back to the `OPENROUTER_BASE_URL` constant — optionally pinning an upstream provider allowlist; a legacy OpenRouter-specific output cap still takes precedence there over the provider-neutral cap. `--debug` OpenRouter request capture follows the override too: the `isOpenRouterFetchInput` matcher recognizes any fetch whose URL starts with `resolveProviderBaseUrl("openrouter") ?? OPENROUTER_BASE_URL` and includes `/chat/completions`, so debug summaries are captured against the regional endpoint the client actually targets.
- **Bedrock** builds `ChatBedrockConverse` with the resolved AWS region, the resolved output-token cap (now always threaded as `maxTokensOptions` because Bedrock falls back to a default of 16,000 tokens rather than letting the Converse API cap at 4,096), and, when `OPENWIKI_STREAM_IDLE_TIMEOUT` is set, a stream idle-timeout watchdog that aborts a generation stalled waiting for its first or next chunk (0 disables it).
- **Copilot** shares the `ChatOpenAI` fallthrough below, but `providerUsesStreaming` forces the streaming HTTP transport for every Copilot model: non-GPT-5 models (Claude, Gemini) are served over chat completions and reject or return empty responses for non-streaming requests, so without `streaming: true` a repository worker can exit without calling `submit_plan`/`submit_page`. The flag is redundant but harmless for GPT-5 models that use the Responses API, matching the `openai-chatgpt` pattern.
- **IBM Bob** is a ChatOpenAI-over-chat-completions client against the Bob inference endpoint. Bob declares a single fixed model (`premium`) that `resolveModelId` returns unconditionally via `getProviderFixedModel`, so no model id is ever configured for it. Because Bob authenticates with an `Apikey` scheme and requires a registered User-Agent, the dedicated `bob` branch passes a placeholder API key to satisfy `ChatOpenAI`'s constructor and injects the real key per request through a `createBobFetch` fetch adapter that rewrites the `Authorization` header to `Apikey <key>` (read from the environment at call time) and sets `User-Agent: ibm-bob-openwiki-provider`, which Bob's Cloudflare WAF requires. Bob also forces the streaming HTTP transport, because long generations (such as planning a large repository) can outlast the Bob endpoint's non-streaming response timeout.
- **Mistral** is a ChatOpenAI-over-chat-completions client against the Mistral OpenAI-compatible surface (`mistral-small-2603` / `mistral-large-4` / `codestral-2508`, or a pasted `*-latest` alias). `createModel` handles it before the shared fallthrough: it requires `MISTRAL_API_KEY` (throwing if absent) and rejects `OPENAI_CUSTOM_HEADERS` when set (Mistral's endpoint rejects the headers OpenAI's SDK injects, so leaving them in is a misconfiguration rather than a per-request fix). After that guard, Mistral falls through to the shared `ChatOpenAI` branch below alongside Fireworks and NVIDIA — `providerUsesStreaming` returns false for it, so the streaming HTTP transport is not forced.
- **OpenAI, Copilot, and all OpenAI-compatible gateways** (`openai`, `copilot`, `baseten`, `fireworks`, `nebius`, `nvidia`, `openai-compatible`, and — after its key/header guard — `mistral`) fall through to a final shared `ChatOpenAI` branch that honors a per-provider base URL, chooses the Responses API when the provider config asks for it, threads the resolved reasoning config, and forces the streaming HTTP transport (`streaming: true`, spread rather than assigned so an absent flag does not turn into `disableStreaming`) for providers whose `providerUsesStreaming` returns true — Copilot unconditionally, Bob via its own branch, and `openai-compatible` when `OPENWIKI_OPENAI_COMPATIBLE_STREAMING` opts in. The branch selects its credential by branching on `providerUsesEntraId(provider)`: when the `openai-compatible` provider is configured for Entra ID auth (`OPENAI_COMPATIBLE_AUTH=entra-id`), the `apiKey` field is set to the async token callback returned by `createEntraTokenProvider`; otherwise it falls back to the provider's static API key from `getProviderApiKey`. When an `openai-compatible` endpoint is *not* using the Responses API, the branch installs a `createOpenAiCompatibleFetch` wrapper (see `createOpenAiCompatibleFetch`) that detects chat-completions POSTs, parses the request body, and normalizes a singly-nested text-content array some gateways emit into the flat form the OpenAI SDK expects, then re-serializes the body, so a worker's first message to such an endpoint is not rejected. The same non-Responses `openai-compatible` configuration swaps in an `OpenAICompatibleCompletions` subclass for the chat-completions model client. It overrides `_convertCompletionsMessageToBaseMessage` so that a non-streaming reply whose message arrived with no `role` field but carried one or more `tool_calls` is coerced to `role: "assistant"` before LangChain converts it — some gateways omit the role on tool-call replies, and without this fix the tool calls are dropped and the worker exits without submitting. Its `_convertCompletionsDeltaToBaseMessageChunk` likewise defaults a missing role to `"assistant"` so streaming deltas round-trip as assistant output. The subclass also estimates streamed usage locally (`getNumTokens` reads the text length rather than fetching tokenizer data) and restarts only aggregated `_generate` calls when an interruptible stream error (`terminated` with a `UND_ERR_BODY_TIMEOUT`/`UND_ERR_SOCKET`/`ECONNRESET` cause) is retried, since a caller of `stream()` may have already consumed deltas from the first attempt.

```mermaid
flowchart TD
  Start["createModel provider modelId"] --> Reason["resolveReasoningConfig by transport"]
  Reason --> PGem{"provider"}
  PGem -->|gemini| Gemini["ChatGoogle platformType gai thinkingLevel"]
  PGem -->|gemini-enterprise| Vertex["createGeminiEnterpriseModel by surface"]
  PGem -->|anthropic| Anthropic["ChatAnthropic maxTokens"]
  PGem -->|openai-chatgpt| Codex["ChatOpenAI useResponsesApi zdrEnabled streaming fetch"]
  PGem -->|openrouter| OpenRouter["ChatOpenRouter provider allowlist"]
  PGem -->|bedrock| Bedrock["ChatBedrockConverse region maxTokens idleTimeout"]
  PGem -->|bob| Bob["ChatOpenAI placeholder key createBobFetch streaming"]
  PGem -->|other| Fall["shared ChatOpenAI fallthrough"]
  Fall --> Entra{"providerUsesEntraId"}
  Entra -->|yes| Token["apiKey = createEntraTokenProvider scope"]
  Entra -->|no| Key["apiKey = getProviderApiKey"]
  Token --> Base["configuration baseURL Responses API reasoning streaming"]
  Key --> Base
```

Model-factory branching in `createModel`: each provider constructs a purpose-built LangChain chat model, and the final `ChatOpenAI` fallthrough branches on Entra ID auth before assembling the shared configuration.

### Entra ID token provider for OpenAI-compatible gateways

The `openai-compatible` provider can delegate authentication to Microsoft Entra ID (Azure Identity) instead of using a static API key. `resolveOpenAICompatibleAuthMode` resolves `OPENAI_COMPATIBLE_AUTH` to one of `api-key` (the default, including when unset) or `entra-id`; any other value fails closed. `providerUsesEntraId` returns true only for `openai-compatible` in `entra-id` mode, and `providerRequiresApiKey` correspondingly excludes that combination so credential resolution does not demand a static key.

When Entra auth is active, `createModel` passes `createEntraTokenProvider(baseURL, scope)` as the `ChatOpenAI` `apiKey` callback. The OpenAI SDK invokes that callback for each request, so a long-running model uses refreshed credentials without reconstruction. The scope comes from `resolveOpenAICompatibleEntraScope` — `OPENAI_COMPATIBLE_ENTRA_SCOPE` when set, otherwise `DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE` (`https://cognitiveservices.azure.com/.default`, Azure OpenAI's standard Cognitive Services scope). Enterprise gateways normally override the scope with their own application ID URI.

`createEntraTokenProvider` (in `src/agent/entra-auth.ts`) validates the base URL is HTTPS without embedded credentials or a metadata-host hostname (`169.254.169.254` / `metadata.google.internal`) before any token is fetched, throwing if the endpoint is unsafe. The Azure Identity credential is loaded lazily on the first callback invocation and coalesced so concurrent first requests share one credential construction and one token fetch: a configured `AZURE_FEDERATED_TOKEN_FILE` selects `WorkloadIdentityCredential` (with `AZURE_CLIENT_ID` / `AZURE_TENANT_ID`) explicitly, otherwise the default `DefaultAzureCredential` chain is used. Azure Identity caches and refreshes tokens before expiry, and on any acquisition failure the provider resets its memoized promise (so a later retry re-loads identity) and throws a sanitized error that never leaks credential material or response details.

The provider-neutral output limit is the single `OPENWIKI_MAX_OUTPUT_TOKENS` setting: because a run constructs only one model, one value is mapped to each SDK's field name (`maxTokens` for OpenAI/Anthropic/MaaS/Bedrock, `maxOutputTokens` for Gemini), with OpenRouter's older `OPENWIKI_OPENROUTER_MAX_TOKENS` cap retained for backward compatibility and taking precedence on OpenRouter runs. When unset the limit is omitted so the provider default applies — except for Bedrock, where `resolveConfiguredMaxOutputTokens` falls back to `resolveBedrockMaxTokens` (default `BEDROCK_DEFAULT_MAX_TOKENS` = 16,000, overridable via `OPENWIKI_BEDROCK_MAX_TOKENS`) so the Converse API no longer truncates at its built-in 4,096-token ceiling; Anthropic's modern-Claude default is a separate, Anthropic-only behavior.

`createModel` also threads a resolved reasoning config: `OPENWIKI_REASONING_EFFORT` is applied only to models that declare a reasoning capability, and it is dispatched by the model's declared transport — a Responses-API `reasoning.effort` payload for `responses-reasoning`, a chat-completions `reasoning_effort` kwarg for `chat-completions-reasoning-effort`, and `ChatGoogle`'s `thinkingLevel` for `gemini-thinking-level`; an unsupported provider/model or an invalid effort value throws.

### Reasoning capability table and transports

`resolveReasoningConfig` returns a `ResolvedReasoningConfig` whose `transport` is one of three values, each mapped to the SDK field the model's provider accepts. The `REASONING_CAPABILITIES` table declares which (provider, model id) pairs expose a capability and which effort values each accepts:

| Provider | Model id | Transport | Accepted effort values |
| --- | --- | --- | --- |
| `openai` / `openai-chatgpt` | `gpt-5.6-terra` / `gpt-5.6-luna` / `gpt-5.6-sol` | `responses-reasoning` | `none` / `low` / `medium` / `high` / `xhigh` / `max` |
| `nvidia` | `nvidia/nemotron-3-super-120b-a12b` | `chat-completions-reasoning-effort` | `none` / `low` / `high` |
| `gemini` | `gemini-3.6-flash` | `gemini-thinking-level` | `low` / `medium` / `high` |

The `openai-compatible` provider has no static entry: its capability is gated by `OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED`. When that opt-in is set, `getOpenAiCompatibleReasoningCapability` returns a capability whose transport depends on `useResponsesApi` — `responses-reasoning` when the provider is configured to use the Responses API, `chat-completions-reasoning-effort` otherwise — and accepts the full effort range including `max`. Without the opt-in the capability is `undefined`, so any `OPENWIKI_REASONING_EFFORT` value throws "not supported" for `openai-compatible` (mirroring the behavior for any other provider/model pair that declares no capability).

### Vertex surface routing

For `gemini-enterprise`, the API surface is a function of the model id, not the provider: `resolveVertexSurface` classifies an id as `anthropic`, `openai-maas`, or (default) `gemini`. IDs matching the Anthropic pattern (`anthropic`/`claude` family, whether bare or publisher-pathed) route to the Anthropic Vertex surface; IDs matching the MaaS pattern — including the `xai`/`grok` family in addition to `ai21`, `codellama`, `codestral`, `deepseek`, `jamba`, `llama`/`meta`, `mistral`, and `qwen` — route to the OpenAI-compatible MaaS surface; everything else defaults to native Gemini/Gemma. The Claude-on-Vertex bridge neutralizes any ambient `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` around the synchronous `AnthropicVertex` constructor so a stray native Anthropic key cannot clobber the Google OAuth token, and the MaaS surface injects a fresh ADC bearer token per request via a `fetch` wrapper so long sessions survive token expiry while `createModel` stays synchronous.

## Building the agent graph

`createOpenWikiAgentGraph` constructs the DeepAgent from the initialized model. It creates an `OpenWikiLocalShellBackend` rooted at the run cwd (with `docsOnly` enabled for every command except chat), wraps it in a composite backend that adds fixed virtual mounts, and passes the middleware pipeline, connector tools, filesystem permissions, and command-specific system prompt to `createDeepAgent`. Before assembling the middleware it also resolves three pieces of localized runtime state: a translation plan (`resolveTranslationPlan`, defined for `update` runs only), the localized index heading labels (`resolveIndexLabels`) used by the deterministic directory indexes, and the localized fallback `conceptType` stamped on pages the OKF pass has to repair — both label maps fall back to English for languages not in the static tables.

The composite backend (`createAgentBackend`) mounts two additional read-only virtual filesystems alongside the wiki backend: `/conversation_history/` for DeepAgents' history offload and `/skills/` for the bundled skills. A shared filesystem permission set additionally denies writes under both `/skills/**` and the conversation-history mount, and the composite backend converts a known upstream broad-glob recursion overflow into a bounded, model-facing "narrow your search" error instead of crashing the run.

The middleware array is assembled conditionally. Personal (`local-wiki`) runs mount a filesystem middleware first — `createFilesystemMiddleware` over the composite backend with `AGENT_FILESYSTEM_PERMISSIONS` and the six `ls`/`read_file`/`glob`/`grep`/`write_file`/`edit_file` tools — because personal runs expose no shell tool regardless of command. Chat runs then mount nothing else. Non-chat runs append the optional translation middleware (when a plan resolved) followed by the OKF index middleware.

```mermaid
sequenceDiagram
  participant Opts as Graph options
  participant Wiki as OpenWikiLocalShellBackend
  participant Composite as createAgentBackend
  participant DA as createDeepAgent
  Opts->>Wiki: new backend docsOnly openWikiIgnore outputMode
  Wiki->>Composite: createAgentBackend mounts history and skills
  Opts->>Opts: resolveTranslationPlan update only
  Opts->>Opts: resolveIndexLabels and resolveConceptTypeLabel
  Opts->>DA: model, connector tools, backend, permissions, systemPrompt
  alt local-wiki mode
    DA->>DA: mount createFilesystemMiddleware six tools
  end
  alt non-chat and translation resolved
    DA->>DA: mount createWikiTranslationMiddleware
  end
  alt non-chat
    DA->>DA: mount createOpenWikiIndexMiddleware
  end
  DA-->>Opts: agent graph
```

Agent graph creation: backend and composite assembly, localized runtime state resolution, and the conditional middleware stack passed to `createDeepAgent`.

The agent is streamed with `subgraphs: true`. Stream mode is normally `messages` + `tools`, but the `openai-compatible` provider defaults to the safer `updates` + `tools` mode because arbitrary endpoints (e.g. GLM emitting reasoning deltas before the first assistant delta) can aggregate to a chunk the agent loop rejects; a known-good endpoint can opt back into `messages` mode with `OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES`. Regardless of mode, every raw LangGraph chunk emitted by `agent.stream` is reduced to a display event by the stream parsing pipeline described next.

## Stream parsing pipeline

The stream-consumption loop iterates `agent.stream` and hands each chunk to `parseAgentStreamChunk`, which returns an `OpenWikiRunEvent` (forwarded to the caller's `onEvent`) or `null` (logged as an unhandled chunk shape in debug, capped at three samples so a noisy provider cannot flood the log). Three runtime event types are produced: `text` (assistant prose), `tool_start`/`tool_end` (tool lifecycle), and `debug`.

`parseAgentStreamChunk` first validates the chunk is a three-tuple `[namespace, mode, payload]` where `namespace` is a string array and `mode` is one of `messages`, `tools`, or `updates`; anything else is rejected as `null`. It then dispatches on mode:

- **`tools`** delegates to `parseToolStreamEvent`, which normalizes the LangGraph tool lifecycle events `on_tool_start`, `on_tool_end`, and `on_tool_error` into `tool_start` and `tool_end` events. The tool-call display string is built from the tool name and sanitized input (`execute` is renamed `Execute`), and a tool-end carries a `finished` or `error` status keyed by the tool call id.
- **`updates`** delegates to `parseUpdatesChunk`. This is the default mode for `openai-compatible` providers. LangGraph `updates` chunks carry a per-node state diff (`{ nodeName: { messages: [...] }, ... }`) rather than raw message tokens, so `parseUpdatesChunk` iterates the node outputs and returns the first non-empty assistant text extracted from any node's messages via `extractMessageText`. Without this handler, plain-text replies from openai-compatible endpoints are silently dropped and the TUI shows no assistant output.
- **`messages`** (the default for every provider except `openai-compatible`) extracts assistant text directly from the message content blocks via `extractMessageText`.

Both `messages` and `updates` paths tag the resulting `text` event with a `source` computed by `getStreamSource(namespace)`. DeepAgents wraps the primary model call in a single top-level `model_request:` namespace; a namespace that is exactly one element starting with `model_request:` is classified `main` (the assistant output that belongs in the transcript). A deeper namespace — a nested `task`/subgraph namespace — is classified `subgraph` (prose that should stay hidden from the main transcript), and an empty namespace falls back to `main`. This is how assistant text emitted from a top-level model-request stream is rendered as the main conversation while nested subgraph output is kept out of it.

`extractMessageText` is a recursive, cycle-guarded walker that extracts text from the many shapes LangChain/LangGraph payloads can take: message tuples `[message, metadata]`, `chunk`/`message` wrappers, serialized message records (`kwargs`/`lc_kwargs`/`generations`), and content arrays. It only reads records whose role is `ai`/`assistant` (or untyped), skipping `human`/`system`/`tool` messages so user input and tool results are never echoed as assistant text.

The content-block redaction layer is `extractContentBlockText`. Before returning any text from a content block, it checks the block's `type`: a type whose string includes `tool`, `reasoning`, `file`, or `image` is suppressed (returns an empty string). This ensures base64 `file`, `input_file`, `image`, and `image_url` payloads never reach the terminal, while adjacent `text` blocks in the same chunk stream through normally. A block that survives the type check yields text from its `text`/`content`/`output_text` field, recursing into `fields` (block deltas) and `delta` (content deltas such as `text-delta` and `block-delta`) as needed.

```mermaid
flowchart TD
  Chunk["agent.stream chunk"] --> Valid{"isAgentStreamChunk: tuple namespace, mode, payload"}
  Valid -->|no| Null1["return null, debug-log shape"]
  Valid -->|yes| Mode{"mode"}
  Mode -->|tools| Tool["parseToolStreamEvent: on_tool_start/end/error"]
  Mode -->|updates| Updates["parseUpdatesChunk: iterate node state diff"]
  Mode -->|messages| Msg["extractMessageText from payload"]
  Updates --> Extract["extractMessageText from first node with text"]
  Tool --> ToolEvt["tool_start or tool_end event"]
  Extract --> Source["getStreamSource: main vs subgraph"]
  Msg --> Source
  Source --> TextEvt["text event with source tag"]
  Null1 --> Forward["onEvent or skipped"]
  ToolEvt --> Forward
  TextEvt --> Forward
```

Stream-chunk classification by mode and namespace, reducing each raw LangGraph chunk to a display event or null.

## The native repository runner

Repository `init`/`update` runs do not use the shared DeepAgent graph. `runOpenWikiAgent` builds the model directly from `resolveRunConfig` and hands it to `runNativeRepositoryGeneration`, which drives the durable repository lifecycle with its own planner and page workers. The model is built once and reused across every worker, but no repository-generation checkpointer or worker state survives beyond the durable core — each worker is a fresh, bounded agent.

`runNativeRepositoryGeneration` begins (or reconstructs) the durable run via `beginRepositoryRun`. A strict preflight that proves an update needs no work returns `{ skipped: true }` before any model is invoked. Otherwise the run proceeds in order: a planning phase (only when the run is in `planning`), then `runPendingPageAgents` drains the persisted page queue, then `finishRepositoryRun` finalizes. If the repository source changed while OpenWiki was running, the wiki is finalized without advancing its source checkpoint and the user is told to run `--update` to reconcile.

### LangSmith trace thread grouping

Both the planner and every page worker stream under one shared LangSmith thread per repository run, so their otherwise-independent traces group together in LangSmith as one planner plus one worker per page. The thread id is resolved once by `resolveTraceThreadId(run.state.runId)` and threaded into every `agent.stream` call as `configurable.thread_id`; LangGraph copies that field into each run's metadata, which is what LangSmith groups a thread by.

`resolveTraceThreadId` returns the trimmed `OPENWIKI_TRACE_THREAD_ID` environment variable when it is set and non-empty, otherwise the durable `run.state.runId` — so a CI run can name the thread after the change that caused it while a normal run groups under its stable run id (which survives a resume). An empty or whitespace-only override falls back to the run id. The shared thread id is safe to pass to concurrent page workers only because repository workers have no checkpointer: with no persisted state keyed by `thread_id`, the workers cannot collide on or clobber one another's checkpoint, so the thread id serves purely as a grouping label.

Each agent is also given a distinct trace name so the grouped thread is readable. The planner is built with `name: PLANNER_AGENT_NAME` (the constant `"planning agent"`), and each page worker with `name: workerAgentName(job.path)` — `"worker agent: <page>"` where `<page>` is the canonical path with the `/openwiki/` prefix and `.md` suffix stripped. Passed as the DeepAgent `name`, these replace the graph default name (`"LangGraph"`) so a run's thread reads as one planner followed by one worker per page.

```mermaid
sequenceDiagram
  participant Run as runNativeRepositoryGeneration
  participant Resolve as resolveTraceThreadId
  participant Planner as runPlanningAgent
  participant Stream as streamWorkerTools
  participant Worker as runPageAgent
  Run->>Resolve: resolveTraceThreadId run.state.runId
  Resolve-->>Run: traceThreadId
  Run->>Planner: name planning agent
  Planner->>Stream: agent.stream configurable thread_id
  loop each page job
    Run->>Worker: name worker agent page
    Worker->>Stream: agent.stream configurable thread_id
  end
```
The shared trace thread id threads through the planner and every page worker's `agent.stream` call, grouping their traces into one LangSmith thread.

### The planner worker

When the run is in the `planning` phase, `runPlanningAgent` builds one fresh, read-only DeepAgent whose sole completion action is `submit_plan`. The planner's filesystem surface is the small `RESEARCH_TOOLS` set — `read_file`, `ls`, `glob`, `grep` — exposed via `createFilesystemMiddleware`, and its `OpenWikiLocalShellBackend` is constructed with an empty `writableWikiPages` allowlist so it cannot write anything. Its middleware stack is, in order: `createFilesystemMiddleware`, a `toolCallLimitMiddleware` cap on `submit_plan` (`MAX_SUBMISSIONS_PER_WORKER` = 5, so a model that resubmits a rejected payload repeatedly fails the planner rather than looping), `createWorkerToolCallRecoveryMiddleware("submit_plan", () => !submitted)`, the transcript-bounding middleware (only when `maxInputTokens` is configured), and `NO_DELEGATION_MIDDLEWARE`. It is built with `name: PLANNER_AGENT_NAME` (`"planning agent"`).

`submit_plan` validates the model's plan against `PlanSchema` (an array of page specs each with `path`/`title`/`purpose` plus optional `seedPaths`/`relatedPages`/`instructions`, and an optional `deletePages` list) and persists it durably through `submitRepositoryPlan`. A rejected `invalid_input` submission is turned into a correctable `ToolMessage` so the worker can correct and retry rather than failing the run; a later `invalid_state` rejection after a plan is already installed is likewise converted to a "do not call submit_plan again" `ToolMessage`; any other throw propagates. The planner is streamed with the single instruction `"Plan this repository wiki now."` under the shared `configurable.thread_id`, and if it exits without having called `submit_plan` the runner throws — planning cannot complete by narration.

### The page-worker pool

Each page is documented by its own fresh agent via `runPendingPageAgents`, which runs up to `pageConcurrency` workers at a time over the persisted page-job queue. The pool is process-local bookkeeping (not durable): a `claimed` set of job ids, a serialized `acquiring` promise so two loops never select the same job, an `inFlight` list of pages being written, a live `size` that can shrink, a single `fatal` slot, and a `skipped` snapshot list. Every worker in the pool streams under the same shared `configurable.thread_id` resolved at the start of the run, so their concurrent traces group into the one LangSmith thread described above.

Every page except `/openwiki/quickstart.md` is documented first. With a single worker the queue order already places quickstart last; with several workers quickstart is explicitly held back until every other page has finished, so its task-routing map links to pages that already exist. A fatal submission error stops new work, lets in-flight workers submit or skip, and is rethrown before `finish` so the run never finalizes with pending jobs.

Each worker loop waits a per-slot `workerStartStaggerMs` (default 1,000 ms, ignored for a single worker) before its first job so the opening model requests of concurrent workers do not hit the provider at the same instant. A worker that skips a page on a provider rate limit lowers the live `size` by one, never below 1, and reports the reduction to the user; `isRateLimitError` recognizes HTTP 429 and rate-limit messages along `cause` chains. When the first pass ends with no fatal error and a held-back quickstart remains, a final single-worker pass documents it.

### Page workers

`runPageAgent` drives one page job with a retry-before-skip loop. It captures a pre-run snapshot, then runs up to `PAGE_WORKER_ATTEMPT_LIMIT` (2) fresh worker attempts via `runPageWorkerAttempt`. Each attempt builds a fresh worker bounded to exactly its assigned page job: its backend is scoped with `writableWikiPages: [job.path]`, so the worker can write only its own page, and it is built with `name: workerAgentName(job.path)` (`"worker agent: <page>"`). Its tool surface is `PAGE_FILESYSTEM_TOOLS` — the planner's four read tools plus `write_file` and `edit_file` — plus two completion tools:

- `submit_page` completes the page after it is written. It accepts sparse Claim reconciliation (`confirmedClaimIds`, `claims`, `retractedClaimIds`) against `ClaimReconciliationSchema` and forwards them to `submitRepositoryPage`; other current Claims are retained automatically. An `invalid_input` rejection becomes a correctable `ToolMessage`; any other throw marks the submission fatal (`fatalSubmissionFailure`). It can be called at most once per worker attempt.
- `inspect_claims` returns the page's complete current Claim set, for use only before intentionally revising or removing otherwise-current content; ordinary focused updates should not call it.
- `submit_plan` is named in the worker tool allowlist (`WORKER_TOOL_NAMES`) for event classification but is not contributed to page workers — only the planner owns planning.

The worker's middleware stack is, in order, `createFilesystemMiddleware` (over `PAGE_FILESYSTEM_TOOLS`), a `toolCallLimitMiddleware` cap on `submit_page` (same `MAX_SUBMISSIONS_PER_WORKER` = 5), `createWorkerToolCallRecoveryMiddleware("submit_page", (response) => !submitted && !response.text.trim())`, the transcript-bounding middleware (only when `maxInputTokens` is configured), the page model-call budget middleware (`budget.pageMiddleware(() => submitted, job.seedPaths)`), and `NO_DELEGATION_MIDDLEWARE`, which filters out the general-purpose `task` tool that DeepAgents contributes even when `subagents` is empty, so repository workers are deliberately non-delegating. `coerceRepositoryWorkerModelResponse` (invoked inside `NO_DELEGATION_MIDDLEWARE`'s `wrapModelCall`) normalizes provider-streaming aggregates that arrived without `role: "assistant"` (for example reasoning-only first deltas) into proper `AIMessage`/`AIMessageChunk` so LangChain's `wrapModelCall` validator accepts them.

A worker attempt that throws after submitting counts as submitted. If an attempt exits without submitting on a non-fatal error, `runPageAgent` restores the page and its Claims to the pre-run snapshot via `restoreRepositoryPage` and retries (so both attempts start from the same state), unless the attempt limit is already reached or the error is a provider rate limit — a rate limit is surfaced to the pool immediately rather than retried at once, because the provider is asking for less traffic. An attempt that exhausts its per-page model-call budget (see below) reports the limit and skips like a non-fatal error rather than looping indefinitely. Only after the attempts are exhausted does `runPageAgent` call `skipRepositoryPage`, record the page as skipped (to be reconsidered on the next update), and emit a deferred-page warning. A fatal submission failure is not retried — the store itself is refusing, so a second attempt would fail the same way — and the thrown error propagates to the pool's `fatal` slot. The worker is streamed by `streamWorkerTools`, which streams only bounded tool lifecycle events — narration is never surfaced — and threads the shared trace thread id into its `agent.stream` call's `configurable.thread_id`; `parseWorkerToolEvent` forwards `tool_start`/`tool_end` only for the approved worker tools (those in `WORKER_TOOL_NAMES`), tagging the page onto each event. `streamWorkerTools` also registers the attempt's `PageModelCallBudget` as a LangChain callback so every model start (including in-turn recovery and DeepAgents' own summarization calls) is counted.

### The page model-call budget

A page worker can otherwise spend many model calls researching before it writes anything, so each page worker attempt is bounded by a `PageModelCallBudget`. The budget starts at `maxPageModelCalls`, resolved once for the run from `OPENWIKI_MAX_PAGE_MODEL_CALLS` (`resolveMaxPageModelCalls`, default `DEFAULT_MAX_PAGE_MODEL_CALLS` = 100). It is a `BaseCallbackHandler` whose `handleChatModelStart` decrements the remaining count and throws once it reaches zero, so the run never burns provider calls on a looping worker. The handler is registered as a callback on the worker's `agent.stream` (it uses `ignoreChain`/`ignoreAgent` so it counts only real model starts, including in-turn recovery retries and DeepAgents' own summarization calls, not nested graph bookkeeping), and its exhaustion flips a flag the attempt reads to report the limit before skipping.

`budget.pageMiddleware(() => submitted, job.seedPaths)` returns the `OpenWikiPageCallBudget` middleware that does the actual steering. It receives the page's seed paths so it can both steer stalled research and gate submission on seed coverage. Its `wrapToolCall` intercepts read tools (`read_file`, `ls`, `glob`, `grep`) to enforce two research guards: it skips a *duplicate* lookup (same tool name and sorted arguments) by returning a "reuse the earlier result" error instead of re-running the tool, and it tracks the recent research keys (up to `researchLimit` = min(12, ceil(limit/2))) to flag a worker that repeats the same lookup three or more times. Every successful `read_file` records its normalized `file_path` in a `readPaths` set, which feeds the seed-coverage gate below. A successful write/edit — recognized via the `openwikiMutationPath` metadata the docs-only backend stamps on every mutation — resets the research tracker and the duplicate-lookup cache, so a worker that keeps writing is never throttled; it also forgets any lookup whose result was trimmed out of the transcript (so a cache entry is dropped once its backing `ToolMessage` is no longer visible, rather than rejecting a legitimate re-read).

The seed-coverage gate runs once, on the first `submit_page` call that arrives before any tool restriction is active and while more than ten calls remain. It compares `readPaths` against `job.seedPaths` (a seed counts as read if its normalized path was read directly or is a parent of a read path) and, if any seed path was never read, rejects the submission with an `invalid_input` `ToolMessage` listing the unread paths and instructing the worker to "cover these seed paths or state why they are irrelevant to this page, then call submit_page again." The gate is a `submit_page` rejection (not a fatal failure), so the worker can correct and resubmit; it fires at most once per attempt (`checkedCoverage`).

Its `wrapModelCall` phases the worker toward submission as the budget runs down. Until the page has been written, once no more than half the budget remains it restricts the model-facing tool set to `DRAFT_PAGE_TOOLS` (`read_file`, `write_file`, `edit_file`, `inspect_claims`, `submit_page`) so broad `ls`/`glob`/`grep` discovery is disabled; at a quarter of the budget it narrows further to `FINISH_PAGE_TOOLS` (`write_file`, `edit_file`, `inspect_claims`, `submit_page`) so even reads are disabled and the worker must finish from verified evidence. At the same time it appends a research or drafting reminder to the request: a "stop searching and submit now" reminder when five or fewer calls remain, a "you are repeating the same search or read / researching without writing" reminder when the research tracker fires (adding, when the research limit is reached and no tool set is yet restricted, a nudge to write what it has verified and continue with the next uncovered seed path or gap), and a tool-set-specific note explaining that broad searches or reads are disabled. Once `submit_page` has been accepted, `submitted` is true and the middleware forwards the request unchanged — the page is done. If the budget is exhausted the handler throws and the attempt is caught as a budget-exhausted skip (the page is restored and reconsidered on the next update), never a fatal run failure.

```mermaid
stateDiagram-v2
  [*] --> Research: budget starts at maxPageModelCalls
  Research --> Draft: wrote no page and remaining <= limit/2
  Draft --> Finish: remaining <= limit/4
  Research --> Research: write resets tracker
  Draft --> Draft: further writes keep tools open
  Finish --> Finish: only write/edit/inspect/submit allowed
  Research --> Submitted: submit_page accepted
  Draft --> Submitted: submit_page accepted
  Finish --> Submitted: submit_page accepted
  Research --> Exhausted: remaining reaches 0
  Draft --> Exhausted: remaining reaches 0
  Finish --> Exhausted: remaining reaches 0
  Exhausted --> [*]: attempt skips, page restored
  Submitted --> [*]: attempt succeeds
  note right of Research: first submit_page gates seed coverage
  note right of Research: unread seedPaths rejected as invalid_input
```

Page model-call budget state transitions: the worker is steered from open research to drafting to finish-only tool sets as the call budget runs down, then to submission or an exhausted skip; the first submission is gated on having read every seed path.

### Repository worker middleware

Planner and page workers share the same ordered middleware stack; only the completion tool and the filesystem tool set differ. The order is significant because each layer assumes the prior one has already normalized the request or response it inspects:

```mermaid
flowchart TD
  FS["createFilesystemMiddleware (read tools / page tools)"] --> Limit["toolCallLimitMiddleware (submit_plan / submit_page)"]
  Limit --> Recovery["createWorkerToolCallRecoveryMiddleware (submit_plan / submit_page)"]
  Recovery --> Bound["createTranscriptBoundingMiddleware (only when maxInputTokens set)"]
  Bound --> Budget["PageModelCallBudget.pageMiddleware (page workers only)"]
  Budget --> NoDelegation["NO_DELEGATION_MIDDLEWARE (filter task, coerce roleless response)"]
  NoDelegation --> Model["provider model call"]
```

Repository worker middleware ordering. Each box runs inside the next one's `wrapModelCall`, so the recovery middleware sees tool-call output after the submission limit has run, the budget middleware steers the tool set before `NO_DELEGATION_MIDDLEWARE` filters delegation, and `NO_DELEGATION_MIDDLEWARE` coerces roleless responses before its `task`-filter result is returned. The budget middleware is mounted only on page workers; the planner omits it.

- **`createFilesystemMiddleware`** contributes the bounded filesystem tools and the shared `AGENT_FILESYSTEM_PERMISSIONS` (which deny writes under `/skills/**` and the conversation-history mount).
- **`toolCallLimitMiddleware`** (`MAX_SUBMISSIONS_PER_WORKER` = 5) caps the completion tool so a model that resubmits a rejected payload repeatedly fails the worker instead of looping; it exits with `error` behavior so the worker fails rather than silently finishing.
- **`createWorkerToolCallRecoveryMiddleware`** recovers a worker turn that would otherwise exit silently before the completion tool succeeds. Without it, LangGraph's default router treats an empty `tool_calls` array as a finished turn. It takes a `needsReminder` callback — `() => !submitted` for the planner (any turn without a submission needs a reminder), and `(response) => !submitted && !response.text.trim()` for page workers (a turn is only "ended without completion" when it has no submission and no non-empty text). It inspects each model response for three failure modes — the turn ended in plain text before the completion tool was accepted (`endedWithoutCompletion`), the response stopped at the output-token limit before completing a valid tool call (`hitOutputLimit`), or the response carried only unparseable tool calls with no valid ones — and retries in place up to `MAX_INCOMPLETE_TOOL_CALL_RETRIES` = 2 times by appending a concise correction `HumanMessage` (never echoing truncated arguments) and re-invoking the model. The planner's plain-text reminder tells it to call `submit_plan` now; an output-limit stop is told to keep reasoning brief and submit a more concise plan or page payload (and, for page workers, to consider raising `OPENWIKI_MAX_OUTPUT_TOKENS` if it keeps happening); an unparseable tool call is told to retry with a single valid JSON tool call. If retries are exhausted the middleware throws a descriptive error so the worker is skipped (or the planner fails) rather than finalizing with no submission.
- **`createTranscriptBoundingMiddleware`** (only when `maxInputTokens` is configured, i.e. `OPENWIKI_MAX_INPUT_TOKENS` is set) fits a worker's transcript within an estimated prompt budget before it is sent to the provider. `boundTranscriptMessages` estimates the prompt size in characters (`maxInputTokens * 4`, plus the system prompt length) and, when it exceeds the budget, cuts earlier tool results oldest-first in batches down to half the budget (`CUT_TARGET_BUDGET_SHARE` = 0.5) rather than one result per over-budget turn, each cut truncating a result to `DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT` = 2,000 characters with an omission notice. Tool results after the latest assistant message belong to the current turn and are never cut. Because the transcript is replayed request by request and a cut result is cut identically on every later turn, most turns resend the previous prompt unchanged (the cut set only extends forward once a turn finally crosses the budget), which preserves provider prompt caching. The middleware only shortens the request it forwards; stored agent state keeps every tool result in full. When `maxInputTokens` is unset, `transcriptBoundingMiddleware` returns no middleware so a worker keeps every earlier tool result by default.
- **`PageModelCallBudget.pageMiddleware`** (page workers only) bounds a page worker to a per-page model-call budget and steers it toward submission as the budget runs down; see [The page model-call budget](#the-page-model-call-budget) above.
- **`NO_DELEGATION_MIDDLEWARE`** runs last. Its `wrapModelCall` filters the general-purpose `task` tool out of the model-facing tool list (DeepAgents 1.12+ adds it even with empty `subagents`) so repository workers are deliberately non-delegating, then calls `coerceRepositoryWorkerModelResponse` on the response. `coerceRepositoryWorkerModelResponse` preserves assistant responses whose `role` is missing — OpenAI-compatible SSE streams (e.g. GLM emitting reasoning-only first deltas) can aggregate to a `ChatMessage`/`ChatMessageChunk` with no `role` field. It treats a missing role as an assistant response (`isGenericAssistantModelResponse`), parses the raw `additional_kwargs.tool_calls` (parsing `AIMessage`/`AIMessageChunk` tool-call fields from the raw OpenAI shape via `parseRawOpenAiToolCalls`/`collapseToolCallChunks`), and returns a proper `AIMessage`/`AIMessageChunk` so LangChain's `wrapModelCall` validator accepts it and the run retains streamed text and tool calls instead of failing.

## The host-driven session manager

The same repository lifecycle is also exposed to external coding agents over MCP. `HostSessionManager` is a thin, rootless single-run adapter over the same transport-neutral lifecycle core (`beginRepositoryRun`/`submitRepositoryPlan`/`nextRepositoryPage`/`inspectRepositoryPageClaims`/`submitRepositoryPage`/`finishRepositoryRun`) that the native runner uses directly. It does not build a model or agent: the host (an external agent) owns planning and page authoring, and OpenWiki owns the durable lifecycle.

`HostSessionManager.create` validates a stable lowercase host identity (and an optional producer actor) and returns an empty adapter. Its `tools()` method returns read-only retrieval tools (from `createRetrievalTools`: `openwiki_list_workspaces`, `openwiki_list_wikis`, `openwiki_search`, `openwiki_read`) followed by exactly the six OpenWiki 0.5 lifecycle MCP tools in order — `openwiki_begin`, `openwiki_submit_plan`, `openwiki_next_page`, `openwiki_inspect_page_claims`, `openwiki_submit_page`, `openwiki_finish` — each with a Zod-validated input schema and a handler that parses input and dispatches to the matching adapter method. The adapter serializes operations with a single `operationInProgress` guard (concurrent operations fail with `invalid_state`), holds the active run in a process-local slot keyed by durable run id, and maps `RepositoryRunError` codes to stable `HostIntegrationError` codes at its boundary. The `begin` result is bounded by `toHostActiveBeginView`: the top-level `changedPaths` and per-window path lists are capped (`HOST_BEGIN_PATH_LIMIT` = 200, split evenly across update windows) and the `claimIssues` list is capped (`HOST_BEGIN_CLAIM_ISSUE_LIMIT` = 50), but the exact `changedPathCount`, per-window `changedPathCount`, and `claimIssueCount` totals are preserved and `claimIssuePages` names every page with an issue, so the host loses no required work — omitted paths come from its own Git and each page's Claims come back from `openwiki_next_page`. The stdio MCP server (`runOpenWikiMcp`) constructs one `HostSessionManager` and serves its tools over a `StdioServerTransport`.

The two surfaces share the lifecycle core but differ in who drives the model: the native runner builds the model and runs its own planner and page workers inside the process, while the host session manager hands the six tools to an external agent and only manages the durable run state.

```mermaid
flowchart TD
  Begin["openwiki_begin / beginRepositoryRun"] --> Plan["openwiki_submit_plan / submitRepositoryPlan"]
  Plan --> Next["openwiki_next_page / nextRepositoryPage"]
  Next --> Inspect["openwiki_inspect_page_claims / inspectRepositoryPageClaims"]
  Inspect --> Page["openwiki_submit_page / submitRepositoryPage"]
  Page --> Next
  Page --> Finish["openwiki_finish / finishRepositoryRun"]
```

The six lifecycle tools exposed by the host session manager (preceded by read-only retrieval tools) map one-to-one onto the durable core the native runner calls directly.

## The docs-only filesystem backend

`OpenWikiLocalShellBackend` extends the DeepAgents `LocalShellBackend` and layers five independent security boundaries on top, all enforced after canonicalizing paths so `..` traversal cannot escape:

1. **Shell confinement.** The upstream `LocalShellBackend` runs `execute` directly on the host, so its `rootDir`/`virtualMode` options do not confine shell. In repository mode `execute` is therefore restricted to a small fully-anchored allowlist (`pwd`, `git rev-parse HEAD`) — a deliberate allowlist, not a denylist, because variable expansion, command substitution, `find -exec`, and `cd` + relative paths all defeat naive command scanning. Each entry is anchored `^...$` so it cannot be prefixed or chained with a second command; anything else is refused and the agent is steered to the gated filesystem tools (and, when `.openwikiignore` is active, reminded that ignore rules are enforced there too).
2. **`.openwikiignore` exclusion.** Reads/writes/edits of an ignored path are hard-denied with an error; discovery tools (`ls`/`glob`/`grep`) silently drop ignored entries; and uploads/downloads reject ignored paths.
3. **Docs-only confinement.** In repository mode with `docsOnly` set, writes, edits, and deletes are refused unless the canonicalized path is under the `openwiki/` tree; `local-wiki` mode relaxes this. An optional `writableWikiPages` allowlist can further scope a worker to a specific set of pages — the native planner uses an empty allowlist (read-only), and each native page worker is scoped to exactly its own page.
4. **Claims ownership.** Repository `openwiki/.claims` state is hidden from generic filesystem discovery and read/write tools, and is also refused when a shell command references it, because those sidecars are owned by OpenWiki's own persistence layer, not the agent.
5. **Personal-mode shell denial.** In `local-wiki` mode shell `execute` is always denied — including delegated or stale tool calls — because personal agents consume untrusted connector content; the agent is steered to wiki filesystem tools and `openwiki_read_raw_item` for connector evidence.

The backend also refuses unbounded root globs and globs that target `.git` metadata, steering the agent toward `ls` at the root followed by targeted searches. The composite backend (`OpenWikiCompositeBackend`) adds a further guard against an unpatched picomatch denial of service: its `glob` and `grep` overrides run `globPatternError` before routing to the dependency matcher, rejecting any pattern containing unescaped parentheses (`()`), and `grep` additionally validates its `glob` file filter. The rejected error returns a model-facing instruction to retry with simple wildcards or separate searches; literal grep queries are unchanged. The `glob` override also continues to translate DeepAgents' recoverable broad-glob recursion overflow (`Maximum call stack size exceeded`) into a bounded "narrow your search" error instead of crashing the run. Every successful write/edit/delete records the mutated path in the tool-result metadata (`openwikiMutationPath`) so downstream validation knows which page changed.

These boundaries exist because the agent may be prompt-injected via untrusted repository content, so they are treated as security controls rather than mere conveniences.

## The middleware pipeline

Chat runs use no generation middleware. `createOpenWikiAgentGraph` mounts, in order:

0. **Filesystem middleware** (personal `local-wiki` mode only). Personal runs have no shell tool regardless of command, so `createFilesystemMiddleware` is mounted over the composite backend with `AGENT_FILESYSTEM_PERMISSIONS` and the six filesystem tools (`ls`, `read_file`, `glob`, `grep`, `write_file`, `edit_file`). Repository runs do not mount this — they rely on the native page-job runner's own tool surface.
1. **Translation middleware** (updates only, and only when a translation plan is resolved). Its `beforeAgent` hook brings every existing page into the run's target language before the agent starts, so an incremental update never leaves a mix of old and new language. `resolveTranslationPlan` returns a plan for every `update`: a real language switch (different primary subtag) retranslates every page, while a plain update only retries pages a prior run marked `openwiki_translation_pending`, and a sweep with nothing to do makes zero model calls. A single page's failure never aborts the run — the page keeps its previous language, is stamped pending for the next update, and the failure is reported through a sanitized warning sink. Translation model calls are tagged `langsmith:nostream` so their raw Markdown stays out of the token stream; one status line is shown instead.
2. **OKF index middleware** (always, for non-chat runs). Its `beforeAgent` hook migrates existing pages to valid OKF front matter and snapshots their bodies; its `wrapToolCall` decorates successful write/edit results with a front-matter warning without catching tool throws (LangChain's tool node already converts a thrown tool error into a recoverable `ToolMessage`, so catching and rethrowing here would make every recoverable tool error fatal); and its `afterAgent` hook runs the deterministic wiki finalizer (`finalizeWikiArtifacts` in [wiki-finalizer.ts](../../src/agent/wiki-finalizer.ts)) in order: Mermaid fence validation, index synchronization, repository-only link normalization (`normalizeRepositoryWikiLinks` rewrites repository-root Markdown destinations to wiki-relative paths), broken-link validation (`validateWikiInternalLinks` stamps broken internal links in place rather than failing the run), optional Claims-source synchronization, and `generated` provenance stamping on every new or changed page using the single run timestamp threaded through the run. A deferred `claimSources` projection supplied by a repository Claims runtime is read only during finalization, so it reflects every mutation accepted during the run. [wiki-link-validator.ts](../../src/agent/wiki-link-validator.ts) implements the link normalization and validation passes: it collects Markdown pages under the wiki root, rewrites absolute repository paths to wiki-relative links right-to-left so earlier offsets stay valid, and validates relative links and GitHub-style heading anchors, stamping any broken link with an HTML comment so a later update run can find and repair it inline.

Both middleware hooks operate purely on file text read and written through the sandboxed docs-only backend; model output is never executed.

## Run lifecycle, persistence, and the crash guard

`runOpenWikiAgentCore` builds the run context and a pre-run content snapshot, instantiates the model and a SQLite checkpointer keyed to a thread id, and streams the graph while forwarding parsed events to the caller. Around the stream-consumption window it calls `registerActiveRun` / `clearActiveRun` so the run is attributable if it dies.

On success it persists run metadata as `complete` (skipping the write when content is unchanged, or always for chat) and locks down a persistent checkpoint file. If the stream throws, it persists metadata as `interrupted` — best-effort, swallowing persistence errors so the original run error propagates — so the next scheduled update does not no-op against a possibly partial wiki.

The crash guard is the last-resort boundary for failures that escape every `catch`. `installCrashGuard` registers idempotent `unhandledRejection` and `uncaughtException` handlers once at startup. `handleFatal` claims the single registered active run synchronously before any `await` — making the claim atomic against a burst of rejections so one crash produces one record, not hundreds — then best-effort records the crash as a telemetry failure, stamps the run `interrupted`, prints the raw error to the user's stderr, and exits non-zero. OpenWiki runs one run per process, so a single module-level active-run slot is sufficient.
