---
type: workflow
title: Onboarding and Setup
description: How OpenWiki's first-run setup selects a provider and model, captures credentials, chooses a run mode, picks a code-mode wiki directory, and bootstraps code-mode repositories, plus the layout and permissions of the ~/.openwiki state directory.
tags: [onboarding, setup, credentials, code-mode, openwiki-home, configuration]
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
sources:
  - id: openwiki-source-a34c01da72fb3c9bee4f3cb9
    resource: repo://src/agent/openwiki-ignore.ts
  - id: openwiki-source-3fc16f0371ced4d94330f06c
    resource: repo://src/cli/commands.ts
  - id: openwiki-source-106c72a9cb6dd904077fc747
    resource: repo://src/cli/runners.ts
  - id: openwiki-source-d80f123259efa4712b198b63
    resource: repo://src/cli/startup.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-c2770ac037a7f4b0116a0dc5
    resource: repo://src/config/env.ts
  - id: openwiki-source-7d433875b0854d0b8b951be0
    resource: repo://src/config/openwiki-home.ts
  - id: openwiki-source-7c5ecb56558cc061dab24f9d
    resource: repo://src/generation/repository-run.ts
  - id: openwiki-source-85064d6a188fa56bcc282f11
    resource: repo://src/ingestion/code-mode.ts
  - id: openwiki-source-349c953869b025f9d4935470
    resource: repo://src/platform/language.ts
  - id: openwiki-source-242af4858d26d1fea5f91cd7
    resource: repo://src/repository-wiki/config.ts
  - id: openwiki-source-b27cd664e538236eabb82410
    resource: repo://src/repository-wiki/ownership.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
  - id: openwiki-source-964ae6efe5fedf7f60c60d02
    resource: repo://src/repository-wiki/preparation.ts
  - id: openwiki-source-28a5ae6f5a5bb7466bd04868
    resource: repo://src/setup/credentials/constants.ts
  - id: openwiki-source-c35800ddf00768a1fa848d13
    resource: repo://src/setup/credentials/persistence.ts
  - id: openwiki-source-7388b63c6f928737a7109779
    resource: repo://src/setup/credentials/steps.ts
  - id: openwiki-source-7c7ce1305f8f14f43fec29de
    resource: repo://src/setup/credentials/use-init-setup.ts
  - id: openwiki-source-18fa6de3421778ae43cf51fd
    resource: repo://src/setup/credentials/view.tsx
  - id: openwiki-source-14d4f389b56575bb7afd1310
    resource: repo://src/setup/onboarding.ts
  - id: openwiki-source-224b03172757408e1b558fa7
    resource: repo://test/ingestion/code-mode.test.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
---

# Onboarding and Setup

OpenWiki's first run walks the operator through a short wizard that resolves a
model provider, collects the credentials that provider needs, chooses between
the two run modes (Personal vs. Code), captures a wiki brief, and — for code
mode — resolves the repository wiki directory and bootstraps the target
repository. All non-secret onboarding state and all secret credentials live
under a single per-user state directory (`~/.openwiki` by default). This page
documents the setup flow, its persisted artifacts, the wiki-directory selection
that threads through code mode, and the state directory's contents and
permission model.

Related concepts: [Model Providers](../concepts/model-providers.md),
[Two Modes](../concepts/two-modes.md). Related operations:
[Configuration](../operations/configuration.md). Related workflows:
[Personal Ingestion](personal-ingestion.md),
[Quickstart](../quickstart.md).

## The `~/.openwiki` state directory

The state directory root is resolved once at process start. By default it is
`~/.openwiki`, but the `OPENWIKI_CONFIG_DIR` environment variable overrides it;
the override supports a leading `~` (expanded to the home directory) that several
environments leave literal. When the override is unset the display path is shown
as the literal `~/.openwiki`, otherwise the resolved absolute path is shown.

`ensureOpenWikiHome()` creates the directory tree and enforces its permissions on
every access: the home directory and each managed subdirectory are created with
mode `0o700`, the home directory is `chmod`ed to `0o700` if it already existed,
and `restrictDirToCurrentUser` applies the Windows ACL equivalent so the
directory is owner-only on every platform.

The managed layout is:

```mermaid
flowchart TD
  Home["~/.openwiki (0o700)"] --> Env[".env (0o600, credentials)"]
  Home --> Onb["onboarding.json (0o600)"]
  Home --> Instr["INSTRUCTIONS.md (0o600, personal wiki brief)"]
  Home --> Conn["connectors/ (per-connector config, state, raw, logs)"]
  Home --> Hist["conversation_history/"]
  Home --> Wiki["wiki/ (local personal-mode wiki output)"]
  Home --> Skills["skills/"]
```

Layout of the `~/.openwiki` state directory and the mode of each managed entry.

`connectors/<id>` is created per connector by `ensureConnectorHome`, which also
validates the connector id against `^[a-z][a-z0-9-]{0,63}$` and creates `raw/`
and `logs/` subdirectories at `0o700`. Reads from a connector's `raw/` directory
are constrained by `resolveConnectorRawPath`, which rejects any relative path that
would escape the connector's raw directory.

## Credentials and the `.env` file

Provider credentials and model configuration are written to `~/.openwiki/.env`
(the env directory is the home directory itself). `saveOpenWikiEnv` merges an
update map into the existing file and persists it with the following invariants:

- Writes are serialized through an internal queue so concurrent saves cannot
  interleave, and a failed save resets the queue so later saves are not blocked
  behind a rejected promise.
- The file is written to a temp file in the same directory (`0o600`) and then
  atomically `rename`d into place, so a crash mid-write cannot truncate the
  existing credential file and lose saved tokens/keys.
- Empty values are dropped rather than persisted as `KEY=""`, so skipping an
  optional key (e.g. LangSmith) leaves it genuinely unset; this also self-heals
  empty values left by earlier writes.
- A key exported in the launch shell wins at runtime, so `saveOpenWikiEnv` does
  not mask a shell export in `process.env`; the saved value is only the fallback
  used when the shell variable is unset.

The wizard's persistence layer is split: `buildCredentialEnvUpdates` is a pure
function that computes which env keys to write from the values the wizard
collected (provider, primary credential, base URL, secret key, region, GCP
project/location, model id, reasoning effort, and LangSmith key), performing no
IO; the caller persists the result via `saveOpenWikiEnv`. The provider key is
written only when it differs from the current environment, so re-running setup
with the same provider does not churn the file. For the `openai-compatible`
provider the auth mode (`OPENAI_COMPATIBLE_AUTH`) and, when the mode is
`entra-id`, the Entra token scope (`OPENAI_COMPATIBLE_ENTRA_SCOPE`) are included
in the update map alongside the other provider settings. A LangSmith key toggles
tracing: a non-empty key also sets `LANGCHAIN_PROJECT=openwiki` and
`LANGCHAIN_TRACING_V2=true`, while a blank input sets `LANGCHAIN_TRACING_V2=false`
so tracing is explicitly disabled rather than silently left on.

Credentials always live in `~/.openwiki/.env` regardless of run mode and
regardless of the code-mode wiki directory selection. The wiki directory is a
repository-root concern (persisted in `.openwiki.json` under the repo); it never
holds provider keys or model configuration. This keeps secrets out of the
committed repository and means re-pointing code mode at a different wiki
directory does not touch credentials.

## Setup wizard steps

The setup UI is a thin composition root (`InitSetup`) that renders a view
([view.tsx](../../src/setup/credentials/view.tsx)) driven by a controller state
machine. The view is pure render input — it calls no setters or handlers — and
threads the resolved `codeWikiDirectory` into the code-repo prompts (the folder
label and the `.langsmith.json` path) so the operator sees the directory the
run will actually write. The steps that apply to a given provider and run
mode, in walk order, are produced by `orderedSetupSteps`: an optional run-mode
chooser, the provider selection, an `auth-mode` chooser **only** for the
`openai-compatible` provider, the provider's primary credential step, any
provider-specific steps (secret key, GCP project/location, base URL, an
`entra-scope` step in Entra mode, region), then the model step (skipped for
providers that pin a single `fixedModel`), the LangSmith step, and finally —
only in code mode — a `code-repo-confirm` step.

The primary credential step is chosen per provider by `credentialStep`: OAuth
providers use `oauth-login`, AWS-SDK providers have no in-wizard step (they are
handled via AWS credentials), external-CLI providers use `external-cli-auth`,
API-key providers use `api-key`, and keyless providers that require a GCP project
use `gcp-project`. The `openai-compatible` provider is the credential-mode
special case: when the selected auth mode is `entra-id` it has **no** primary
credential step (Entra delegates to Azure Identity, so there is no key to
paste), and when the mode is `api-key` it uses the `api-key` step.

```mermaid
stateDiagram-v2
  [*] --> run_mode
  run_mode --> provider
  provider --> auth_mode: openai-compatible
  provider --> credential: other provider
  auth_mode --> credential
  credential --> extra_provider_steps
  extra_provider_steps --> model: non-fixedModel provider
  extra_provider_steps --> langsmith: fixedModel provider
  model --> langsmith
  langsmith --> code_repo_confirm: code mode
  langsmith --> [*]: personal mode
  code_repo_confirm --> [*]
```

Ordered setup steps for code vs. personal mode as returned by orderedSetupSteps.
Only the `openai-compatible` provider inserts an `auth-mode` chooser after
`provider`, and (only in `entra-id` mode) an `entra-scope` step among the
provider-specific steps; both are driven by the selected `authMode`. The model
step is emitted only when the provider does not pin a fixedModel
(`providerHasFixedModel`), so a fixedModel provider such as IBM Bob goes straight
from the provider-specific steps to the LangSmith step.

Two functions distinguish "which step to jump to" from "which steps exist".
`getInitialStep` is a skip-based waterfall that lands on the first unsatisfied
step (unless `walkAll`/`--init` forces starting at the top and walking every
applicable step even when already configured), whereas `orderedSetupSteps` and
`nextSetupStep` drive sequential forward navigation that can reach and re-edit an
already-satisfied step. `needsCredentialSetup` decides whether the wizard is
required at all: it returns true when the provider is invalid or missing any
credential/model/LangSmith input, and otherwise defers to whether onboarding is
complete for the mode — for code mode that check is `isRepositoryCodeOnboardingCompleteSync`,
which itself threads the requested wiki directory through to find the brief.

A provider with a `fixedModel` (checked by `providerHasFixedModel`) always uses
that single model ID and skips the model-selection step entirely — the value is
used verbatim rather than normalized. The IBM Bob provider is the fixed-model
case: it pins `fixedModel: "premium"`, authenticates with an API key
(`BOB_API_KEY`, via the `api-key` credential step), and exposes an optional
`BOB_BASE_URL`, so its spine runs provider → api-key → langsmith →
(code-repo-confirm in code mode) with no model step.

### API-key providers and Mistral

Most selectable providers are plain `api-key` providers (default
`authMethod` when a config omits it): the wizard collects a pasted key via the
`api-key` step and, where applicable, an optional base URL, then the model. The
Mistral provider (`mistral`) is one such provider and is offered in the
first-run model-provider menu (it is last in `SELECTABLE_OPENWIKI_PROVIDERS`,
after `nvidia`). It targets Mistral's OpenAI-compatible chat completions surface
at `https://api.mistral.ai/v1` (overridable via `MISTRAL_BASE_URL`), collects
`MISTRAL_API_KEY` through the `api-key` credential step, and its built-in model
options are `mistral-small-2603` (Mistral Small 4), `mistral-large-4` (Mistral
Large 4), and `codestral-2508` (Codestral); the rolling `*-latest` aliases
Mistral publishes can also be pasted directly as custom model IDs. See
[Model Providers](../concepts/model-providers.md) for the full provider table,
Mistral's credential-isolation checks in `createModel`, and the other API-key
providers. Because `getProviderArticle` returns `"a"` for `mistral`, the
wizard's prompts read "Enter a Mistral API key" rather than "an".

### Entra ID (Microsoft Entra) setup flow

The `openai-compatible` provider supports two credential modes, chosen in the
wizard by the `auth-mode` step (`OPENAI_COMPATIBLE_AUTH_OPTIONS`):

- **API key** (`api-key`, the default) — paste a static gateway key.
- **Microsoft Entra ID** (`entra-id`) — delegate authentication to Azure
  Identity, so no key is collected. This is the path for enterprise gateways
  that issue tokens from Entra rather than handing out a shared secret.

The auth mode is resolved by `resolveOpenAICompatibleAuthMode` from
`OPENAI_COMPATIBLE_AUTH` (defaulting to `api-key`), and
`providerUsesEntraId` reports whether a given environment resolves to Entra
mode. Because `providerRequiresApiKey` is gated on `!providerUsesEntraId`,
selecting Entra removes the API-key requirement; `credentialStep` returns `null`
for Entra mode (no paste-a-key step), and `isCredentialConfigured` treats Entra
mode as always-credential-satisfied since the token is acquired on first
request.

In Entra mode the wizard inserts an `entra-scope` step (after `base-url`, before
`region`) that captures the Microsoft Entra token scope and stores it as
`OPENAI_COMPATIBLE_ENTRA_SCOPE`. The scope defaults to Azure OpenAI's Cognitive
Services scope
(`https://cognitiveservices.azure.com/.default`) via
`DEFAULT_OPENAI_COMPATIBLE_ENTRA_SCOPE`; enterprise gateways normally set their
own application ID URI here. Selecting `entra-id` also clears any stale API key
held in wizard state, so the persisted update map never carries a key for an
Entra run. Switching back to `api-key` mode persists the mode and key and omits
the scope key, so the two modes are cleanly toggleable.

The Entra scope and auth mode are persisted like every other provider setting:
`buildCredentialEnvUpdates` emits `OPENAI_COMPATIBLE_AUTH` whenever the
`openai-compatible` provider is selected and a mode was collected, and emits
`OPENAI_COMPATIBLE_ENTRA_SCOPE` only when that mode is `entra-id` and a scope was
collected. The runtime resolves the scope back with
`resolveOpenAICompatibleEntraScope` (saved value, then the Cognitive Services
default), and `getProviderCredentialHint` points the operator to configure Azure
Identity (`az login`, managed identity, workload identity, or environment
credentials) and set the gateway scope for non-interactive use.

## Run modes and wiki directory selection

The setup wizard offers two run modes, chosen in the run-mode step
(`RUN_MODE_OPTIONS`). **Personal** builds a local personal brain wiki in
`~/.openwiki/wiki` from configured sources. **Code** builds repository
documentation in the codebase's *configured* wiki directory. Each mode has an
associated onboarding template (`ONBOARDING_TEMPLATES`): the Code template's
default source is LangSmith (with a local Git repository as a suggested source),
while the Personal template offers Gmail, Notion, Custom MCP, Web Search,
Hacker News, and X/Twitter. The model-provider menu and credential steps are
shared by both modes; only the trailing spine differs (personal mode goes
straight from LangSmith to the wiki brief; code mode adds `code-repo-confirm`).

In code mode the target repository defaults to the nearest ancestor of the
working directory containing a `.git` directory (`findNearestGitRepoRoot`),
falling back to the current directory when none is found. The wizard's
`code-repo-confirm` step lets the operator accept that root or edit it
(`code-repo-path`), and the wiki directory itself is derived from a request
resolved against that root.

The wiki directory is *not* hard-coded to `openwiki`. It is selected through a
three-tier resolver, `resolveRepositoryWikiLocation`:

1. **Config** — if the repository root contains a `.openwiki.json` file, its
   `wikiDirectory` field is the authoritative selection (`source: "config"`).
2. **Option** — otherwise, an explicit `--wiki-dir` value passed on the CLI
   (or a wizard `requestedWikiDirectory`) is used (`source: "option"`).
3. **Default** — otherwise the default directory `openwiki` is used
   (`source: "default"`).

A configured directory and a requested directory that disagree raise a
migration-not-supported error rather than silently moving the wiki. The
directory is normalized and validated by `normalizeRepositoryWikiDirectory`,
which rejects absolute paths, Windows drive letters, control characters, empty
or whitespace-padded segments, `.`/`..` traversal segments, and a `.git`
segment; `resolveRepositoryWikiRoot` then confirms the resolved path stays
beneath the repository root.

During the `init` and `update` commands the resolved location is validated and
persisted by `prepareRepositoryWikiLocation`, invoked in the CLI print runner
before `ensureCodeModeRepoSetup`. Its behavior:

- If the location came from `.openwiki.json` (`source: "config"`), nothing is
  persisted — the config already records the selection (`configAction: "none"`).
- If the location resolved to the default directory `openwiki` (whether from
  option or default), nothing is persisted either — the default needs no config
  file (`configAction: "none"`).
- Only a **custom** non-default directory chosen via an explicit request is
  persisted: `prepareRepositoryWikiLocation` inspects the target directory's
  ownership (`inspectRepositoryWikiOwnership`), asserts the ownership is
  selectable for the lifecycle mode, and atomically writes
  `.openwiki.json` with `{ "wikiDirectory": ... }` (`configAction:
  "persisted"`, or `"planned"` when `dryRun` is set). The repository config file
  itself is read with `O_NOFOLLOW`, rejects symbolic links and non-regular
  files, and is capped at 16 KiB.

```mermaid
flowchart TD
  Req["--wiki-dir / wizard request"] --> Resolve["resolveRepositoryWikiLocation"]
  Config[".openwiki.json"] --> Resolve
  Resolve --> Src{source?}
  Src -->|"config"| NonePersist["configAction: none"]
  Src -->|"option/default"| DirQ{directory == openwiki?}
  DirQ -->|"yes"| NonePersist
  DirQ -->|"no (custom)"| Own["inspectRepositoryWikiOwnership"]
  Own --> Assert["assertSelectableOwnership"]
  Assert --> Persist["persistRepositoryWikiConfig -> .openwiki.json"]
```

How `prepareRepositoryWikiLocation` decides whether to persist a custom wiki
directory selection during init/update.

### Ownership inspection for custom directories

Because a custom directory may already contain content, `inspectRepositoryWikiOwnership`
classifies it without writing, moving, or deleting anything. A directory is:

- **absent** — does not exist yet (safe to initialize).
- **empty** — exists but has no entries (safe to initialize).
- **instructions-only** — contains only a regular `INSTRUCTIONS.md` file (a
  brief the operator may have written); a symlinked or non-regular
  `INSTRUCTIONS.md` is **unsafe**.
- **managed** — contains OpenWiki ownership markers (`.last-update.json`,
  `.page-manifest.json`, the `.claims/` directory); symlinks or wrong-typed
  markers are **unsafe**.
- **unmanaged** — has content but none of the managed markers.
- **unsafe** — any path component is a symlink or non-directory, or a marker
  file has the wrong type.

`assertSelectableOwnership` then gates the lifecycle:

- **unsafe** ownership is always rejected.
- For **update** mode, only **managed** ownership is accepted — recovering a
  configuration onto a directory that is not an existing OpenWiki wiki is
  refused, because it would treat unrelated content as a wiki to refresh.
- For **init** mode, **unmanaged** ownership is rejected (initializing into a
  directory with unmanaged content could clobber it), while absent/empty/
  instructions-only/managed directories are allowed.

Symbolic links are rejected both inside the wiki path (`assertRepositoryWikiPathSafe`
walks each component and rejects symlinks) and in the config file read, so a
symlink swap cannot redirect where the wiki is written or read.

## Onboarding config format and completion

Non-secret onboarding state is persisted as JSON at
`~/.openwiki/onboarding.json` (`OpenWikiOnboardingConfig`, `version: 1`). It
records `completedAt`, the run mode (`modeId`/`modeName`), configured source
instances, an ingestion schedule, optional macOS power-management settings, and
template metadata. `saveOpenWikiOnboardingConfig` writes it at mode `0o600` and
re-`chmod`s it to `0o600`. Reads go through `normalizeOnboardingConfig`, which
tolerates and repairs partial or legacy shapes: it accepts legacy `templateId`/
`templateName` as fallbacks for `modeId`/`modeName`, drops unknown connector ids,
migrates the legacy `sources` map into `sourceInstances`, lifts a per-source
schedule up to the top-level `ingestionSchedule`, and re-derives the legacy
`sources` map from the normalized instances.

The wiki brief (`wikiGoal`) is stored **outside** `onboarding.json`. On save the
config's `wikiGoal` is stripped from the JSON and written to a separate
`INSTRUCTIONS.md` file; on read it is re-attached by reading that file back.
Where `INSTRUCTIONS.md` lives depends on the mode:

- **Personal mode** — `saveOpenWikiOnboardingConfig` writes the brief to
  `~/.openwiki/INSTRUCTIONS.md` at `0o600` (it lives in the user state
  directory alongside `onboarding.json`).
- **Code mode** — the controller's `saveConfigForCurrentMode` writes the brief
  with `saveRepositoryWikiInstructions` into the repository's configured wiki
  root (`<repo>/<wikiDir>/INSTRUCTIONS.md`) at `0o644`, because the brief is
  committed with the repository, and then saves `onboarding.json` with
  `wikiGoal` cleared so the brief is not duplicated in the home directory.

`isOnboardingComplete` treats onboarding as finished only when there is a
`completedAt`, a non-empty `wikiGoal`, and either the config is code mode or an
ingestion schedule is present. Synchronous variants read the state without async
IO: `isOpenWikiOnboardingCompleteSync` reads the personal-mode brief from
`~/.openwiki/INSTRUCTIONS.md`, while `isRepositoryCodeOnboardingCompleteSync`
first requires the config to be code mode and resolves the brief from the
target repository's configured wiki directory (threading the requested
directory through `resolveRepositoryWikiLocationSync`) instead.

## Code-mode repository bootstrap

Repository setup for a code-mode run is performed by `ensureCodeModeRepoSetup`,
invoked before both interactive/`--print` runs (in the CLI runner, after
`prepareRepositoryWikiLocation`) and durable repository runs
(`beginRepositoryRun`). It accepts the already-resolved `wikiLocation` (or
re-resolves it), then refreshes the managed agent snippets and, only when
`createWorkflow` is set (the `init` command), creates the scheduled-update
workflow. It:

- Refreshes the managed agent-instruction snippets in `AGENTS.md` and
  `CLAUDE.md`, scoped to the resolved wiki directory (the snippet names the
  actual `<wikiDir>/` evidence index and quickstart link). Only `AGENTS.md` is
  created when missing — `CLAUDE.md` is not, because Claude Code falls back to
  reading `AGENTS.md` when no `CLAUDE.md` sits beside it, so creating one would
  only shadow it. When present, only the region between the
  `<!-- OPENWIKI:START -->` / `<!-- OPENWIKI:END -->` markers is replaced, so
  operator content outside the markers survives. Both files are prepared and
  validated before either is written, and malformed or duplicated markers abort
  the update with the file left unchanged. By default the `CLAUDE.md` managed
  block is deliberately minimal and just points to `AGENTS.md` via the
  `@AGENTS.md` import, so `AGENTS.md` stays the single canonical source of agent
  instructions.
- **Retrieval-first AGENTS.md block.** The `AGENTS.md` managed block
  (`createCodeModeAgentsSnippet`) is retrieval-first rather than eager-load: it
  tells the agent **not** to enumerate, preload, or search wikis at task start,
  but to reach for `openwiki_search` (just-in-time context) and `openwiki_read`
  (the relevant complete sections) when the user asks for it, when unfamiliar
  architecture or dependency behavior materially affects the task, or when
  source inspection leaves an important uncertainty — stopping once the
  question is grounded. If a search returns `workspace_required`, the agent
  asks which listed workspace to use and retries with its ID;
  `openwiki_list_workspaces`/`openwiki_list_wikis` are for discovering workspace
  membership itself. `openwiki/quickstart.md` and its links are the fallback only
  when the retrieval tools are unavailable. Source code and tests are treated as
  authoritative, and the brief's unknowns/review items are verification gaps,
  not automatic requirements.
- **Import-only CLAUDE.md preservation.** Two branches keep a forwarding
  `CLAUDE.md` intact. First, a `CLAUDE.md` whose trimmed content is exactly
  `@AGENTS.md` (the `CLAUDE_AGENTS_IMPORT` sentinel) is left entirely unchanged —
  `prepareCodeModeAgentSnippet` returns `nextContent: undefined`, so the file is
  neither created nor rewritten. This recognizes the common pattern of a
  `CLAUDE.md` that only forwards to `AGENTS.md` and keeps it as the operator
  wrote it. Second, `writeCodeModeAgentSnippets` calls `resolvesToSameFile` to
  detect when `CLAUDE.md` and `AGENTS.md` resolve to the same file on disk
  (e.g. `CLAUDE.md` is a symlink to `AGENTS.md`, sharing inode and device; inode
  0 is treated as unknown). In that case the `@AGENTS.md` import would point the
  file at itself, so the `CLAUDE.md` snippet instead carries the full
  instructions inline — the same snippet written into `AGENTS.md` — rather than
  the minimal pointer. A `CLAUDE.md` that is neither the bare import nor the same
  file as `AGENTS.md`, but contains marker regions or any other content, is
  refreshed in place like `AGENTS.md`.
- **Legacy pre-marker section removal.** Pre-marker (0.0.x) releases wrote an
  unmarked `## OpenWiki` section straight into `AGENTS.md`/`CLAUDE.md`. Before
  deciding where the managed block goes, `prepareCodeModeAgentSnippet` strips
  those legacy sections via `findLegacyOpenWikiSections` so a file that was
  first touched by an old release is not left with a stale section sitting
  beside the new managed block (two `## OpenWiki` headings). A heading only
  qualifies as legacy when its next non-blank line is exactly the released
  template sentence ("This repository has documentation located in the
  /openwiki directory."), so a hand-written `## OpenWiki` section that merely
  shares the heading is never touched, and a heading quoted inside a fenced
  code block is skipped (the parser tracks CommonMark fence state, so a `~~~`
  line inside a ` ``` ` block does not close the outer fence). The removal
  consumes only the known template lines beneath the heading and stops at the
  first line that is not one of them, so hand-edited content below the section
  — a customized quickstart link, an appended sentence, a trailing paragraph —
  survives intact. With markers absent and a legacy section present, the
  managed block is placed where the section was (preserving the file's shape)
  rather than appended to the end; with no markers and no legacy section it is
  appended after existing content. When stripping a legacy section from an
  import-only `CLAUDE.md` leaves nothing but `@AGENTS.md`, that import is kept
  verbatim (no managed block is added, since `AGENTS.md` already carries the
  instructions). Marker validation runs on the post-legacy-removal content, so
  a malformed/duplicated marker set still aborts with the file unchanged.
- Creates the scheduled-update GitHub Actions workflow
  (`.github/workflows/openwiki-update.yml`) **only** when `createWorkflow` is set,
  which is the case only for the `init` command. `--update` and chat runs leave
  an existing workflow alone, and even under `init` the workflow is written only
  when it does not already exist, so operator customizations (fork guards, pinned
  actions, custom steps) are never silently overwritten.

Before `beginRepositoryRun` touches the repository it also validates the
requested `--language` value: an unrecognized tag is rejected up front (via
`resolveLanguage`) rather than silently defaulted to English. This matters for
setup because a wrong language would be persisted in durable run state, and a
later resume refuses to change a started run's language — so the typo could not
be corrected without deleting OpenWiki's own state files.

The generated workflow (`createCodeModeWorkflow`) emits a `workflow_dispatch`-
plus-scheduled GitHub Actions job whose `name:` is `OpenWiki Update`, gated by
`permissions: contents: write` and `pull-requests: write`. It runs `openwiki code
--update --print` on a cron schedule (default `0 8 * * *`), then opens a pull
request scoped to `openwiki`, `AGENTS.md`, `CLAUDE.md`, and the workflow file
itself. Key invariants of the emitted template:

- **Pinned actions.** All third-party actions are pinned to commit SHAs (with a
  `# vN` version comment): `actions/checkout@34e1148…` (v4),
  `actions/setup-node@49933ea…` (v4, Node 22), and
  `peter-evans/create-pull-request@22a90890…` (v7), so a re-run is reproducible
  even if a tag is moved. The OpenWiki binary itself is installed as
  `openwiki@${OPENWIKI_VERSION}`, the version baked in at build time.
- **Full-history checkout.** `actions/checkout` is called with `fetch-depth: 0`
  so the update can diff `HEAD` against the commit it last documented; a shallow
  clone would hide that commit and run against an empty change summary.
- **Mermaid/jsdom install note.** The install step runs
  `npm install --global openwiki@${OPENWIKI_VERSION} mermaid@11.16.0 jsdom@29.1.1`
  and carries an inline comment noting that `mermaid` + `jsdom` are optional and
  add high-fidelity Mermaid diagram validation, and may be removed for repos with
  no diagrams.
- **Provider env injection.** The `Run OpenWiki` step's `env:` block is the
  derived provider block from `createWorkflowProviderEnv` (below) plus the
  `OPENWIKI_LANGSMITH_API_KEY` (for the LangSmith code-mode pull, with a comment
  pointing to `OPENWIKI_LANGSMITH_API_KEY_2/_3` for extra workspaces) and the
  optional `LANGSMITH_API_KEY`/`LANGCHAIN_PROJECT`/`LANGCHAIN_TRACING_V2`
  tracing triple.
- **Transient-state cleanup and PR-before-failure.** The OpenWiki step sets
  `continue-on-error: true` so a page-level failure does not abort the job. A
  `Remove transient OpenWiki run state` step (`if: !cancelled()`) deletes
  `openwiki/.run.json`, and the `Create OpenWiki update pull request` step (also
  `if: !cancelled()`) always opens the PR, preserving the pages completed before
  a failure as the baseline for the next run. A final `Propagate OpenWiki
  failure` step (`if: steps.openwiki.outcome == 'failure'`, `run: exit 1`) then
  turns the job red so the failed run is visible, while the PR with partial
  progress still goes through.

The provider `env:` block is derived from the provider the operator configured
during setup (`createWorkflowProviderEnv`): the `OPENWIKI_PROVIDER` line names
it, secrets are wired through `${{ secrets.* }}`, non-sensitive settings (base
URL, GCP project, region) through `${{ vars.* }}`, and OAuth providers emit a
comment noting that browser login has no unattended equivalent instead of
pinning a short-lived, rotated token. The model id is quoted (some IDs, e.g.
Cloudflare Workers AI's leading `@`, are not plain YAML scalars), defaulting to
the operator's choice or the provider's first suggested model; an opted-in
`OPENAI_COMPATIBLE_STREAMING` transport override is propagated so a SSE-only
gateway does not commit a blank wiki unattended.

For an `openai-compatible` provider configured in Entra mode
(`providerUsesEntraId`), `createWorkflowProviderEnv` emits the auth and scope
explicitly — `OPENAI_COMPATIBLE_AUTH: entra-id` and the quoted
`OPENAI_COMPATIBLE_ENTRA_SCOPE` (resolved from the saved value or the Cognitive
Services default) — followed by a comment instructing the operator to configure
unattended Azure Identity before the scheduled run (for example `azure/login`
with OIDC, a managed identity, or workload identity). No API-key secret line is
emitted for Entra, since the token is acquired from Azure Identity at request
time rather than pinned in the repo's secrets.

Repository content the doc agent must not read or edit is governed by a
gitignore-style `.openwikiignore` file loaded via `OpenWikiIgnore.load`. Rules
are applied in file order with last-match-wins semantics (a later `!` rule can
re-include an excluded path), and matching is case-insensitive so an
alternate-cased spelling cannot bypass an exclusion on case-insensitive
filesystems.

## Non-interactive credential gate

For non-interactive runs (`--print` or no TTY) OpenWiki cannot open the wizard,
so `resolveStartupCommand` fails fast with an actionable error when the
configured provider is missing a required credential, telling the operator to run
in an interactive terminal to save credentials. Interactive chat likewise
requires a TTY. One exception exists: a clean `update --print` run that would be a
no-op can skip the credential requirement, because there is nothing to generate.
