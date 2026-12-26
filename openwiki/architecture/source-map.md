---
type: architecture-map
title: Source Map
description: Maps the OpenWiki /src directory to its owned subsystems, giving each one a responsibility and its principal entry files, and identifies the largest, most central files that anchor agent execution, the parallel page-worker pool, configuration, OKF v0.3 frontmatter validation, and repository generation.
tags: [source-map, architecture, subsystems, entrypoints, src-layout]
sources:
  - id: openwiki-source-c45a528335f5cf7306567dc9
    resource: repo://evals/deepswe/README.md
  - id: openwiki-source-a0ae0064681def9d035f11b2
    resource: repo://evals/deepswe/run.py
  - id: openwiki-source-92ae12d8c88734df7ebc7663
    resource: repo://evals/ledger/core/types.ts
  - id: openwiki-source-8fe49b679bb29b6d5403548c
    resource: repo://evals/ledger/reevaluate.ts
  - id: openwiki-source-bdd14aa92ae4a01628e282cd
    resource: repo://evals/ledger/run.ts
  - id: openwiki-source-97ffedc1258986c2ef57fb85
    resource: repo://evals/ledger/run/runner.ts
  - id: openwiki-source-2dc719639f40452478188d6b
    resource: repo://evals/ledger/system/openwiki-system.ts
  - id: openwiki-source-33844b1c2c98eca457fd6142
    resource: repo://evals/ledger/tsconfig.json
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-0ad86abe7202c4e4d6897f34
    resource: repo://src/agent/agent-backend.ts
  - id: openwiki-source-f8b008ed89162a0e204fc02d
    resource: repo://src/agent/bob.ts
  - id: openwiki-source-049f71d42424ecd8987d5e9f
    resource: repo://src/agent/entra-auth.ts
  - id: openwiki-source-a953060a04ccefcf777de48e
    resource: repo://src/agent/index.ts
  - id: openwiki-source-8b316b2a9d744597bffd9c56
    resource: repo://src/agent/repository-prompts.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-73e36256f612bf9dbe62d127
    resource: repo://src/agent/translation-middleware.ts
  - id: openwiki-source-69abc6f0f641147820a274bc
    resource: repo://src/agent/utils.ts
  - id: openwiki-source-239b2968fb2bcd073e89cedc
    resource: repo://src/claims/brains/code/runtime.ts
  - id: openwiki-source-2b28ddc861d155a44b3cc432
    resource: repo://src/claims/brains/code/store.ts
  - id: openwiki-source-75ba41da829774fe72b7a0af
    resource: repo://src/claims/evidence/repository/resolver.ts
  - id: openwiki-source-638173446de4138fa3a622a8
    resource: repo://src/claims/guidance.ts
  - id: openwiki-source-5c43e3fe562cf274dd6a5564
    resource: repo://src/cli/cli.tsx
  - id: openwiki-source-3fc16f0371ced4d94330f06c
    resource: repo://src/cli/commands.ts
  - id: openwiki-source-093863c0390c8bcc175fd22b
    resource: repo://src/cli/run-log/reducer.ts
  - id: openwiki-source-80451f737481427280452b95
    resource: repo://src/cli/run-log/types.ts
  - id: openwiki-source-8d81ffb5996861d05633851c
    resource: repo://src/cli/run-mode.ts
  - id: openwiki-source-d80f123259efa4712b198b63
    resource: repo://src/cli/startup.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-c2770ac037a7f4b0116a0dc5
    resource: repo://src/config/env.ts
  - id: openwiki-source-f1dd0edb129e50f253618ff4
    resource: repo://src/config/reasoning.ts
  - id: openwiki-source-3632bcf6292cc01fef69c5b7
    resource: repo://src/connectors/registry.ts
  - id: openwiki-source-1197594de038075f3570340c
    resource: repo://src/generation/page-jobs.ts
  - id: openwiki-source-674d6e5badef7368ab04f064
    resource: repo://src/generation/page-manifest.ts
  - id: openwiki-source-7c5ecb56558cc061dab24f9d
    resource: repo://src/generation/repository-run.ts
  - id: openwiki-source-080c4525024a9b689e361cbb
    resource: repo://src/generation/run-state.ts
  - id: openwiki-source-c6189f89b3f67d0cbf87739f
    resource: repo://src/ingestion/ingestion.ts
  - id: openwiki-source-ada7fcb0bef11e183302d637
    resource: repo://src/integrations/core/begin-view.ts
  - id: openwiki-source-410e7efbe6dee8c4d43e9b4d
    resource: repo://src/integrations/core/protocol.ts
  - id: openwiki-source-3c86ca0bb7fbb79f2be66a2b
    resource: repo://src/integrations/core/retrieval-tools.ts
  - id: openwiki-source-58835b77ce38a0dd1fed8d09
    resource: repo://src/integrations/core/session-manager.ts
  - id: openwiki-source-de8ae1002d3cb76f17b88053
    resource: repo://src/integrations/install/install-paths.ts
  - id: openwiki-source-2557815e72f267f9941d446a
    resource: repo://src/integrations/install/installer.ts
  - id: openwiki-source-c194ba7f94bf86a83012a7b4
    resource: repo://src/integrations/install/registry.ts
  - id: openwiki-source-0d3cbb56d1014c5a7cb718ba
    resource: repo://src/integrations/install/skill-bundle.ts
  - id: openwiki-source-f8d9d540e042f0435d885368
    resource: repo://src/integrations/install/types.ts
  - id: openwiki-source-eab9328975981f427c4218d0
    resource: repo://src/integrations/mcp/server.ts
  - id: openwiki-source-4072ea10a7d7d1352adfe32c
    resource: repo://src/integrations/pi/openwiki.ts
  - id: openwiki-source-1324a62ac93d0625148b498e
    resource: repo://src/mermaid/dom-shim.ts
  - id: openwiki-source-4fbeebe90bb8c6910ecd1b3d
    resource: repo://src/mermaid/fences.ts
  - id: openwiki-source-3a971b24f14be56fa16b8e4b
    resource: repo://src/mermaid/validate.ts
  - id: openwiki-source-54432f9303757678a104d85f
    resource: repo://src/okf/frontmatter.ts
  - id: openwiki-source-5835357b69a5869be210533b
    resource: repo://src/okf/index-sync.ts
  - id: openwiki-source-4a038504622ac182ad669f20
    resource: repo://src/okf/version.ts
  - id: openwiki-source-04a008dbe4969919f7141a55
    resource: repo://src/platform/diagnostics.ts
  - id: openwiki-source-2f1e489d53c52a0582582659
    resource: repo://src/platform/fs-errors.ts
  - id: openwiki-source-242af4858d26d1fea5f91cd7
    resource: repo://src/repository-wiki/config.ts
  - id: openwiki-source-b27cd664e538236eabb82410
    resource: repo://src/repository-wiki/ownership.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
  - id: openwiki-source-964ae6efe5fedf7f60c60d02
    resource: repo://src/repository-wiki/preparation.ts
  - id: openwiki-source-c923e23504de7a6af7799a24
    resource: repo://src/scheduling/schedules.ts
  - id: openwiki-source-7388b63c6f928737a7109779
    resource: repo://src/setup/credentials/steps.ts
  - id: openwiki-source-7c7ce1305f8f14f43fec29de
    resource: repo://src/setup/credentials/use-init-setup.ts
  - id: openwiki-source-14d4f389b56575bb7afd1310
    resource: repo://src/setup/onboarding.ts
  - id: openwiki-source-a1d0931b37e6e9efdee37e97
    resource: repo://src/telemetry/index.ts
  - id: openwiki-source-04684180af5ec3c4b1911941
    resource: repo://src/telemetry/taxonomy.ts
  - id: openwiki-source-d92f623adbf6b31c3542d58d
    resource: repo://src/visualize/graph.ts
  - id: openwiki-source-4d856d692c32be213c8c46b4
    resource: repo://src/visualize/server.ts
  - id: openwiki-source-d485c898eb60ebb173072eab
    resource: repo://test/agent/stream-redaction.test.ts
generated: { by: "openwiki/0.11.0", at: "2026-12-26T08:04:48.429Z" }
verified:
  - by: openwiki/0.11.0
    at: 2026-12-26T08:04:48.429Z
---

# Source Map

This page maps the `/src` tree to the subsystems it owns. It is organized by
responsibility, not as a file listing: each subsystem gets a one-line role and
its principal entry file(s). Use it to find where a concern lives before diving
into a subsystem's own page.

Related reading: [architecture overview](./overview.md),
[agent runtime](./agent-runtime.md),
[grounded claims](../concepts/grounded-claims.md),
[repository generation](../workflows/repository-generation.md),
[connectors](../integrations/connectors.md), and
[evaluation subsystem](../testing/evals.md).

## The central files

Three files carry a disproportionate share of the system and are worth knowing
before anything else.

- **`src/agent/index.ts`** (the largest source file) owns the LLM agent surface.
  It builds and runs the OpenWiki agent (`runOpenWikiAgent`,
  `createOpenWikiAgent`), resolves and constructs the chat model across every
  supported provider (`resolveModelId`, `createModel`), manages the LangGraph
  checkpoint thread and its history (`createOpenWikiThreadId`,
  `pruneCheckpointHistory`, `resolveCheckpointTarget`), and parses streamed
  agent events into `OpenWikiRunEvent`s (`parseStreamEvent`,
  `parseAgentStreamChunk`, and the `parseUpdatesChunk` helper it dispatches to
  for `'updates'`-mode LangGraph state-delta chunks, which extracts the first
  non-empty assistant text from the per-node output objects). While streaming,
  `parseAgentStreamChunk` suppresses content blocks whose `type` includes
  `file` or `image` (notably `file`, `input_file`, and `image_url` base64
  blobs) so they never reach the terminal — behavior pinned by
  `test/agent/stream-redaction.test.ts`. `createModel`'s `openai-compatible`
  branch delegates authentication to Microsoft Entra ID when
  `resolveOpenAICompatibleAuthMode` is `entra-id`, wiring
  `createEntraTokenProvider` (from `agent/entra-auth.ts`) as the OpenAI SDK
  API-key callback so a long-running model uses refreshed Entra tokens without
  reconstruction. `createModel`'s `mistral` branch requires
  `MISTRAL_API_KEY` and forbids a non-empty `OPENAI_CUSTOM_HEADERS` (the
  Mistral endpoint is OpenAI-compatible, so it shares the `ChatOpenAI`
  configuration). `createModel`'s `openrouter` branch builds a
  `ChatOpenRouter` whose `baseURL` is `resolveProviderBaseUrl("openrouter")`,
  which returns an `OPENROUTER_BASE_URL` override when set and non-empty else
  falls back to the `OPENROUTER_BASE_URL` constant
  (`https://openrouter.ai/api/v1`), so an override targets a regional endpoint
  such as `https://us.openrouter.ai/api/v1` rather than the default; the
  `--debug` OpenRouter request-capture matcher (`isOpenRouterFetchInput`)
  follows the same resolved base URL.
- **`src/config/constants.ts`** is the single large registry of stable strings:
  the `openwiki` directory name and the page-manifest/update-metadata paths, plus
  the provider environment-variable key names and defaults for every supported
  provider (`OPENAI_API_KEY_ENV_KEY`, `ANTHROPIC_API_KEY_ENV_KEY`, Bedrock/Vertex,
  Gemini, OpenRouter, Baseten, Copilot, Fireworks, Nebius, NVIDIA, the IBM Bob
  keys (`BOB_API_KEY_ENV_KEY`, `BOB_BASE_URL_ENV_KEY`), the Mistral keys
  (`MISTRAL_API_KEY_ENV_KEY`, `MISTRAL_BASE_URL_ENV_KEY`), the `openai-compatible`
  keys — including the `OPENAI_COMPATIBLE_AUTH_ENV_KEY` (`api-key`/`entra-id`)
  mode selector, the `OPENAI_COMPATIBLE_ENTRA_SCOPE_ENV_KEY` scope and its
  `DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE` Azure Cognitive Services default, the
  `OPENAI_COMPATIBLE_STREAM_MESSAGES_ENV_KEY` and
  `OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_ENV_KEY` gates — and the
  connector OAuth keys) and the `OpenWikiProvider` union (which includes the
  `bob` and `gemini-enterprise` providers). `resolveConfiguredProvider` now
  infers the `mistral` provider from a set `MISTRAL_API_KEY_ENV_KEY` value. It also owns the output-token
  ceilings: `resolveConfiguredMaxOutputTokens` picks the right provider-specific
  setting (OpenRouter's legacy `OPENWIKI_OPENROUTER_MAX_TOKENS` first, then
  `OPENWIKI_MAX_OUTPUT_TOKENS`), and `resolveBedrockMaxTokens` falls back to
  `BEDROCK_DEFAULT_MAX_TOKENS` (16000) so Bedrock's 4096-token default does not
  truncate long pages. It additionally gates reasoning effort, stream mode, and
  Entra ID authentication for `openai-compatible` providers: it exports
  `OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_ENV_KEY` and
  `resolveOpenAiCompatibleReasoningEffortSupported`, which `reasoning.ts` consults
  to decide whether an `openai-compatible` model advertises a reasoning
  capability, `providerUsesResponsesApi`, which selects the
  `responses-reasoning` vs `chat-completions-reasoning-effort` transport, and
  `resolveOpenAiCompatibleStreamMessages` (the
  `OPENAI_COMPATIBLE_STREAM_MESSAGES_ENV_KEY` resolver), which opts an
  `openai-compatible` endpoint back into LangGraph's `"messages"` stream mode.
  `resolveOpenAICompatibleAuthMode` reads `OPENAI_COMPATIBLE_AUTH_ENV_KEY`
  (defaulting to `api-key`, failing closed on an invalid value) and
  `providerUsesEntraId` reports whether a provider delegates authentication to
  Azure Identity; `resolveOpenAICompatibleEntraScope` returns the configured
  scope or the Cognitive Services default. It also resolves repository
  page-worker concurrency (`resolvePageConcurrency`, clamping
  `OPENWIKI_PAGE_CONCURRENCY` between `DEFAULT_PAGE_CONCURRENCY` of 1 and the
  `MAX_PAGE_CONCURRENCY` cap of 8) and the provider retry count
  (`resolveProviderRetryAttempts`, which raises the default from
  `DEFAULT_PROVIDER_RETRY_ATTEMPTS` to `PARALLEL_PROVIDER_RETRY_ATTEMPTS` when
  more than one worker runs, since concurrent workers make transient rate
  limits the common failure), the Bedrock stream-idle watchdog
  (`resolveStreamIdleTimeout`/`resolveStreamIdleTimeoutForProvider`, reading
  `OPENWIKI_STREAM_IDLE_TIMEOUT`), and the LangSmith trace-thread id shared by
  one run's planner and page workers (`resolveTraceThreadId`, returning the
  `OPENWIKI_TRACE_THREAD_ID` override when set and non-empty, else the durable
  `runId`, so a run's separate traces group into one thread and a resumed run
  keeps the same thread). Nearly every subsystem imports its identifiers
  from here.
- **`src/generation/repository-run.ts`** owns the repository-generation
  lifecycle. It drives the plan-then-page workflow across a six-operation
  surface: `beginRepositoryRun`, `submitRepositoryPlan`, `nextRepositoryPage`,
  `inspectRepositoryPageClaims`, `submitRepositoryPage`, and
  `finishRepositoryRun`, wiring together the run state, claims runtime, wiki
  finalizer, and OKF frontmatter validation — including deterministic
  frontmatter repair (`repairPersistedFile`) before a page job is accepted.
  `beginRepositoryRun` resolves the requested language up front
  (`resolveLanguage`) and rejects an unrecognized language with
  `invalid_input` rather than falling back to English, since run state cannot
  change its language after a start. `nextRepositoryPage` returns the first
  non-excluded pending job plus its `existingClaimCount` and only the
  `claimsRequiringAttention` (Claims carrying a stale or unresolved issue), so
  focused updates need not re-emit issue-free Claims; it accepts an `exclude`
  set of already-claimed job ids so several workers can own distinct pending
  jobs at once, and ownership stays process-local so the durable checkpoint
  only records `pending`/`skipped`/`complete`. `inspectRepositoryPageClaims`
  exposes the page's complete compact Claim set on demand for workers that
  intend to revise or remove otherwise-current content. `submitRepositoryPage`
  takes sparse Claim decisions (`confirmedClaimIds`/`claims`/`retractedClaimIds`)
  which `reconcilePageClaims` turns into confirm/update/add/retract operations,
  retaining omitted issue-free Claims; its page-local finalize excludes other
  in-flight pending pages and the plan's `deferredClaimPages`, so a concurrent
  worker or a deferred stale-claim page never records transient bytes. The
  shared-state mutations of `submitRepositoryPage` and `skipRepositoryPage` run
  under `withRunMutation`, a per-run promise chain keyed by object identity, so
  concurrent workers never lose a completion while the model-owned work stays
  outside the lock. It also owns the skip-failed-page-workers path:
  `captureRepositoryPageSnapshot` records the pending page and its claims
  sidecar before a worker runs, `restoreRepositoryPage` (also used between
  worker retries) restores the page markdown and sidecar, `skipRepositoryPage`
  rolls a failed worker back (restoring the page markdown and sidecar, marking
  the job `skipped`), and `restoreRepositoryPageMarkdown` re-applies the
  snapshot during `finishRepositoryRun` for every skipped job, tolerating a
  not-found page when the snapshot recorded no markdown. A plan may carry
  `deferredClaimPages` — stale Claim pages an update deliberately leaves for a
  later full run: `createRepositoryPlan` (in `page-jobs.ts`) populates the set
  only when the `deferUnplannedClaimIssues` input (on `protocol.ts`'s
  `SubmitPlanInput`, threaded through `session-manager.ts`) is set on an
  `update`, skipping the required-claim-issue jobs it would otherwise insert;
  the set is part of `RepositoryRunPlan` (`run-state.ts` schema) and is compared
  by `samePlanIgnoringJobIds`, so a duplicate plan submission matches only when
  the deferred set agrees. `finishRepositoryRun` folds `deferredClaimPages` into
  its `skippedPages` set so the strict whole-run finalize excludes both skipped
  and deferred stale-claim pages, leaving them for reconsideration on the next
  update.

## Subsystems

### agent — LLM agent construction, translation, and repository authoring loop

Owns model/provider wiring, the agent tool loop, the wiki-language translation
pass, and the machinery that turns a run into wiki pages. Principal entry:
`src/agent/index.ts`. Supporting owners include
`src/agent/repository-runner.ts` — the **native** plan/page tool loop that
calls into `generation/repository-run.ts`, and the in-process counterpart to the
**host-driven** `integrations/core/session-manager.ts` adapter (both drive the same
six-operation lifecycle, but the runner owns a bounded page-worker pool and emits
`RepositoryGenerationProgressEvent`s while the session manager exposes the lifecycle
as MCP tools one operation at a time). `src/agent/types.ts` owns the
`OpenWikiRunEvent` union consumed by the CLI, including
`RepositoryGenerationProgressEvent` (with `stage`, `page`/`pageIndex`/`pageCount`,
`completedCount`, and `inFlightPages` for the concurrent pool). `src/agent/utils.ts`
(run-context construction, content/source snapshots, and update-metadata
persistence shared by the generation lifecycle), `src/agent/docs-only-backend.ts`
(the sandboxed shell/filesystem backend), `src/agent/agent-backend.ts`
(`createAgentBackend` mounts the wiki backend plus fixed virtual mounts for
conversation history and bundled skills behind an `OpenWikiCompositeBackend`
that validates `glob`/`grep` file filters before they reach any mounted backend
— `globPatternError` rejects parenthesized and over-nested brace patterns and
`glob` catches the recursive-matcher overflow, returning a bounded retry
instruction instead of crashing the worker), the OKF and translation middleware
(`okf-middleware.ts`, `translation-middleware.ts`), the prompt builders
(`prompt.ts`, `repository-prompts.ts`), read-boundary enforcement
(`openwiki-ignore.ts`), wiki post-processing (`wiki-finalizer.ts`,
`wiki-link-validator.ts`, `wiki-replacement.ts`), the ChatGPT/Vertex auth
surfaces (`openai-chatgpt-oauth.ts`, `vertex-surface.ts`), the Microsoft Entra
ID token provider (`entra-auth.ts`, whose `createEntraTokenProvider` builds an
OpenAI SDK credential callback backed by Azure Identity — lazily loading
`@azure/identity`, selecting `WorkloadIdentityCredential` when
`AZURE_FEDERATED_TOKEN_FILE` is set else `DefaultAzureCredential`, rejecting
non-HTTPS or metadata-host endpoints, and never surfacing the original Identity
error — wired into `createModel`'s `openai-compatible` `entra-id` branch), and
the IBM Bob fetch adapter (`bob.ts`, whose `createBobFetch` rewrites
`Authorization: Bearer …` to `Apikey <key>` and sets the
`ibm-bob-openwiki-provider` `User-Agent` required by Bob's Cloudflare WAF —
wired into `createModel`'s `bob` branch).

`src/agent/translation-middleware.ts` owns the wiki-language translation pass
that runs before the agent on every `update`. `resolveTranslationPlan` resolves
a `TranslationPlan` (or `undefined` for non-`update` commands): the wiki's language
is persisted state, so an `update` inherits it unless `--language` requests a
different one, and a full translate-all pass is warranted only when the requested
language's primary subtag differs from the persisted one (avoiding a needless
retranslation for a region-only change such as `en` to `en-GB`).
`createWikiTranslationMiddleware` mounts a `beforeAgent` hook that closes the gap
an incremental update alone would leave — it retranslates just the pages a prior
run left marked `openwiki_translation_pending` on a plain update, and every page on
a real language switch — writing the model output back through the sandboxed
docs-only backend. A single page's translation failure never aborts the run: the
page keeps its previous language and is stamped for retry, reported through
`onWarning`. The raw translated Markdown is kept out of the token stream (tagged
`langsmith:nostream`); one status line is announced instead. `index.md`,
`log.md`, and `INSTRUCTIONS.md` are never translated. `createOpenWikiAgent`
mounts the middleware whenever a translation plan exists.

`repository-runner.ts` owns the native runner's full responsibility set.
`runNativeRepositoryGeneration` drives the loop — begin the durable run
(`beginRepositoryRun`), run the bounded planner (`runPlanningAgent`,
L850–L953), then run every pending page with fresh shell-free workers
(`runPendingPageAgents` L1050 / `runWorkerLoop` L1143) — emitting
`repository_progress` events at each stage (`noop`, `planning`, `generating`,
`finalizing`); the `generating` event from `emitGeneratingProgress` reports the
focused page's position plus, when more than one worker is configured, the
`completedCount` and the `inFlightPages` list. `runPageAgent` (L1521–L1562)
captures a `RepositoryPageSnapshot` via `captureRepositoryPageSnapshot` before
any model work, then runs up to `PAGE_WORKER_ATTEMPT_LIMIT` (2) attempts via
`runPageWorkerAttempt` (L1575+); a worker that exits without submitting is
reset to the pre-run snapshot with `restoreRepositoryPage` before the retry, and
if it still fails it calls `skipRepositoryPage` to restore the page and mark it
`skipped`, collecting the snapshots and passing them to `finishRepositoryRun`
so skipped pages keep their pre-work content and are reconsidered on the next
update. A rate-limit failure surfaces to the pool immediately rather than
retrying. Each worker attempt is given an `inspect_claims` tool (backing
`inspectRepositoryPageClaims`) and a `submit_page` tool (backing the sparse
`submitRepositoryPage`). The planner and every page worker are grouped into one
LangSmith thread: `resolveTraceThreadId` (from `config/constants.ts`) supplies
the shared `configurable.thread_id` passed to `streamWorkerTools` (L1729);
`PLANNER_AGENT_NAME` (L956) names the planner trace and `workerAgentName(page)`
(L966) names each page-worker trace, so a run's thread reads as one planner and
one worker per page. `parseWorkerToolEvent` (L1769) normalizes DeepAgents
`tools`-stream chunks into bounded tool lifecycle events (dropping worker
narration and any tool outside `WORKER_TOOL_NAMES`).

The planner and page-worker middleware stacks each compose OpenWiki
middlewares. `createWorkerToolCallRecoveryMiddleware` (L174) recovers a worker
turn that would otherwise exit silently before its completion tool succeeds:
LangGraph's default router treats an empty `tool_calls` array as a finished
turn, so the middleware inspects each model response for a turn that ended in
plain text before the completion tool was accepted (checked for the planner via
a `hasCompleted` callback), a response that stopped at the output-token limit,
or a response carrying only unparseable (invalid) tool calls, and retries in
place up to `MAX_INCOMPLETE_TOOL_CALL_RETRIES` (2) times with a concise
correction prompt (never echoing truncated arguments). `createTranscriptBoundingMiddleware`
(L489) fits a worker's transcript within an estimated prompt budget before it
reaches the provider — `boundTranscriptMessages` (L444) estimates the prompt
size in characters and, when it exceeds the budget, cuts earlier tool results
in batched passes: it replays the transcript request by request, and once an
estimate exceeds the budget it cuts `ToolMessage` results oldest first until
the transcript fits half the budget (the `CUT_TARGET_BUDGET_SHARE` target),
leaving results after the latest assistant message (the current turn)
untouched; the cut set only extends forward, which keeps provider prompt
caching effective, and stored agent state keeps every tool result in full.
The middleware is mounted only when a `maxInputTokens` budget is configured
(`transcriptBoundingMiddleware`, L512), so a worker keeps every earlier tool
result by default. `NO_DELEGATION_MIDDLEWARE` (L134) strips the general-purpose `task`
tool that DeepAgents 1.12 adds even with empty subagents, so the non-delegating
repository workers keep a bounded tool surface; inside its `wrapModelCall`,
`coerceRepositoryWorkerModelResponse` (L529) normalizes OpenAI-compatible
streaming aggregates that arrived without `role: "assistant"` (for example
reasoning-only first deltas) back to `AIMessage`/`AIMessageChunk` with parsed
tool calls before LangChain validates the `wrapModelCall` response.

Each page worker also runs under a per-attempt **page-model-call budget**
(`PageModelCallBudget`, L1329), a `BaseCallbackHandler` that counts every model
start — including in-turn recovery and DeepAgents' own summarization calls —
against the resolved `OPENWIKI_MAX_PAGE_MODEL_CALLS` limit
(`resolveMaxPageModelCalls` in `config/constants.ts`, default
`DEFAULT_MAX_PAGE_MODEL_CALLS` of 100), throwing once it is exhausted so a
runaway worker ends as a skipped page rather than looping forever. Its
`pageMiddleware` (mounted in the worker's stack at L1661) enforces **seed
coverage**: on the first `submit_page` call it checks that every seed path
assigned to the page has been read (matching `read_file` reads against the
`seedPaths`), and if any seed path is unread it rejects the submission with the
unread paths and asks the worker to cover them or state why they are
irrelevant before resubmitting. The same middleware bounds research — a
`researchLimit` (at most half the remaining budget) gates repeated `ls`/`grep`/
`read_file` lookups, skips exact-duplicate calls (reusing the earlier result),
and, once the budget falls low, narrows the allowed tool set from the full
surface to `DRAFT_PAGE_TOOLS` (read-only verification) and finally
`FINISH_PAGE_TOOLS` (submit-only), appending reminders that tell the worker to
stop searching and write from verified evidence. The budget is threaded from
`runNativeRepositoryGeneration` through the pool into each
`runPageAgent`/`runPageWorkerAttempt` call, and registers itself as a callback
on the worker stream so its count covers every model call in the attempt.

`runPendingPageAgents` runs an in-process page-worker pool rather than a single
sequential worker. The pool size is the resolved `OPENWIKI_PAGE_CONCURRENCY`
(between `DEFAULT_PAGE_CONCURRENCY` of 1 and the `MAX_PAGE_CONCURRENCY` cap of
8); the CLI resolves it via `resolvePageConcurrency` in `config/constants.ts`
and threads it through `runNativeRepositoryGeneration`. The pool is
process-local bookkeeping (a `PageWorkerPool` of claimed jobs, in-flight pages,
a live worker limit, and skipped snapshots) — the durable checkpoint never
records who owns a pending job, so a resumed run rebuilds ownership from
scratch. `acquireNextJob` serializes job selection so two loops never claim the
same pending job (passing already-claimed ids as `exclude` to
`nextRepositoryPage`). With more than one worker the quickstart page is held
back to a final single-worker pass so its task-routing map links to pages that
already exist. The shared-state mutations of `submitRepositoryPage` and
`skipRepositoryPage` run under `withRunMutation`, a per-run promise chain keyed
by object identity, so concurrent workers never lose a completion while the
model-owned work stays outside the lock. A worker that fails on a provider rate
limit (`isRateLimitError`) lowers the live pool size by one, never below 1; a
fatal submission error stops new work but lets in-flight workers submit or
skip, then rethrows before `finishRepositoryRun` so a run never finalizes with
pending jobs.

### generation — repository run lifecycle and page jobs

Orchestrates a full repository wiki build. Principal entry:
`src/generation/repository-run.ts`, which imports `resolveLanguage`/
`requireResolvedLanguage` from `platform/language.ts` so `beginRepositoryRun`
can reject an unrecognized language before any run state is written.
`src/generation/run-state.ts` owns the durable on-disk checkpoint (`.run.json`,
schema-versioned, with `planning`/`generating` phases and `pending`/`skipped`/
`complete` page-job statuses) so runs resume after interruption.
`src/generation/page-jobs.ts` builds the plan (`createRepositoryPlan`) and
reconciles per-page Claims (`reconcilePageClaims`), turning sparse
`confirmedClaimIds`/`claims`/`retractedClaimIds` decisions into
confirm/update/add/retract operations while retaining omitted issue-free
Claims. `createRepositoryPlan` also emits the plan's `deferredClaimPages`:
when an `update` carries `deferUnplannedClaimIssues`, it skips the
required-claim-issue jobs it would otherwise insert and records the affected
stale-Claim pages for a later full run (an `init` plan cannot defer and is
rejected if it tries). `src/generation/page-manifest.ts`
owns the committed page-correctness ledger (`openwiki/.page-manifest.json`,
schema-versioned via `REPOSITORY_PAGE_MANIFEST_SCHEMA_VERSION`), recording each
completed page's git head, source fingerprint, page version, and producer
provenance (`completedBy`, `completedRunId`), and is read and rewritten by
`finishRepositoryRun` to reconcile coverage after skipped pages.
`src/generation/errors.ts` defines `RepositoryRunError`. The lifecycle exposes a
six-operation surface (`beginRepositoryRun`, `submitRepositoryPlan`,
`nextRepositoryPage`, `inspectRepositoryPageClaims`, `submitRepositoryPage`,
`finishRepositoryRun`); `submitRepositoryPlan` normalizes a proposal via
`createRepositoryPlan` and persists the `RepositoryRunPlan` (its `pages`,
`deletePages`, and `deferredClaimPages`), while a duplicate plan submission is
accepted only when `samePlanIgnoringJobIds` finds the same ordered pages,
`deletePages`, and `deferredClaimPages` (ignoring generated job ids).
`nextRepositoryPage` returns `claimsRequiringAttention`
and `existingClaimCount` rather than the full Claim set;
`inspectRepositoryPageClaims` returns the complete compact Claim set on demand.
Its snapshot/skip/restore operations (`captureRepositoryPageSnapshot`,
`restoreRepositoryPage`, `skipRepositoryPage`, `restoreRepositoryPageMarkdown`)
let a failed page worker be rolled back to its pre-work state and marked
`skipped` rather than failing the whole run; `restoreRepositoryPage` (also used
between worker retries) restores both the page markdown and its Claims sidecar,
while `restoreRepositoryPageMarkdown` tolerates a not-found page when the
snapshot held no markdown, so deleting a newly added page counts as a clean
restore — `isNotFoundBackendError` recognizes both the `file_not_found`
backend status and the filesystem `ENOENT` pattern so a missing file during
snapshot/restore is treated as a clean absence rather than a hard failure; `finishRepositoryRun` requires a snapshot for every skipped job
(matching `jobId` and `path`) and re-applies those snapshots before finalizing,
folding `deferredClaimPages` into its `skippedPages` set so the strict
whole-run finalize excludes both skipped and deferred stale-claim pages.

### claims — grounded-claim persistence, reconciliation guidance, and evidence resolution

Owns the grounded-claims model: strict per-page claim sidecars and the evidence
that backs them. `src/claims/brains/code/runtime.ts` (`prepareClaimsRuntime`)
assembles process-local claims state used by a repository run;
`src/claims/brains/code/store.ts` (`ClaimsStore`) validates and persists claim
sidecars with a schema version; `session.ts` inspects and replaces page claims;
`preflight.ts` computes stable grounding issues. `src/claims/core/` holds
mutations, error types, and the resolver cache. `src/claims/evidence/repository/`
resolves and relocates `repo://` evidence resources (`resolver.ts`,
`resource.ts`), including opaque line-range relocation metadata encoded into
evidence versions. `src/claims/guidance.ts` is the shared model-facing Claims
standard: it exports `CLAIMS_SUBSTANCE_GUIDANCE` (the rules for selecting
substantive, atomic propositions over shallow per-symbol facts) and
`CLAIMS_RECONCILIATION_GUIDANCE` (the sparse-reconciliation rules), consumed
verbatim by the page-worker prompt (`repository-prompts.ts`), the `submit_page`
tool description, and the MCP server `INSTRUCTIONS` so the model sees one
standard across every surface.

### okf — Open Knowledge Format frontmatter, indexing, and verification

Owns OKF concept-page structure. `src/okf/frontmatter.ts` is the principal
entry: it validates OKF frontmatter (`validateOkfFrontmatter`) against the OKF
v0.3 grammar, including the trust families — `generated`, `verified`,
`sources`, `status`, and `stale_after` — via `validateTrustFamilies`, and the
v0.3 timestamp grammar (`isOkfTimestamp` accepts only an RFC 3339 datetime
with an explicit UTC offset or a `YYYY-MM-DD` date, validated with real
calendar components so a regex-shaped but impossible value is rejected). It
reads and writes individual fields while preserving unrelated front-matter
lines byte-for-byte (`parseFrontmatterFields`, `readFrontmatterField`,
`setFrontmatterField`), and stamps producer-owned control fields
(`setGeneratedEvent`, `setOkfSources`, `setOkfVerified`). It also
deterministically repairs persisted pages (`repairOkfFrontmatter`,
`repairPersistedFile`, re-exported as `normalizeConceptContent`), which the
repository lifecycle calls before accepting a page: repair removes invalid
optional scalars and conformant-only trust/list entries, derives a fallback
`type`/`title` only when missing, and never rewrites a proven-conformant
assertion. `index-sync.ts` and `index-labels.ts` keep index pages and
concept-type labels in sync — `renderRootFrontmatter` in `index-sync.ts`
preserves the bundle-root `index.md` front matter on regeneration, declaring
`okf_version` (`OKF_VERSION` from `version.ts`, currently `0.3`) by
line-editing only the `okf_version` line and keeping every other key/value
(`title`, `description`, `license`, extensions) as written; `claims-verification.ts`
synchronizes and rolls back claim verification; `generated-provenance.ts` and
`claim-sources.ts` handle provenance metadata.

### connectors — external read-only knowledge sources

Owns the built-in source connectors and their MCP plumbing.
`src/connectors/registry.ts` (`createConnectorRegistry`, `CONNECTOR_IDS`) is the
central registry mapping ids (`git-repo`, `slack`, `x`, `google`, `web-search`,
`hackernews`, `langsmith`, `notion`, `custom-mcp`) to runtimes. `tools.ts`
exposes connectors to the agent as tools; `mcp-client.ts` and `mcp-runtime.ts`
run MCP transports; `src/connectors/sources/` holds one file per connector
implementation.

### ingestion — pulling connector content into the wiki

Owns the ingestion command that fetches from configured connectors and feeds the
generation pipeline. Principal entry: `src/ingestion/ingestion.ts`
(`runOpenWikiIngestion`). `src/ingestion/code-mode.ts` prepares repository
("code mode") setup consumed by repository runs.

### retrieval — read-only repository wiki search and section reads

Owns the transport-independent repository wiki retrieval backing the MCP
read-only tools. Principal entry: `src/retrieval/wiki.ts`, which exports
`searchWiki` (ranked compact section references, with bounded query/path/limit
validation via `WIKI_RETRIEVAL_LIMITS`) and `readWikiSections` (exact Markdown
sections selected from search refs). It consumes the OKF frontmatter reader,
the claims store for page grounding, and the `linking/` subsystem for workspace
resolution; both functions are called by `integrations/core/retrieval-tools.ts`.

### linking — named wiki workspaces

Owns named workspaces of related repository wikis and the active-workspace
selection that resolves search overlaps. Principal entry:
`src/linking/wiki-workspaces.ts`, which persists the schema-versioned
`wiki-workspaces.json` registry (capped wiki/workspace counts and registry size),
discovers reachable wikis by directory depth, and exposes `listWikiWorkspaces`,
`listWorkspaceWikis`, `searchWiki`-style workspace resolution, and the active
workspace get/set/clear operations. The `cli/link.tsx` command and the
`retrieval/` and `integrations/core/retrieval-tools.ts` surfaces all depend on
it.

### repository-wiki — wiki directory resolution, paths, and ownership

Owns the physical layout of a repository's wiki: which directory holds it, how
paths under it resolve, and what marks a directory as OpenWiki-owned. Principal
entry: `src/repository-wiki/paths.ts` (`DEFAULT_REPOSITORY_WIKI_DIRECTORY`
`openwiki`, `resolveRepositoryWikiRoot`, `normalizeRepositoryWikiDirectory`),
which the generation lifecycle, onboarding, and integrations all import as the
single source of the `RepositoryWikiPaths` policy threaded through every run.
`config.ts` reads the per-repository `.openwiki.json` override
(`prepareRepositoryWikiLocation`, called by `session-manager.ts` `begin` and
the native runner) and exposes `resolveRepositoryWikiLocation`;
`preparation.ts` stages a directory for an `init`/`update`; `ownership.ts`
classifies a directory's ownership (managed markers such as `.last-update.json`,
`.page-manifest.json`, and the `.claims` directory) and guards unsafe paths
(`assertRepositoryWikiPathSafe`).

### cli — command parsing and terminal UI

Owns the executable entrypoint and terminal experience. `src/cli/cli.tsx` is the
`#!/usr/bin/env node` entry that installs the crash guard, parses the command, and
dispatches: host-integration and MCP commands route to their own runners
(`integrations.ts`, `link.tsx`), while standard commands flow through
`runStandardCommand`, which loads the OpenWiki environment (`commandLoadsEnvironment`),
resolves startup validation (`startup.ts`'s `resolveStartupCommand`, which rejects
non-interactive runs missing credentials and empty messages), and then branches to
the Ink app, a non-interactive print runner (`run-mode.ts`'s
`shouldRunNonInteractively`/`shouldPrintStartupError`), or per-command handlers in
`runners.ts`. `src/cli/commands.ts` is the large command parser/router
(`parseCommand`, and predicates such as `commandLoadsEnvironment`,
`commandEmitsTelemetry`, and `shouldRunNonInteractively`). `runners.ts` hosts
per-command handlers; `app/`, `components/`, and `input/` hold the Ink UI. The
`run-log/` directory owns the live run-progress model folded from
`OpenWikiRunEvent`s: `reducer.ts` (`appendRunLogEvent`) folds a run event into a
bounded progress model (main-agent prose as one replaceable buffer, subgraph prose
discarded, filesystem tools as exact path activity), `types.ts` defines the log
items (including `RunRepositoryProgressLogItem` carrying `inFlightPages`,
`completedCount`, and stage/page counters), and `activity.ts`, `summary.ts`, and
`tool-input.ts` derive the activity tree and run counts.

### auth — provider and OAuth credential management

Owns credential acquisition and storage. Principal entries: `src/auth/oauth.ts`
(OAuth flows) and `src/auth/tokens.ts` (token persistence), with
`oauth-discovery.ts`, `providers.ts`, `configure.ts`, `external-cli-auth.ts`, and
`ngrok.ts` for discovery, provider selection, and tunneling.

### setup — interactive onboarding and first-run credential configuration

Owns the guided setup flow. Principal entry: `src/setup/onboarding.ts`, which
reads and writes the `~/.openwiki/onboarding.json` state (connected sources,
their schedules, and power-management settings) and the home
`INSTRUCTIONS.md`. `src/setup/credentials/` holds the provider-credential setup
steps (`steps.ts`), persistence (`persistence.ts`), and formatting
(`format.ts`), reading provider key/region/model requirements from
`config/constants.ts` (including the `openai-compatible` `entra-id` auth mode,
whose `resolveOpenAICompatibleAuthMode` import drives the Entra scope step) and
the reasoning capability from `config/reasoning.ts`.

### config — environment, home directory, reasoning, and constants

Owns runtime configuration. `src/config/constants.ts` is the central identifier
registry (path constants, provider env keys — including the IBM Bob
`BOB_API_KEY_ENV_KEY`/`BOB_BASE_URL_ENV_KEY`, the Mistral
`MISTRAL_API_KEY_ENV_KEY`/`MISTRAL_BASE_URL_ENV_KEY`, the `bob` and
`gemini-enterprise` providers in the `OpenWikiProvider` union, and the
`openai-compatible`
streaming/responses-API gates plus `OPENAI_COMPATIBLE_AUTH_ENV_KEY` (the
`api-key`/`entra-id` mode selector), `OPENAI_COMPATIBLE_ENTRA_SCOPE_ENV_KEY`
and its `DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE` Azure Cognitive Services
default, `OPENAI_COMPATIBLE_STREAM_MESSAGES_ENV_KEY`, and
`OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_ENV_KEY` — provider defaults),
and `resolveConfiguredProvider` infers the active provider from the first set
provider credential (including the `mistral` provider from a set
`MISTRAL_API_KEY_ENV_KEY`); and
also owns the output-token resolution helpers
(`resolveConfiguredMaxOutputTokens`, `resolveBedrockMaxTokens`,
`BEDROCK_DEFAULT_MAX_TOKENS`, and `resolveMaxInputTokens` reading
`OPENWIKI_MAX_INPUT_TOKENS` — the prompt-budget ceiling the native runner's
transcript-bounding middleware consults to bound a worker transcript) plus `resolveOpenAiCompatibleReasoningEffortSupported`,
`resolveOpenAiCompatibleStreamMessages`, and `providerUsesResponsesApi`, which
gate reasoning effort, stream mode, and the responses API transport for
`openai-compatible` providers; `resolveOpenAICompatibleAuthMode`,
`providerUsesEntraId`, and `resolveOpenAICompatibleEntraScope` gate Entra ID
authentication; it also resolves page-worker concurrency
(`resolvePageConcurrency`, reading `OPENWIKI_PAGE_CONCURRENCY` between
`DEFAULT_PAGE_CONCURRENCY` of 1 and the `MAX_PAGE_CONCURRENCY` cap of 8) and
the provider retry count (`resolveProviderRetryAttempts`, which raises the
default from `DEFAULT_PROVIDER_RETRY_ATTEMPTS` to
`PARALLEL_PROVIDER_RETRY_ATTEMPTS` when more than one worker runs, since
concurrent workers make transient rate limits the common failure), the Bedrock
stream-idle watchdog (`resolveStreamIdleTimeout`, reading
`OPENWIKI_STREAM_IDLE_TIMEOUT` via `resolveStreamIdleTimeoutForProvider`), and
the LangSmith trace-thread id (`resolveTraceThreadId`, returning the
`OPENWIKI_TRACE_THREAD_ID` override when set and non-empty else the durable
`runId`, consumed by the native runner to group a run's planner and page
workers into one thread). `env.ts`
loads and saves the OpenWiki `.env` and
is the single source of truth for the managed-keys list (`MANAGED_ENV_KEYS`,
including `BOB_API_KEY_ENV_KEY`, `BOB_BASE_URL_ENV_KEY`,
`MISTRAL_API_KEY_ENV_KEY`, `MISTRAL_BASE_URL_ENV_KEY`,
`OPENROUTER_BASE_URL_ENV_KEY`, `OPENAI_COMPATIBLE_AUTH_ENV_KEY`,
`OPENAI_COMPATIBLE_ENTRA_SCOPE_ENV_KEY`,
`OPENAI_COMPATIBLE_STREAM_MESSAGES_ENV_KEY`,
`OPENAI_COMPATIBLE_USE_RESPONSES_API_ENV_KEY`,
`OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED_ENV_KEY`, and the
`OPENAI_COMPATIBLE_STREAMING_ENV_KEY`), from which the
credential-diagnostic (`CREDENTIAL_DIAGNOSTIC_ENV_KEYS`) and debug
(`DEBUG_ENV_KEYS`) key lists derive so a new managed key cannot drift;
`openwiki-home.ts` resolves the home/wiki directories; `reasoning.ts` resolves
reasoning settings, owning the three reasoning transports
(`responses-reasoning`, `chat-completions-reasoning-effort`,
`gemini-thinking-level`) and the `openai-compatible` capability resolution
that consults `resolveOpenAiCompatibleReasoningEffortSupported` and
`providerUsesResponsesApi` from `constants.ts`.

### integrations — host-tool integration, MCP server, and install layer

Owns embedding OpenWiki into external hosts. `src/integrations/core/session-manager.ts`
is the host-driven entry and the counterpart to the native
`agent/repository-runner.ts`: `HostSessionManager` is a thin single-run MCP adapter
over the transport-neutral lifecycle core, serializing one lifecycle operation at a
time (`runOperation`, which rejects a concurrent operation with `invalid_state` and
maps `RepositoryRunError` codes into stable `HostIntegrationError`s at the
boundary). Its `begin`, `submitPlan`, `nextPage`, `inspectPageClaims`,
`submitPage`, and `finish` methods delegate to the `generation/repository-run.ts`
lifecycle — `begin` bounds the active begin view for a host transport via
`toHostActiveBeginView` (from `integrations/core/begin-view.ts`) — while
`tools()` returns the read-only retrieval tools first followed by
the six OpenWiki lifecycle tools (`openwiki_begin`, `openwiki_submit_plan`,
`openwiki_next_page`, `openwiki_inspect_page_claims`, `openwiki_submit_page`,
`openwiki_finish`) for an MCP transport to expose. The lifecycle tool descriptions
are the host-facing contract: `openwiki_begin` advertises that an unrecognized
`language` returns `invalid_input` instead of starting a run, `openwiki_next_page`
returns only the stale or unresolved Claims requiring an explicit decision (plus
an `existingClaimCount`), `openwiki_inspect_page_claims` returns the complete
Claim set on demand, `openwiki_submit_page` states the sparse
Claim-reconciliation rules (reuse ids for revisions, omit to retain, omit id for
new, `retractedClaimIds` for removals), and `openwiki_finish` requires every job
complete before deterministic deletion/validation/indexing.
`src/integrations/core/protocol.ts` defines the `ProtocolToolName` union — all
ten tool names: the four read-only retrieval tools (`openwiki_list_workspaces`,
`openwiki_list_wikis`, `openwiki_search`, `openwiki_read`) plus the six lifecycle
tools — the strict Zod input schemas including the sparse `SubmitPageInput`
(optional `confirmedClaimIds`, `claims`, and `retractedClaimIds`) and
`InspectPageClaimsInput`, and host-id validation (`isValidHostId` against a
lowercase/digit/hyphen pattern). The retrieval tools themselves are built by
`retrieval-tools.ts` (`createRetrievalTools`, L128–L198), which defines the four
read-only tool definitions and delegates each handler to `retrieval/wiki.ts` and
`linking/wiki-workspaces.ts` via `resolveRepositoryRoot`; `runRetrieval` maps
expected `WikiRetrievalError`/`WikiWorkspaceError`/`ClaimsError` failures into
bounded `HostIntegrationError`s. `src/integrations/core/begin-view.ts` owns
the host begin-view bounds (`HOST_BEGIN_PATH_LIMIT`, `HOST_BEGIN_CLAIM_ISSUE_LIMIT`)
and `toHostActiveBeginView`, which caps the `changedPaths` and `pageUpdateWindows`
path lists (preserving exact `changedPathCount`/`changedPathsTruncated` and
`claimIssueCount`/`claimIssuesTruncated`/`claimIssuePages` totals) so an MCP
begin result stays inside a model context while the host recovers the omitted
paths from its own Git. `src/integrations/mcp/server.ts` exposes OpenWiki
over MCP: `createOpenWikiMcpServer` registers each transport-neutral tool with an
`McpServer` and bounds transport-visible errors (mapping `HostIntegrationError` to
a safe MCP error, swallowing unknown exceptions), advertising an `INSTRUCTIONS`
preamble (L11–L61) that incorporates `CLAIMS_RECONCILIATION_GUIDANCE` from
`claims/guidance.ts` so the host model follows the same sparse-reconciliation
standard as the native page-worker prompt, and carries the begin-view recovery
guidance — when a `changedPathsTruncated`/`claimIssuesTruncated` flag is true,
the host is told to find the rest with `git diff --name-only` (against the base
head and `HEAD`, plus `git ls-files --others --exclude-standard`) — capped by
`changedPathCount` and `claimIssueCount` (stdio transport in `stdio.ts`).

`src/integrations/install/` is the host-integration install layer that
installs, upgrades, inspects, and removes the OpenWiki skill bundle and MCP
config entry across supported coding hosts. `installer.ts`
(`HostIntegrationInstaller`) is the principal entry: a transactional service that
stages the canonical skill bundle in a private sibling directory, validates its
inventory against the canonical hashes, writes an ownership receipt, then
atomically commits the skill directory and managed MCP config entry (retaining a
forced backup only when a conflict cannot be removed). `registry.ts` is the
immutable `HOST_TARGETS` registry mapping supported host ids (`bob`, `codex`,
`claude`, `opencode`, `cursor`, `kiro`, `omp`, `antigravity`, `copilot`) to their
skill directory and MCP config destinations per scope, plus
`defaultMcpServerCommand` (the portable `openwiki mcp --host <target>`
invocation) and `getHostTarget`/`listHostTargets` lookup. `skill-bundle.ts`
inventories and validates the canonical skill bundle (`inventorySkill`,
`inspectInstallation`), recording an `SkillReceipt` of owners and per-file SHA-256
hashes so one installed skill can be shared by several hosts. `install-paths.ts`
resolves canonical transaction paths and rejects symlinked components
(`resolveInstallContext`, `assertNoSymlinkComponents`). The config-format adapters
— `config-json.ts` (JSON MCP config), `config-toml.ts` (Codex TOML), and
`config-opencode.ts` (OpenCode JSONC) — install/uninstall and report the status of
the managed MCP server entry in each host's native config format. `types.ts`
defines the `HostTargetId`/`HostTarget`/`HostIntegrationStatus`/`InstallOptions`
contracts.

`src/integrations/pi/openwiki.ts` is the thin in-process MCP bridge for the Oh
My Pi (`pi`) host: it registers the same retrieval and lifecycle tools (built
from `createRetrievalTools` and the `protocol.ts` Zod schemas) on Pi's
`registerTool` API, then proxies each call to a single lazily-spawned stdio MCP
client (`startBridge`) running the CLI as `openwiki mcp --host pi`. The bridge
re-exports `ELECTRON_RUN_AS_NODE`/`BUN_BE_BUN` so a host built on Electron or a
Bun-compiled binary runs the CLI as a Node/Bun process rather than the host app,
and tears the child down on `session_shutdown`. It is a package extension, not a
`HOST_TARGETS` entry: Pi loads it in-process and owns its own skill/config
locations.

### visualize — local graph viewer

Owns the interactive wiki/graph viewer. `src/visualize/server.ts`
(`createRequestHandler`) serves the app; `graph.ts` builds the graph model;
`page.ts`, `client.ts`, `client-lib.ts`, and `static-export.ts` render and export
it.

### scheduling — recurring connector and generation runs

Owns cron/launchd scheduling. Principal entry: `src/scheduling/schedules.ts`,
which validates cron expressions and installs, lists, pauses, resumes, and
deletes connector and "power" schedules.

### telemetry — run recording and error classification

Owns opt-out usage telemetry and error taxonomy. `src/telemetry/index.ts` is the
public barrel re-exporting `recordRun`/`recordRunSafe`, `withRunTelemetry`,
error classification (`classifyError`, `tagErrorStage`), and the opt-out gates
(`isTelemetryDisabled`, `isCiEnvironment`). `senders.ts`, `errors.ts`, and
`taxonomy.ts` carry the implementation; `taxonomy.ts` owns the anonymity spine
for error telemetry — `FIXED_ERROR_DETAILS` is the hardcoded allowlist of detail
values each closed error family may emit (for `okf_error`: `migrate`,
`provenance_snapshot`, `mermaid`, `index_sync`, `link_normalization`,
`link_validation`, `claims_sources`, and `generated_provenance`),
`normalizeErrorDetail` drops any observed detail not on its family's list (with
`agent_error` gated by `isSafeErrorIdentifier` against a bare-identifier
pattern, and `connector_error`/`tool_error` trusted as registry ids), and
`deriveOwner` maps each (class, detail, stage) triple to the owner responsible
for the fix, encoding cross-owner exceptions (`provider_error` `auth`/
`quota_exceeded` route to `environment`, `network_error` `dns`/`refused`
route to `environment`, and `filesystem_error` at the `finalize` stage routes
to `openwiki`).

### platform — OS and filesystem primitives

Owns cross-platform helpers shared by other subsystems: `fs-errors.ts`
(`isFileNotFoundError`), `diagnostics.ts` (secret redaction —
`sanitizeDiagnosticText` redacts the exact value of every set credential key,
including `MISTRAL_API_KEY`, before any error/header/response text reaches the
user or a log), `language.ts` (language resolution), `windows-acl.ts`, and
`utils.ts`.

### mermaid — diagram validation for generated pages

Owns Mermaid handling in generated wikis. `fences.ts` extracts fences,
`validate.ts` validates them and degrades the invalid ones, `wiki.ts` applies
the policy to pages, and `dom-shim.ts` provides the headless render
environment. `validate.ts` prefers an **authoritative** parse: `loadMermaid`
lazily imports the real `mermaid` parser after `ensureDomGlobals` installs DOM
globals (falling back to `undefined` when the optional `mermaid`/`jsdom` peers
are absent), and `findInvalidMermaidFences` runs `mermaid.parse` on every
fence. When the authoritative parser is not installed it degrades to a
conservative **heuristic** check (`heuristicError`) that only flags
near-certain breakages (a reserved `end` node id, a semicolon or unescaped
angle bracket inside a label) so a valid diagram is never degraded.
`degradeInvalidMermaidFences` rewrites each failing fence to a `` ```text ``
fence preceded by a well-formed HTML-comment repair note (`openwiki: mermaid
parse failed … restore the mermaid fence`) so a later run can find and repair
it inline. `sanitizeMermaidError` makes a parser error safe to embed in that
comment: it runs the error through `sanitizeDiagnosticText`, keeps the
meaningful location/`Expecting … got …` lines, and collapses every run of two
or more hyphens to one (`/-{2,}/gu`) so the note never terminates an HTML
comment early.

### evals — longitudinal documentation evaluation

Owns the offline evaluation harnesses that measure whether generated wikis stay
accurate as their source of truth evolves, and whether OpenWiki improves a
coding agent. Unlike every other subsystem, the evals live under `evals/`
(not `src/`) and are invoked via `pnpm` scripts rather than the main CLI binary:
`eval:ledger` (`tsx evals/ledger/run.ts`),
`eval:ledger:reevaluate` (`tsx evals/ledger/reevaluate.ts`), and
`eval:ledger:typecheck`
(`node ./node_modules/typescript7/bin/tsc --noEmit -p evals/ledger/tsconfig.json`).
The ledger scripts run the harness entrypoints directly through `tsx`, while
`eval:ledger:typecheck` type-checks the harness's own TypeScript project
(`evals/ledger/tsconfig.json`, which extends the root `tsconfig.json` with
`noEmit` and `rootDir` of the repo root). It is split into two
independent sub-harnesses.

**LEDGER** (`evals/ledger/`) — the Longitudinal Evaluation of Documentation
Grounding, Evolution, and Revision — replays a benchmark's Git checkpoints, runs
OpenWiki at each checkpoint, and judges the frozen wiki snapshot. Principal
entry: `evals/ledger/run.ts` (`eval:ledger`), which loads the benchmark,
constructs the `OpenWikiSystem` adapter, runs `runBenchmark`, and persists the
fully auditable result. `evals/ledger/reevaluate.ts` (`eval:ledger:reevaluate`)
re-runs the evaluator over a completed run without invoking the system under
test. `evals/ledger/run/runner.ts` (`runBenchmark`) owns the benchmark
lifecycle: it preflight-validates the trace (every checkpoint SHA resolves,
each is an ancestor of the next, and none tracks the wiki directory), then
walks it running `init` then `update`, captures an immutable artifact at each
checkpoint, and evaluates it; the workspace and worktree are always torn down.
`evals/ledger/core/types.ts` owns the benchmark and claim types
(`LedgerBenchmark`, `LedgerTrace`, `LedgerCheckpoint`, `SemanticEvidenceMap`,
`KnowledgeArtifact`, `EvidenceCorpus`, `SystemUnderTest`) and the claim-state
model (`supported`/`stale`/`invented`/`unverified`). `evals/ledger/system/openwiki-system.ts`
(`OpenWikiSystem`) is the baseline System Under Test: it drives OpenWiki through
its single `runOpenWikiAgent` entrypoint with `outputMode: "repository"` and no
user message, so update change-detection is driven purely by the real source
deltas between checkpoints.

**DeepSWE** (`evals/deepswe/`) is a Python paired-evaluation harness that
measures whether OpenWiki improves a coding agent on DeepSWE SWE-bench tasks.
Principal entry: `evals/deepswe/run.py`, which exposes the `prepare`,
`baseline`, `openwiki`, `paired`, and `summarize` subcommands. The `paired`
command runs both conditions with the same tasks, seed, model, reasoning effort,
and Harbor environment: `baseline` gives Codex only the task and repository,
while `openwiki` restores or generates OpenWiki in an isolated clone and merges
its managed instructions into the root `AGENTS.md` before the same Codex adapter
solves the unchanged task. The harness pins the DeepSWE commit, Harbor, litellm,
and Codex CLI versions for reproducibility, and uses Harbor's official LangSmith
plugin so both conditions record their trials in the same shared dataset.

See the full [evaluation subsystem](../testing/evals.md) page for the
benchmark contract, claim-state definitions, and run instructions.

## How the central subsystems connect

The CLI entrypoint parses a command and, for repository generation, the agent
constructs a model, resolves page-worker concurrency, runs the translation pass
(on an `update`), and runs the plan/page loop through a bounded in-process
worker pool, which calls the generation lifecycle; that lifecycle serializes
only shared-state mutations (`withRunMutation`), reconciles sparse Claim
decisions, persists claims, and validates OKF frontmatter as it writes each
page. The same six-operation lifecycle is exposed to external hosts through
`integrations/core/session-manager.ts` (as MCP tools, one operation at a time) —
the host-driven counterpart to the native `agent/repository-runner.ts` worker
pool. Both the native page-worker prompt and the MCP host instructions share
the same Claims reconciliation guidance from `claims/guidance.ts`, and the MCP
retrieval tools (`openwiki_search`, `openwiki_read`, `openwiki_list_workspaces`,
`openwiki_list_wikis`) delegate to `retrieval/wiki.ts` and
`linking/wiki-workspaces.ts`. The install layer writes the skill bundle and MCP
config entry into supported coding hosts, and the Pi package extension bridges
the same tools into an in-process host.

```mermaid
flowchart TD
  CLI["cli/cli.tsx parses and dispatches"] --> Agent["agent/index.ts runOpenWikiAgent"]
  Agent -->|pageConcurrency| Runner["agent/repository-runner.ts native page-worker pool"]
  Agent -->|translation plan| Translation["agent/translation-middleware.ts beforeAgent pass"]
  Runner -->|repository_progress events| CLI
  Runner -->|exclude claimed jobs| Gen["generation/repository-run.ts six-operation lifecycle"]
  Session["integrations/core/session-manager.ts host adapter"] -->|one operation at a time| Gen
  Gen --> Lock["withRunMutation serializes shared-state mutations"]
  Gen --> State["generation/run-state.ts durable checkpoint"]
  Gen --> Claims["claims runtime and store"]
  Gen --> OKF["okf/frontmatter.ts validation"]
  Guidance["claims/guidance.ts substance and reconciliation standard"] -.-> Runner
  Guidance -.-> MCP["integrations/mcp/server.ts INSTRUCTIONS"]
  MCP --> Session
  Install["integrations/install/ installer + registry"] --> Hosts["host skill + MCP config"]
  Pi["integrations/pi/openwiki.ts in-process bridge"] -.->|stdio MCP| MCP
  Retrieval["retrieval-tools.ts read-only tools"] --> WikiSearch["retrieval/wiki.ts search/read"]
  WikiSearch --> Linking["linking/wiki-workspaces.ts workspace resolution"]
  Agent --> Connectors["connectors/tools.ts source tools"]
  Config["config/constants.ts identifiers + resolvePageConcurrency"] -.-> Agent
  Config -.-> Gen
```

Caption: Control flow from the CLI through the agent into the repository
generation lifecycle, with the shared Claims guidance feeding both the native
page-worker prompt and the MCP host instructions. The agent threads the
resolved page-worker concurrency into the runner, whose pool claims distinct
pending jobs (excluding in-flight ids); only the shared-state mutations inside
the lifecycle are serialized by `withRunMutation`, while model-owned work runs
outside the lock. The native runner and the host session manager are two
counterpart fronts over the same lifecycle: the runner owns a bounded worker
pool and emits progress events, while the session manager exposes the lifecycle
as MCP tools one operation at a time. The install layer provisions the skill
and MCP config into host-owned locations, and the Pi extension bridges the same
tool set into an in-process host over a spawned stdio MCP client.
