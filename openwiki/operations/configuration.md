---
type: operations-reference
title: Configuration and Environment
description: How OpenWiki loads, resolves, and persists configuration through environment variables and the ~/.openwiki state directory, including secret sanitization, atomic env writes, Entra ID auth, provider/token/reasoning settings, page concurrency, the model-call budget, the preserve-layout and prompt-budget settings, and the per-repo .openwiki.json configurable wiki directory.
tags:
  [
    configuration,
    environment-variables,
    state-directory,
    secrets,
    providers,
    reasoning,
    entra-id,
    prompt-budget,
    wiki-directory,
    operations,
  ]
sources:
  - id: openwiki-source-049f71d42424ecd8987d5e9f
    resource: repo://src/agent/entra-auth.ts
  - id: openwiki-source-a953060a04ccefcf777de48e
    resource: repo://src/agent/index.ts
  - id: openwiki-source-a34c01da72fb3c9bee4f3cb9
    resource: repo://src/agent/openwiki-ignore.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-c2770ac037a7f4b0116a0dc5
    resource: repo://src/config/env.ts
  - id: openwiki-source-7d433875b0854d0b8b951be0
    resource: repo://src/config/openwiki-home.ts
  - id: openwiki-source-f1dd0edb129e50f253618ff4
    resource: repo://src/config/reasoning.ts
  - id: openwiki-source-04a008dbe4969919f7141a55
    resource: repo://src/platform/diagnostics.ts
  - id: openwiki-source-27fbd70857f0fae28185fe91
    resource: repo://src/platform/windows-acl.ts
  - id: openwiki-source-242af4858d26d1fea5f91cd7
    resource: repo://src/repository-wiki/config.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
  - id: openwiki-source-c35800ddf00768a1fa848d13
    resource: repo://src/setup/credentials/persistence.ts
  - id: openwiki-source-76702f01df0808033c14cf17
    resource: repo://test/agent/create-model-entra.test.ts
  - id: openwiki-source-6e76d6023798412a72871e94
    resource: repo://test/agent/entra-auth.test.ts
  - id: openwiki-source-5fc87e9739dab52c4e447110
    resource: repo://test/config/constants.test.ts
  - id: openwiki-source-3782823f29993efcdedd20ac
    resource: repo://test/config/env-behavior.test.ts
generated: { by: "openwiki/0.11.0", at: "2026-12-26T08:04:48.429Z" }
verified:
  - by: openwiki/0.11.0
    at: 2026-12-26T08:04:48.429Z
---

# Configuration and Environment

OpenWiki is configured almost entirely through environment variables. Provider
credentials, model selection, token limits, streaming toggles, reasoning
effort, and Entra ID authentication are all read from `process.env`, with a
persisted fallback file at `~/.openwiki/.env`. This page describes where that
state lives, how values are loaded and saved, the precedence between the shell
and the saved file, how secrets are sanitized, and the key settings a reader
needs to operate OpenWiki.

Related reading: [Model providers](../concepts/model-providers.md),
[CLI reference](./cli-reference.md), and [Onboarding](../workflows/onboarding.md).

## The state directory

All persistent OpenWiki state lives under a single home directory, resolved by
`resolveOpenWikiHomeDir`. By default this is `~/.openwiki`
(`path.join(os.homedir(), ".openwiki")`), but it can be relocated with the
`OPENWIKI_CONFIG_DIR` environment variable. A configured directory is
tilde-expanded manually (because `path.resolve` does not expand a leading `~`)
so values like `~/custom` that come from PowerShell, docker-compose, or a
hand-edited `.env` resolve correctly.

`ensureOpenWikiHome` creates the home directory and its subdirectories —
`connectors`, `conversation_history`, `wiki`, and `skills` — each with owner-only
`0o700` permissions. The persisted environment file lives at
`<home>/.env` (`openWikiEnvPath`), displayed to users as `~/.openwiki/.env`.

### Windows ACL handling

POSIX `0o700` intent does not translate to Windows, where `fs.chmod` only toggles
the read-only attribute and leaves ACLs untouched. To preserve owner-only access
on Windows, directory creation runs `restrictDirToCurrentUser`, which uses
`icacls` to grant full control to the current user and the well-known SYSTEM SID
(`*S-1-5-18`, referenced by SID so it resolves regardless of display language),
then removes inherited ACEs. The grant runs before the inheritance reset so a
failed grant can never lock the user out of the directory. It is best-effort by
design: it returns `false` instead of throwing so ACL tooling problems never
block a run, and it is a no-op on non-Windows platforms.

## Managed keys as the single source of truth

`MANAGED_ENV_KEYS` in `src/config/env.ts` lists every environment variable
OpenWiki reads or persists, in the exact order they are written to
`~/.openwiki/.env`. It is the single source of truth: both the credential
diagnostics list (`CREDENTIAL_DIAGNOSTIC_ENV_KEYS`) and the agent's debug-dump
key list (`DEBUG_ENV_KEYS`) are derived from it by filtering, so they cannot
silently drift out of sync when a new managed key is added. The Entra ID keys
`OPENAI_COMPATIBLE_AUTH` and `OPENAI_COMPATIBLE_ENTRA_SCOPE` sit alongside the
other OpenAI-compatible settings (`OPENAI_COMPATIBLE_STREAM_MESSAGES`,
`OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED`, and the streaming/Responses-API
toggles) in the managed list, and the newer `OPENWIKI_PAGE_CONCURRENCY`,
`OPENWIKI_PROVIDER_RETRY_ATTEMPTS`, and `OPENWIKI_MAX_INPUT_TOKENS` keys are
also present. The Bob keys
(`BOB_API_KEY`, `BOB_BASE_URL`), Copilot keys (`COPILOT_API_KEY`,
`COPILOT_BASE_URL`), and Mistral keys (`MISTRAL_API_KEY`, `MISTRAL_BASE_URL`)
are managed too, so they appear in the credential diagnostics panel and are
written to `~/.openwiki/.env` like every other provider pair. The OpenRouter
pair (`OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`) is likewise managed, with
`OPENROUTER_BASE_URL` sitting alongside the other hosted-provider base-URL
override keys (Anthropic, Baseten, Bob, Copilot, Fireworks, Mistral, NVIDIA,
OpenAI, and OpenAI-compatible) in the list. LangChain project/tracing settings
(`LANGCHAIN_PROJECT`, `LANGCHAIN_TRACING_V2`) are managed but are not
credentials, so they are excluded from the diagnostics panel via
`NON_CREDENTIAL_ENV_KEYS`.

## Loading and precedence

```mermaid
flowchart TD
  A["loadOpenWikiEnv"] --> B["captureShellEnv snapshot"]
  B --> C["readOpenWikiEnv from ~/.openwiki/.env"]
  C --> D["record savedEnvAtStartup on first load"]
  D --> E{"process.env already set for key"}
  E -- yes --> F["keep shell value"]
  E -- no --> G["seed process.env from saved file"]
```

Precedence when OpenWiki loads its persisted environment file.

`loadOpenWikiEnv` reads `~/.openwiki/.env` and copies each value into
`process.env` only when that key is not already set. This makes a shell export
win over the saved file at runtime: OpenWiki never overwrites a variable the user
exported in their shell. Deprecated keys (`OPENAI_ORG_ID`, `OPENAI_PROJECT`) are
skipped on load. Reading a non-existent file is not an error — `readOpenWikiEnv`
returns an empty map when the file is missing.

To reason about this precedence, OpenWiki captures two in-memory snapshots at
startup, both held in memory only and never persisted or logged:

- `captureShellEnv` records the shell's values for managed credential keys before
  any load or save wrote to `process.env`. It is idempotent — the first call
  wins — so a later load or save cannot capture values OpenWiki itself seeded.
  `getShellEnvValue` exposes this snapshot.
- `savedEnvAtStartup` records the file's values as of the first load, exposed via
  `getSavedEnvValue`. This lets the setup wizard pre-fill fields from the saved
  config rather than `process.env` (which a shell var may shadow), so editing
  config never accidentally captures a shell override.

## Saving: serialized, atomic, and shell-aware

`saveOpenWikiEnv` serializes all writes through a promise queue
(`saveOpenWikiEnvQueue`) so concurrent saves cannot interleave; a failed save is
swallowed in the queue chain so it does not permanently block later saves, while
the original caller still receives the error.

The locked save (`saveOpenWikiEnvLocked`) merges updates over the current file
contents, drops deprecated keys, and drops any key whose value is empty — an
empty value means "not set", so persisting `KEY=""` (which would later read back
as configured) is avoided, and this also self-heals empty values left by earlier
writes. It then ensures the directory exists with `0o700`, re-applies the mode,
and calls `restrictDirToCurrentUser`.

Writes are atomic: the new contents are written to a uniquely named temp file in
the same directory (mode `0o600`) and then `rename`d into place. A plain
`writeFile` would open the existing credential file with `O_TRUNC`, so a failure
mid-write (ENOSPC, crash, power loss) would truncate `~/.openwiki/.env` and lose
every saved token and key; the rename keeps the original intact until the new
contents are fully written.

After writing the file, `process.env` is updated to mirror the save — but a key
whose value came from a shell export at startup is left untouched, so an
in-process update never masks a shell variable that wins at runtime.

### File format

`formatEnv` writes managed keys first, in `MANAGED_ENV_KEYS` order, followed by
any other keys sorted alphabetically. Values are always double-quoted and
escaped by `formatEnvValue`, which replaces in a fixed order — backslash first,
then double-quote, then newline, then carriage-return — so the reverse read can
always undo each escape without ambiguity. `parseEnv` reads the file back: it
ignores blank lines and `#` comments, accepts an optional `export ` prefix,
requires shell-style `UPPER_SNAKE_CASE` keys, and unescapes double-quoted
values through `parseEnvValue`.

`parseEnvValue` performs unescaping as a **single atomic left-to-right pass**.
It strips the surrounding quotes and replaces each `\\` + character escape with
a single `replace` over `/\\(.)/gsu`, switching on the escaped character
(`n` → newline, `r` → carriage return, `"` → quote, `\` → backslash) and leaving
any other escaped pair intact. This replaced the earlier sequential independent
`replace()` calls, which were unsafe: unescaping `\\n` (an escaped backslash
followed by `n`) back into a raw `\` first and only then scanning for `\n` could
let a later pass re-read that raw backslash plus the next character as a brand
new escape pair. The concrete failure was a Windows path such as
`C:\name\creds.json` — its `\\` + `name` segment would be misread as `\n` +
`ame`, corrupting the value with a real newline. Consuming each backslash
escape as one atomic unit in a single pass closes that window, because no
unescaped output is ever re-scanned.

## Key environment variables

### Provider and model selection

`OPENWIKI_PROVIDER` selects the provider and `OPENWIKI_MODEL_ID` selects the
model. When `OPENWIKI_PROVIDER` is unset, `resolveConfiguredProvider` infers the
provider from whichever credential is present, checking API keys in a fixed order
(`OPENAI_API_KEY`, then OpenAI-compatible, OpenRouter, Anthropic, Baseten,
Fireworks, Nebius, NVIDIA, Mistral, then Bedrock access/secret keys) and falling
back to `DEFAULT_PROVIDER` (`openai`). Each provider declares its own credential env
variables and optional base-URL override in `PROVIDER_CONFIGS`; see
[Model providers](../concepts/model-providers.md) for the full registry.

Each hosted provider exposes a `baseUrlEnvKey`: setting it trims and overrides
the provider's default `baseURL` (`resolveProviderBaseUrl`), so an installation
can retarget a provider without code changes. The `openrouter` provider honours
`OPENROUTER_BASE_URL`, so it can target a regional endpoint such as
`https://us.openrouter.ai/api/v1` while leaving the default endpoint unchanged;
`--debug` OpenRouter request capture then follows the overridden URL. The same
override mechanism covers Anthropic, Baseten, Bob, Copilot, Fireworks, Mistral,
NVIDIA, OpenAI, and the OpenAI-compatible base URL.

### OpenAI-compatible authentication and Entra ID

The `openai-compatible` provider supports two authentication modes, selected by
`OPENAI_COMPATIBLE_AUTH` (`api-key` or `entra-id`) and resolved by
`resolveOpenAICompatibleAuthMode`:

- **`api-key`** (default) sends a static `OPENAI_COMPATIBLE_API_KEY` as the
  bearer credential. A missing or blank `OPENAI_COMPATIBLE_AUTH` retains this
  behavior; an explicit value other than `api-key` or `entra-id` throws
  "must be one of: api-key, entra-id", so an invalid mode fails closed.
- **`entra-id`** delegates authentication to Microsoft Entra ID through Azure
  Identity. `createEntraTokenProvider` returns an async API-key callback that
  the OpenAI SDK invokes per request, so a long-running OpenWiki model uses
  refreshed tokens without reconstruction. Azure Identity is loaded lazily on
  first invocation; a configured `AZURE_FEDERATED_TOKEN_FILE` selects
  `WorkloadIdentityCredential` (with `AZURE_CLIENT_ID` and `AZURE_TENANT_ID`)
  explicitly, otherwise the `DefaultAzureCredential` chain is used.

The token scope comes from `OPENAI_COMPATIBLE_ENTRA_SCOPE`, resolved by
`resolveOpenAICompatibleEntraScope`. Enterprise gateways normally declare their
own application ID URI as the scope; when the variable is unset or blank it
defaults to `DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE`
(`https://cognitiveservices.azure.com/.default`), the Azure OpenAI Cognitive
Services scope. The setup wizard collects an optional custom scope (`entra-scope`
step) and persists it only when Entra mode is chosen, alongside
`OPENAI_COMPATIBLE_AUTH=entra-id`.

`createEntraTokenProvider` validates the endpoint up front: it requires an
HTTPS `OPENAI_COMPATIBLE_BASE_URL` with no embedded username/password and
rejects cloud-metadata hostnames (`169.254.169.254`,
`metadata.google.internal`) before any credential is acquired, so an unsafe
endpoint never reaches Azure Identity. Token-acquisition and import failures
are rethrown as a generic "Unable to obtain a Microsoft Entra ID access token"
error that never attaches or logs the original SDK error (which can contain
response details and credential material), and a constructor failure clears
the cached provider so the next request can retry initialization.

`providerUsesEntraId` returns true only for the `openai-compatible` provider in
`entra-id` mode, and `providerRequiresApiKey` returns false for it (Entra does
not need a static API key). In `createModel`, the `apiKey` field is set to the
Entra token callback when `providerUsesEntraId(provider)` is true, otherwise to
the provider's static key — so a stale `OPENAI_COMPATIBLE_API_KEY` is ignored in
Entra mode. The Responses-API and streaming toggles still apply on top of Entra
auth, so the same renewable callback works across chat-completions and
Responses surfaces, JSON and SSE transports.

### Token limits

OpenWiki caps per-request output tokens through three settings, resolved by
`resolveConfiguredMaxOutputTokens`. The precedence has one provider-specific
exception before the neutral rule:

1. **OpenRouter legacy cap.** When the provider is `openrouter` **and**
   `OPENWIKI_OPENROUTER_MAX_TOKENS` is set, that value is used immediately — it
   wins even over the provider-neutral `OPENWIKI_MAX_OUTPUT_TOKENS`, so existing
   low-balance installations keep their provider-specific credit limit. This is
   a legacy cap retained because, without one, OpenRouter's credit pre-check
   budgets the model's full advertised output ceiling and rejects requests with
   HTTP 402.
2. **Provider-neutral cap.** Otherwise `OPENWIKI_MAX_OUTPUT_TOKENS` is parsed by
   `resolveMaxOutputTokens`, which accepts only a positive safe integer (no
   fractions, exponents, or hex). When set, it applies to every other provider.
3. **Bedrock default.** When the neutral setting is also unset and the provider
   is `bedrock`, `OPENWIKI_BEDROCK_MAX_TOKENS` caps output for the Bedrock
   Converse API. `resolveBedrockMaxTokens` **defaults to
   `BEDROCK_DEFAULT_MAX_TOKENS` (16000)** when unset, matching
   `@langchain/anthropic`'s built-in ceiling for Claude models — without an
   explicit `maxTokens`, Bedrock caps output at 4096 tokens and truncates long
   wiki pages mid-write. Override it for models with a lower ceiling.
4. When all of the above are unset and the provider is not `bedrock`, the resolved
   cap is `undefined` and the provider SDK's own default applies (Bedrock always
   gets the 16000 default).

In short: on OpenRouter, `OPENWIKI_OPENROUTER_MAX_TOKENS` (if set) overrides
everything; otherwise `OPENWIKI_MAX_OUTPUT_TOKENS` (if set) applies to all
providers; otherwise Bedrock gets its 16000 default and every other provider gets
`undefined`.

### Input prompt budget

`OPENWIKI_MAX_INPUT_TOKENS` caps the estimated size of the prompt a repository
worker sends to the model, an input-side control distinct from the output-token
caps above. `resolveMaxInputTokens` returns `undefined` when the variable is
unset, so the feature is opt-in. When set, it must trim to a positive safe
integer (the regex `^[1-9]\d*$` rejects fractions, exponents, hex, and zero) or
resolution throws "Expected a positive integer." `resolveRunConfig` reads the
resolved budget into `runConfig.maxInputTokens` (emitted on `--debug` as
`model.maxInputTokens`) and `runOpenWikiAgent` passes it into
`runNativeRepositoryGeneration`, which threads it to the planner and the page
workers.

`transcriptBoundingMiddleware` mounts `createTranscriptBoundingMiddleware`
only when a budget is configured — with no budget every earlier tool result is
kept in full, so bounding is off by default. The middleware runs before each
model call: it estimates the prompt size in characters as
`maxInputTokens * ESTIMATED_CHARS_PER_TOKEN` (4), counting the system prompt,
message content, and the JSON of assistant tool calls (where `write_file`/
`edit_file` carry whole page bodies). While the estimate fits the budget
nothing changes; once it exceeds it, tool results from earlier turns are cut
one at a time, oldest first, to their first
`DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT` (2,000) characters plus an omission
notice, stopping once the estimate drops back under half the budget
(`CUT_TARGET_BUDGET_SHARE` = 0.5, so a `maxInputTokens` of 20000 targets
10000 tokens). Tool results after the latest assistant message belong to the
current turn and are never cut, and stored agent state keeps every tool result
in full.
Because a transcript only grows between model calls, the cut set only extends
forward, keeping the prompt prefix sent on earlier turns stable and preserving
provider prompt caching.

In the credential diagnostics panel, `OPENWIKI_MAX_INPUT_TOKENS` is a non-secret
key shown verbatim and validated by its own `getMaxInputTokensWarnings` validator
(calling `resolveMaxInputTokens` and reporting "invalid input token limit"),
distinct from the output-token validators (`getMaxOutputTokensWarnings`,
`getBedrockMaxTokensWarnings`, `getOpenRouterMaxTokensWarnings`).

### Streaming and Responses API toggles

For the `openai-compatible` provider, three independent boolean toggles control
transport and capability, each true only when the value trims to `"true"`:

- `OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API`
  (`resolveOpenAiCompatibleUseResponsesApi`) routes generation through the OpenAI
  Responses API instead of chat completions.
- `OPENWIKI_OPENAI_COMPATIBLE_STREAMING` (`resolveOpenAiCompatibleStreaming`)
  forces the SSE streaming HTTP transport for every generation, for gateways that
  only serve streaming and otherwise fail silently with blank output.
- `OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED`
  (`resolveOpenAiCompatibleReasoningEffortSupported`) is the opt-in that gates
  whether the `openai-compatible` provider supports reasoning effort at all; see
  [Reasoning effort](#reasoning-effort) below.

A separate, distinct axis is `OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES`
(`resolveOpenAiCompatibleStreamMessages`), which controls how LangGraph surfaces
a run in the TUI ("messages" stream mode) rather than the HTTP transport.

`OPENWIKI_STREAM_IDLE_TIMEOUT` sets the milliseconds to wait for the first or
next Bedrock stream chunk; `resolveStreamIdleTimeoutForProvider` applies it only
to the `bedrock` provider, and a value of `0` disables the stream watchdog
entirely (stalled streams may then hang indefinitely).

`OPENWIKI_PAGE_CONCURRENCY` (`resolvePageConcurrency`) sets how many
repository page workers may run at once, accepting an integer from 1 to
`MAX_PAGE_CONCURRENCY` (8) and defaulting to `DEFAULT_PAGE_CONCURRENCY` (1) when
unset. Concurrent workers share one provider key, so they make transient rate
limits the common failure; the upper bound keeps a single key from being
rate-limit bound and keeps the progress view readable.

`OPENWIKI_PROVIDER_RETRY_ATTEMPTS` (`resolveProviderRetryAttempts`) sets the
provider retry count as a positive integer. An explicit value always wins. When
unset, the default adapts to the run's page concurrency: a single-worker run
gets `DEFAULT_PROVIDER_RETRY_ATTEMPTS` (3), while a concurrent run (more than
one page worker) gets `PARALLEL_PROVIDER_RETRY_ATTEMPTS` (5), because
concurrent workers make transient rate limits the common failure and need more
headroom.

`OPENWIKI_MAX_PAGE_MODEL_CALLS` (`resolveMaxPageModelCalls`) caps the total
number of model calls a single page worker may make for one page, bounding a
run that has gotten stuck in a retry loop. It accepts a positive safe integer
(regex `^[1-9]\d*$`, no fractions, exponents, or hex) and defaults to
`DEFAULT_MAX_PAGE_MODEL_CALLS` (100) when unset. `runNativeRepositoryGeneration`
reads the resolved limit into a `PageModelCallBudget`, which the page worker
pool consumes; when a page job exhausts its budget without submitting, the run
records a per-attempt limit message referencing the configured value rather
than failing the whole run.

### Reasoning effort

`OPENWIKI_REASONING_EFFORT` selects a reasoning effort from
`REASONING_EFFORT_VALUES` (`none`, `low`, `medium`, `high`, `xhigh`, `max`).
`resolveReasoningConfig` returns `undefined` when the variable is unset, but
throws when it is set to an invalid value, when the selected provider/model has
no reasoning capability, or when the value is outside the values that
capability supports. Reasoning capability is declared per provider and model in
`REASONING_CAPABILITIES`, and each capability also carries the transport used to
send it.

`REASONING_CAPABILITIES` declares three transports, each sent differently by
the agent's model constructor:

- **`responses-reasoning`** — OpenAI GPT-5.6 models on the `openai` and
  `openai-chatgpt` providers (and `openai-compatible` when the Responses-API
  opt-in is also set). Effort is sent as the Responses `reasoning.effort` payload.
- **`chat-completions-reasoning-effort`** — NVIDIA NIM, and `openai-compatible`
  when reasoning effort is opted in but the Responses API is not in use. Effort
  is sent as the chat-completions `reasoning_effort` kwarg.
- **`gemini-thinking-level`** — `gemini-3.6-flash` on the `gemini` provider.
  Effort is sent as the Gemini `thinkingLevel` option.

```mermaid
flowchart TD
  E["OPENWIKI_REASONING_EFFORT set"] --> R["resolveReasoningConfig"]
  R --> C{"getReasoningCapability"}
  C -- "openai / openai-chatgpt GPT-5.6" --> RR["responses-reasoning\nreasoning.effort"]
  C -- "nvidia NIM, openai-compatible (no Responses)" --> CC["chat-completions-reasoning-effort\nreasoning_effort kwarg"]
  C -- "gemini-3.6-flash" --> GT["gemini-thinking-level\nthinkingLevel"]
  C -- "openai-compatible, opt-in unset" --> U["unsupported → throws"]
```

For the `openai-compatible` provider specifically, reasoning effort is disabled
unless `OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED` is set to `true`.
`getOpenAiCompatibleReasoningCapability` returns `undefined` when that opt-in is
absent (so `resolveReasoningConfig` throws "not supported"), and otherwise picks
the transport from the Responses-API toggle: `responses-reasoning` when
`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API` is set, otherwise
`chat-completions-reasoning-effort`. It supports the full
`REASONING_EFFORT_VALUES` set regardless of transport. The Gemini capability
(`gemini-3.6-flash`) supports only `low`/`medium`/`high`, and the NVIDIA NIM
capability supports only `none`/`low`/`high`, so a value like `max` is rejected
for those models even though it is valid for OpenAI GPT-5.6.

### Preserve layout

`OPENWIKI_PRESERVE_LAYOUT` (`resolvePreserveLayout`) controls whether a
repository run reuses the existing on-disk wiki layout during initialization
rather than regenerating it. It accepts `"true"` or `"false"` (case-insensitive,
trimmed) and returns `undefined` when unset, so the setting is opt-in.
`runNativeRepositoryGeneration` reads the resolved flag; when it is true (or
when a previous `lastUpdate` layout fingerprint exists) the run's
`ClaimsStore.discoverPages` recovers the prior page set so unchanged pages keep
their existing content and placement. A value that is neither `true` nor
`false` throws "must be true or false.", so an invalid toggle fails closed
rather than silently regenerating the wiki.

## Configurable wiki directory

By default a repository run writes its wiki to a directory named `openwiki` at
the repository root. A repository can relocate it by adding a
`.openwiki.json` file at the root — a small JSON document that names an
alternative repository-relative directory. This is per-repository configuration,
read by `readRepositoryWikiConfig`/`readRepositoryWikiConfigSync` and resolved by
`resolveRepositoryWikiLocation` (and the synchronous
`resolveRepositoryWikiLocationSync`); it is independent of the
`~/.openwiki/.env` environment settings above.

The file must contain exactly one JSON object with one field,
`wikiDirectory` — any other shape (extra keys, arrays, non-objects, or a
non-string value) is rejected as a `RepositoryWikiConfigError`. The directory
value is validated and slash-normalized by `normalizeRepositoryWikiDirectory`:
backslashes are converted to forward slashes, it must be non-empty and
repository-relative (no absolute paths, no drive letters), must contain no
control characters, and each segment must be non-empty, non-dot, non-traversal,
unpadded — so `.`, `..`, and whitespace-padded segments are forbidden. The `.git`
directory is reserved and cannot be chosen. `resolveRepositoryWikiRoot` then
ensures the resolved path stays below the repository root, refusing anything
that escapes it.

Reading is hardened against symlink tricks: the file is opened with
`O_NOFOLLOW`, must be a regular file (never a symbolic link), and is re-checked
with `lstat` after the open so a pathname replacement cannot redirect the
parsed content. A symlink throws `ELOOP` and is reported as
"cannot be a symbolic link". The file is capped at
`MAX_REPOSITORY_WIKI_CONFIG_BYTES` (16 KiB); anything larger is rejected before
parsing.

Selection precedence combines three sources, recorded in the
`RepositoryWikiLocation.source` field:

```mermaid
flowchart TD
  R["resolveRepositoryWikiLocation"] --> RC["read .openwiki.json"]
  R --> OPT{"explicit requestedDirectory option?"}
  RC --> CONFLICT{"both set and differ?"}
  CONFLICT -- yes --> X["RepositoryWikiConfigError: moving a wiki is not supported"]
  CONFLICT -- no --> DIR["configured ?? requested ?? default 'openwiki'"]
  OPT -- yes --> DIR
  OPT -- no --> DIR
  DIR --> SRC["source = config / option / default"]
```

How the wiki directory is selected for one repository run.

A `.openwiki.json` value (`source: "config"`) wins over an explicit option
only when they agree; if both are present and differ, `resolveRepositoryWikiLocation`
throws a `RepositoryWikiConfigError` ("Moving a repository wiki is not
supported.") rather than silently switching directories — the wiki is pinned to
its first location. An explicit option alone is `source: "option"`, and the
absence of both falls back to `DEFAULT_REPOSITORY_WIKI_DIRECTORY` (`openwiki`,
`source: "default"`). `persistRepositoryWikiConfig` saves a custom selection
atomically (via `writeTextAtomic`) but is a no-op when the directory is the
default or when a non-matching config already exists, so it never overwrites or
moves an existing wiki.

The agent applies the resolved directory through `RepositoryWikiPaths`, which
canonicalizes page paths beneath `/<wikiDirectory>/` and exposes the
`quickstart.md` and `INSTRUCTIONS.md` locations. `runOpenWikiAgent` resolves the
location once per run (in repository output mode) and threads it through the run
context; local-wiki output mode ignores `.openwiki.json` and always uses the
default directory.

## File-exclusion glob patterns

Separate from the environment variables above, repository file access is gated
by a `.openwikiignore` file at the repository root. This is not read from
`~/.openwiki/.env` or `process.env`; it is a per-repo configuration loaded by
`OpenWikiIgnore.load` at the start of a run. A missing file is treated as "no
rules" (an inactive matcher), not an error, so a repository without a
`.openwikiignore` is unaffected.

Each line is a gitignore-style pattern compiled by `OpenWikiIgnoreRule`:
`*`/`**`/`?` globs (where `**/` spans zero or more directories and a bare `**`
spans anything), a leading `/` (or an embedded slash) anchors the pattern to the
repo root, a trailing `/` scopes it to directories, and a leading `!` negates a
previously excluded path. Rules apply in file order with last-match-wins, so a
later negated rule re-includes a path an earlier rule excluded. Matching is
case-insensitive (`i` flag) so that case-variant spellings of an excluded path
cannot slip past a rule on case-insensitive filesystems (macOS, Windows). Paths
are normalized before matching (`path.posix.normalize`) so that equivalent
spellings such as `./secrets/x`, `secrets/../secrets/x`, or backslash variants
cannot dodge an anchored rule; `..` is collapsed so it cannot escape the repo
root. The aggregate `OpenWikiIgnore.ignores` answer is threaded through the agent
backend, prompt, and run context as one cohesive object so the matching
semantics live in exactly one place; see [Agent runtime](../architecture/agent-runtime.md)
for how the doc agent applies it.

## Credential diagnostics

`getCredentialDiagnostics` produces one `CredentialDiagnostic` per key in
`CREDENTIAL_DIAGNOSTIC_ENV_KEYS`, comparing the file value against the
`process.env` value. Each entry reports its source — `process.env`, the env file
path, "process.env over <file>" when both are set, or `unset` — and a
masked preview. Non-secret settings (provider, model, token limits including
the input prompt budget, page concurrency, retry
attempts, base URLs, region, Google project/location, OpenRouter provider-only filter, the
Entra auth mode and scope, the Mistral base URL, and the boolean toggles, including
`OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES` and
`OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED`) are shown verbatim;
true secrets are previewed as a short masked fragment (or all-asterisks for short
values).

Diagnostics surface per-key warnings through a dedicated validator per key:
invalid provider, invalid model ID, invalid token limits (neutral output,
neutral input, Bedrock, and OpenRouter each have their own validator), invalid
boolean, invalid reasoning
effort, invalid retry attempts, invalid page concurrency, invalid stream idle
timeout, base-URL provider mismatches (Anthropic, Baseten, Bob, Fireworks, Mistral,
NVIDIA, OpenAI, the OpenAI-compatible base URL, and OpenRouter — each validated
through `getProviderBaseUrlWarnings`), credential
whitespace/newline/quote issues, and a warning that the Bedrock stream watchdog
is disabled when the idle timeout is `0`. The boolean validator
`getBooleanWarnings` covers all four `openai-compatible` toggles —
`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API`,
`OPENWIKI_OPENAI_COMPATIBLE_STREAMING`,
`OPENWIKI_OPENAI_COMPATIBLE_STREAM_MESSAGES`, and
`OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED` — reporting "invalid
boolean" for any value that does not trim to `true` or `false`.

`OPENWIKI_BEDROCK_MAX_TOKENS` is treated as a **non-secret diagnostic key**: its
value is shown verbatim in the panel and validated by its own
`getBedrockMaxTokensWarnings` validator (which calls `resolveBedrockMaxTokens`
and reports "invalid output token limit" on failure), distinct from the neutral
`getMaxOutputTokensWarnings`, the input-budget `getMaxInputTokensWarnings`, and
the OpenRouter `getOpenRouterMaxTokensWarnings` validators.

The base-URL override keys — including `OPENROUTER_BASE_URL` — are likewise
non-secret diagnostic keys: their values are shown verbatim (via
`isNonSecretDiagnosticKey`, which lists every hosted-provider base URL
alongside the provider/model/token settings and the Entra ID keys), and the
`getBaseUrlDiagnosticWarnings` dispatcher routes each to the matching
`getProviderBaseUrlWarnings` branch. The env-behavior test "validates the
OpenRouter base URL as a non-secret setting" pins this: a saved
`OPENROUTER_BASE_URL=not-a-url` shows up verbatim with an "invalid base URL"
warning.

## Secret sanitization

`sanitizeDiagnosticText` is the security boundary for anything shown to the user
or written to a log: every error message, header value, or provider response body
that could contain a credential must pass through it first. It redacts (1) the
exact values of secrets currently set in the environment — iterated over a fixed
list of credential env keys (provider API keys, AWS/Bedrock credentials, the
OpenAI-compatible key, `LANGSMITH_API_KEY`, the Mistral key, and Azure client
secret/certificate-password keys), replacing each with `[REDACTED:<KEY>]` — and
(2) anything matching known key/token shapes — OpenAI and OpenRouter `sk-…`
keys, `Bearer …` headers, LangSmith `ls…` tokens, and the
"Incorrect API key provided: …" phrasing. `getErrorMessage` routes user-facing
errors through this sanitizer (with a friendlier message for provider HTTP 500s).

`isSecretLikeKey`, backed by the shared `SECRET_KEY_PATTERN_SOURCE`, is the
single source of truth for deciding whether an object key name looks
secret-bearing (matching `api_key`, `authorization`, `bearer`, `token`,
`secret`, `password`, `user_id`, or `cookie`); every redaction path — diagnostics,
OpenRouter response bodies, and MCP tool args/results — shares it, so a key
redacted by one path is redacted by all. `isAuthError` classifies failures as
credential rejections from HTTP 401/403 status and the already-redacted message,
driving whether the CLI shows the authentication "how to fix" panel.
