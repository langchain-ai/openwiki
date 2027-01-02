---
type: orientation-guide
title: OpenWiki Quickstart
description: Entry-point orientation for a coding agent working on the OpenWiki CLI codebase, with a task-routing map into the architecture, workflow, concept, operations, integration, and testing pages.
tags: [openwiki, quickstart, cli, orientation, task-routing, deepagents]
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
sources:
  - id: openwiki-source-ca6cb4b1a14fd7969dfae3ec
    resource: repo://CHANGELOG.md
  - id: openwiki-source-f317ee207e1653d2033c81a4
    resource: repo://CONTRIBUTING.md
  - id: openwiki-source-c45a528335f5cf7306567dc9
    resource: repo://evals/deepswe/README.md
  - id: openwiki-source-949522a1dfce74920badb2b6
    resource: repo://evals/ledger/README.md
  - id: openwiki-source-d9da31b32fa9d32e1fa4564b
    resource: repo://examples/openwiki-update.gitlab-ci.yml
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-0ad86abe7202c4e4d6897f34
    resource: repo://src/agent/agent-backend.ts
  - id: openwiki-source-a953060a04ccefcf777de48e
    resource: repo://src/agent/index.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-69abc6f0f641147820a274bc
    resource: repo://src/agent/utils.ts
  - id: openwiki-source-638173446de4138fa3a622a8
    resource: repo://src/claims/guidance.ts
  - id: openwiki-source-5c43e3fe562cf274dd6a5564
    resource: repo://src/cli/cli.tsx
  - id: openwiki-source-3fc16f0371ced4d94330f06c
    resource: repo://src/cli/commands.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-c2770ac037a7f4b0116a0dc5
    resource: repo://src/config/env.ts
  - id: openwiki-source-1197594de038075f3570340c
    resource: repo://src/generation/page-jobs.ts
  - id: openwiki-source-7c5ecb56558cc061dab24f9d
    resource: repo://src/generation/repository-run.ts
  - id: openwiki-source-080c4525024a9b689e361cbb
    resource: repo://src/generation/run-state.ts
  - id: openwiki-source-ada7fcb0bef11e183302d637
    resource: repo://src/integrations/core/begin-view.ts
  - id: openwiki-source-410e7efbe6dee8c4d43e9b4d
    resource: repo://src/integrations/core/protocol.ts
  - id: openwiki-source-58835b77ce38a0dd1fed8d09
    resource: repo://src/integrations/core/session-manager.ts
  - id: openwiki-source-c194ba7f94bf86a83012a7b4
    resource: repo://src/integrations/install/registry.ts
  - id: openwiki-source-349c953869b025f9d4935470
    resource: repo://src/platform/language.ts
  - id: openwiki-source-242af4858d26d1fea5f91cd7
    resource: repo://src/repository-wiki/config.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
  - id: openwiki-source-619574be5673e1bc96e66fd0
    resource: repo://test/gitlab-example-security.test.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
---

# OpenWiki Quickstart

OpenWiki is a command-line tool that writes and maintains a Markdown wiki for a
codebase or for personal knowledge. A [Deep Agents](https://github.com/langchain-ai/deepagentsjs)
documentation agent reads your sources, synthesizes a linked wiki you own, and
keeps it current as those sources change. It is built for agents to read as
memory and ships an interactive visualizer for humans to explore.

This page orients a coding agent to the codebase and routes you to the page that
matches your task. Read this first, then follow the links below.

## What OpenWiki is

OpenWiki is published as the `openwiki` npm package (v0.11.0), a Node.js
(>=22.22.0) CLI whose binary resolves to `dist/cli/cli.js`. Its purpose, per the
package manifest, is "a CLI that uses a DeepAgents documentation agent to
generate and maintain an OpenWiki for a codebase." The runtime is a DeepAgents
documentation agent driven by one of fifteen model providers (including
Mistral alongside the other API-key providers), wrapped by a CLI that can run
interactively (an Ink TUI) or one-shot (print mode).

The CLI has two operating modes:

- **Code** _(default)_ — documents the current repository and writes the wiki to
  a configurable directory inside the repo (`openwiki/` by default).
- **Personal** — documents your connected sources and writes to
  `~/.openwiki/wiki`.

## Developer workflow

OpenWiki is a pnpm + TypeScript project. The commands you will use most:

```sh
pnpm install          # install dependencies
pnpm run build        # typescript7 tsc -p tsconfig.json + tsconfig.client.json, then copy visualizer assets
pnpm run typecheck    # typescript7 tsc --noEmit for both server and client projects
pnpm run dev          # run the CLI from source via tsx (src/cli/cli.tsx)
pnpm run coverage     # vitest run --coverage
pnpm test             # typecheck + build + coverage (the full CI-equivalent gate)
```

The `build` script compiles the server project (`tsconfig.json`) and client
project (`tsconfig.client.json`) with the `typescript7` compiler binary
(`node ./node_modules/typescript7/bin/tsc`) and then copies visualizer assets
via `scripts/copy-visualize-assets.cjs`. `typecheck` runs the same binary in
`--noEmit` mode against both projects. `test` chains `pnpm run typecheck &&
pnpm run build && pnpm run coverage`, so it is the full CI-equivalent gate.
`pnpm run dev` executes the TypeScript entrypoint directly with `tsx`, while the
shipped `openwiki` binary and `start` script run the compiled `dist/cli/cli.js`.
Before opening a PR, run `pnpm run format`, `pnpm run lint`, and `pnpm test`;
`format` and `lint` mirror the per-PR checks.

To exercise the CLI against another local repository, link the package globally
(`pnpm link --global`) or alias `openwiki` to `node /path/to/openwiki/dist/cli/cli.js`,
then run it from the target repo's working directory.

## Configurable repository wiki directory

In code mode the repository wiki can live in any repository-relative directory.
Selection is optional and resolves in this order:

1. `.openwiki.json` at the repository root, whose single `wikiDirectory` field
   names the directory (e.g. `{ "wikiDirectory": "docs" }`). The file must be a
   regular file (no symlink), valid JSON, and at most 16 KB.
2. The `--wiki-dir <directory>` flag on `openwiki --init` and
   `openwiki --update` (code mode only), which selects a location for that run.
3. The default `openwiki/` when neither config nor an explicit selection exists.

`--init --wiki-dir docs` writes the wiki to `docs/` and persists the choice to
`.openwiki.json`, so a later `openwiki --update` reads it automatically without
the flag. If `.openwiki.json` is deleted but the custom directory still holds an
OpenWiki-managed wiki, `--update --wiki-dir docs` recovers the selection.
Moving an existing wiki is not supported: a config that conflicts with an
explicit selection fails before any run starts, and `init` refuses to overwrite
a non-empty directory OpenWiki does not manage. Host-driven runs accept an
optional `wikiDirectory` parameter on `openwiki_begin` with the same validation;
once a run begins the returned directory is authoritative for every later path.
The directory is validated to stay below the repository root (no absolute paths,
dot, or traversal segments; `.git` is reserved). See
[Configuration and Environment](./operations/configuration.md),
[CLI Reference](./operations/cli-reference.md),
[Architecture Overview](./architecture/overview.md),
[Source Map](./architecture/source-map.md), and
[Coding-Agent Integrations](./integrations/coding-agents.md).

## Entrypoint and control flow

The process entrypoint is `src/cli/cli.tsx`. It installs a crash guard before any
run so escaped rejections are recorded with telemetry, parses the argument vector
into a command, and dispatches one of three ways:

- `integrations` and `mcp` commands go to the host-integration surface
  (`runIntegrationsCommand` / `runMcpCommand`) and never load the native model
  pipeline.
- `link`, `workspace`, `auth`, `ngrok`, `cron`, `ingest`, and `visualize`
  commands dispatch directly to their own runners inside `runStandardCommand`
  after environment load and first-run detection, without entering the print or
  interactive TUI path.
- All other commands (the documentation agent: `init`, `update`, and the default
  chat) continue through `runStandardCommand` to either print a startup error,
  run non-interactively in print mode, or render the interactive Ink `App`.

`runStandardCommand` loads environment (when the command requires it), resolves
the startup command, and decides once whether this is the first run (mints the
install id) before routing to the direct runner or the print/interactive branch.

```mermaid
flowchart TD
  Start["argv parsed by parseCommand"] --> Check{"command kind"}
  Check -->|"integrations"| Integ["runIntegrationsCommand"]
  Check -->|"mcp"| Mcp["runMcpCommand"]
  Check -->|"other"| Std["runStandardCommand"]
  Std --> Env["load environment + resolve startup + first-run detect"]
  Env --> Direct{"link / workspace / auth / ngrok / cron / ingest / visualize"}
  Direct -->|"yes"| Runner["dedicated runner"]
  Direct -->|"no"| Print{"startup error or non-TTY"}
  Print -->|"error"| Err["print startup error + exit code"]
  Print -->|"non-TTY print"| PrintMode["runPrintCommand"]
  Print -->|"interactive TTY"| TUI["render Ink App"]
```

The CLI dispatch routes integrations and mcp to the host-integration surface,
direct commands to their own runners, and the documentation agent to print or
interactive.

The `dev` script points at this same `.tsx` file, so behavior is identical
between `pnpm run dev` and the built binary.

> **Behavioral change operators hit first:** an unrecognized `--language` value
> (for example a misspelled locale or a bare language name) is now rejected at
> parse time as a parse error rather than silently generating an English wiki.
> `parseCommand` classifies the flag via `resolveLanguage` and, on an
> `unrecognized` result, returns an `error` command with the user-facing
> message before any run work or persisted state is touched. The full command
> and flag reference lives in
> [CLI Reference](./operations/cli-reference.md).

## Task-routing map

Find your task on the left, then read the page on the right. This routes you to
the canonical wiki pages; each one links into the deeper source map.

### Understand the system

| I want to…                                                                                                          | Read                                                        |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Get the top-level picture of how the CLI, agent, the two mode/driver axes, durable page-job lifecycle, parallel page workers and worker resilience (model-call budget with seed-coverage gating, transcript bounding, tool-call recovery, roleless stream normalization), Claims, deterministic OKF finalization with page-relative link normalization, ENOENT-tolerant restore/skip/delete, connectors, the visualizer, and the configurable wiki directory fit together | [Architecture Overview](./architecture/overview.md) |
| Understand the agent runtime: model provider resolution, the DeepAgents graph, the sandboxed docs-only filesystem backend (with parenthesized glob/grep pattern rejection and conversation-history offload), middleware, worker tool-call recovery, transcript bounding, roleless stream-delta normalization, stream parsing, the configurable wiki directory threading, and the native repository runner's planner and page workers | [Agent Runtime, Models, and Middleware](./architecture/agent-runtime.md) |
| Find which subsystem lives where under `/src` (including the `src/repository-wiki/` wiki-directory subsystem and `src/platform/atomic-rename.ts`)                                                                       | [Source Map](./architecture/source-map.md)          |

### Learn the core concepts

| I want to…                                                                        | Read                                                                 |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Understand grounded Claims: material facts tied to versioned repository evidence   | [Grounded Claims](./concepts/grounded-claims.md)             |
| See what OKF output looks like (frontmatter, provenance, validated Mermaid)        | [Open Knowledge Format Output](./concepts/okf-output.md)     |
| Look up supported model providers, their env keys, base URLs, auth methods (API keys, OAuth, AWS SDK, external CLI, IBM Bob, Entra ID), and credentials | [Model Providers and Credentials](./concepts/model-providers.md) |
| Understand the two operating modes: Code (default, repository wiki in a configurable directory) and Personal (`~/.openwiki/wiki`) | [Code and Personal Modes](./concepts/two-modes.md) |

### Follow a workflow end to end

| I want to…                                                                                                              | Read                                                                  |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Set up OpenWiki for the first time (provider/model, credentials, repo setup, and how the wiki directory selection threads through setup)                                            | [First-Run Onboarding](./workflows/onboarding.md)             |
| Trace the resumable page-job generation flow (`begin → submit_plan → next_page → submit_page → finish`, with on-demand `inspect_page_claims`), and how the configurable wiki directory threads through the run                  | [Repository Generation Lifecycle](./workflows/repository-generation.md) |
| Understand repository-run tracing: how one planner and one page worker per page share a single LangSmith thread named "planning agent" and "worker agent: <page>", resolved from `OPENWIKI_TRACE_THREAD_ID` or the durable run id | [Agent Runtime, Models, and Middleware](./architecture/agent-runtime.md) and [Repository Generation Lifecycle](./workflows/repository-generation.md) |
| Understand how repository worker tool-call recovery retries truncated output-limit stops and unparseable `submit_plan`/`submit_page` calls (bounded by retries) before a planner fails or a page worker is skipped, surfacing the underlying failure when retries are exhausted | [Agent Runtime, Models, and Middleware](./architecture/agent-runtime.md) and [Repository Generation Lifecycle](./workflows/repository-generation.md) |
| Understand how `OPENWIKI_MAX_INPUT_TOKENS` bounds worker transcripts by cutting earlier tool results to ~2,000 characters oldest-first (never the current turn), preserving provider prompt caching | [Agent Runtime, Models, and Middleware](./architecture/agent-runtime.md) and [Configuration and Environment](./operations/configuration.md) |
| Understand how a failing or early-exiting page worker is skipped and restored without losing completed pages, and how ENOENT tolerance lets a never-written page be skipped or a missing page be deleted without a hard error | [Repository Generation Lifecycle](./workflows/repository-generation.md) |
| Understand how repository source drift during a run is detected and why the run finalizes without advancing the source checkpoint | [Repository Generation Lifecycle](./workflows/repository-generation.md) |
| Understand how Claims are reconciled on update and how a page submits sparse Claim decisions (`confirmedClaimIds` / `claims` / `retractedClaimIds`) with issue-free Claims retained automatically and full Claims available via on-demand inspect | [Claims Reconciliation](./workflows/claims-reconciliation.md) |
| Understand deterministic finalize-once finalization, index/provenance sync, link validation, and skipped-page restore on finish | [Wiki Finalization Workflow](./workflows/wiki-finalization.md) |

### Operate and configure it

| I want to…                                                                                   | Read                                                         |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Look up CLI commands and flags (init/update, mode, print, integrations, visualize, schedule, and `--wiki-dir`) | [CLI Reference](./operations/cli-reference.md)        |
| Understand environment loading, the `~/.openwiki` state directory, the configurable repository wiki directory (`.openwiki.json`), provider/token/reasoning settings, secret sanitization, and the `OPENWIKI_MAX_INPUT_TOKENS` prompt budget | [Configuration and Environment](./operations/configuration.md) |
| Override a hosted provider base URL — for example, retarget OpenRouter at a regional endpoint via `OPENROUTER_BASE_URL` (overridable alongside each provider's key; `--debug` OpenRouter request capture follows the overridden URL) | [Model Providers and Credentials](./concepts/model-providers.md) and [Configuration and Environment](./operations/configuration.md) |
| Set up scheduled self-update in CI, including the GitLab CI ephemeral push credential helper that keeps `$OPENWIKI_GITLAB_TOKEN` out of remote URLs and traced commands | [CI Scheduling and Self-Update](./operations/ci-scheduling.md) |

### Integrate with other tools

| I want to…                                                                  | Read                                             |
| --------------------------------------------------------------------------- | ------------------------------------------------ |
| Run OpenWiki inside IBM Bob, Codex, Claude Code, OpenCode, Cursor, Kiro, Oh My Pi, Antigravity CLI, or GitHub Copilot CLI (including the `wikiDirectory` parameter on `openwiki_begin`) | [Coding-Agent Integrations](./integrations/coding-agents.md) |
| Understand the built-in source connectors, the ConnectorRuntime contract, and how to add a new one | [Source Connectors](./integrations/connectors.md) |
| Explore the interactive graph visualizer (live server and static export)    | [Interactive Visualizer](./integrations/visualizer.md) |

### Test your changes

| I want to…                                                | Read                                           |
| --------------------------------------------------------- | ---------------------------------------------- |
| Understand the test layout and how to run and scope tests | [Testing Guide](./testing/overview.md) |
| Understand the LEDGER longitudinal evaluation framework and DeepSWE evaluation harness | [Evaluation Systems](./testing/evals.md) |

## Where OpenWiki keeps its state

- **Repository (code) wiki:** written to the configured directory (`openwiki/`
  by default) in the repo, alongside the structured Claims sidecar under
  `.claims/` in that directory and in-progress run state in `.run.json` beneath
  it.
- **Local state:** credentials, the personal wiki, connector data, conversation
  history, and skills live under `~/.openwiki` by default; set
  `OPENWIKI_CONFIG_DIR` to relocate to a different writable directory.

Repository (code) generation follows the resumable page-job flow
`begin → submit_plan → next_page → submit_page → … → finish`, with the
non-mutating `inspect_page_claims` available on demand inside `generating` for a
worker that needs the complete current Claim set before intentionally revising
or removing otherwise-current content. Each page job has
a `PageJobStatus` of `pending`, `skipped`, or `complete`. A worker that fails or
exits without submitting its page is marked `skipped` and rolled back to its
pre-worker state so completed pages are not lost; the run can still `finish` once
every remaining job is `complete` or `skipped`, and a resumed run resets skipped
jobs back to `pending` so they are re-attempted. The skip snapshot, skipped-page
restore, abandoned-page deletion, and planned-page deletion paths tolerate
ENOENT/`file_not_found` errors, so a never-written page can be skipped and a
page that is already missing can be deleted without a hard failure. In-progress
runs are recorded in `.run.json` beneath the configured wiki directory; on a persistent checkout, an interrupted run resumes the
durable page queue, while ephemeral CI runners start fresh after failure unless
their workspace is preserved. An update whose Claims preflight is clean, source
fingerprint is unchanged, and every existing page has complete baseline coverage
is proven a strict no-op at `begin` time and skips model invocation.

For a focused update, `openwiki_submit_plan` may set
`deferUnplannedClaimIssues: true`. With that flag the planner omits unplanned
pages that carry only stale or unresolved Claim issues — those
`deferredClaimPages` are left untouched this run rather than forced into the
plan, so a later full update reconciles them. Finalization excludes deferred-claim
pages from the durable Claims proof and the source-checkpoint restamp, so the
run still `finish`es with `interrupted` metadata until a full update reclaims
them.

By default a native run documents one page per worker. Set
`OPENWIKI_PAGE_CONCURRENCY` to an integer from `1` to `8` (default `1`) to run
that many page workers at once; each worker still owns exactly one page, the
quickstart page is held back until every other page has finished so its
task-routing map links to pages that exist, and every page remains a durable
resume unit. A worker that fails on a provider rate limit lowers the live
concurrency by one (never below `1`) and restores its page for the next run.
For worker-scaling, retry, and output-token details see
[Repository Generation Lifecycle](./workflows/repository-generation.md)
and [Configuration and Environment](./operations/configuration.md).

Repository planner and page workers are wrapped by a recovery and bounding
middleware stack. `createWorkerToolCallRecoveryMiddleware` retries a worker that
hits the output-token limit before completing a valid tool call, emits
unparseable `submit_plan`/`submit_page` arguments, or ends its turn without
submitting; it gives the worker a corrective prompt and, once retries are
exhausted, surfaces the underlying output-limit or parse failure (failing the
planner or skipping the page worker). When `OPENWIKI_MAX_INPUT_TOKENS` is set,
`createTranscriptBoundingMiddleware` estimates the prompt size before each
model call and, once it exceeds the budget, cuts earlier tool results to their
first 2,000 characters oldest-first (never the current turn's results), so the
cut set only grows forward and provider prompt caching stays effective; stored
agent state keeps every tool result in full. An OpenAI-compatible stream whose
first delta arrives without `role:"assistant"` (for example a reasoning-only
first delta) is normalized back to an assistant response at the repository-worker
boundary. See [Agent Runtime, Models, and Middleware](./architecture/agent-runtime.md).

Finalization is deterministic and runs once. `finishRepositoryRun` refuses to
finish while any page job is still `pending`, validates that every `skipped` job
carries its original page snapshot, restores skipped pages to their pre-worker
Markdown and Claims, persists and proves the reconciled Claims durable,
restamps the page manifest so only pages this run actually regenerated advance
to the current source checkpoint while all other tracked pages keep their prior
checkpoint, and only then removes `.run.json` beneath the configured wiki
directory — so any earlier failure leaves the run resumable. If repository source changed while OpenWiki was
running (detected by re-fingerprinting the source before and after
finalization), the run finalizes without advancing the source checkpoint and
writes `interrupted` update metadata instead of `complete`, prompting a
follow-up `openwiki --update` to reconcile the drift.

## Host-driven generation

OpenWiki can also run inside a host coding agent — IBM Bob, Codex, Claude Code,
OpenCode, Cursor, Kiro, Oh My Pi (`omp`), Antigravity CLI (`antigravity`), or
GitHub Copilot CLI (`copilot`) — instead of launching its own model. The integration shares one canonical skill
and the same six MCP operations as native generation:
`openwiki_begin`, `openwiki_submit_plan`, `openwiki_next_page`, optional on-demand
`openwiki_inspect_page_claims`, `openwiki_submit_page`, and `openwiki_finish`. The
host owns repository research, planning, and factual authoring; OpenWiki owns the
durable queue, Claims reconciliation, source-drift handling, and deterministic
finalization. Host-driven runs currently support repository code wikis (not
personal brains), use the host's authenticated model session, and use repository
source and tests only — connector context (including LangSmith) is not yet
supported. `openwiki_begin` accepts an optional `wikiDirectory` parameter
(Repository-relative, e.g. `"docs"`) with the same validation as the CLI flag;
once a run begins the returned directory is authoritative for every later path,
and an active run rejects a different directory with `invalid_state`. An
unrecognized `language` fails `openwiki_begin` with `invalid_input`
instead of starting a run. `openwiki_begin` returns bounded `changedPaths` and
per-update-window path lists capped at 200 paths, plus `claimIssues` capped at 50,
but keeps the totals exact: `changedPathCount` and `claimIssueCount` are the true
counts, and `claimIssuePages` names every page with a Claims issue even when its
issue is omitted. When `changedPathsTruncated` is set the host recovers the rest
from its own Git (`git diff --name-only <baseGitHead>..HEAD` on a non-fullReview
window, plus `git diff --name-only HEAD` and
`git ls-files --others --exclude-standard`, omitting the wiki directory and
`.openwikiignore` paths); a truncated per-window list likewise recovers from Git,
and a truncated `claimIssues` list is still fully covered by `claimIssuePages`.
The host submits only sparse Claim decisions for each page
(`confirmedClaimIds` for rechecked issue Claims kept unchanged, `claims` for
revisions and additions, `retractedClaimIds` for removals); OpenWiki
automatically retains current issue-free Claims and makes the full Claim set
available through on-demand `openwiki_inspect_page_claims` for broad rewrites.
See [Coding-Agent Integrations](./integrations/coding-agents.md) for
install scope, the host registry, and the host-driven lifecycle boundary.
