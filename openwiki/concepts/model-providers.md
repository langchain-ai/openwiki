---
type: reference
title: Model Providers and Credentials
description: Reference for OpenWiki's supported model providers (API keys, ChatGPT OAuth, Vertex ADC, AWS SDK, external CLI, the IBM Bob Apikey adapter, Mistral, and Microsoft Entra ID for OpenAI-compatible gateways), their environment keys, base URLs, authentication methods, the reasoning-effort transports they support, OpenAI-compatible gateway behavior (roleless-stream recovery, fetch normalization, strict-tool-calling), and where credentials and OAuth tokens are persisted.
tags: [model-providers, credentials, oauth, authentication, configuration, env, reasoning, entra-id, mistral, openai-compatible, streaming]
sources:
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-f8b008ed89162a0e204fc02d
    resource: repo://src/agent/bob.ts
  - id: openwiki-source-049f71d42424ecd8987d5e9f
    resource: repo://src/agent/entra-auth.ts
  - id: openwiki-source-a953060a04ccefcf777de48e
    resource: repo://src/agent/index.ts
  - id: openwiki-source-91bd3ea533c00a8366f8d420
    resource: repo://src/agent/openai-chatgpt-oauth.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-06902db4574f065a9a6ad95d
    resource: repo://src/agent/vertex-surface.ts
  - id: openwiki-source-8a4d154074ac83bc638a4d89
    resource: repo://src/auth/external-cli-auth.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-c2770ac037a7f4b0116a0dc5
    resource: repo://src/config/env.ts
  - id: openwiki-source-f1dd0edb129e50f253618ff4
    resource: repo://src/config/reasoning.ts
  - id: openwiki-source-ebe194cbeaa2594a6699f9a1
    resource: repo://src/model-availability.ts
  - id: openwiki-source-c35800ddf00768a1fa848d13
    resource: repo://src/setup/credentials/persistence.ts
  - id: openwiki-source-7388b63c6f928737a7109779
    resource: repo://src/setup/credentials/steps.ts
  - id: openwiki-source-a302ab67124df4839d320111
    resource: repo://test/agent/bob.test.ts
  - id: openwiki-source-21fe6d4741a8225393c37599
    resource: repo://test/agent/create-model.test.ts
  - id: openwiki-source-b9187531311f2102b36a4bda
    resource: repo://test/agent/openai-compatible-tool-strictness.test.ts
  - id: openwiki-source-5fc87e9739dab52c4e447110
    resource: repo://test/config/constants.test.ts
  - id: openwiki-source-86214f8b91d98b12f472105f
    resource: repo://test/openai-compatible-responses.test.ts
  - id: openwiki-source-e7994f2fa6622122cd24d360
    resource: repo://test/openai-compatible-streaming.test.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
---

# Model Providers and Credentials

OpenWiki drives its agent through a pluggable set of LLM providers. A single
declarative registry — `PROVIDER_CONFIGS` in `src/config/constants.ts` — is the
source of truth for every provider's display label, model options, environment
keys, base URL, and authentication method. The agent's model factory
(`createModel` in `src/agent/index.ts`) consumes that registry to build the
right LangChain chat model, and all persisted credentials live in a single
`0600` file at `~/.openwiki/.env`. The LangChain runtime itself is pinned to
exact versions in `package.json` (`@langchain/core`, `@langchain/openai`,
`@langchain/anthropic`, `@langchain/aws`, `@langchain/google`,
`@langchain/openrouter`, `langchain`), so a model-class override like
`OpenAICompatibleCompletions` rests on a known base-class shape rather than a
floating peer range.

## Provider registry and selection

Each entry of `PROVIDER_CONFIGS` is keyed by an `OpenWikiProvider` and declares
how that provider is configured and authenticated. Helper accessors
(`getProviderConfig`, `getProviderApiKeyEnvKey`, `getProviderAuthMethod`,
`getProviderBaseUrlEnvKey`, `resolveProviderBaseUrl`, `resolveProviderRegion`,
`resolveProviderLocation`, and friends) read from this registry rather than
hardcoding provider knowledge elsewhere. Two transport-selecting accessors take a model ID in addition to the provider:
`providerUsesResponsesApi` (`true` for `openai`, the `gpt-5` pattern for
`copilot`, and the `OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API` flag for
`openai-compatible`) and `providerUsesStreaming` (forced on for `copilot` and
`bob`, the `OPENWIKI_OPENAI_COMPATIBLE_STREAMING` flag for `openai-compatible`,
off for every other provider). The two flags are independent axes:
`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API` selects the wire transport
(Responses API vs chat completions), while `OPENWIKI_OPENAI_COMPATIBLE_STREAMING`
selects whether the HTTP request itself is sent as SSE. A third,
`OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES`, controls the LangGraph stream
mode the run uses to surface events (see [OpenAI-compatible gateway handling](#openai-compatible-gateway-handling)).

The active provider is resolved by `resolveConfiguredProvider`: it prefers the
explicit `OPENWIKI_PROVIDER` value (normalized case-insensitively by
`normalizeProvider` / `isValidProvider`), and otherwise infers a provider from
whichever recognized API-key variable is present, finally falling back to
`DEFAULT_PROVIDER` (`"openai"`). The inference chain checks `OPENAI_API_KEY`,
`OPENAI_COMPATIBLE_API_KEY`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`,
`BASETEN_API_KEY`, `FIREWORKS_API_KEY`, `NEBIUS_API_KEY`, `NVIDIA_API_KEY`,
`MISTRAL_API_KEY`, then the Bedrock legacy access/secret pair, before the
`openai` default — so exporting any one of those keys selects its provider
without an explicit `OPENWIKI_PROVIDER`. The default model when none is configured is the
first model option of the default provider (`DEFAULT_MODEL_ID`).

### Environment keys by provider

| Provider (`OPENWIKI_PROVIDER`) | Label                         | Auth method   | Primary credential env key                  | Base URL / override key                                        |
| ------------------------------ | ----------------------------- | ------------- | ------------------------------------------- | -------------------------------------------------------------- |
| `openai`                       | OpenAI                        | api-key       | `OPENAI_API_KEY`                            | (SDK default) / `OPENAI_BASE_URL`                              |
| `openai-chatgpt`               | OpenAI (ChatGPT login)        | oauth         | `OPENAI_CHATGPT_ACCESS_TOKEN` (+ token set) | Codex backend (fixed)                                          |
| `anthropic`                    | Anthropic                     | api-key       | `ANTHROPIC_API_KEY`                         | (SDK default) / `ANTHROPIC_BASE_URL`                           |
| `bob`                          | IBM Bob                       | api-key       | `BOB_API_KEY`                               | `https://api.us-east.bob.ibm.com/inference/v1` / `BOB_BASE_URL` |
| `copilot`                      | GitHub Copilot                | external-cli  | `COPILOT_API_KEY`                           | `https://api.githubcopilot.com` / `COPILOT_BASE_URL`           |
| `gemini`                       | Gemini (AI Studio)            | api-key       | `GEMINI_API_KEY`                            | (SDK default)                                                  |
| `gemini-enterprise`            | Gemini Enterprise (Vertex AI) | ADC (keyless) | none — `GOOGLE_CLOUD_PROJECT`               | derived from project/location                                  |
| `openrouter`                   | OpenRouter                    | api-key       | `OPENROUTER_API_KEY`                        | `https://openrouter.ai/api/v1` / `OPENROUTER_BASE_URL`         |
| `openai-compatible`            | OpenAI-compatible             | api-key (or Entra ID) | `OPENAI_COMPATIBLE_API_KEY` (skipped in Entra mode) | required via `OPENAI_COMPATIBLE_BASE_URL`                      |
| `bedrock`                      | AWS Bedrock                   | aws-sdk       | `BEDROCK_AWS_ACCESS_KEY_ID` (legacy pair)   | AWS SDK credential chain                                       |
| `fireworks`                    | Fireworks                     | api-key       | `FIREWORKS_API_KEY`                         | `https://api.fireworks.ai/inference/v1` / `FIREWORKS_BASE_URL` |
| `baseten`                      | Baseten                       | api-key       | `BASETEN_API_KEY`                           | `https://inference.baseten.co/v1` / `BASETEN_BASE_URL`         |
| `nebius`                       | Nebius Token Factory          | api-key       | `NEBIUS_API_KEY`                            | `https://api.tokenfactory.nebius.com/v1/`                      |
| `nvidia`                       | NVIDIA NIM                    | api-key       | `NVIDIA_API_KEY`                            | `https://integrate.api.nvidia.com/v1` / `NVIDIA_BASE_URL`      |
| `mistral`                      | Mistral                       | api-key       | `MISTRAL_API_KEY`                           | `https://api.mistral.ai/v1` / `MISTRAL_BASE_URL`               |

`SELECTABLE_OPENWIKI_PROVIDERS` fixes the order these providers appear in the
setup wizard (`mistral` is last, after `nvidia`). The `bob` provider is the
(`"premium"`): `resolveModelId` returns it verbatim and skips model selection
entirely, so Bob's model step never appears in the wizard.

## Authentication methods

`ProviderAuthMethod` is one of `"api-key"`, `"oauth"`, `"aws-sdk"`, or
`"external-cli"`; a provider config omitting `authMethod` is implicitly
`"api-key"`. The method drives which setup step runs, which env keys are
required, and how `createModel` constructs the client. The `openai-compatible`
provider additionally exposes a runtime authentication mode
(`OpenAICompatibleAuthMode`, see below) that selects between a pasted API key and
Microsoft Entra ID without changing its `ProviderAuthMethod`.

### API key providers

Most providers just need a pasted secret persisted to their `*_API_KEY`
variable. `providerRequiresApiKey` is true when the method is `api-key` and an
`apiKeyEnvKey` exists — unless the `openai-compatible` provider has switched to
Entra ID mode, in which case it does not require a static key
(`providerUsesEntraId` gates `providerRequiresApiKey`). `getMissingProviderEnvKey`
reports the first required-but-unset variable so setup and startup can prompt for
it. `resolveProviderBaseUrl` prefers the provider's `baseUrlEnvKey` override over
the built-in `baseURL`, so self-hosted or proxied endpoints can be pointed at
without code changes. The `openai-compatible` provider has no default endpoint
and requires `OPENAI_COMPATIBLE_BASE_URL` (`requiresBaseUrl`); its base-URL
validation rejects a URL that already ends in `/chat/completions`, since the SDK
appends that path itself.

### Microsoft Entra ID (`openai-compatible` entra-id mode)

The `openai-compatible` provider can authenticate against Entra ID-secured
gateways (Azure OpenAI or a corporate LLM gateway) instead of using a pasted key.
`resolveOpenAICompatibleAuthMode` reads `OPENAI_COMPATIBLE_AUTH` and returns one
of two `OpenAICompatibleAuthMode` values: `"api-key"` (default, also when the
variable is blank) or `"entra-id"` (any other value fails closed with a
validation error). `providerUsesEntraId` is true only when the provider is
`openai-compatible` and the resolved mode is `"entra-id"`. In the setup wizard,
these same two modes are offered as labeled choices by
`OPENAI_COMPATIBLE_AUTH_OPTIONS` in `src/setup/credentials/constants.ts`
("API key" and "Microsoft Entra ID"); selecting Entra routes the wizard to the
`entra-scope` step and suppresses the API-key write (see
[Credential persistence](#credential-persistence-and-env-file)).

In Entra mode the provider needs no `OPENAI_COMPATIBLE_API_KEY`: the API-key
requirement is bypassed in `getMissingProviderEnvKey` (the `providerUsesEntraId`
guard skips the `apiKeyEnvKey` check), and `providerRequiresApiKey` returns
`false`. The base URL is still required, so `ensureProviderBaseUrl` still runs.
`getProviderCredentialHint` returns Entra-specific guidance (set
`OPENAI_COMPATIBLE_AUTH=entra-id`, configure Azure Identity, and set
`OPENAI_COMPATIBLE_ENTRA_SCOPE`) whenever the missing key is for
`openai-compatible`.

```mermaid
sequenceDiagram
    participant Model as createModel
    participant Entra as createEntraTokenProvider
    participant Azure as Azure Identity SDK
    participant GW as Entra gateway
    Model->>Entra: build provider for baseURL plus scope
    Entra->>Entra: SSRF guard HTTPS only no metadata hosts
    Model->>Azure: OpenAI SDK calls token provider per request
    Azure->>Azure: DefaultAzureCredential or WorkloadIdentityCredential
    Azure->>Model: bearer token cached and auto refreshed
    Model->>GW: request with Authorization Bearer token
```

Diagram: The Entra ID token-provider lifecycle for an OpenAI-compatible run.

The token provider is `createEntraTokenProvider` (`src/agent/entra-auth.ts`),
invoked at model-build time. At build time it validates the endpoint with SSRF
guards before any network call: `OPENAI_COMPATIBLE_BASE_URL` must parse as an
`https:` URL, must not carry embedded credentials, and its hostname must not be a
cloud metadata endpoint (`169.254.169.254` or `metadata.google.internal`). It
returns an async callback the OpenAI SDK invokes per request.

The `@azure/identity` module is loaded lazily on the first token request, so
providers that do not use Entra never pay the import cost. A configured
`AZURE_FEDERATED_TOKEN_FILE` selects `WorkloadIdentityCredential` explicitly
(using `AZURE_CLIENT_ID` and `AZURE_TENANT_ID`); otherwise the default
`DefaultAzureCredential` chain is used (covering `az login`, managed identity,
and environment credentials). Azure Identity caches and refreshes the token
before expiry, so a long-running model session uses refreshed credentials without
reconstruction. The Entra scope comes from `resolveOpenAICompatibleEntraScope`:
it reads `OPENAI_COMPATIBLE_ENTRA_SCOPE`, defaulting to
`DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE`
(`https://cognitiveservices.azure.com/.default`, the Azure OpenAI Cognitive
Services scope) when a custom gateway scope is not configured. On any token-
acquisition or import failure the provider resets its memoized token provider and
throws a sanitized error (the original Identity error, which can contain response
details and credential material, is never surfaced or logged).

In `createModel`, the generic `ChatOpenAI` branch (which serves `openai-compatible`)
threads this through: when `providerUsesEntraId(provider)` is true, `apiKey`
becomes the `createEntraTokenProvider(baseURL, resolveOpenAICompatibleEntraScope())`
callback instead of `getProviderApiKey(provider)`. Because this runs in the
synchronous model constructor, the first actual token fetch happens lazily on the
first request.

### OpenAI-compatible gateway handling

The `openai-compatible` provider points at arbitrary third-party endpoints, so
`createModel` layers several compatibility fixes on top of the shared `ChatOpenAI`
construction. None of these affect providers that share the branch (`openai`,
`fireworks`, `nvidia`, `mistral`); each is gated on
`provider === "openai-compatible"`.

**Wire transport and Responses API.** `providerUsesResponsesApi("openai-compatible", modelId, env)`
delegates to `resolveOpenAiCompatibleUseResponsesApi`, which is `true` only when
`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API=true`. With the flag unset (the
default), the provider stays on the chat-completions transport, and `createModel`
sets `useResponsesApi: false` and wires a custom fetch through
`createOpenAiCompatibleFetch`. When the flag is set, the provider uses the
Responses API transport and no fetch normalization runs.

**Request normalization (chat completions).** On the chat-completions transport,
`createOpenAiCompatibleFetch` intercepts every outgoing POST whose URL ends in
`/chat/completions` and rewrites the body through
`normalizeOpenAiCompatibleChatCompletionsBody`. It normalizes message content
that LangChain nested as a doubly-wrapped array of text blocks
(`content: [[{type:"text", text}, ...]]`) back to the single-array shape the
OpenAI chat-completions schema expects (`content: [{type:"text", text}, ...]`),
returning `null` (and leaving the request untouched) when the body is not a
recognized chat-completions request or holds no content to fix. This keeps
OpenWiki's tool-schema calls from being rejected by strict gateways that validate
the `messages[].content` shape.

**Strict tool calling.** `createModel` sets `supportsStrictToolCalling: false`
for the `openai-compatible` provider. OpenWiki's completion tools (`submit_page`,
`submit_plan`) declare optional fields (the Claim `id`), and gateways may treat
omitted strict mode differently from the OpenAI default. The flag preserves the
non-strict semantics so optional fields survive serialization; an explicit
`strict: true` passed to `bindTools` still overrides it. The OpenAI provider is
left at its SDK default (the property is undefined).

**Roleless stream recovery.** Some OpenAI-compatible gateways (z.ai GLM) emit a
reasoning-only first SSE delta that carries no `role: "assistant"`, so LangChain
aggregates the stream into a `ChatMessageChunk` / `ChatMessage` (generic role)
instead of an `AIMessage`. The agent loop's `wrapModelCall` validator rejects that
with `expected AIMessage or Command, got object`, silently ending the run. Two
fixes keep the streamed text and tool calls:

- `OpenAICompatibleCompletions` (a `ChatOpenAICompletions` subclass installed as
  the `completions` client only on the chat-completions transport, i.e. when
  `provider === "openai-compatible"` and not using the Responses API) overrides
  four methods. `_convertCompletionsMessageToBaseMessage` preserves tool calls
  in **non-streaming** replies: when a gateway returns a final message whose
  `role` is `undefined` or `null` but carries a non-empty `tool_calls` array, it
  rewrites the role to `"assistant"` before LangChain converts the reply, so the
  tool calls survive instead of being dropped into a generic-role message.
  `_convertCompletionsDeltaToBaseMessageChunk` coerces an undefined
  `defaultRole` to `"assistant"`, so roleless deltas stay in the assistant
  stream during aggregation. `getNumTokens` estimates streamed usage locally —
  `Math.ceil(text.length / 4)` via `extractContentText` — instead of fetching
  tokenizer data, so offline or non-standard gateways that do not return a
  `usage` block still produce a token estimate for LangGraph's accounting.
  `_generate` retries an interrupted streaming call: when the underlying fetch
  throws a `TypeError` whose message is `"terminated"` and whose cause is
  `undefined` or carries one of `UND_ERR_BODY_TIMEOUT`, `UND_ERR_SOCKET`, or
  `ECONNRESET` (`isInterruptedStream`), it restarts the aggregated call
  (callers of `stream()` may already have consumed deltas, so only aggregated
  `.invoke()`/`.stream()` entry points retry) with exponential backoff capped
  at 8 s, up to `maxRetries` attempts; an abort signal or any other error
  propagates unchanged, and exhausted retries throw `OpenAI-compatible response
  stream interrupted after N attempts. Check the gateway connection and idle
  timeout.`
- `coerceRepositoryWorkerModelResponse` (`src/agent/repository-runner.ts`) is the
  repository-worker boundary safety net. Inside the `NO_DELEGATION_MIDDLEWARE`
  `wrapModelCall` hook it inspects the aggregated response: if it is already an
  `AIMessage` it passes through, but a generic `ChatMessageChunk` / `ChatMessage`
  whose `role` is `undefined` or `"assistant"` (`isGenericAssistantModelResponse`)
  is rebuilt as an `AIMessageChunk` / `AIMessage`, parsing the raw
  `additional_kwargs.tool_calls` via `collapseToolCallChunks` (stream chunks) or
  `parseRawOpenAiToolCalls` (final messages) so tool calls survive the coercion.

**Stream mode.** Separately from the HTTP transport, `resolveOpenAiCompatibleStreamMessages`
controls how LangGraph surfaces a run in the TUI. The `openai-compatible` provider
defaults to the safe `"updates"` stream mode rather than `"messages"`, because
`"messages"` routes `.invoke()` through `_streamResponseChunks` chunk aggregation
where roleless deltas break. `OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES=true`
opts back into `"messages"` mode for endpoints known to emit a `role:"assistant"`
first delta (restoring live token streaming in the TUI).

```mermaid
flowchart TD
    Comp["openai-compatible model call"] --> Resp{"useResponsesApi?"}
    Resp -->|true via flag| RespApi["ChatOpenAI Responses API transport"]
    Resp -->|false default| Chat["ChatOpenAI chat completions"]
    Chat --> Fetch["createOpenAiCompatibleFetch normalizes content shape"]
    Chat --> Strict["supportsStrictToolCalling false"]
    Chat --> Compl["OpenAICompatibleCompletions: roleless non-streaming + delta to assistant, local usage estimate, stream retry"]
    Fetch --> Stream{"streaming opt-in?"}
    Stream -->|OPENWIKI_OPENAI_COMPATIBLE_STREAMING true| Sse["streaming true SSE request"]
    Stream -->|unset| Def["LangChain default transport"]
    Sse --> Worker
    Def --> Worker
    RespApi --> Worker
    Worker["repository worker wrapModelCall"] --> Coerce["coerceRepositoryWorkerModelResponse"]
    Coerce -->|AIMessage| Pass["pass through"]
    Coerce -->|ChatMessage role undefined or assistant| Rebuild["rebuild AIMessage plus raw tool_calls"]
```

Diagram: OpenAI-compatible gateway compatibility layers and the roleless-stream recovery path.

### IBM Bob (`bob`)

`bob` is an api-key provider that targets IBM Bob's inference endpoint at
`https://api.us-east.bob.ibm.com/inference/v1` (overridable via `BOB_BASE_URL`).
It is the only provider with a `fixedModel` — `"premium"` — so `resolveModelId`
returns that ID verbatim and the model-selection step is skipped entirely (see
`providerHasFixedModel` / `getProviderFixedModel`). `createModel` builds a
`ChatOpenAI` chat-completions client with a placeholder `apiKey`
(`"bob-placeholder"`), which only satisfies the constructor's missing-key check;
the real credential is injected per request by a custom fetch wrapper.

The adapter is `createBobFetch` (`src/agent/bob.ts`), which wraps `fetch` at the
final request boundary to satisfy Bob's two non-standard requirements:

- It rewrites the `Authorization: Bearer <placeholder>` header that
  `ChatOpenAI` emits to `Authorization: Apikey <key>`, reading `BOB_API_KEY` from
  the environment at call time so a hot-reloaded `.env` value is always used.
- It sets `User-Agent: ibm-bob-openwiki-provider` (the `BOB_USER_AGENT` constant),
  which Bob's Cloudflare WAF requires to admit the request.

Like Copilot, `bob` is forced onto the streaming HTTP transport:
`providerUsesStreaming` returns `true` for `bob` because long generations (such as
planning a large repository) can outlast the Bob endpoint's response timeout when
sent as a single non-streaming completion, whereas streaming returns output —
including tool calls — as it is produced. `createModel` applies the same
conditional `streaming: true` spread it uses for Copilot (described below) rather
than assigning `streaming: false`, since LangChain turns an explicit `false` into
`disableStreaming`.

### Mistral (`mistral`)

`mistral` is an api-key provider that targets Mistral's OpenAI-compatible chat
completions surface at `https://api.mistral.ai/v1` (overridable via
`MISTRAL_BASE_URL`). Its built-in model options are `mistral-small-2603`
(Mistral Small 4), `mistral-large-4` (Mistral Large 4), and `codestral-2508`
(Codestral); the rolling `*-latest` aliases Mistral publishes can also be pasted
directly as custom model IDs. Because the surface is OpenAI-compatible, `mistral`
shares the generic `ChatOpenAI` branch in `createModel` with Fireworks, NVIDIA,
and the plain `openai` provider — it does not get a dedicated client class.

`createModel` gates the Mistral branch up front with two credential-isolation
checks before it reaches the shared `ChatOpenAI` construction. First, it requires
a non-blank `MISTRAL_API_KEY`: if `getProviderApiKey("mistral")` is missing or
whitespace-only it throws `MISTRAL_API_KEY is required for the Mistral provider.`
without sending any request, so a missing key fails fast rather than silently
falling back to an ambient `OPENAI_API_KEY`. Second, it rejects a non-blank
`OPENAI_CUSTOM_HEADERS` with `Remove OPENAI_CUSTOM_HEADERS when using the Mistral
provider.` — Mistral's endpoint does not honor the custom-header convention the
OpenAI provider uses, and a stray header there (which could carry a different
key) must not leak into a Mistral request. The check trims the value, so an
absent or blank `OPENAI_CUSTOM_HEADERS` is allowed and left unmutated. After both
checks pass, control falls through to the shared `ChatOpenAI` branch, which reads
the Mistral key via `getProviderApiKey(provider)` and resolves the base URL via
`resolveProviderBaseUrl`.

In the credential setup (`src/setup/credentials/steps.ts`), `getProviderArticle`
returns `"a"` for `mistral` (alongside `baseten`, `fireworks`, `gemini`,
`gemini-enterprise`, and `nebius`), so the wizard's prompts read "Enter a Mistral
API key" rather than "an".

### ChatGPT OAuth (`openai-chatgpt`)

The `openai-chatgpt` provider authenticates model calls against OpenAI's Codex
backend (`https://chatgpt.com/backend-api/codex`) with a ChatGPT subscription
rather than a metered API key. The flow, implemented in
`src/agent/openai-chatgpt-oauth.ts`, ports the Codex CLI's browser
Authorization-Code + PKCE login: `loginWithChatGPT` generates a PKCE verifier
and `state`, opens `https://auth.openai.com/oauth/authorize` using OpenAI's
first-party Codex client id, and starts a loopback HTTP server bound only to
`localhost:1455` at `/auth/callback` to capture the authorization code.

```mermaid
sequenceDiagram
    participant Wizard as Setup Wizard
    participant Login as loginWithChatGPT
    participant Browser
    participant Callback as Loopback Server
    participant OpenAI as auth.openai.com
    participant EnvFile as openwiki .env

    Wizard->>Login: start login
    Login->>Login: generate PKCE and state
    Login->>Callback: listen on localhost 1455
    Login->>Browser: open authorize URL
    Browser->>OpenAI: user signs in
    OpenAI->>Callback: redirect with code and state
    Callback->>Login: authorization code
    Login->>OpenAI: exchange code plus verifier for tokens
    OpenAI->>Login: access, refresh, expires_in
    Login->>Wizard: CodexTokens
    Wizard->>EnvFile: persist via codexTokensToEnv
```

Diagram: ChatGPT OAuth PKCE login and token persistence.

State is verified on the callback, and if the browser cannot complete the flow a
manual-paste path (`submitManual` / `parseManualCallbackInput`) accepts the full
redirect URL or a bare code so headless environments can finish the login.
`exchangeToken` posts to `https://auth.openai.com/oauth/token`, and the returned
access-token JWT is decoded by `decodeChatGptIdentity` to extract the mandatory
`chatgpt_account_id` (sent on every Codex request) plus best-effort `email` and
`plan_type` used only for display.

Tokens are represented by `CodexTokens` and serialized to the env file by
`codexTokensToEnv`, which is the single contract for the ChatGPT env keys:
`OPENAI_CHATGPT_ACCESS_TOKEN`, `OPENAI_CHATGPT_REFRESH_TOKEN`,
`OPENAI_CHATGPT_EXPIRES_AT` (epoch ms), `OPENAI_CHATGPT_ACCOUNT_ID`, and
optionally `OPENAI_CHATGPT_EMAIL` and `OPENAI_CHATGPT_PLAN`.
`readCodexTokensFromEnv` reads them back but returns `null` unless the access
token, refresh token, and account id are all present, so an incomplete login is
treated as unauthenticated.

Because OpenWiki is a short-lived CLI process, there is no background refresh
loop. `ensureFreshChatGptTokens` runs once at run startup (before the model is
built, keeping `createModel` synchronous): if the persisted token is expired or
within the near-expiry threshold (`CHATGPT_TOKEN_REFRESH_THRESHOLD_MS`, 60s), it
calls `refreshChatGptTokens` and writes the rotated set back. Callers must
persist whatever refresh token comes back, since OpenAI may rotate it. When no
usable token set exists, the run fails with a message telling the user to re-run
`--init` to sign in.

At model-build time, `createModel` reuses LangChain's `ChatOpenAI`
Responses-API integration pointed at `CODEX_RESPONSES_BASE_URL`: it forces
`useResponsesApi`, `zdrEnabled` (the Codex backend requires `store: false`), and
`streaming: true` (the backend rejects non-streaming requests), and attaches the
`chatgpt-account-id`, `originator`, and `OpenAI-Beta` headers. A `createCodexFetch`
wrapper adapts the request body at the final fetch boundary (rewriting `system`
roles to `developer`, stripping `prompt_cache_retention` for GPT-5.6, and
applying the Codex Luna protocol for `gpt-5.6-luna`).

### Vertex AI / Gemini Enterprise (keyless ADC)

`gemini-enterprise` is keyless: it authenticates through Google Application
Default Credentials against a Cloud project (`GOOGLE_CLOUD_PROJECT`) and location
(`GOOGLE_CLOUD_LOCATION`, defaulting to `global` via `DEFAULT_VERTEX_LOCATION`),
not an API key. Because there is no API key, `getMissingProviderEnvKey` treats a
missing `GOOGLE_CLOUD_PROJECT` as the blocking requirement, and
`getProviderCredentialHint` points users to `gcloud auth
application-default login` or `GOOGLE_APPLICATION_CREDENTIALS`.

A single project + region + ADC credential can reach every Vertex Model Garden
surface; `createGeminiEnterpriseModel` selects the transport per model ID via
`resolveVertexSurface` (`src/agent/vertex-surface.ts`):

- `gemini` — Google's own Gemini/Gemma models over native `generateContent`, via `ChatGoogle`.
- `anthropic` — Claude over Anthropic's wire protocol, bridged through `ChatAnthropic`'s `createClient` hook and the `AnthropicVertex` SDK, which authenticates via ADC.
- `openai-maas` — partner/open-weight models (Llama, Mistral, DeepSeek, Qwen, Grok, …) over Vertex's OpenAI-compatible endpoint, whose base URL is built by `vertexOpenAIBaseUrl`.

`resolveVertexSurface` classifies the model ID by family, not provider: an
`anthropic`/`claude` token routes to the Anthropic surface, and a token from
the openai-maas family (`ai21`, `codellama`, `codestral`, `deepseek`, `grok`,
`jamba`, `llama`, `meta`, `mistral`, `qwen`, `xai`) routes to the openai-maas
surface; anything else defaults to `gemini`. The patterns tolerate both bare
IDs and publisher-pathed IDs.

```mermaid
flowchart TD
    Model["modelId"] --> Resolve["resolveVertexSurface"]
    Resolve -->|anthropic / claude| Claude["ChatAnthropic createClient plus AnthropicVertex ADC"]
    Resolve -->|openai-maas / llama, mistral, grok, ...| MaaS["ChatOpenAI at vertexOpenAIBaseUrl, createVertexAuthFetch ADC bearer"]
    Resolve -->|gemini / default| Gemini["ChatGoogle generateContent ADC"]
    Claude --> Project["GOOGLE_CLOUD_PROJECT plus GOOGLE_CLOUD_LOCATION"]
    MaaS --> Project
    Gemini --> Project
```

Diagram: How `createGeminiEnterpriseModel` routes one ADC credential to three Vertex surfaces by model family.

For the MaaS surface the OpenAI SDK authenticates via an `Authorization` header,
so `createVertexAuthFetch` wraps `fetch` to inject a fresh ADC bearer token on
every request (Google's auth client caches and auto-refreshes it), keeping
`createModel` synchronous over long sessions; the configured `apiKey` is only a
placeholder that the header overwrites. For the Claude-on-Vertex surface,
`withAnthropicAuthEnvNeutralized` deletes `ANTHROPIC_API_KEY` /
`ANTHROPIC_AUTH_TOKEN` around the synchronous `AnthropicVertex` constructor so a
leftover Anthropic key cannot clobber the Google OAuth token and cause
`ACCESS_TOKEN_TYPE_UNSUPPORTED`.

### AWS Bedrock (AWS SDK credential chain)

`bedrock` has `authMethod: "aws-sdk"` and delegates authentication to the AWS
SDK credential provider chain (`ChatBedrockConverse`), so it does not require the
legacy access/secret key pair. `getMissingProviderEnvKey` gives the Bedrock
bearer token (`AWS_BEARER_TOKEN_BEDROCK`) precedence, then validates the legacy
`BEDROCK_AWS_ACCESS_KEY_ID` / `BEDROCK_AWS_SECRET_ACCESS_KEY` pair and the
standard `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` pair — rejecting a partial
or blank pair but allowing an entirely absent one so OIDC/web identity, IAM
roles, or `AWS_PROFILE`/SSO can still resolve. A complete legacy pair short-
circuits to `null` so unrelated standard AWS variables cannot affect the run.
Bedrock requires a region (`requiresRegion`), resolved from `BEDROCK_AWS_REGION`
with fallbacks to `AWS_REGION` and `AWS_DEFAULT_REGION`. Its model list is empty
because available model IDs are account- and region-specific and must be pasted
directly.

Without an explicit `maxTokens`, the Bedrock Converse API caps output at 4096
tokens by default, which truncates long wiki pages mid-write. OpenWiki avoids
this by defaulting Bedrock to a 16000-token ceiling:
`resolveBedrockMaxTokens` returns `BEDROCK_DEFAULT_MAX_TOKENS` (16000) unless
`OPENWIKI_BEDROCK_MAX_TOKENS` overrides it (validated as a positive integer),
matching @langchain/anthropic's built-in ceiling for Claude models. The provider-
neutral `resolveConfiguredMaxOutputTokens` — used by `createModel` to set
`maxTokens` — applies this Bedrock default as its last fallback: when the provider-
neutral `OPENWIKI_MAX_OUTPUT_TOKENS` is unset, a Bedrock run still gets the 16000
default instead of the Converse API's 4096 cap (the OpenRouter legacy
`OPENWIKI_OPENROUTER_MAX_TOKENS` setting takes precedence on OpenRouter runs, and
an explicit `OPENWIKI_MAX_OUTPUT_TOKENS` always wins for any provider).

### External CLI auth (GitHub Copilot)

`copilot` has `authMethod: "external-cli"` with the `github-cli` adapter
(`src/auth/external-cli-auth.ts`). Rather than storing a secret, OpenWiki reuses
the credential from an already-authenticated `gh` CLI: `detectExternalCliCredential`
runs `gh auth token`, and `resolveExternalCliCredential` injects that token into
`COPILOT_API_KEY` for the current process only — it is deliberately never written
to the env file, leaving the CLI as the source of truth. The `gh` `--hostname`
flag is derived from the configured `COPILOT_BASE_URL` so a GHE.com data-residency
host authenticates against the correct tenant. `runExternalCliLogin` can launch
`gh auth login` interactively when no session exists; for CI, `COPILOT_API_KEY`
may still be set directly.

The Copilot API serves non-GPT-5 models (Claude, Gemini) over the chat
completions transport and rejects or returns empty responses for non-streaming
requests, which would cause repository workers to exit without calling
`submit_plan`/`submit_page`. `providerUsesStreaming` therefore forces the
streaming HTTP transport (`streaming: true`) for every Copilot model — the same
rationale that forces streaming on the openai-chatgpt Codex backend. For GPT-5
models that use the Responses API (`responsesApi: /^gpt-5/u`), `streaming: true`
is redundant but harmless, matching the openai-chatgpt provider pattern.
`createModel` applies this with a conditional spread (`...(providerUsesStreaming(provider) ? { streaming: true } : {})`) rather than assigning `streaming: false`, because LangChain turns an explicit `false` into `disableStreaming`, which is not equivalent to omitting the key.

## Run configuration resolution

Before any model is built, `resolveRunConfig` (`src/agent/index.ts`) assembles
everything a run needs and fails fast on misconfiguration. It is the single
ordering boundary that turns the declarative provider registry plus the env
settings into a concrete run config, and any throw inside it is tagged `config`
so failure telemetry locates it to the resolution stage. Its callback
`onProviderResolved` publishes the provider to telemetry the instant it is known,
so a failure later in resolution (or in the build/run stages) still attributes
to the right provider.

```mermaid
flowchart TD
    Start["resolveRunConfig"] --> Prov["resolveConfiguredProvider"]
    Prov --> Cli["resolveExternalCliCredential for copilot"]
    Cli --> Cred["ensureProviderCredentials"]
    Cred --> Base["ensureProviderBaseUrl / SecretKey / Region"]
    Base --> ChatGpt{"provider == openai-chatgpt?"}
    ChatGpt -->|yes| Refresh["ensureFreshChatGptTokens before build"]
    ChatGpt -->|no| Model["resolveModelId"]
    Refresh --> Model
    Model --> Avail["getSelectedModelAvailability"]
    Avail -->|unavailable| Fail["throw: set OPENWIKI_MODEL_ID"]
    Avail -->|available or unknown| Concur["resolvePageConcurrency"]
    Concur --> Retry["resolveProviderRetryAttempts pageConcurrency-aware"]
    Retry --> Max["resolveConfiguredMaxOutputTokens"]
    Max --> Input["resolveMaxInputTokens"]
    Input --> Idle["resolveStreamIdleTimeoutForProvider (bedrock only)"]
    Idle --> Build["createModel maxRetries, maxTokens, streamIdleTimeout; maxInputTokens to transcript bounding"]
```

Diagram: The ordered `resolveRunConfig` pipeline and the settings it feeds into `createModel`.

The steps run in a fixed order:

1. `resolveConfiguredProvider` selects the provider (explicit `OPENWIKI_PROVIDER`
   or inferred from present API keys) and `onProviderResolved` publishes it.
2. `resolveProviderBaseUrl` reads the base URL for debug logging.
3. For `copilot`, `resolveExternalCliCredential` injects the `gh` CLI token into
   `COPILOT_API_KEY` for the process, then `validateExternalCliCredential`
   checks it when present.
4. `ensureProviderCredentials` calls `getMissingProviderEnvKey` and, if it
   returns a key, throws with the provider label plus `getProviderCredentialHint`
   (the ADC / AWS-SDK / `gh auth login` guidance).
5. `ensureProviderBaseUrl` (required for `openai-compatible`, validated against
   `getProviderBaseUrlWarnings`), `ensureProviderSecretKey` (the paired AWS
   secret), and `ensureProviderRegion` (`bedrock` only).
6. For `openai-chatgpt`, `ensureFreshChatGptTokens` runs here so `createModel`
   stays synchronous.
7. `resolveModelId` resolves the model (fixed model, `OPENWIKI_MODEL_ID`, or the
   provider's first option) and `warnOnProviderModelMismatch` emits a non-fatal
   warning when the ID plainly belongs to another provider.
8. `getSelectedModelAvailability`, then the run-level settings
   (`resolvePageConcurrency`, `resolveProviderRetryAttempts`,
   `resolveConfiguredMaxOutputTokens`, `resolveMaxInputTokens`,
   `resolveStreamIdleTimeoutForProvider`).

### Model availability check

`getSelectedModelAvailability` (`src/model-availability.ts`) is the only
availability adapter, and it only covers the `openai` provider: for every other
provider it returns `{ status: "unknown", reason: "No availability adapter is
configured." }`. It also short-circuits to `unknown` when a custom `OPENAI_BASE_URL`
override is set (an OpenAI-compatible gateway does not have OpenAI Models-API
semantics) or no API key is available. When it can run, it queries
`https://api.openai.com/v1/models` with the bearer key; a matching `id` is
`available`, a missing one is `unavailable`, and any non-OK response, unexpected
body, or thrown fetch is `unknown`.

`resolveRunConfig` only treats `unavailable` as fatal (throwing an actionable
"set `OPENWIKI_MODEL_ID`" message); `unknown` is debug-logged and the inference
path proceeds, so a catalogue lookup failure can never block a run that would
otherwise succeed.

### Retry attempts, max output tokens, stream idle timeout, input-token budget, and page concurrency

After model resolution, `resolveRunConfig` resolves the run-level settings that
`createModel` threads into the chat-model constructor (and one it threads into the
repository runner):

- **Page concurrency** — `resolvePageConcurrency` returns an integer from 1 to
  `MAX_PAGE_CONCURRENCY` (8), defaulting to `DEFAULT_PAGE_CONCURRENCY` (1). It
  bounds how many repository page workers share one provider key; beyond 8 a
  single key is rate-limit bound and progress output stops being readable.
- **Provider retry attempts** — `resolveProviderRetryAttempts` sets
  `maxRetries` on every chat model. An explicit
  `OPENWIKI_PROVIDER_RETRY_ATTEMPTS` always wins; when unset, a run with more
  than one page worker gets `PARALLEL_PROVIDER_RETRY_ATTEMPTS` (5) — because
  concurrent workers make transient rate limits the common failure — and a
  single sequential worker gets `DEFAULT_PROVIDER_RETRY_ATTEMPTS` (3). The
  page-concurrency value is passed in so the two settings stay coupled.
- **Max output tokens** — `resolveConfiguredMaxOutputTokens` is the
  provider-neutral per-request output cap. On `openrouter` the legacy
  `OPENWIKI_OPENROUTER_MAX_TOKENS` takes precedence; otherwise the neutral
  `OPENWIKI_MAX_OUTPUT_TOKENS` wins; and as a last fallback `bedrock` gets
  `BEDROCK_DEFAULT_MAX_TOKENS` (16000) so the Converse API's 4096 default does
  not truncate long pages. `createModel` maps the result to each SDK's field
  (`maxTokens` for OpenAI/Bedrock/OpenRouter, `maxOutputTokens` for Google,
  `maxTokens` for Anthropic via `resolveAnthropicMaxOutputTokens`).
- **Max input tokens** — `resolveMaxInputTokens` reads
  `OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY`'s sibling `OPENWIKI_MAX_INPUT_TOKENS`
  (positive integer, `undefined` when unset). Unlike the output cap it is not
  passed to `createModel`; it bounds the repository runner's transcript
  (`createTranscriptBoundingMiddleware`) so a long conversation context does not
  overrun the model's input window. `createModel` never reads it.
- **Stream idle timeout** — `resolveStreamIdleTimeoutForProvider` is only
  non-`undefined` for `bedrock`; `createModel` spreads it as
  `streamIdleTimeout` on `ChatBedrockConverse`, a watchdog for the first/next
  stream chunk (`OPENWIKI_STREAM_IDLE_TIMEOUT`, 0 disables it). Other providers
  get no idle timeout override and use their SDK default.

## Reasoning effort

`OPENWIKI_REASONING_EFFORT` selects a reasoning effort for models that expose
one. `resolveReasoningConfig` (`src/config/reasoning.ts`) reads it, validates it
against the permitted `REASONING_EFFORT_VALUES` (`none`, `low`, `medium`, `high`,
`xhigh`, `max`), and — only when a capability is declared for the
provider+model pair — returns a `{ effort, transport }` resolution that
`createModel` turns into the right client option. When the variable is unset,
no reasoning option is applied; when it is set but no capability matches the
provider/model, the run throws `OPENWIKI_REASONING_EFFORT is not supported for
provider "..." and model "..."`.

The transport determines where the effort lands:

- `responses-reasoning` — `reasoning: { effort }` on `ChatOpenAI` (the OpenAI Responses API payload). Used by `openai` and `openai-chatgpt` for the `gpt-5.6-terra`/`gpt-5.6-luna`/`gpt-5.6-sol` models, and by `openai-compatible` when it opts into the Responses API.
- `chat-completions-reasoning-effort` — `modelKwargs: { reasoning_effort }` on `ChatOpenAI`, for endpoints that take the effort as a chat-completions field. Used by `nvidia` for `nvidia/nemotron-3-super-120b-a12b` (values `none`/`low`/`high`) and by `openai-compatible` when it does not opt into the Responses API.
- `gemini-thinking-level` — the `thinkingLevel` option on `ChatGoogle`, for Gemini models that expose a thinking budget. `gemini-3.6-flash` supports it with values `low`/`medium`/`high`.

`createModel` spreads exactly one of these three option sets (`responsesReasoningOptions`, `chatCompletionsReasoningOptions`, or `geminiThinkingLevelOptions`) depending on the resolved transport, so a single `OPENWIKI_REASONING_EFFORT` value is routed to the correct wire field per provider and model.

### OpenAI-compatible reasoning opt-in

The `openai-compatible` provider points at arbitrary third-party endpoints, so
reasoning effort is off by default: without an explicit opt-in,
`resolveReasoningConfig` returns no capability for `openai-compatible`, and
because the effort was set, `createModel` throws `not supported`.

Setting `OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED=true` opts in.
The transport then depends on the same Responses-API flag that selects the wire
transport for the provider:

- with `OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API=true`, the capability is `responses-reasoning` and the effort is sent as `reasoning: { effort }`;
- otherwise the capability is `chat-completions-reasoning-effort` and the effort is sent as `modelKwargs: { reasoning_effort }`.

`getOpenAiCompatibleReasoningCapability` derives the transport from
`providerUsesResponsesApi("openai-compatible", modelId, env)` (which itself reads
`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API`), so the reasoning transport and
the request transport always agree.

## Credential persistence and env file

All managed settings and credentials are read from and written to
`~/.openwiki/.env`. `MANAGED_ENV_KEYS` in `src/config/env.ts` is the single
ordered list of every variable OpenWiki reads or persists — including the
Mistral `MISTRAL_API_KEY` / `MISTRAL_BASE_URL` pair, the Bob
`BOB_API_KEY` / `BOB_BASE_URL` keys, the OpenRouter `OPENROUTER_BASE_URL`
override, the `openai-compatible` Entra mode keys `OPENAI_COMPATIBLE_AUTH` and
`OPENAI_COMPATIBLE_ENTRA_SCOPE`, and the openai-compatible
reasoning/streaming keys `OPENAI_COMPATIBLE_STREAMING_ENV_KEY`
(`OPENWIKI_OPENAI_COMPATIBLE_STREAMING`),
`OPENAI_COMPATIBLE_STREAM_MESSAGES_ENV_KEY`
(`OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES`),
`OPENAI_COMPATIBLE_USE_RESPONSES_API_ENV_KEY`
(`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API`), and
`OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_ENV_KEY`
(`OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED`) — and the credential
diagnostics list (`CREDENTIAL_DIAGNOSTIC_ENV_KEYS`) and the agent's debug key
dump (`DEBUG_ENV_KEYS`) are derived from it so they cannot drift as new keys are
added. The boolean openai-compatible knobs are treated as non-secret in the
diagnostics panel and validated with `getBooleanWarnings` (only `true`/`false`
are accepted); base-URL overrides are validated per provider through
`getProviderBaseUrlWarnings`.

`loadOpenWikiEnv` reads the file into `process.env`, but only for keys not
already set — a shell export wins over the saved value. It also snapshots the
saved values at first load (`getSavedEnvValue`) so the setup wizard can pre-fill
from the saved config rather than a shadowing shell variable.

`saveOpenWikiEnv` serializes writes through a queue (so a failed save never
blocks later ones), merges updates over the current file contents, drops empty
values (an empty string means "not set"), creates the home directory as `0700`,
and writes atomically: it writes a temp file in the same directory as `0600` and
`rename`s it into place so a crash mid-write cannot truncate the credential file
and lose every saved token. After writing, it updates `process.env` for changed
keys but skips any key already exported in the shell.

The setup wizard computes the update map purely via `buildCredentialEnvUpdates`
(`src/setup/credentials/persistence.ts`): it maps the collected values to the
selected provider's env keys (API key, base URL, secret key, region, GCP
project/location), writes the provider key only when it actually changes, and —
for the ChatGPT provider — expands the collected `CodexTokens` through
`codexTokensToEnv`. The caller then persists the result via `saveOpenWikiEnv`.

For the `openai-compatible` provider, `buildCredentialEnvUpdates` also persists
the Entra auth mode and scope: when the wizard collected a `nextAuthMode`, it
writes `OPENAI_COMPATIBLE_AUTH`, and when that mode is `entra-id` and a
`nextEntraScope` was collected, it also writes `OPENAI_COMPATIBLE_ENTRA_SCOPE`.
The API-key write is suppressed when `nextAuthMode` is `"entra-id"` (the key is
not needed in Entra mode), and skipped entirely when no API key was collected.

## Related pages

- [Agent runtime](../architecture/agent-runtime.md) — how `createModel` builds and drives the selected provider.
- [Configuration](../operations/configuration.md) — operational configuration and the full env variable surface.
- [Onboarding](../workflows/onboarding.md) — the interactive setup that collects and persists provider credentials.
