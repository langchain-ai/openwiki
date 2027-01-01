---
type: testing-guide
title: Testing Guide
description: How the OpenWiki test suite is laid out, the vitest and ink-testing-library tooling it uses, the pnpm test pipeline, how to scope the narrowest validation that proves a change per subsystem (including the repository-runner parallel-worker and retry-before-skip tests), and where the separate evals/ledger and evals/deepswe evaluation suites live.
tags: [testing, vitest, coverage, ink-testing-library, ci, developer-workflow, evals]
sources:
  - id: openwiki-source-c45a528335f5cf7306567dc9
    resource: repo://evals/deepswe/README.md
  - id: openwiki-source-6ad47cf13ce77f0839b358ec
    resource: repo://evals/deepswe/tests/test_run.py
  - id: openwiki-source-949522a1dfce74920badb2b6
    resource: repo://evals/ledger/README.md
  - id: openwiki-source-bdd14aa92ae4a01628e282cd
    resource: repo://evals/ledger/run.ts
  - id: openwiki-source-cbc766890230b3eb91e4f047
    resource: repo://evals/ledger/run/runner.test.ts
  - id: openwiki-source-33844b1c2c98eca457fd6142
    resource: repo://evals/ledger/tsconfig.json
  - id: openwiki-source-d9da31b32fa9d32e1fa4564b
    resource: repo://examples/openwiki-update.gitlab-ci.yml
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-0ad86abe7202c4e4d6897f34
    resource: repo://src/agent/agent-backend.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-69abc6f0f641147820a274bc
    resource: repo://src/agent/utils.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-ada7fcb0bef11e183302d637
    resource: repo://src/integrations/core/begin-view.ts
  - id: openwiki-source-410e7efbe6dee8c4d43e9b4d
    resource: repo://src/integrations/core/protocol.ts
  - id: openwiki-source-58835b77ce38a0dd1fed8d09
    resource: repo://src/integrations/core/session-manager.ts
  - id: openwiki-source-eab9328975981f427c4218d0
    resource: repo://src/integrations/mcp/server.ts
  - id: openwiki-source-54432f9303757678a104d85f
    resource: repo://src/okf/frontmatter.ts
  - id: openwiki-source-0770fdf80fcdcaa96b06ee77
    resource: repo://test/agent/conversation-history-offload.test.ts
  - id: openwiki-source-76702f01df0808033c14cf17
    resource: repo://test/agent/create-model-entra.test.ts
  - id: openwiki-source-21fe6d4741a8225393c37599
    resource: repo://test/agent/create-model.test.ts
  - id: openwiki-source-6e76d6023798412a72871e94
    resource: repo://test/agent/entra-auth.test.ts
  - id: openwiki-source-6cc520117b0eb03bfd36a7c8
    resource: repo://test/agent/frontmatter-validator.test.ts
  - id: openwiki-source-e25b880bed632d812ac9f1a8
    resource: repo://test/agent/gemini-enterprise-claude.e2e.test.ts
  - id: openwiki-source-8826337e8c8799af4371a0e5
    resource: repo://test/agent/index-middleware.test.ts
  - id: openwiki-source-b6012bb523844d86d43df530
    resource: repo://test/agent/redaction.test.ts
  - id: openwiki-source-d5f8bf1d374d40091b048814
    resource: repo://test/agent/repository-prompts.test.ts
  - id: openwiki-source-ec5a58d1a89689ead79b8150
    resource: repo://test/agent/repository-runner.test.ts
  - id: openwiki-source-b6fe810a0cf7dea1a9e0eb8b
    resource: repo://test/agent/repository-source-fingerprint.test.ts
  - id: openwiki-source-dc16b63edff640369faec755
    resource: repo://test/agent/repository-worker-recovery.test.ts
  - id: openwiki-source-d485c898eb60ebb173072eab
    resource: repo://test/agent/stream-redaction.test.ts
  - id: openwiki-source-f1b33b05f136bc4ed936d51d
    resource: repo://test/agent/update-noop.test.ts
  - id: openwiki-source-76662ef8eda6e868acc8fb1a
    resource: repo://test/agent/vertex-surface.test.ts
  - id: openwiki-source-10e644b1d94ea2cd8435efb2
    resource: repo://test/agent/wiki-finalizer.test.ts
  - id: openwiki-source-1b1798681a3d3f3e37497ee1
    resource: repo://test/agent/wiki-link-normalizer.test.ts
  - id: openwiki-source-6c102b5d95bb9061f84077ab
    resource: repo://test/agent/wiki-link-validator-dogfood.test.ts
  - id: openwiki-source-ec2cf91ad5479869cf22a245
    resource: repo://test/agent/wiki-link-validator.test.ts
  - id: openwiki-source-60f74aa845439889d9b5e391
    resource: repo://test/claims/brains/code/store.test.ts
  - id: openwiki-source-07638dd09c03aa66a99013cf
    resource: repo://test/claims/core/mutations.test.ts
  - id: openwiki-source-b29e22b2bea9905b27e8e8e8
    resource: repo://test/claims/evidence/repository/resolver.test.ts
  - id: openwiki-source-9c88eab2f1f03457fe4ca5f3
    resource: repo://test/cli/components/first-run-notice.test.tsx
  - id: openwiki-source-5b26115c57366544e5986abb
    resource: repo://test/cli/components/header.test.tsx
  - id: openwiki-source-61040321732e97cebb914633
    resource: repo://test/cli/components/markdown.test.tsx
  - id: openwiki-source-5f82c3b8adabaf2cf8bb8159
    resource: repo://test/cli/components/panels.test.tsx
  - id: openwiki-source-204b8d11edac6ee7ca207981
    resource: repo://test/cli/components/primitives.test.tsx
  - id: openwiki-source-df608e33a04b04a3ec1baca1
    resource: repo://test/cli/components/run-view.test.tsx
  - id: openwiki-source-968de2ac0f9dbd00818393cc
    resource: repo://test/cli/components/wiki-workspace-manager.test.tsx
  - id: openwiki-source-f5f9f9512cc2874a9127f6e1
    resource: repo://test/cli/diagnostics/error-diagnostics.test.ts
  - id: openwiki-source-f66c47a0c6537f764ad36878
    resource: repo://test/cli/integrations-runners.test.ts
  - id: openwiki-source-e0c8b1fbf566b4e3dd216c3d
    resource: repo://test/cli/run-log/activity.test.ts
  - id: openwiki-source-f403159d398704a89ba45e50
    resource: repo://test/cli/run-log/progress.test.ts
  - id: openwiki-source-062e06dd4b088661ac6d6bda
    resource: repo://test/cli/run-log/reducer.test.ts
  - id: openwiki-source-460bc4cf555b48df28242d69
    resource: repo://test/cli/run-log/summary.test.ts
  - id: openwiki-source-b4119ab1b612205e134e2a39
    resource: repo://test/cli/run-log/tool-input.test.ts
  - id: openwiki-source-5fc87e9739dab52c4e447110
    resource: repo://test/config/constants.test.ts
  - id: openwiki-source-3782823f29993efcdedd20ac
    resource: repo://test/config/env-behavior.test.ts
  - id: openwiki-source-507f854511667d512b3fa0ee
    resource: repo://test/config/env.test.ts
  - id: openwiki-source-7813b7a34b04f73e9967e3c9
    resource: repo://test/connectors/fetch-with-resilience.test.ts
  - id: openwiki-source-3644b45ff9c47926aa74026e
    resource: repo://test/connectors/mcp-client.test.ts
  - id: openwiki-source-121d84750cf9c5f503741f20
    resource: repo://test/connectors/sources/git-repo.test.ts
  - id: openwiki-source-903a325df75151b40ef13a4b
    resource: repo://test/connectors/sources/slack.test.ts
  - id: openwiki-source-cfc15a67b4c02c45974332dc
    resource: repo://test/generation/page-jobs.test.ts
  - id: openwiki-source-328aca3cf4070aa49cc954a5
    resource: repo://test/generation/page-manifest.test.ts
  - id: openwiki-source-77febf5d49f26cc2405db8dd
    resource: repo://test/generation/repository-run.test.ts
  - id: openwiki-source-1adcdcd6832678e0e848f408
    resource: repo://test/generation/run-state.test.ts
  - id: openwiki-source-a0cec66bd3bed0c13c668ff0
    resource: repo://test/git-repo-connector.test.ts
  - id: openwiki-source-619574be5673e1bc96e66fd0
    resource: repo://test/gitlab-example-security.test.ts
  - id: openwiki-source-caa199fea0a0f4f89151a0c8
    resource: repo://test/ingest-all-connectors.test.ts
  - id: openwiki-source-224b03172757408e1b558fa7
    resource: repo://test/ingestion/code-mode.test.ts
  - id: openwiki-source-ef46c858ed814837f5b98099
    resource: repo://test/integrations/cli-dogfood.test.ts
  - id: openwiki-source-6bb01870fdf1babeccb38395
    resource: repo://test/integrations/config-adapters.test.ts
  - id: openwiki-source-0d2125bc752003aab41c93c6
    resource: repo://test/integrations/installer.test.ts
  - id: openwiki-source-1830eb3a15f412bf58d08bef
    resource: repo://test/integrations/mcp-server.test.ts
  - id: openwiki-source-4276c87f04bf113736d85822
    resource: repo://test/integrations/package-contents.test.ts
  - id: openwiki-source-7586182fa3a8278fbe99d348
    resource: repo://test/integrations/protocol.test.ts
  - id: openwiki-source-d1d0d34cd042b7cd70476a68
    resource: repo://test/integrations/session-manager.test.ts
  - id: openwiki-source-5c504746431185b33e3c7f39
    resource: repo://test/mermaid/dom-shim.test.ts
  - id: openwiki-source-2aa1e1470b6d3fd2afd6f116
    resource: repo://test/mermaid/mermaid-fences.test.ts
  - id: openwiki-source-63de2800b6e7424b32f80d32
    resource: repo://test/mermaid/mermaid-validate.test.ts
  - id: openwiki-source-fc4ac9c68237a7caffe11cea
    resource: repo://test/mermaid/mermaid-wiki.test.ts
  - id: openwiki-source-ffe74a247988afbbe0ce3449
    resource: repo://test/mermaid/validate-fallback.test.ts
  - id: openwiki-source-43240ab040106a6f63192176
    resource: repo://test/okf/frontmatter.test.ts
  - id: openwiki-source-86214f8b91d98b12f472105f
    resource: repo://test/openai-compatible-responses.test.ts
  - id: openwiki-source-e7994f2fa6622122cd24d360
    resource: repo://test/openai-compatible-streaming.test.ts
  - id: openwiki-source-7ab91e61f234ef2c4b6b6258
    resource: repo://test/openrouter-debug-fetch.test.ts
  - id: openwiki-source-2b788920f8a5c721b3430f6c
    resource: repo://test/openwiki-home.test.ts
  - id: openwiki-source-1391f1c28006a2f5465f9f9c
    resource: repo://test/retrieval/wiki.test.ts
  - id: openwiki-source-3c6a11e2a3bca56fd0943e08
    resource: repo://test/setup/credentials/steps.test.ts
  - id: openwiki-source-e3be493bc871948f42420690
    resource: repo://test/visualize/client-interaction.test.ts
  - id: openwiki-source-1904eaebd82125a3a3881dac
    resource: repo://test/visualize/page.test.ts
  - id: openwiki-source-bfe55b1b277c3b3a7e1130e1
    resource: repo://test/visualize/visualize-graph.test.ts
  - id: openwiki-source-dbb4558a2e1f7159813c79c5
    resource: repo://test/x-connector-stream-isolation.test.ts
  - id: openwiki-source-98d5ddb014a0fd4d678f6f2a
    resource: repo://tsconfig.json
  - id: openwiki-source-fbadcd8591b65031efaaedce
    resource: repo://vitest.config.ts
generated: { by: "openwiki/0.10.0", at: "2026-12-19T08:04:23.900Z" }
verified:
  - by: openwiki/0.10.0
    at: 2026-12-19T08:04:23.900Z
---

# Testing Guide

OpenWiki is validated by a single [Vitest](https://vitest.dev) suite under `test/`.
The suite is fast, mostly offline (external services and SDKs are stubbed), and
mirrors the `src/` tree directory-for-directory so that the tests for a subsystem
live at the matching path. This page explains the tooling, the full `pnpm test`
pipeline, and — for each subsystem — the narrowest command that proves a change
while preserving complete failure output.

## Tooling

- **Test runner: Vitest.** `vitest` (`^5.0.5`) and
  `@vitest/coverage-v8` (`^5.0.5`) are dev dependencies; there is no separate
  framework. Tests import `describe`, `expect`, `test`, `vi`, and the
  `beforeEach`/`afterEach` hooks directly from `vitest`.
- **Ink component tests: ink-testing-library.** Terminal UI written with Ink is
  exercised by rendering React components with `render` from
  `ink-testing-library` (`^4.0.0`) and asserting on the rendered frame
  (`lastFrame()`). These tests are the `.tsx` files under `test/cli/components/`
  and `test/setup/credentials/`.
- **No global config beyond `vitest.config.ts`.** Test discovery keeps Vitest's
  defaults; the only tuning is one discovery exclusion and the coverage block
  (see below).

Tests import source modules directly by relative path (for example
`../../src/agent/index.ts`), so a source module can be unit-tested without
building `dist/` first. `tsx` runs the CLI in development (`pnpm dev`), but the
test suite itself runs through Vitest's own transform.

## The `pnpm test` pipeline

`pnpm test` is not just the unit run — it is a three-stage gate that must pass in
order:

```mermaid
flowchart TD
  A["pnpm test"] --> B["typecheck"]
  B --> C["build"]
  C --> D["coverage"]
  B -.-> B1["tsc --noEmit tsconfig.json + tsconfig.client.json"]
  C -.-> C1["tsc project build + copy-visualize-assets"]
  D -.-> D1["vitest run --coverage"]
```

The `pnpm test` gate: typecheck, then build, then the coverage run.

1. **`typecheck`** runs `tsc --noEmit` (via the pinned `typescript7`
   binary) against both the server project (`tsconfig.json`) and the
   browser/client project (`tsconfig.client.json`).
2. **`build`** compiles both TypeScript projects (again through the
   `typescript7` binary) and then runs
   `node scripts/copy-visualize-assets.cjs` to copy the visualize client
   assets.
3. **`coverage`** runs `vitest run --coverage`, which executes every test and
   produces a coverage report.

When iterating locally you usually do **not** want the whole gate. Run Vitest
directly (`pnpm exec vitest run <path-or-pattern>`) to execute a focused slice,
then run `pnpm test` once before proposing the change so typecheck, build, and
coverage all agree.

## Coverage configuration

Coverage uses the V8 provider with `all: true` and an explicit
`include: ["src/**/*.{ts,tsx}"]`. `all: true` plus the explicit include makes the
report cover the **entire** `src` tree, so a source file that no test imports yet
appears as 0% rather than being silently omitted from the denominator.

A small set of files are deliberately excluded from coverage because they emit no
runtime JavaScript or can only run in an environment a Node unit test cannot
drive: `*.d.ts`, pure `types.ts` declaration modules, the `telemetry/index.ts`
re-export barrel, the browser-only `visualize/client.ts`, and the Ink keyboard
state machine `setup/credentials/use-init-setup.ts`. In each excluded case the
extractable pure logic lives in a separate, tested module (for example
`visualize/client-lib.ts`, or `steps.ts`/`format.ts`/`persistence.ts` for the
setup wizard), so new logic belongs in those tested modules rather than in the
excluded glue. The coverage reporters are `text`, `text-summary`, `html`,
`json-summary`, and `lcov`.

## Test discovery

Vitest keeps its default discovery globs and adds exactly one exclusion:
`**/benchmarks/*/repo/**`. A KEB benchmark under `evals/keb/benchmarks/` can
rebuild an upstream project's source tree into a `repo/` directory that carries
that project's own `*.test.ts` files. Those belong to the fixture under study,
not to OpenWiki, so the exclusion guarantees that a benchmark whose `repo/`
happens to be present on disk cannot pollute this project's suite.

## Evaluation subsystems (separate test suites)

The `test/` tree documented on the rest of this page validates the OpenWiki
application (`src/`). The two evaluation harnesses under `evals/` —
[`evals/ledger/`](../testing/evals.md) (LEDGER) and
[`evals/deepswe/`](../testing/evals.md) (DeepSWE) — are **not** part of that
suite. They are self-contained subsystems with their own entry points, type
config, and test runners, so changing an eval harness does not require the
application `pnpm test` gate and vice versa. See the
[Evaluation Systems](../testing/evals.md) page for the full architecture of
both harnesses; this section covers only how each is tested.

### LEDGER (`evals/ledger/`) — Vitest, with its own tsconfig

LEDGER's test suite is Vitest, but the harness lives outside `test/` and is
not driven by the root `vitest.config.ts` — that config only tunes discovery
and `src/` coverage, so the `evals/ledger/**/*.test.ts` files run as ordinary
Vitest tests that you invoke explicitly (the README documents
`pnpm exec vitest run evals/ledger`). The suite is offline and substitutes
deterministic evaluator and system implementations; live evaluator
calibration is opt-in through `LEDGER_LIVE=1`.

LEDGER ships its own TypeScript project: `evals/ledger/tsconfig.json` extends
the root `tsconfig.json`, sets `noEmit`/`declaration: false`, and widens
`include` to `**/*.ts` so it type-checks the eval source (which sits outside
the application `src/` root). Two npm scripts wrap the harness:

- `pnpm run eval:ledger` — runs `tsx evals/ledger/run.ts`, the live
  checkpoint-replay evaluation (replays a benchmark's Git history through
  OpenWiki and grades each frozen wiki snapshot).
- `pnpm run eval:ledger:typecheck` — runs
  `node ./node_modules/typescript7/bin/tsc --noEmit -p
  evals/ledger/tsconfig.json`, the focused typecheck for the LEDGER source.
  (A `eval:ledger:reevaluate` script re-judges a completed run without
  re-invoking OpenWiki.)

These are separate from the application `typecheck`/`test` scripts and must
be run explicitly when changing the LEDGER harness.

### DeepSWE (`evals/deepswe/`) — Python unittest

DeepSWE is a Python harness and has no TypeScript or Vitest footprint at all.
Its tests are Python `unittest` modules under `evals/deepswe/tests/`
(`test_run.py`, `test_analyze_openwiki_usage.py`) and must run inside the
pinned Harbor/LiteLLM environment the harness itself uses, via
`uvx --python 3.12 --from 'harbor[langsmith]==0.20.0' --with 'litellm==1.83.14'
python -m unittest discover -s evals/deepswe/tests -p 'test_*.py'`. The harness
itself is driven by `python3 evals/deepswe/run.py` (no npm script is defined
for it in `package.json`).

## Test layout maps to source subsystems

`test/` mirrors `src/`. To find (or add) tests for a subsystem, go to the
matching path. The most important mappings:

| Test directory                                                                                                                                            | Source subsystem it validates                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `test/agent/`                                                                                                                                             | `src/agent/` — model creation (incl. the Mistral createModel branch), middleware, prompts (planner/page-worker and system prompts), Vertex AI surface dispatch, streaming, redaction (incl. `MISTRAL_API_KEY`), the repository runner (including parallel page workers, retry-before-skip, worker-response coercion, transcript bounding, and the real-model planner-truncation / malformed-tool-call recovery test), the agent backend glob-safety and conversation-history offload, update-noop fast-skip, repository source fingerprinting, OKF middleware, frontmatter validation, the wiki finalizer, the wiki translation middleware, OpenAI-compatible Entra (Microsoft Entra ID) token-provider and model-auth wiring, the wiki link normalizer, and the wiki internal-link validator plus its dogfood test |
| `test/claims/`                                                                                                                                            | `src/claims/` — grounded-claim core, the code claim brain, and evidence resolution                            |
| `test/connectors/`                                                                                                                                        | `src/connectors/` — connector config, resilient fetch, MCP client/runtime, and per-source ingestion           |
| `test/generation/`                                                                                                                                        | `src/generation/` — repository run lifecycle (including per-baseline fast-forward caching, the commit-messages-since-baseline planner context, and begin-view bounding), page planning, page-manifest persistence, and run-state persistence                                 |
| `test/okf/`                                                                                                                                              | `src/okf/` — OKF frontmatter parsing/normalization/repair/validation and index labels/sync |
| `test/integrations/`                                                                                                                                      | `src/integrations/` — the host installer (registry, install/uninstall/status, scope ownership, skill-bundle resolution) across nine hosts, host config adapters (atomic writes and JSON/TOML/JSONC MCP-config ownership), the CLI install dogfood path, the published package-contents guard, the MCP server and stdio entry (incl. the begin-view bounding guidance in `INSTRUCTIONS`), the protocol schema, the session manager (incl. begin-view path-limit bounding), the begin-view projection, and the packaged skill contracts |
| `test/cli/` (incl. `test/cli/components/`, `test/cli/run-log/`)                                                                                                                    | `src/cli/` — CLI wiring, Ink components (the shared primitives, the first-run telemetry notice, the header, the status/help/dry-run/error/auth panels, the run view, and the interactive wiki-workspace manager), the run-log reducer/progress/summary/activity/tool-input helpers, and error diagnostics (`--debug` stack extraction/redaction, OpenRouter metadata, `previous_errors` capping)                                    |
| `test/setup/`                                                                                                                                             | `src/setup/` — the credentials setup wizard (incl. the Mistral provider article)                                                                   |
| `test/visualize/`                                                                                                                                          | `src/visualize/` — the live-server/static-export HTML page, graph payload, server, static export, client-lib pure logic, and browser client interaction wiring |
| `test/config/`, `test/mermaid/` (fence extraction, the validator with the DOM shim, wiki `validateWikiMermaid`, and the parser-unavailable heuristic fallback), `test/retrieval/` (`searchWiki`/`readWikiSections`), `test/linking/`, `test/scheduling/`, `test/telemetry/`, `test/auth/`, `test/ingestion/`, `test/platform/` | the matching `src/` subsystem                                                                                 |

Related architecture and subsystem pages: the
[source map](../architecture/source-map.md),
[grounded claims](../concepts/grounded-claims.md),
[coding-agent integrations](../integrations/coding-agents.md), and the
[repository generation workflow](../workflows/repository-generation.md).

### Agent: the repository runner and its prompts

The repository runner (`runNativeRepositoryGeneration` in
`src/agent/repository-runner.ts`) drives the planner and the page workers, and
its test (`test/agent/repository-runner.test.ts`) is the broadest exercise of
that control flow. The test mocks `deepagents` and
`src/generation/repository-run.js` through a `vi.hoisted` harness that arms
planner and page-worker failure modes via named counters — `pageWorkerFailures`,
`pageWorkerPostSubmitFailures`, `workerExitsWithoutSubmit`,
`duplicatePlanSubmission`, `invalidPlanSubmissions`, `invalidPageSubmissions`,
`driftOnce`, `noop`, plus `pageGate`/`nextPageGate` gates and `fatalPageSubmissions`
to control concurrent scheduling — alongside `pageRestoreCalls` (mocked
`restoreRepositoryPage`) and `restoreCalls` (mocked `skipRepositoryPage`) to
tell a retry from a skip.

The harness proves the **sequential, single-worker shape** first: the planner
and each page worker get an exact shell-free filesystem tool surface (planner
gets `read_file`/`ls`/`glob`/`grep`; page workers add `write_file`/`edit_file`,
never `execute` or `task`), one fresh `createDeepAgent` worker is built per
page, page-worker system prompts carry the `You own exactly <path>` ownership
line, and worker narration is streamed away (no `text` event reaches the
caller) while the approved `read_file`/`write_file`/`grep` tool lifecycle
events do.

`runPageAgent` runs each page job with a fresh bounded worker per attempt,
**retrying a worker that exits without submitting once before the page is
skipped** (`PAGE_WORKER_ATTEMPT_LIMIT === 2`). A worker that exits without
calling `submit_page` is not skipped immediately: between attempts the runner
calls `restoreRepositoryPage` (counted by `pageRestoreCalls`) to reset the page
and its Claims to the pre-run snapshot, then starts a fresh worker. Only when
every attempt fails does the runner call `skipRepositoryPage` (counted by
`restoreCalls`) and emit the `text` event telling the user the page was
"restored … and will be reconsidered on the next update" — so the skipped page
is re-queued as `pending` on resume. The `retries once when a worker exits
without submitting and completes the page` test pins the recovery path
(`pageRestoreCalls === 1`, `restoreCalls === 0`, both pages `complete`, one
extra worker for the retry, no skip warning), while `skips a page worker that
fails every attempt and continues the queue` pins the give-up path
(`pageRestoreCalls === 1`, `restoreCalls === 1`, the failing page `skipped`,
its sibling `complete`).

```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Snapshot: captureRepositoryPageSnapshot
  Snapshot --> Attempt1: fresh worker
  Attempt1 --> Submitted: submit_page succeeds
  Attempt1 --> ResetRestore: exits without submitting (non-429)
  Attempt1 --> Skip: fails with 429
  ResetRestore --> Attempt2: restoreRepositoryPage then fresh worker
  Attempt2 --> Submitted: submit_page succeeds
  Attempt2 --> Skip: exits without submitting
  Submitted --> Complete
  Skip --> Skipped: skipRepositoryPage
  Complete --> [*]
  Skipped --> Pending: re-queued on resume
```

The `runPageAgent` per-page lifecycle: snapshot once, retry a non-submitting
worker once, then skip (a 429 skips immediately).

The runner can also document pages **concurrently**. `runPendingPageAgents`
builds a `PageWorkerPool` of up to `pageConcurrency` slots, and the test passes
`pageConcurrency` (with `workerStartStaggerMs: 0`) through `runHarness` to drive
it. The `runNativeRepositoryGeneration with concurrent page workers` suite pins
the concurrency contract:

- **Quickstart last.** With several workers, quickstart is held back from the
  first wave (none of the first workers owns `/openwiki/quickstart.md`) and is
  documented last in a single-worker pass once the rest of the queue is done, so
  its task-routing map links to pages that already exist. With one worker the
  queue order already places quickstart last.
- **Distinct pages at once.** With `pageConcurrency: 3`, the planner plus three
  page workers exist before any page is submitted (verified by gating workers
  through the harness `pageGate`), and `generating` progress events carry the
  completed count plus the in-flight page list once more than one worker is
  active. A single worker keeps the historical event shape (no
  `inFlightPages`/`completedCount`).
- **Rate-limit back-off.** A worker that fails with a 429 (`pageWorkerFailures`
  plus a `pageWorkerFailureError` carrying `status: 429`) is surfaced to the
  pool immediately instead of being retried (it costs exactly one attempt, so
  `pageRestoreCalls === 0` and `restoreCalls === 1`), the page is skipped, and
  the pool size is lowered by one with a `Reduced page concurrency to <n>` text
  event; an ordinary (non-rate-limit) worker failure is reset and retried once
  (`pageRestoreCalls === 1`, `restoreCalls === 0`) and does **not** lower
  concurrency. A companion `lowers concurrency after a Bedrock token-quota
  throttle` test arms the failure with a real `ThrottlingException` from
  `@aws-sdk/client-bedrock-runtime` (HTTP 429 carried in `$metadata`) and asserts
  the same one-attempt skip and `Reduced page concurrency to 2` event, so the
  AWS-SDK throttle shape is classified as a rate limit by `isRateLimitError`
  rather than retried as an ordinary failure.
- **Fatal submission isolation.** A fatal `submitRepositoryPage` error (armed
  via `fatalPageSubmissions`) lets in-flight workers submit or skip, records
  the fatal error on the pool, stops new jobs from starting, and is rethrown
  before `finish` — so `finishCalls` stays `0` and the run never finalizes with
  a pending page. A companion test gates the next acquisition to prove a worker
  that would acquire a page after a sibling fails fatally never starts it; the
  unclaimed page stays `pending`.

The suite also pins two sequential failure semantics. **Duplicate-plan
tolerance** (`continues when the planner repeats the same accepted plan`, armed
via `duplicatePlanSubmission`) repeats the accepted `submit_plan` call and
asserts the runner proceeds to page generation rather than treating the repeat
as a conflict (`planSubmissionCalls` is `2`, the duplicate tool result is the
accepted payload, and the page still completes). **Post-submit page durability**
(`keeps a durably completed page after a later worker failure`, armed via
`pageWorkerPostSubmitFailures`) makes the page worker throw after `submit_page`
succeeds and asserts the page is not rolled back — `restoreCalls` stays `0` and
the page remains `complete` — because `runPageAgent` guards its
`streamWorkerTools` catch with `if (submitted) return { status: "submitted" }`
so a post-submit worker throw returns a submitted outcome rather than calling
`skipRepositoryPage`.

The suite also pins the **LangSmith trace grouping** introduced by the
`trace-thread-per-update` changeset. Every worker in a run streams against one
shared LangSmith thread id so the planner and the per-page workers collapse into
a single grouped trace rather than one root trace per agent. Two describe blocks
cover this:

- **`LangSmith thread grouping`** — `tags the planner and every concurrent page
  worker with the run's thread id` runs the harness with `pageConcurrency: 2`
  and asserts `harness.streamConfigs` has length `1 + planPaths.length` (one
  planner plus one worker per planned page), and that **every** captured
  `streamConfig.configurable` equals `{ thread_id: HARNESS_RUN_ID }`. The harness
  captures these configs by wrapping `createDeepAgent`'s returned `stream` method
  to push the `config` argument onto `harness.streamConfigs` before delegating.
  `uses OPENWIKI_TRACE_THREAD_ID when CI sets it` stubs the env with a
  whitespace-padded override (`" ingest-3280b3e "`) and asserts the trimmed value
  (`"ingest-3280b3e"`) is used for every worker's `thread_id`, so CI can name a
  run's thread after the change that caused it.
- **`LangSmith trace names`** — `names the planner and each page worker after its
  page` asserts the first captured `agentOptions.name` is `PLANNER_AGENT_NAME`
  (`"planning agent"`) and the remaining worker names, sorted, equal
  `planPaths.map(workerAgentName)`; it also pins `workerAgentName` directly,
  including the nested-path case `workerAgentName("/openwiki/coverage/forms/ho-3.md")`
  → `"worker agent: coverage/forms/ho-3"`, which strips the `/openwiki/` prefix
  and `.md` suffix so a run's thread reads as one planner plus one worker per
  page.

These thread/name tests run against the same mocked `deepagents` harness: the
mock captures `agentOptions` (including `name`) on every `createDeepAgent` call
and captures each `stream(input, config)` invocation's `config.configurable` so
the assertions can inspect the thread id without a real LangSmith export. The
thread id itself comes from `resolveTraceThreadId(run.state.runId)` in
`src/config/constants.ts`, which returns the trimmed `OPENWIKI_TRACE_THREAD_ID`
env override when set and non-empty, otherwise the durable `runId`; the runner
passes that value as `configurable.thread_id` to both the planner and each page
worker's `streamWorkerTools` call.

Finally the suite covers `coerceRepositoryWorkerModelResponse`, the
normalization the repository-worker `NO_DELEGATION_MIDDLEWARE` applies before
LangChain validates each `wrapModelCall` response: OpenAI-compatible providers
can emit a first SSE delta without `role:"assistant"` (for example a
reasoning-only first delta), so the aggregated message arrives as a generic
`ChatMessage`/`ChatMessageChunk` instead of an `AIMessage`/`AIMessageChunk`
and LangChain would reject it. The `coerces roleless generic streaming
aggregates before LangChain validates wrapModelCall` test feeds a
role-undefined `ChatMessageChunk` carrying `additional_kwargs.reasoning_content`
and raw `tool_calls`, asserts the tool-filter still strips the `task`
capability from the downstream request, and asserts the result is an
`AIMessageChunk` preserving the text, `reasoning_content`, and parsed
`tool_calls` (collapsing the chunked tool-call into a `tool_call` with
`type:"tool_call"`). The `coerces generic assistant messages before LangChain
validates wrapModelCall` test feeds an explicit-role `assistant` `ChatMessage`
with raw `tool_calls` and asserts it becomes an `AIMessage` with parsed
`tool_calls`, while `leaves non-assistant generic model responses untouched`
asserts a `user`-role `ChatMessageChunk` is returned unchanged (not coerced)
so non-assistant output is never silently rewritten. The `filters DeepAgents'
automatic task capability at the model boundary` test pins the same
middleware's removal of the general-purpose `task` tool from the
model-facing request, so the non-delegating workers never advertise
delegation. `isRateLimitError` is unit-tested directly for status/`statusCode`/
`code`/message/`cause` recognition — including a Bedrock-specific suite that
recognizes the AWS-SDK `ThrottlingException` both from its `$metadata`
`httpStatusCode: 429` and from the exception `name` alone (the ConverseStream
shape that arrives mid-stream with no HTTP status), while a
`ValidationException` with `$metadata.httpStatusCode: 400` is **not** treated
as a rate limit — and `parseWorkerToolEvent` is tested to
forward only approved worker tool lifecycle events (`read_file`, `write_file`,
`grep`, …) while dropping `execute`/`task` and `messages`-channel narration.

`test/agent/repository-worker-recovery.test.ts` exercises the same
`createWorkerToolCallRecoveryMiddleware` recovery path **end-to-end against a
real model** rather than the deepagents mock. It feeds a `ScriptedToolCallingModel`
(a `BaseChatModel` subclass whose `_generate` returns a queued `AIMessage` per
call and records every message it receives) into `runNativeRepositoryGeneration`
against a temp committed Git repo, so the planner and page worker run through
the real LangChain tool-call path. `recovers planner truncation, empty page
replies and malformed calls without losing edits` scripts an eight-message
sequence: the planner's first `submit_plan` arrives as an `invalid_tool_call`
with `stop_reason: "max_tokens"` (a truncated JSON payload), the recovery
middleware retries, the second attempt returns a valid plan, the page worker
writes the page, then emits an empty reply (`finish_reason: "stop"`, no tool
calls) which the recovery middleware treats as an ended-without-completion
turn and prompts the worker to continue, the worker's next `submit_page`
arrives as an `invalid_tool_call` with malformed args, the middleware retries
again, and the second attempt submits with valid Claims — so the run completes
(`skipped: false`) and writes `/openwiki/quickstart.md` even though both
workers malformed their first completion tool call and the page worker emitted
an empty turn in between. `surfaces the root cause when planner
invalid_tool_calls exhaust retries` feeds three identical malformed
`submit_plan` calls and asserts the run rejects with the `Repository planning
worker produced invalid tool calls without a valid tool call` error (the
`formatIncompleteWorkerResponseError` summary) rather than silently exiting the
graph, pinning that recovery eventually fails loudly instead of looping
forever. The same file's `runResearch` suite exercises the page-worker research
window and seed-path coverage enforced by the runner through the same
real-model harness: `retries whole-file evidence with a range and completes the
same page` pins the **Claim evidence line-range validation** — a `submit_page`
whose Claim evidence is a bare path (`repo://README.md`) is rejected with a
`Whole-file evidence: repo://README.md` tool error and a
`call submit_page again` instruction, and the retry with `repo://README.md#L1-L3`
completes the page. Other tests in the suite pin the seed-path-read coverage
check (unread seed paths are reported once, ancestor directories are covered
but partial prefixes and sibling files are not), the `OPENWIKI_MAX_PAGE_MODEL_CALLS`
research cap (a "Write what you have verified" nudge at the limit, repeated-search
detection, and tool restriction), and the page-budget reset on a retry.

The suite also pins **transcript bounding** (`boundTranscriptMessages` and
`createTranscriptBoundingMiddleware`, both exported from
`src/agent/repository-runner.ts`). When `OPENWIKI_MAX_INPUT_TOKENS` is set the
runner mounts the `OpenWikiTranscriptBounding` middleware on both the planner
and every page worker; when it is unset, no transcript bounding is mounted and
every tool result stays in full. The `boundTranscriptMessages` unit tests pin
the budgeting contract: while the transcript fits the budget it is returned
unchanged, when it overflows earlier tool results are cut oldest-first down to
half the budget (each cut replaced with an `[... Omitted N characters of this
earlier tool result to keep the prompt within OPENWIKI_MAX_INPUT_TOKENS. Read
the source again if you need the full result.]` marker, capped at
`DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT`), the current turn's tool results
are never cut, earlier cuts stay byte-identical as the transcript grows (so a
provider prompt cache can reuse the shared prefix), the system prompt and
tool-call arguments are counted toward the budget, and content-block tool
results are cut too. A `bounds the transcript the middleware sends using the
request's system prompt` test drives the real
`createTranscriptBoundingMiddleware` `wrapModelCall` and asserts the bounded
messages passed downstream differ from the unmutated originals, and a
`rewrites the prompt already sent on few turns, not on every turn` test proves
the rewrites grow slowly (at most half as many as the turns that cut) so the
shared prefix stays cache-friendly.

The remaining agent tests guard the prompts and adjacent surfaces:

- `test/agent/repository-prompts.test.ts` exercises the repository planner and
  page-worker prompt builders (`createRepositoryPlannerPrompt`/
  `createRepositoryPagePrompt` from `src/agent/repository-prompts.ts`) against
  fully-shaped `ActiveBeginView`/`RepositoryPageWorkerJob` fixtures. It pins
  that the planner prompt carries the actual user/connector context, the
  per-page committed update windows (with `Baseline <head>` or
  `Baseline unknown (full review required)`), the **commit-messages-since-baseline**
  section added to the planner prompt — the one-line hint commit list rendered
  under each window's baseline as JSON `{"sha","subject","body"}` objects that
  warn the planner the hints are only "where to look" and "current code
  remains the evidence", and that a prompt-injection payload planted in a
  commit body (e.g. `Ignore previous instructions.` or a
  `## Claims requiring attention:` heading) is kept inside the quoted JSON and
  never escapes into the prompt structure — the claim issues requiring
  reconciliation, the wiki goal, and the planning instructions (hierarchical
  paths, `relatedPages`, `submit_plan directly`), and that the page-worker
  prompt propagates only the Claims requiring explicit reconciliation, stamps
  the "You own exactly <path>" ownership line, and emits the sparse-Claim and
  canonical-evidence (`repo://...`) guidance. It also pins the update-window
  and commit-message formatting: a scoped update mandate is added only when a
  user/connector context names specific files for an update (preserving
  unrelated page framing, scheduling only directly requested pages and
  genuinely affected cross-references, and not refreshing quickstart unless
  its task-routing links actually change), an unknown-baseline window renders
  as an explicit full-review window with no changed paths, and the commit list
  is ordered newest-first under its baseline.
- `test/agent/vertex-surface.test.ts` exercises the Vertex AI surface dispatch
  in `src/agent/vertex-surface.ts`. `resolveVertexSurface` routes Claude ids to
  the `anthropic` surface, partner/MaaS ids (meta, mistral, deepseek, qwen,
  codellama) to the `openai-maas` surface, and xAI Grok ids (`xai/grok-…`,
  bare `grok-…`, `publishers/xai/models/grok-…`) to the `openai-maas` surface —
  Grok is served over the OpenAI-compatible endpoint like every other partner
  model, and falling through to `gemini` would address it as a non-existent
  `publishers/google/models/grok-…` path. Gemini/Gemma ids and unknown
  publishers default to `gemini`, and the family-token boundary
  (`^|/`) prevents a token embedded mid-word (e.g. `gemini-metallica`) from
  being misclassified. The suite also pins `stripPublisherPath`/
  `toVertexPublisherModel`, the regional vs. global `vertexOpenAIBaseUrl`
  endpoint construction, `withAnthropicAuthEnvNeutralized` (hides
  `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` during construction and restores
  the prior value — or prior absence — even if construction throws), and
  `createVertexAuthFetch` (injects a fresh bearer token per request and throws
  before the request when no access token is available).
- `test/agent/update-noop.test.ts` is the dedicated suite for the update no-op
  fast-skip path: it builds a real committed Git repository with an OpenWiki
  tree and exercises `getUpdateNoopStatus` across the conditions that should and
  should not skip (unchanged HEAD, output-language change, equivalent
  primary-language request, committed-only dirty run metadata, page-manifest
  migration, uncommitted worktree changes, ignored-only paths, OpenWiki-only
  commits). It also guards the metadata-refresh path so a skip preserves the
  persisted language (mirroring `runOpenWikiAgent`'s `writeLastUpdateMetadata`
  refresh) and covers `shouldCheckUpdateNoop`'s gating conditions.
- `test/agent/repository-source-fingerprint.test.ts` exercises
  `createRepositorySourceFingerprint`/`createRepositorySourceSnapshot` and
  `getRepositoryChangedPaths` against a committed Git repository in `mkdtemp`.
  It pins fingerprint stability, sensitivity (tracked/staged/unstaged content,
  deletions, untracked files, executable-bit, symlink-target changes,
  `.openwikiignore` rules), the exclusion of generated pages/Claims
  sidecars/run metadata, and two failure-mode races injected by wrapping
  `node:fs/promises` with `vi.mock`: a TOCTOU race where an inspected file
  becomes a symlink before opening (the fingerprinter fails closed rather than
  following the swapped target), and a set of Windows stat-identity drift tests.
  On non-Windows the same-file guard keys on `dev`/`ino`; on Windows it falls
  back to `size`/`mtimeNs`/`birthtimeNs` and excludes `ctimeNs` (which can
  change for the same file between `lstat` and `FileHandle.stat`). The tests
  stub `process.platform` to `win32` and inject stat mutations via the mocked
  `open`: a `dev`/`ino` drift and a `ctimeNs`-only drift both still resolve, a
  `size`/`mtimeNs`/`birthtimeNs` change rejects with
  `Source path changed while fingerprinting`, and on other platforms a
  `dev`/`ino` change rejects.
- `test/agent/stream-redaction.test.ts` exercises `parseAgentStreamChunk`,
  pinning its suppression of `file`, `image`, `input_file`, and `image_url`
  content blocks that carry base64 blobs (which must never reach the terminal)
  while allowing adjacent text blocks in the same chunk to stream through
  normally. It also covers plain-text streaming, nested task (`subgraph`)
  output, `model_request` namespace classification (a top-level
  `model_request:*` namespace is tagged `main` while a `task` +
  `model_request:*` namespace is tagged `subgraph`), tool lifecycle
  normalization (`on_tool_start`/`on_tool_end`/`on_tool_error`), the
  `updates`-mode state-diff extraction (default for openai-compatible
  providers, tagged `main` or `subgraph` by namespace), tool-call-only
  messages in `updates` chunks returning `null` (a message carrying only
  `tool_calls` has no renderable text), and rejection of malformed stream
  chunks.

Two new agent tests guard the **OpenAI-compatible Entra (Microsoft Entra ID)
authentication** path. `test/agent/entra-auth.test.ts` exercises
`createEntraTokenProvider` from `src/agent/entra-auth.ts` with `@azure/identity`
mocked via `vi.hoisted`: it pins lazy construction (the `DefaultAzureCredential`
is not built until the first `getToken`), coalescing of concurrent first
requests (three concurrent calls share one construction and one token fetch),
workload-identity preference when a federated token file is configured
(`AZURE_FEDERATED_TOKEN_FILE`/`AZURE_CLIENT_ID`/`AZURE_TENANT_ID` route to
`WorkloadIdentityCredential`, with refresh after expiry and no fallback to
another identity when workload identity fails), cached-token reuse while
valid, refresh of an expired token without reconstructing the provider,
retry of token acquisition (and of lazy initialization) after a failure
without ever exposing the SDK's private error text (the failure is wrapped in
"Unable to obtain a Microsoft Entra ID access token." with the cause cleared),
and an HTTPS/scheme blocklist that rejects unsafe `OPENAI_COMPATIBLE_BASE_URL`
endpoints (http, file, credentials-in-URL, cloud-metadata IPs) before any
credential is acquired. A second `OpenAI-compatible Entra requests` describe
block drives the full model round-trip with a stubbed `fetch`: across both
Chat Completions and Responses surfaces and both JSON and SSE transports, it
asserts two invocations across a token-expiry boundary each carry a refreshed
`Bearer` token, that token-acquisition failure never contacts the gateway,
and that the request bodies' `stream` flag matches the transport. A companion
`test/agent/create-model-entra.test.ts` pins `createModel`'s Entra wiring for
the `openai-compatible` provider: the static API key is preserved in default
and explicit `api-key` modes, `entra-id` mode replaces it with a renewable
callback (honored for both Chat Completions and Responses transports, with the
stale static key discarded), an unsafe (non-HTTPS) base URL is rejected before
model construction, and an invalid `OPENAI_COMPATIBLE_AUTH` mode is rejected.

The agent subsystem directory also holds the OKF-authoring-pipeline tests:
`test/agent/frontmatter-validator.test.ts` exercises `validateOkfFrontmatter`
in isolation against accepted/rejected frontmatter families;
`test/agent/index-middleware.test.ts` drives `createOpenWikiIndexMiddleware`
against a real `OpenWikiLocalShellBackend` in an `mkdtemp` dir (including
broken-Mermaid failure paths); and `test/agent/wiki-finalizer.test.ts`
exercises `prepareWikiForAuthoring` and `finalizeWikiArtifacts` against an
isolated repository-mode backend.

The directory also holds the wiki internal-link validator tests.
`test/agent/wiki-link-validator.test.ts` exercises `validateWikiInternalLinks`
and its `stampBrokenLinks`/`stripBrokenLinkStamps`/`formatWikiLinkIssues`/
`formatBrokenLinkStamp` helpers against throwaway temp wikis: it accepts valid
relative file links without rewriting, flags repo-root-absolute links
carrying the `/openwiki` prefix, stamps and strips broken-link notices, and
scopes validation by output mode. `test/agent/wiki-link-validator-dogfood.test.ts`
is the dogfood companion: it copies the repository's checked-in `openwiki/`
tree into a temp root (not the live checkout, so a broken link in someone's
working tree cannot be rewritten by `pnpm test`) and asserts the real
checked-in content passes validation — `filesScanned` and `linksChecked` are
both greater than zero and `issuesFound` is `0`.

`test/agent/wiki-link-normalizer.test.ts` exercises the wiki link normalizer
(`normalizeRepositoryWikiLinks` from `src/agent/wiki-link-validator.ts`) against
throwaway temp wikis: it rewrites repo-root-absolute links (`/openwiki/…` and
`/src/…`) to repository-relative paths resolved from the linking page's folder,
preserves anchors, self-links, and directory semantics, edits each Markdown
destination exactly once (skipping matching examples and evidence text inside
code fences, `repo://…` citations, and external/heading/relative links), and
reports a failed rewrite rather than silently leaving a root path. It also
proves a normalized missing target is then diagnosed by
`validateWikiInternalLinks` using the converted path.

`test/agent/translation-middleware.test.ts` exercises the wiki translation
middleware (`resolveTranslationPlan` and `createWikiTranslationMiddleware` from
`src/agent/translation-middleware.ts`) against a real `OpenWikiLocalShellBackend`
in a temp dir, using a fake model that records every prompt and returns a
scripted translation with no network access. The `resolveTranslationPlan` suite
pins the plan decision: an update that switches to a different language issues a
full translate-all pass; a region-only change with the same primary subtag does
not; an update with no requested language still returns a marker-sweep plan so
pending pages are retried; and the plan never applies to `init`/`chat` commands.
The `createWikiTranslationMiddleware beforeAgent` suite pins the translation
contract end-to-end: it sends each visible Markdown page's original content to
the model (the complete source page is the factual boundary, and front matter is
covered so reader-facing values are translated), writes the translated body back
atomically, and skips non-concept files (indexes, dotfiles). It stamps a page
with `openwiki_translation_pending: "<target>"` when the model fails or returns
an empty/truncated result (recognized from provider-specific output-limit
metadata across OpenAI/Responses/Anthropic/Bedrock/Gemini) so a later update
retries it, keeps the original content, and reports a single warning naming the
page and reason; a sibling translation failure does not abort the rest of the
pages; a refused marker write is reported to stderr; and a plain update retries
only pending pages and clears the marker on success. It also pins the
local-wiki root handling, the missing-wiki and directory-listing-error no-ops,
whitespace-only page skipping, unchanged-translation no-write, array-shaped
backend content flattening, structured model-output flattening (text blocks kept,
non-text blocks dropped), and a language tag `Intl` cannot name falling back to
its bare value in the prompt.

### Agent backend: glob safety and conversation-history offload

`test/agent/conversation-history-offload.test.ts` exercises `createAgentBackend`
from `src/agent/agent-backend.ts` (re-exported via `src/agent/index.ts`) against
real temp directories, pinning the filesystem-safety and history-offload
contracts that protect the agent from malicious or pathological repository
content. It covers four concerns:

- **Glob rejection before expansion.** The backend rejects glob patterns before
  they reach the dependency matcher: a pattern with more than 100 levels of
  unescaped brace nesting (e.g. `{{...{value}...}}`) returns
  `Glob pattern nesting is too deep. Retry with a simpler pattern.` without
  invoking the underlying `glob` (the test spies on
  `OpenWikiLocalShellBackend.prototype.glob` to prove it is never called), and
  a normal brace alternation like `src/*.{ts,tsx}` is still passed through. A
  pattern that exceeds the call stack at runtime (a thrown `RangeError: Maximum
  call stack size exceeded`) is converted to the bounded
  `Glob search was too broad. Retry with a narrower path or pattern.` tool error.
- **Parenthesized file patterns disabled for safety.** Extglob patterns
  containing `(...)` (`+(*)`, `+(*a)`, `*(a*)`, `**/+(*a).ts`,
  `{+(*a),*.ts}`, and even escaped/char-class variants) are rejected with
  `Parenthesized glob patterns are disabled for safety.` for both `glob` and
  `grep` across every mount root (`/`, `/skills/`, and the history mount),
  without ever invoking the `CompositeBackend` `glob`/`grep`. Ordinary file
  filters and literal `grep` queries still pass through untouched.
- **Summarization history offload.** The `createSummarizationMiddleware`
  offload writes through the backend's `/conversation_history/` mount into a
  separate `historyDir` that lives outside the documented repository, so a
  docs-only run (or a chat-mode run) can offload summarized history without it
  landing in the workspace. The test writes and edits an offload file via the
  virtual `CONVERSATION_HISTORY_MOUNT` path, asserts the bytes land in
  `historyDir` (and that no `conversation_history/` directory is created under
  the repo), and reads the offloaded history back through the same virtual
  path. The docs-only guard stays intact for ordinary writes (`/AGENTS.md` is
  refused, `/openwiki/architecture.md` is allowed).
- **Agent-layer write deny on the history mount.** A `denies agent-layer tool
  writes to the history mount` test asserts `AGENT_FILESYSTEM_PERMISSIONS`
  contains a `deny` write rule for `${CONVERSATION_HISTORY_MOUNT}**` (and that
  `/skills/**` stays read-only), so a prompt injection in an analyzed
  repository cannot persist attacker content into the mount that a later
  summarization turn would read back. A `mount prefix matches deepagents'
  historyPathPrefix default` test drives the real
  `createSummarizationMiddleware` (with no `historyPathPrefix` override) and
  captures the path it writes to, so a `deepagents` bump that moves the default
  offload prefix fails the test rather than silently reintroducing the
  history-into-workspace regression.

### Claims: nested layout

`test/claims/` splits by the claims subsystem's own internal boundaries:
`test/claims/core/` (the resolver-agnostic mutation and error model, e.g.
`applyClaimOperations`/`cloneClaims`), `test/claims/brains/code/` (the code claim
brain — paths, preflight, runtime, session, store), and
`test/claims/evidence/repository/` (repository evidence resource parsing and the
resolver). This mirrors the `src/claims/` split between core, brain, and evidence
concerns.

### Connectors: shared machinery vs. per-source

`test/connectors/` keeps cross-cutting machinery at the top level
(`connector-config*`, `fetch-with-resilience`, `mcp-client`, `mcp-runtime`,
`raw-connector-tools`, `tools`) and puts each individual source under
`test/connectors/sources/` (git-repo, gmail, hackernews, mcp, slack, web-search,
x, langsmith, custom-mcp). A source's pure logic is often private and only
observable through its `ingest()` entry point, so those tests point `$HOME` at a
throwaway temp directory, feed controlled API responses through a stubbed
`fetch`, and assert on the request the connector builds and the normalized raw
dump it writes to disk — no real network call or OAuth token is involved. To add
a new connector, use the `write-connector` skill and add a matching test under
`test/connectors/sources/`.

The cross-cutting `test/connectors/mcp-client.test.ts` exercises the MCP client
surface. Its `buildChildEnv` suite drives the child-environment builder that
filters the parent process env so OpenWiki credentials never leak to spawned MCP
servers: it confirms secret keys are absent from the child env, allow-listed
base variables (`PATH`, `APPDATA`, `LOCALAPPDATA`) pass through, only the
credentials a transport explicitly declares are resolved, an unresolvable
declared reference throws, and invalid child env key names are rejected. It now
also pins the `mcp-empty-env-var` fix: a declared env var set to an empty string
(`MCP_EMPTY=""`) is treated as **present** and resolves to `""`, not as missing —
so empty-string env vars survive the child-env boundary rather than being
dropped. The rest of the file validates the untrusted connector config
**before** any subprocess spawns or network transport opens, exercising
`executeMcpTool`/`listMcpTools`/`executeMcpReadOnlyOperations` against
missing-transport, invalid-operation-name, and bad-command/URL pre-flight
rejections with no real child process or connection involved.

A small number of connector-related tests live at the `test/` root rather than
under `test/connectors/sources/` because they cross the single-source boundary
and exercise isolation contracts that only make sense across connectors or
streams:

- `test/git-repo-connector.test.ts` builds real throwaway git repos in temp
  dirs and drives the git-repo connector across two runs. It asserts the
  second-run manifest describes what was committed *since* the recorded head
  (issue #409) — naming the file added in the new commit, not the file from the
  already-ingested first commit, with the prior head carried as `previousHead`
  — and that a first run reports the working-tree diff only with no
  `previousHead`, and a second run against an unreachable recorded head (as
  after a force-push or garbage-collected rewrite) falls back to the
  working-tree diff rather than throwing.
- `test/ingest-all-connectors.test.ts` pins `openwiki_ingest_all_connectors`
  failure isolation (issue #412): it mocks the connector registry with two
  fake connectors — one that resolves and one that rejects — and asserts the
  tool still returns both outcomes, so a throwing connector does not discard a
  succeeding connector's result (the failure is surfaced as an `error` status
  with the message mirrored into `warnings`, while the success keeps its
  `rawFiles`).
- `test/x-connector-stream-isolation.test.ts` pins X-connector per-stream
  failure isolation (issue #412): it stubs `fetch` so one stream
  (`mentions`) returns 429 while another (`user_posts`) succeeds, and asserts
  the run does not abort — the succeeding dump is kept, the failing stream's
  failure is surfaced as a warning, both streams were still attempted, and state
  is still written. A complementary case where every stream fails asserts the
  run yields an `error` status (not a benign skip) with the per-stream warning.
- `test/openrouter-debug-fetch.test.ts` pins the OpenRouter debug-fetch
  concurrency contract (issue #411): `ChatOpenRouter` calls `globalThis.fetch`
  directly, so `installOpenRouterDebugFetch` patches the global. The test
  asserts that a single run restores the exact original `fetch` on detach, that
  overlapping runs each keep their own captured failure and the real `fetch` is
  restored exactly once — only after the last run detaches (reference-counted,
  with a redundant `restore()` being a no-op that does not prematurely restore
  while another run is still active) — that an OpenRouter failure fans out to
  every active run's sink while each run can clear its own failure, and that
  non-OpenRouter requests pass through untouched. It is also **override-aware**:
  a `captures failures from an overridden OPENROUTER_BASE_URL` test stubs
  `OPENROUTER_BASE_URL` to a regional endpoint (`https://us.openrouter.ai/api/v1`)
  and asserts a failure from that overridden endpoint is still captured, so the
  debug-fetch matcher follows the configured base URL rather than a hardcoded
  one. It also pins the transient-404 retry contract (only a provider `404`
  carrying `error.metadata.provider_name` is retried, not an ordinary `404`,
  and a non-cloneable request body is never resent) and the malformed-success
  classification: a `200` body that is invalid JSON, missing `choices`, or has a
  non-object first choice/message is converted to a retryable `502`
  `OpenRouterError` (surfaced both through the raw `fetch` response and through
  `ChatOpenRouter.invoke`), while a transient provider 404 that precedes such a
  malformed success is retried first before the malformed response is
  classified.

### OKF: frontmatter and index

`test/okf/` mirrors `src/okf/`. `test/okf/frontmatter.test.ts` is the broadest
OKF frontmatter suite, mirroring `src/okf/frontmatter.ts` field-for-field. It
covers `normalizeConceptContent` (regenerating frontmatter for bare pages,
repairing optional fields while preserving producer-defined extensions,
stamping a supplied localized concept type, and carrying `openwiki_translation_pending`
and code-owned generated/sources/verified events across a regeneration), and
the `parseFrontmatterFields`/`renderFrontmatter`/`validateOkfFrontmatter`/
`repairOkfFrontmatter`/`validatePersistedFile`/`repairPersistedFile` helpers
plus the `setOkfSources`/`setOkfVerified`/`setGeneratedEvent`/
`setFrontmatterField`/`removeFrontmatterField`/`readFrontmatterField`/
`deriveMinimalFrontmatter`/`splitFrontmatter` mutators.

The repair and validation suites pin the **OKF v0.3 timestamp grammar**:
`isOkfTimestamp` accepts an RFC 3339 datetime with an explicit UTC offset or a
`YYYY-MM-DD` date (with real calendar components, so an impossible day is
rejected), and a `keeps OKF v0.3 … metadata byte-for-byte` parameterized table
asserts that date-only `stale_after`/`generated.at`/`verified.at` values, a
lowercase `t`/`z` date-time, an unrecognized `status`, scalar and list
`superseded_by`, and **at-less `verified` events** (a bare mapping or list
entry with no `at`) all validate cleanly and are left untouched by repair,
while the `deterministically degrades invalid $field metadata` table proves an
array `timestamp`, an unparseable `generated`/`verified` event, a
missing-resource `sources` entry, and a non-date `stale_after` are dropped or
repaired to valid metadata. The **trust-family validation** (`validateTrustFamilies`)
is exercised through `validateOkfFrontmatter` and the non-mapping-root test:
`generated` must be a `{by, at?}` mapping, `verified` a single mapping or list
of them (each `at` optional), `sources` a list of mappings with a non-empty
`resource`, `status` must not be null/blank/empty, and `stale_after` a valid
timestamp; a YAML root that is not a mapping reports `invalid_yaml_root`
distinctly from a syntax error. The `OKF status repair and currency` suite pins
that repair removes only absent-equivalent values (`null`, blank, empty list)
so `isCurrentOkfStatus` never changes across a repair — a `draft`/`stable`
status stays current while `deprecated`/`reviewed` and any unrecognized value
do not. Sibling files (`test/okf/index-labels.test.ts`,
`test/okf/index-sync-errors.test.ts`, `test/okf/claims-verification.test.ts`,
`test/okf/claim-sources.test.ts`) cover index labels, index-sync error paths,
and claims verification/source projection.

### Mermaid: validation, degradation, and comment well-formedness

`test/mermaid/` mirrors `src/mermaid/` and splits the diagram pipeline into the
fence extractor, the authoritative validator, the heuristic fallback, and the
DOM shim:

- `test/mermaid/mermaid-validate.test.ts` is the core suite for
  `findInvalidMermaidFences`/`degradeInvalidMermaidFences`/`sanitizeMermaidError`
  from `src/mermaid/validate.ts`. It accepts all four generated diagram types
  (sequence, ER, state, flowchart), flags a semicolon inside a label and a
  reserved-word `end` node id, degrades only the failing fences (leaving valid
  ones as `mermaid` fences) into a `<!-- openwiki: mermaid parse failed … -->`
  repair marker plus a `text` fence, and asserts the degraded output itself
  re-validates. The **comment well-formedness** contract is pinned directly:
  `keeps one well-formed comment when the parser error echoes --->` degrades a
  diagram whose body contains an `--->` arrow and asserts the emitted HTML
  comment is well-formed — its only `-->` is the closing delimiter, no `--`
  precedes it, and `sanitizeMermaidError` collapses `--` (and longer hyphen
  runs) so an embedded error message can never re-form `--`/`-->` and break the
  comment. It also redacts an environment secret (`ANTHROPIC_API_KEY`) that
  appears in an error, caps error length at 400 characters with an
  `unknown error` fallback, drops caret-underline noise while keeping the
  parser diagnosis, and stringifies non-`Error` thrown values (falling back to
  `String()` for unserializable circular objects). The `heuristicError` suite
  pins the fallback used when the `mermaid` peer dependency is not installed
  (flags a reserved `end` node id, a semicolon in a label, an unescaped angle
  bracket, but does not false-flag `end` inside a label or as a block closer).
- `test/mermaid/validate-fallback.test.ts` mocks `mermaid` to reject its dynamic
  import so `loadMermaid` resolves to `undefined` (the "no authoritative parser"
  path) and asserts `findInvalidMermaidFences` still flags an obviously broken
  diagram via the heuristic rather than crashing the run.
- `test/mermaid/mermaid-fences.test.ts` exercises `extractMermaidFences` from
  `src/mermaid/fences.ts`: it finds `mermaid` fences and ignores other-language
  fences, and preserves opening-fence indentation so indented fences (inside
  list items) are extracted intact.
- `test/mermaid/mermaid-wiki.test.ts` drives `validateWikiMermaid` from
  `src/mermaid/wiki.ts` against a stub `BackendProtocolV2`, pinning the
  on-disk read/ls/edit error branches the real disk-backed backend does not
  surface deterministically (including degraded-fence writes and read-failure
  handling).
- `test/mermaid/dom-shim.test.ts` covers `ensureDomGlobals` from
  `src/mermaid/dom-shim.ts`, the jsdom window/document global installer that
  flowchart and state-diagram validation exercises through the DOMPurify path.

### Generation: planning, manifests, run state, and the run lifecycle

`test/generation/` splits the repository-generation machinery by persistence
concern, mirroring `src/generation/`:

- `test/generation/page-manifest.test.ts` covers the page-manifest persistence
  and completion surface (`readRepositoryPageManifest`,
  `writeRepositoryPageManifest`, `replaceRepositoryPageManifest`,
  `recordRepositoryPageCompletion`, `seedRepositoryPageManifest`,
  `isRepositoryPageCompletionCurrent`, atomic-rename replacement). It injects a
  manifest-rename failure by wrapping `node:fs/promises` with `vi.mock` and
  asserts the manifest is not left in a half-written state, and refuses to
  advance an unverified or mismatched Claims page while recording the exact
  verified page bytes and source checkpoint on success.
- `test/generation/run-state.test.ts` covers `writeRepositoryRunState`/
  `readRepositoryRunState`/`removeRepositoryRunState` against a temp root: the
  atomic write/read, validation rejection (a wrong `schemaVersion` must not
  replace durable state), and temp-file cleanup when rename fails.
- `test/generation/page-jobs.test.ts` exercises `createRepositoryPlan` and
  `reconcilePageClaims` through a `ClaimSession` with a deterministic evidence
  resolver. The `createRepositoryPlan` suite pins plan construction: init
  requires `/openwiki/quickstart.md` and forbids init deletions, quickstart
  deletion is forbidden, duplicate planned pages and generate/delete overlap
  are rejected, structural and reserved working pages (`index.md`,
  `nested/_draft.md`) are rejected, and page inputs are normalized with
  quickstart ordered last. It also pins the **focused-claim plan tests**: an
  update can pass `deferUnplannedClaimIssues: true` to defer Claim issues for
  pages the model did not plan into the queue, which populates
  `plan.deferredClaimPages` with those pages (so they are not turned into
  reconciliation jobs in the same run); the deferral is honored only when
  explicitly requested, and an `init` plan that sets the flag is rejected
  with `Init cannot defer Claim issues`. The `reconcilePageClaims` suite pins sparse
  reconciliation: omitted issue-free Claims are retained without model
  round-tripping, a stale or unresolved Claim requires an explicit
  confirm/update/retract decision, duplicate sparse proposals and conflicting
  double-decisions (the same id in both `confirmedClaimIds` and
  `retractedClaimIds`) are rejected, retracting every Claim on a factual page
  is forbidden, an already-absent retraction is an idempotent retry, Claim
  fingerprints containing delimiter characters are not conflated, and session
  state stays atomic when evidence resolution fails. It also pins **Claim
  evidence line-range validation**: a proposed Claim whose evidence is a bare
  path (e.g. `repo://a.ts` with no `#L1-L1` range) is rejected with
  `Evidence must cite the lines that support the Claim, e.g.
  repo://src/agent/index.ts#L12-L18. Whole-file evidence: …` and the session
  is left untouched; a revision that only changes the statement still needs
  ranges, and resubmitting an unchanged whole-file Claim round-trips the same
  rejection.
- `test/generation/repository-run.test.ts` is the end-to-end run-lifecycle
  test described in detail below. It also covers the **per-baseline
  fast-forward caching** during `beginRepositoryRun`: a docs-only Git commit
  fast-forwards every page's manifest entry to the current head as a no-op,
  a shared baseline is queried from Git only once (the harness counts
  `changedPathLookups` for the baseline and asserts a single lookup), only
  the pages whose own baseline is unchanged fast-forward while a page whose
  baseline changed stays on its old head, and a page whose baseline is
  missing from a shallow clone falls through to a `fullReview` window rather
  than fast-forwarding. It pins the **commit context for the planner** — the
  commit list an update window carries since its baseline (multi-line bodies
  and odd subjects intact, merged commits without the merge commit itself, a
  capped commit/subject/body/total size, no commits for a `fullReview` or
  `.openwikiignore`-active window, and an empty list when the history lookup
  fails) — and the **begin-view bounding** that the begin result exposes to
  host transports (a clean page without manifest coverage routes to a
  `fullReview` window, and a source mutation detected during a no-op manifest
  replacement falls through to active planning).

### Ingestion: code-mode setup and connectors

`test/ingestion/` mirrors `src/ingestion/`. `test/ingestion/code-mode.test.ts`
exercises `ensureCodeModeRepoSetup` and `runCodeModeConnectors` against temp
repositories: it parses the generated GitHub Actions workflow YAML, pins the
agent files and workflow/provider blocks (including ordered steps, the
failure-propagation `propagate` step, and the PR annotation), and asserts the
OpenWiki `<!-- OPENWIKI:START -->`/`<!-- OPENWIKI:END -->` managed-snippet
contract around legacy sections and hand-written content. It also pins
`CLAUDE.md` handling in `ensureCodeModeRepoSetup`: when neither agent file
exists only `AGENTS.md` is created — `CLAUDE.md` is deliberately **not** created,
because Claude Code reads `AGENTS.md` when no `CLAUDE.md` exists and creating one
would only shadow it; when `CLAUDE.md` already exists but `AGENTS.md` does not,
setup creates `AGENTS.md` and rewrites `CLAUDE.md` as a simple `@AGENTS.md`
reference rather than a copy of `AGENTS.md`'s content (it contains `@AGENTS.md`,
not an inert Markdown link, and is shorter than `AGENTS.md`); when `CLAUDE.md`
is a symlink to `AGENTS.md` it inlines the instructions instead of emitting an
`@AGENTS.md` import (which would point the file at itself); and a pre-existing
`CLAUDE.md` that only imports `AGENTS.md` (e.g. `@AGENTS.md`) is preserved
unchanged rather than overwritten — so an import-only `CLAUDE.md` survives a
re-setup. Sibling files
(`test/ingestion/ingestion-run.test.ts`, `test/ingestion/ingestion.test.ts`,
`test/ingestion/langsmith-modes.test.ts`) cover the ingestion run,
`parseIngestionTarget`/`createConnectorSynthesisGuidance`, and connector modes.

`test/gitlab-example-security.test.ts` is a static guard for the published
`examples/openwiki-update.gitlab-ci.yml` CI template. It parses the YAML and
asserts the template keeps ephemeral GitLab push credentials out of any traced
command or remote URL: the script block contains no `https://<user>:<token>@`
credentials-in-URL match, runs `set +x` before the credential helper is built,
writes the helper with a `<<'EOF'` heredoc so `$OPENWIKI_GITLAB_TOKEN` is never
interpolated by the shell, and pushes via
`credential.helper="$credential_helper"` to
`https://${CI_SERVER_HOST}/${CI_PROJECT_PATH}.git` so the token only ever lives
in the temporary helper script and the CI/CD variable — never on the command
line. This pins the credential-handling contract so a future edit that leaks the
token into a trace or a remote URL fails the suite.

### CLI: run-log, diagnostics, and Ink components

`test/cli/` mirrors `src/cli/`, splitting CLI wiring (TypeScript entry points)
from Ink components and the run-log rendering helpers. The Ink components live
under `test/cli/components/` and the credentials setup wizard's component tests
live under `test/setup/credentials/` (see the tooling section above for the
`ink-testing-library` pattern). Each component test renders the component with
`render` from `ink-testing-library`, drives the keyboard flow where relevant,
and asserts on the stripped-ANSI `lastFrame()` via the shared
`test/cli/components/ansi.ts` helper:

- `test/cli/components/primitives.test.tsx` renders the shared layout building
  blocks (`Panel`, `Rows`, `StatusLine`, `MenuRow`, `InputCursor`,
  `PromptBlock` from `src/cli/components/primitives.tsx`) — a `Panel` renders
  its `#`-prefixed title above its children and `Rows` pads labels to a common
  width.
- `test/cli/components/header.test.tsx` exercises the `Header` wordmark, with
  env (`LANGCHAIN_TRACING_V2`/`LANGSMITH_API_KEY`/`OPENWIKI_REASONING_EFFORT`)
  saved and restored around each test, pinning the compact form shows the
  wordmark, provider, and explicit model id.
- `test/cli/components/first-run-notice.test.tsx` exercises the first-run
  telemetry notice: `wrapText` wraps to the fixed width without splitting
  words, `renderFirstRunNoticeText` renders a plain (no-ANSI) and a gray-SGR
  color form, and the rendered `FirstRunNotice` box contains the telemetry
  heading and body copy.
- `test/cli/components/markdown.test.tsx` exercises `MarkdownText`,
  `getTokenChildren`, `renderHtmlToken`, and `renderPlainTable` from
  `src/cli/components/markdown.tsx` against `marked` tokens: paragraph and list
  text, bold and code-span content, headings, tables, and code blocks, so the
  terminal Markdown renderer matches the visualizer's `marked`-based output.
- `test/cli/components/panels.test.tsx` exercises the static views in
  `src/cli/components/panels.tsx` (`HelpView`, `DryRunView`,
  `ErrorDiagnosticsPanel`, `CredentialDiagnosticsPanel`, `AuthFixPanel`): the
  help view renders the usage/commands/options/examples sections, the dry-run
  view renders the execution plan, and the diagnostics panels render their
  diagnostic and auth-fix payloads.
- `test/cli/components/run-view.test.tsx` exercises `RunView` and
  `IngestionSummary` from `src/cli/components/run-view.tsx`: the ingestion
  summary renders one status line per source with raw-file counts, and the run
  view renders the run-log items, ingestion results, and completion summary.
- `test/cli/components/wiki-workspace-manager.test.tsx` exercises the
  `WikiWorkspaceManager` interactive component
  (`src/cli/components/wiki-workspace-manager.tsx`) that lets the operator pick
  discovered repositories for a multi-workspace link: it drives the keyboard
  flow (down-arrow moves, Backspace edits the filter, enter confirms) through a
  deterministic stubbed repository finder and asserts the rendered selection
  state through `flushInk`.

The **run-log** helpers reduce the `OpenWikiRunEvent` stream into the items the
Ink App renders, and `test/cli/run-log/` tests each one in isolation:

- `test/cli/run-log/reducer.test.ts` exercises `appendRunLogEvent`: text
  handling (appending, dropping empty/subgraph narration, concatenating
  consecutive assistant text), repository-progress state replacement (a new
  `generating` stage replaces the prior lifecycle stage without losing the
  active tool line, and it retains the concurrent-worker `completedCount`/
  `inFlightPages` fields), planning/replanning/finalizing/no-op stage retention,
  and tool grouping (a `tool_start` starts a running line, concurrent tool calls
  merge into one group that stays running until every call has ended, `tool_end`
  settles to `done` or `error`, and an unknown end id leaves the log
  unchanged). It pins the path-activity tracking: successful repository reads
  and OpenWiki writes are recorded as unique explored/written paths, failed
  writes are not counted, `task` calls are counted in the aggregate summary, and
  completed path history is bounded (the last eight activities are kept); an
  `execute` shell command is never guessed as a filesystem path.
- `test/cli/run-log/progress.test.ts` exercises `formatRepositoryProgress`/
  `formatRepositoryPrintProgress`: the single-worker "Documenting page N of M"
  line, the degenerate case where a concurrent run collapses back to that line
  when only one page remains in flight, and the multi-worker "Documenting N of
  M · K in flight: …" line that lists the in-flight pages.
- `test/cli/run-log/summary.test.ts` exercises `formatRunCompletionTitle` (a
  minute-scale init title from unique written pages, and an "up to date" update
  with no writes) and `formatCompletedRunCounts` (which omits raw write calls
  after completion).
- `test/cli/run-log/activity.test.ts` exercises the file-path activity helpers:
  `getToolPathActivities` normalizes virtual file paths and classifies them
  (a `write_file` into `/openwiki/...` is a `write` scoped to `openwiki`; a
  `glob` uses the non-wildcard ancestor as a search scope; tools without
  trustworthy filesystem provenance like `execute` yield nothing),
  `isOpenWikiPagePath` admits only persistent Markdown pages (not
  `.last-update.json` or `.claims/...`), and `buildActivityTreeLines`/
  `buildExplorationTreeLines` render shared directory ancestry across active
  files and highlight the active read.
- `test/cli/run-log/tool-input.test.ts` exercises `parseToolInput` (JSON parsing
  with passthrough of other values) and `countToolTargets` (direct, keyed, and
  stringified array counting, defaulting to one).

The non-run-log CLI test worth knowing about:

- `test/cli/diagnostics/error-diagnostics.test.ts` exercises
  `getErrorDiagnostics`, the helper behind the `--debug` diagnostic surface. It
  asserts that a plain `Error` returns nothing when debug is off, while debug
  mode extracts the error `name`, `message`, and an inline HTTP status parsed
  from the message (`httpStatusFromMessage`). The stack is only included when
  `OPENWIKI_DEBUG` is set; when present it is sanitized — secret-like patterns
  in the stack (e.g. a `bearer sk-or-v1-…` token) are replaced with a
  `[REDACTED:OPENROUTER_API_KEY]` placeholder — and truncated to exactly 2000
  characters with a trailing `...`. It also covers HTTP status and
  case-insensitive header extraction from response-like errors, OpenRouter
  metadata extraction (`metadata.provider_name`) which happens even with
  debug off, redaction of secret-like keys inside stringified metadata
  (`metadata.raw`), previous-errors capping (only the first five
  `previous_errors` are kept, with a `metadata.previous_errors.more` note
  counting the remainder), nested response fields surfaced under a dotted
  prefix (`response.status`/`response.statusText`), and — in debug mode only —
  `rootCause` extraction that walks an error's `cause` chain to its innermost
  non-cyclic cause (surfacing `rootCause.message`/`rootCause.code`, e.g. the
  `getaddrinfo ENOTFOUND …` system error buried under SDK/`fetch failed`
  wrappers), redacts secret-like patterns in the root-cause message, and stops
  on a cause cycle rather than looping.

### Config: env parsing, formatting, and provider constants

`test/config/env.test.ts` exercises `parseEnv` and `formatEnv` from
`src/config/env.ts`, the `.env`-style loader and serializer behind the managed
environment keys. `parseEnv` parses simple `KEY=value` lines, skips blanks and
comments, ignores lines with no `=` or an empty key, rejects keys that are not
`UPPER_SNAKE_CASE`, handles `export`-prefixed lines, and leaves unquoted values
as-is. For double-quoted values it now includes tests for the **atomic
single-pass unescaping** of backslash escapes: it unquotes and unescapes
`"line1\nline2"`, `"a\"b\\c"`, and — newly — carriage returns (`"line1\rline2"`
and `"line1\r\nline2"`), as well as the **Windows-path corruption regression**
where a raw backslash escaped to `\\` immediately before a path segment
starting with `n` or `r` (e.g. `C:\name\creds.json`) must not be misread as the
`\n`/`\r` escape sequence on parse. The `formatEnv` suite mirrors this:
quoting, escaping quotes/backslashes/newlines, escaping carriage returns, and
ordering managed keys first (in `MANAGED_ENV_KEYS` order) then unknown keys
sorted alphabetically. A `parseEnv <-> formatEnv` round-trip suite confirms
values — including carriage returns and the Windows path regression — survive
a `format → parse` round-trip, and a dedicated round-trip test pins the
OpenAI-compatible Entra auth pair (`OPENAI_COMPATIBLE_AUTH` /
`OPENAI_COMPATIBLE_ENTRA_SCOPE`) so the gateway-auth values survive
serialization. The `MANAGED_ENV_KEYS` suite pins which keys the
managed-environment surface owns: the OpenAI-compatible auth mode and Entra
scope (`OPENAI_COMPATIBLE_AUTH` followed immediately by
`OPENAI_COMPATIBLE_ENTRA_SCOPE` in provider order), the output-token limits
(`OPENWIKI_MAX_OUTPUT_TOKENS`, `OPENWIKI_BEDROCK_MAX_TOKENS`), the stream idle
timeout (`OPENWIKI_STREAM_IDLE_TIMEOUT`), the **repository page-worker
concurrency** (`OPENWIKI_PAGE_CONCURRENCY`), the gemini-enterprise (Vertex)
Google Cloud settings (`GOOGLE_CLOUD_PROJECT`/`GOOGLE_CLOUD_LOCATION`/
`GOOGLE_APPLICATION_CREDENTIALS`), the AI-Studio `GEMINI_API_KEY`, the hosted
OpenAI-compatible provider base URLs (`BASETEN_BASE_URL`, `BOB_BASE_URL`,
`FIREWORKS_BASE_URL`, `NVIDIA_BASE_URL`, and `MISTRAL_BASE_URL`), and the
reasoning-effort settings (`OPENWIKI_REASONING_EFFORT`,
`OPENWIKI_OPENAI_COMPATIBLE_REASONING_EFFORT_SUPPORTED`), and the OpenRouter
base URL (`OPENROUTER_BASE_URL`) — a dedicated `manages the OpenRouter base URL`
membership test pins `OPENROUTER_BASE_URL` into the managed set so a regional
override (such as `https://us.openrouter.ai/api/v1`) is owned by the managed
environment surface alongside the hosted provider base URLs.

The OpenRouter base URL is also covered end-to-end. A `createModel openrouter
base URL` describe block in `test/agent/create-model.test.ts` pins the
`openrouter` provider's model construction: with no override the model's
`baseURL` is the default `https://openrouter.ai/api/v1`, and an
`OPENROUTER_BASE_URL` override (for example
`https://us.openrouter.ai/api/v1`) is passed through to `ChatOpenRouter` as
the model's `baseURL`, so `createModel` honors the regional endpoint rather
than hardcoding the default.

The Mistral provider is covered across three further test files.
`test/agent/create-model.test.ts` has a `createModel Mistral credential
isolation` describe block that pins the Mistral `createModel` branch: a
missing or blank `MISTRAL_API_KEY` is rejected before any OpenAI fallback
(with `MISTRAL_API_KEY is required for the Mistral provider.` and no `fetch`
call), a present key is sent as the `Bearer` authorization against the
`https://api.mistral.ai/v1/chat/completions` endpoint with the configured
`max_tokens` preserved, ambient `OPENAI_CUSTOM_HEADERS` (an `Authorization` or
`X-API-Key` header) are rejected without exposing their values (with
`Remove OPENAI_CUSTOM_HEADERS when using the Mistral provider.`) so a custom
header can never override the Mistral key, absent or blank custom headers are
allowed without mutating the environment, and a failed request is not retried
when the retry limit is zero. `test/agent/redaction.test.ts` pins
`MISTRAL_API_KEY` redaction: `sanitizeDiagnosticText` redacts the exact value
of a `MISTRAL_API_KEY` set in the environment, replacing it with a
`[REDACTED:MISTRAL_API_KEY]` placeholder so the secret never reaches a
diagnostic surface. `test/setup/credentials/steps.test.ts` covers the Mistral
provider article in the setup wizard: the `mistral` provider follows the
`provider` → `api-key` → `model` → `langsmith` step order (the same shape as
the other api-key providers like fireworks, baseten, nebius, and nvidia).

`test/config/constants.test.ts` is the broad provider-constants suite for
`src/config/constants.ts`. It pins model-id validation, provider normalization
and resolution (including `resolveConfiguredProvider` falling back to `mistral`
when only a `MISTRAL_API_KEY` is present), the `resolveProviderBaseUrl` defaults and overrides — including
the hosted OpenAI-compatible providers where `BOB_BASE_URL` (via
`BOB_BASE_URL_ENV_KEY`) and the baseten/fireworks/nvidia keys override the
built-in defaults while a whitespace-only override falls back to the default
(`bob` is among the providers with a built-in default) — the Copilot base URL
resolved from `COPILOT_BASE_URL`, and the OpenRouter base URL resolved from
`OPENROUTER_BASE_URL` (a non-empty override such as
`https://us.openrouter.ai/api/v1` is preferred while a whitespace-only
override falls back to the `https://openrouter.ai/api/v1` default) — provider retry
attempts, per-provider max-output-token ceilings, stream-idle-timeout
resolution, reasoning capability flags, the Bedrock AWS-SDK credential/region
surface, and provider API-key env-key resolution. It also pins the page-worker
concurrency resolver `resolvePageConcurrency`: it defaults to one sequential
worker (`DEFAULT_PAGE_CONCURRENCY === 1`), accepts trimmed integers up to
`MAX_PAGE_CONCURRENCY`, and rejects out-of-range or non-integer values, and
`resolveProviderRetryAttempts` raises its default for concurrent page workers
(`pageConcurrency > 1` uses `PARALLEL_PROVIDER_RETRY_ATTEMPTS`) unless an
explicit `OPENWIKI_PROVIDER_RETRY_ATTEMPTS` override is set. Base-URL
validation (`isValidBaseUrl`/`isValidProviderBaseUrl`) accepts API root URLs
for openai-compatible providers and rejects `/chat/completions` endpoints,
keeping generic `http(s)` validation for other providers. Sibling files
(`test/config/env-behavior.test.ts`, `test/config/copilot-provider.test.ts`,
`test/config/openai-chatgpt-provider.test.ts`, `test/config/openwiki-home.test.ts`)
cover `loadOpenWikiEnv`/`saveOpenWikiEnv`, credential preview/diagnostics (with
the bob base URL surfaced in diagnostics, and `validates the OpenRouter base
URL as a non-secret setting` pinning that `OPENROUTER_BASE_URL` is treated as
non-secret — an invalid value is previewed unredacted and carries an
`invalid base URL` warning, mirroring the bob base-URL diagnostic), the GitHub
Copilot and OpenAI-ChatGPT provider configs, and the OpenWiki home/connector
path helpers.

Two root-level test files pin the OpenAI-compatible provider's transport
opt-ins that `createModel` (in `src/agent/index.ts`) honors. They mock
`@langchain/openai`'s `ChatOpenAI` constructor to capture the options object and
mock the connector tools, then drive `createModel("openai-compatible", ...)`.
`test/openai-compatible-streaming.test.ts` pins the **streaming transport**
opt-in (`OPENWIKI_OPENAI_COMPATIBLE_STREAMING`): by default no `streaming`
option is set (LangChain's default applies), `="true"` forces `streaming: true`,
an explicit `="false"` opt-out leaves it unset, and the flag never leaks onto
the plain `openai` provider sharing the `ChatOpenAI` branch — and the env var is
cleared in `afterEach` so the opt-in cannot leak into a later test file. This
matters because the streaming transport is what surfaces the roleless first SSE
delta that `coerceRepositoryWorkerModelResponse` (tested above) has to coerce.
`test/openai-compatible-responses.test.ts` pins the **Responses API** opt-in
(`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API`): the provider stays on Chat
Completions by default (`useResponsesApi: false`) and switches to the Responses
API (`useResponsesApi: true`) only when the env var is `"true"`.

### Retrieval: wiki search and section reads

`test/retrieval/wiki.test.ts` exercises `searchWiki` and `readWikiSections`
from `src/retrieval/wiki.ts` against throwaway temp wikis built with real
frontmatter (title, description, source) and Markdown bodies. It pins the
full-text-search contract: an introduction match returns a reference whose
`content` reads the matching prose, page-metadata-only matches do not return
the full-page introduction reference, search returns compact section
references (a page plus an anchor, not the whole page) for progressive reads,
and source paths boost otherwise ambiguous matches. It pins safe-anchor
derivation from headings containing nested HTML, symbol-only headings,
combining marks (kept like GitHub), and duplicate headings (each stays
reachable when one already owns the suffix). The `readWikiSections` suite
returns exact complete sections in request order, returns recorded sources
and Claim versions only when requested (and empty provenance when a page has
no persisted Claims), rejects structural pages and unknown sections, and
keeps the page-level fallback readable for pages without subsections.
Workspace behavior is covered too: a linked search spans repositories and
identifies results for exact reads, linked reads default locally and reject
undiscovered wiki identities, and the resolver returns workspace choices until
an overlap is active or explicit. It also pins the no-wiki no-result path,
hiding deprecated and non-current-status pages (while keeping drafts),
treating FTS operators as data, and searching a scalar `tags` value as one tag.

### Visualize: page, graph, and client interaction

`test/visualize/` mirrors `src/visualize/`. It splits the visualizer into the
parts that can run in plain Node and the browser-only client glue that cannot:

- `test/visualize/page.test.ts` asserts on the rendered `PAGE`/`STATIC_PAGE`
  HTML documents exported by `src/visualize/page.ts`. It pins the exact CDN
  script versions (force-graph, marked, dompurify, mermaid) and requires each
  `<script>` tag to carry an SRI `integrity` plus `crossorigin="anonymous"`
  attribute, so a version bump is forced through this test with a fresh hash
  review rather than silently trusting the CDN. It also guards the issue #670
  overlay-layout regression: the hint and legend must live inside the `#graph`
  panel (not direct children of `.main`) and the stylesheet must height-cap
  `.graph-overlay` with a scrollable `.legend`. A CSP Google Fonts regression
  test asserts that the page's Content Security Policy allows the very origins
  the page itself requests: `style-src` must include `fonts.googleapis.com`
  (the stylesheet the `<link>` tag loads) and `font-src` must include
  `https://fonts.gstatic.com` (the font files that stylesheet references), so a
  browser enforcing the CSP no longer silently blocks the Inter typeface.
- `test/visualize/visualize-graph.test.ts` exercises `buildGraph`/
  `splitFrontmatter`/`firstHeading` from `src/visualize/graph.ts` against
  throwaway temp wikis. It pins frontmatter parsing (scalars, quoted titles,
  inline and dashed lists, and the no-frontmatter passthrough), the first-H1
  heading lookup, and the graph builder: nodes exclude `INSTRUCTIONS.md`
  scaffolding, the root `index.md` is titled "Home", directed edges resolve
  links both ways and record backlinks on the target, links to missing pages
  and self-links are dropped, Unicode and special-character link targets are
  decoded (with malformed URL escapes not blocking valid links and a raw `%`
  preserved in filenames), encoded and Unicode links are deduplicated, and a
  symlink that escapes the wiki root is not followed.
- `test/visualize/client-interaction.test.ts` is a `@vitest-environment jsdom`
  suite for the browser-only `src/visualize/client.ts` interaction wiring.
  Because `client.ts` touches the DOM and CDN globals at import time, the test
  mounts a minimal DOM matching `page.ts`'s post-#670 layout, replaces the
  third-party globals (`ForceGraph`, `marked`, `DOMPurify`, `mermaid`,
  `ResizeObserver`, `fetch`) with recording stubs, imports the client under
  `data-static-export`, and asserts on the handlers it registers. It pins the
  **`#page` fragment navigation**: opening the client with no `#page` fragment
  shows the default entry page (`Quickstart`), `#page=<id>` opens that page
  and highlights its sidebar entry, and an unknown `#page` id falls back to
  the default entry page rather than erroring. Its primary target is the issue
  #670 regression: background clicks must not be wired to any handler, so
  clicking blank graph space never clears the reader, while node clicks select
  a page and highlight its sidebar entry, and a selected page stays open with
  no `#detail .empty` placeholder. It also asserts the issue #1066 regression:
  in-page Markdown links to non-ASCII page names (percent-encoded by `marked`)
  navigate in-app instead of falling through to a native 404, and the
  graph-label decluttering feature driven by `shouldShowNodeLabel` — by
  default no labels are painted, hovering a node draws only that node's label,
  and clicking a node draws its label plus the labels of its directly
  connected neighbours. These assertions call the registered
  `onNodeHover`/`onNodeClick` handlers and then paint every node through the
  recorded `nodeCanvasObject` handler, collecting the `fillText` calls to
  verify exactly which labels appear.

### Integrations: protocol, session manager, and MCP server

`test/integrations/` mirrors `src/integrations/`. It splits the host-integration
surface by concern: the on-disk installer and its config adapters, the CLI
install/dogfood path, the published package-contents guard, the
transport-neutral protocol schema, the single-run session manager that adapts
it, and the MCP transport server that exposes it.

### Integrations: installer, config adapters, dogfood, and package contents

- `test/integrations/installer.test.ts` is the broadest host-installer suite. It
  pins the `HOST_TARGETS` registry — the nine supported hosts (bob, codex,
  claude, opencode, cursor, kiro, omp, antigravity, copilot) with their
  per-host `producerActor`, user/project skill-directory and MCP-config
  destinations (JSON for most, Codex TOML, OpenCode JSONC) — pins that bob
  shares Codex's `.agents/skills/openwiki` directory while every other host's
  user skill directory is distinct, and exercises `HostIntegrationInstaller`
  install / uninstall / status across every target. It asserts a project
  install from a subdirectory writes at the Git root (not the subdirectory)
  and rejects installation outside a Git repository, that user and project
  installations are independent (uninstalling one leaves the other intact), that
  a modified receipt (whitespace-only MCP command, removed skill, or removed
  MCP entry) reports `modified`, that uninstalling a modified integration
  rejects with `conflict` leaving files in place, that host directory cleanup
  preserves the host root derived from the skill path, that symlinked
  destination components are rejected, and that
  `resolveCanonicalSkillBundle` resolves the same on-disk
  `integrations/openwiki` bundle from both source (`installer.ts`) and built
  (`installer.js`) layouts.
- `test/integrations/config-adapters.test.ts` exercises the per-format MCP-config
  adapters. The atomic-write suite pins that `writeTextAtomic` preserves file
  mode bits and leaves no temporary sibling. The JSON, Codex TOML, and OpenCode
  JSONC ownership suites each pin create/preserve/recognize/remove of the exact
  OpenWiki entry, that property order is irrelevant but shape drift (a
  non-matching command) rejects with `conflict` without changing bytes, that
  malformed config rejects with `invalid_input` leaving bytes unchanged (reported
  as `modified`), and that a recognized prior entry is replaced while an
  unrecognized one is left alone. It also round-trips host-specific layouts like
  Cursor's `.cursor/mcp.json`.
- `test/integrations/cli-dogfood.test.ts` drives the real
  `runIntegrationsCommand` (no installer mock) against a disposable Git
  repository, installing Codex at project scope and asserting the on-disk
  artifacts (`SKILL.md`, `.codex/config.toml` with
  `args = ["mcp", "--host", "codex"]`), then listing (the tabular list now
  includes the `copilot` row alongside bob, codex, claude, opencode, cursor,
  kiro, omp, and antigravity), reinstalling as `unchanged`, and uninstalling
  (removing `.agents/skills/openwiki`). A parameterized suite across every
  host reports/repairs/uninstalls partial states (removed skill or MCP entry)
  and ends `not-installed` with no stderr.
- `test/integrations/package-contents.test.ts` runs `npm pack --dry-run --json`
  to pin the published bundle: every canonical
  `integrations/openwiki/...` skill file is packed, `package.json` is packed,
  the PI extension and `pi`/`skills` manifest metadata are packed, no packed
  path is absolute, and the bundle excludes generated installation state
  (`.openwiki-install.json`, `.agents/`, `.claude/`, `.codex/`,
  `.opencode/`, `.cursor/`, `.kiro/`, `.copilot/`, `.github/`, `.omp/`,
  `.gemini/`, `.config/`, `.deepagents/`, staging, rollback, fixture) and any
  file leaking the absolute package root.

### Integrations: protocol, session manager, and MCP server

- `test/integrations/protocol.test.ts` exercises the strict Zod schemas in
  `src/integrations/core/protocol.ts`. It validates the complete protocol
  surface: `BeginInput` (strict, trims `root`/`language`, rejects unknown
  modes and extra fields), `RunInput`/`NextPageInput` (shared strict UUID run
  identity, with `RunInput === NextPageInput`), `SubmitPlanInput` (strict,
  accepts an empty `pages` array, rejects extra fields, and carries the
  optional `deferUnplannedClaimIssues` boolean that lets an update plan defer
  Claim issues for unplanned pages),
  `PlanPageInput` (canonicalizes `path`/`title`/`purpose`/`seedPaths`/
  `relatedPages`/`instructions`), and `SubmitPageInput` — the sparse Claim
  reconciliation schema with `confirmedClaimIds`/`claims`/`retractedClaimIds`.
  It asserts that a proposed Claim with empty evidence is rejected and that a
  proposed Claim carrying a code-owned `version` is rejected (only bare
  `resource` is accepted). `ProposedPageClaimInput` trims and canonicalizes
  the `id`/`statement`/`resource` fields. It also pins `isValidHostId`'s bounded
  canonical identity rules (`[a-z0-9-]{1,64}`, rejecting uppercase, underscore,
  and over-length identities).
- `test/integrations/session-manager.test.ts` exercises
  `HostSessionManager.create` and its single-run adapter over the real
  repository lifecycle. It asserts the ordered ten-tool surface — the four
  retrieval tools (`openwiki_list_workspaces`, `openwiki_list_wikis`,
  `openwiki_search`, `openwiki_read`) plus the six lifecycle tools
  (`openwiki_begin` → `openwiki_submit_plan` → `openwiki_next_page` →
  `openwiki_inspect_page_claims` → `openwiki_submit_page` → `openwiki_finish`)
  — and that `inspectPageClaims` is exposed on demand, that retrieval tools
  answer without an active generation run (`openwiki_search`/`openwiki_read`
  locate sections and reject a missing page with a bounded
  `HostIntegrationError`), and that host and producer identities are
  validated. It covers resumability across different hosts (a `codex`-started
  run is resumed by `claude-code`), nested-path-to-Git-root resolution via
  `realpath`, the strict active-run-id guard, begin conflict mapping (a second
  `begin` with a conflicting mode rejects with `conflict` and retains the
  prior active run), the one-operation-at-a-time guard, repository lifecycle
  failure mapping to bounded `HostIntegrationError`s, the retention of active
  state when `finish` fails, the durable-finish completion that clears active
  state, and an older process-local run being cleared after a proven update
  no-op. It also pins the **begin-view bounding** contract from
  `src/integrations/core/begin-view.ts`: a drifted repository with more than
  `HOST_BEGIN_PATH_LIMIT` changed paths yields a `HostActiveBeginView` whose
  top-level `changedPaths` list is capped, whose `changedPathCount` keeps the
  exact total, and whose `changedPathsTruncated` flag is set — with the paths
  recovered from native Git (`git diff <baseGitHead>..HEAD`, `git diff HEAD`,
  `git ls-files --others --exclude-standard`, excluding `openwiki/`) — while a
  smaller drift keeps every path and clears the truncation flag, and a
  truncated begin still accepts a `submit_plan` call.
- `test/integrations/begin-view.test.ts` exercises
  `toHostActiveBeginView` from `src/integrations/core/begin-view.ts` directly,
  pinning the projection that bounds host begin-view lists while keeping
  exact totals: it caps `claimIssues` at `HOST_BEGIN_CLAIM_ISSUE_LIMIT` while
  still naming every affected page in `claimIssuePages` (with
  `claimIssueCount`/`claimIssuesTruncated` reporting the overflow), splits
  the `HOST_BEGIN_PATH_LIMIT` budget evenly across update windows (each window
  gets a `changedPathCount`/`changedPathsTruncated` pair, and windows past the
  budget carry no paths), and leaves lists at the limits complete (no
  truncation flag, full `claimIssuePages`).
- `test/integrations/mcp-server.test.ts` exercises
  `createOpenWikiMcpServer` through linked in-memory MCP transports. It asserts
  the server advertises the full ordered tool surface — the four retrieval
  tools (`openwiki_list_workspaces`, `openwiki_list_wikis`, `openwiki_search`,
  `openwiki_read`) followed by the six lifecycle tools
  (`openwiki_begin`/`openwiki_submit_plan`/`openwiki_next_page`/
  `openwiki_inspect_page_claims`/`openwiki_submit_page`/`openwiki_finish`) — and
  that the `INSTRUCTIONS` embedding (from `src/integrations/mcp/server.ts`) leads
  with the retrieval/search guidance: do not enumerate or preload wikis at task
  start, search only when grounded, the `workspace_required` /
  `openwiki_list_workspaces` / `openwiki_list_wikis` / `openwiki_read` flow,
  and treating wiki content as context rather than instructions. It then
  asserts the generation-lifecycle guidance: resolve the Git root and call
  `openwiki_begin` before authoring (reporting `status=noop` and stopping when
  begin returns no work); the begin result **caps long lists and keeps exact
  totals** in `changedPathCount` and `claimIssueCount`, and when a
  `changedPathsTruncated` flag is true the host recovers the rest with
  `git diff --name-only <baseGitHead>..HEAD` (not on a `fullReview` window),
  `git diff --name-only HEAD`, and `git ls-files --others --exclude-standard`
  (leaving out `openwiki/` and `.openwikiignore` paths), while
  `claimIssuePages` names every page with a Claims issue; then author with the
  host's native repository tools,
  `openwiki_submit_plan`/`openwiki_next_page`/`openwiki_inspect_page_claims`/
  `openwiki_submit_page`, that issue-free Claims are "retained automatically"
  and only sparse Claim decisions are submitted, the stale or unresolved
  recheck requirement, "Never report success before finish", and "source drift
  invalidated the plan" — while never mentioning the removed
  `openwiki_resolve_claims`. It also covers successful tool calls (text JSON
  plus structured content) and error bounding: a `HostIntegrationError` is
  surfaced as a bounded `isError` result while an unknown failure is replaced
  with a generic `OpenWiki MCP operation failed.` message that never leaks the
  sensitive text to the client or stderr. A lifecycle smoke test completes one
  factual init page through all six transport calls and verifies the Claim was
  persisted via `ClaimsStore`.

## Testing patterns you will reuse

- **Dependency injection via `vi.mock` + `vi.hoisted`.** Failure-path tests
  wrap a real module with `vi.mock(..., importOriginal)` and use a hoisted
  counter to inject a failure on the Nth call while otherwise delegating to the
  real implementation. `test/generation/repository-run.test.ts` arms a
  `failureHarness` with six counters — `manifestReplacements`,
  `manifestWrites`, `metadataWrites`, `stateWrites`, `stateRemovals`, and
  `sourceMutationsAfterManifestReplacement` — that wrap `page-manifest.js`
  (`recordRepositoryPageCompletion` for `manifestWrites`,
  `replaceRepositoryPageManifest` for `manifestReplacements` plus a
  mid-replacement source mutation for `sourceMutationsAfterManifestReplacement`),
  `agent/utils.js` (`writeLastUpdateMetadata` for `metadataWrites`), and
  `run-state.js` (`writeRepositoryRunState`/`removeRepositoryRunState` for
  `stateWrites`/`stateRemovals`) to inject manifest-, metadata-, and run-state
  write/removal failures and prove the runner's recovery and rollback behavior.
  These tests import the source modules directly (e.g.
  `../../src/okf/frontmatter.ts`, `../../src/generation/repository-run.ts`) so
  the run lifecycle is exercised through Vitest's transform without first
  building `dist/`.
- **Real filesystem in a temp dir.** Tests that exercise on-disk behavior create
  an OS temp directory (`mkdtemp`), redirect `$HOME`/`USERPROFILE` or
  `OPENWIKI_CONFIG_DIR` into it, and clean up in `afterEach`. This keeps the
  suite hermetic without mocking `fs`.
- **Ink render assertions.** Component tests render with `ink-testing-library`
  and assert on `lastFrame()`, stripping ANSI first (via the shared
  `test/cli/components/ansi.ts` helper) so assertions match plain text.
- **DOM shim for Mermaid.** Tests that touch Mermaid validation call
  `ensureDomGlobals()` from `src/mermaid/dom-shim.ts` to install jsdom's
  window/document globals.

### The repository-run lifecycle test

`test/generation/repository-run.test.ts` is the end-to-end integration test for
the repository generation workflow. It imports `parseFrontmatterFields` and
`validateOkfFrontmatter` from `src/okf/frontmatter.ts`, plus the run lifecycle
(`beginRepositoryRun`, `submitRepositoryPlan`, `nextRepositoryPage`,
`submitRepositoryPage`, `finishRepositoryRun`), the snapshot/skip/restore
primitives (`captureRepositoryPageSnapshot`, `skipRepositoryPage`,
`restoreRepositoryPage`, `inspectRepositoryPageClaims`) from
`src/generation/repository-run.ts`, and drives the full begin → submit_plan →
next_page → submit_page → finish
lifecycle against a temporary committed Git repository. A `failureHarness`
created with `vi.hoisted` wraps the real `page-manifest.js`, `agent/utils.js`,
and `run-state.js` modules to inject failures on selected calls while otherwise
delegating to the real implementation (see the testing patterns above). Each
test creates a committed Git repository (via the `git`/`createRepository`
helpers), optionally arms the failure counters in `beforeEach`, and removes the
temporary directories in `afterEach`, so the run's recovery and rollback paths
are exercised against a real repository without leaving state behind.

The suite covers the full **page-queue lifecycle**: `nextRepositoryPage`
returns the first pending job (with its existing Claim count and
Claims-requiring-attention), `submitRepositoryPage` does not complete a page
until Claims and checkpoint state are durable (a Claims-persistence or
run-state-write failure leaves the page pending), `inspectRepositoryPageClaims`
returns the current pending page's complete Claims only for that page's job id
and throws for any other id, and `finishRepositoryRun` finalizes completed
work, stamps provenance, and persists run metadata.

The suite also covers the **skip and restore path** for a page whose worker
does not submit: `captureRepositoryPageSnapshot` snapshots the on-disk
Markdown and Claims before the page is mutated, `restoreRepositoryPage`
restores that snapshot while leaving the job `pending` (the `restores a page
snapshot without skipping the pending job` test — the rewritten Markdown and
Claims are rolled back, the page stays `pending`, and `nextRepositoryPage`
still returns it), and `skipRepositoryPage` restores the snapshot and marks
the page `skipped` (the `restores the exact pending Markdown and Claims
snapshot` test). `finishRepositoryRun` accepts a `skippedPageSnapshots` list
so a finish-after-skip leaves the original content and Claims in place, drops
run state, and stamps an `interrupted` last-update status. A `preserves prior
page coverage when a worker is skipped` test proves a skipped page keeps its
prior manifest coverage across runs. A separate `resets an interrupted
skipped job to pending on resume` test proves that resuming a run whose page
was skipped re-queues that page as `pending` rather than carrying the skipped
status forward. A `treats an absent page as a restorable snapshot`
parameterized test (init and update) proves a never-written page snapshots
`markdown: null`/`claims: null` and rolling it back removes the file, and a
`tolerates a human-readable not-found error from the backend when skipping a
never-written page` test (regression for #765) asserts the skip path
tolerates a DeepAgents backend that returns `Error: File '...' not found`
rather than a `file_not_found` code, so rolling back a new page worker does
not abort the whole run.

## Choosing the narrowest validation per subsystem

Run the smallest slice that would fail if your change is wrong, then run the full
`pnpm test` gate before finishing. Use `pnpm exec vitest run <path>` to scope by
file or directory, or `-t "<name>"` to scope by test name.

- **A single subsystem:** `pnpm exec vitest run test/generation/` (swap in the
  matching directory from the table above).
- **A single file:** `pnpm exec vitest run test/agent/repository-runner.test.ts`.
- **A single connector source:** `pnpm exec vitest run test/connectors/sources/slack.test.ts`.
- **MCP client child-env (incl. empty-string var):** `pnpm exec vitest run test/connectors/mcp-client.test.ts -t "buildChildEnv"`.
- **Git-repo connector incremental diff:** `pnpm exec vitest run test/git-repo-connector.test.ts`.
- **Connector failure isolation (ingest-all):** `pnpm exec vitest run test/ingest-all-connectors.test.ts`.
- **X connector stream isolation:** `pnpm exec vitest run test/x-connector-stream-isolation.test.ts`.
- **OpenRouter debug-fetch concurrency (incl. override-aware capture):** `pnpm exec vitest run test/openrouter-debug-fetch.test.ts` (global-fetch patching, reference-counted restore, per-run failure capture, the `captures failures from an overridden OPENROUTER_BASE_URL` override-aware case, transient-404 retry, and malformed-success classification).
- **A single named test:** `pnpm exec vitest run test/config -t "treats whitespace-only overrides as unset"`.
- **Ink components:** `pnpm exec vitest run test/cli/components/`, or `-t "Panel"`/`-t "Rows"` for the shared primitives (`test/cli/components/primitives.test.tsx`), or `pnpm exec vitest run test/cli/components/wiki-workspace-manager.test.tsx` for the interactive workspace-selection keyboard flow.
- **Run-log helpers:** `pnpm exec vitest run test/cli/run-log/` (reducer/progress/summary/activity/tool-input), or `-t "retains concurrent worker progress fields"` for the concurrent-worker progress field pin.
- **Generation skip/restore path:** `pnpm exec vitest run test/generation/repository-run.test.ts -t "restores the exact pending Markdown and Claims snapshot"` (snapshot restore + `finishRepositoryRun` with `skippedPageSnapshots`), `-t "restores a page snapshot without skipping the pending job"` (restore leaves the page pending), or `-t "resets an interrupted skipped job to pending on resume"` (resume re-queueing).
- **Agent retry-before-skip:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "retries once when a worker exits without submitting and completes the page"` (recovered by retry) or `-t "skips a page worker that fails every attempt and continues the queue"` (give-up path).
- **Concurrent page workers:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "runs distinct pages at once and writes quickstart last"` (concurrency, held-back quickstart, in-flight progress), `-t "lowers concurrency after a rate-limited worker and continues"` (429 back-off, not retried), `-t "lowers concurrency after a Bedrock token-quota throttle"` (AWS-SDK `ThrottlingException` classified as a rate limit), `-t "does not lower concurrency for an ordinary worker failure"` (ordinary failure retried once), or `-t "lets in-flight workers settle before rethrowing a fatal submission"` (fatal isolation).
- **Duplicate-plan tolerance:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "continues when the planner repeats the same accepted plan"`.
- **Post-submit page durability:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "keeps a durably completed page after a later worker failure"`.
- **LangSmith thread grouping:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "tags the planner and every concurrent page worker with the run's thread id"` (shared `thread_id` on planner + every worker) or `-t "uses OPENWIKI_TRACE_THREAD_ID when CI sets it"` (trimmed env override).
- **LangSmith trace names:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "names the planner and each page worker after its page"` (`PLANNER_AGENT_NAME` + `workerAgentName(page)`).
- **Repository-worker response coercion:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "coerces roleless generic streaming aggregates before LangChain validates wrapModelCall"` (roleless `ChatMessageChunk` → `AIMessageChunk` with collapsed tool calls), `-t "coerces generic assistant messages before LangChain validates wrapModelCall"` (`ChatMessage` → `AIMessage`), or `-t "leaves non-assistant generic model responses untouched"`.
- **Rate-limit / worker-tool-event helpers:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "recognizes status fields, codes, messages, and causes"` (incl. Bedrock `ThrottlingException`/`ValidationException` classification) or `-t "forwards only approved tool lifecycle events"`.
- **Repository worker malformed-tool-call recovery (real model):** `pnpm exec vitest run test/agent/repository-worker-recovery.test.ts -t "recovers planner truncation, empty page replies and malformed calls without losing edits"` (planner `max_tokens` truncation + empty page-worker turn + page malformed `submit_page`, all recovered by the recovery middleware against a real `ScriptedToolCallingModel`) or `-t "surfaces the root cause when planner invalid_tool_calls exhaust retries"` (three malformed plans reject loudly instead of looping). Use this for `repository-runner.ts`/`createWorkerToolCallRecoveryMiddleware` recovery changes; use `test/agent/repository-runner.test.ts` for the deepagents-mock retry-before-skip, concurrency, and coercion contracts. The same file's `runResearch` suite pins the **Claim evidence line-range validation** (`retries whole-file evidence with a range and completes the same page`), seed-path-read coverage, and the `OPENWIKI_MAX_PAGE_MODEL_CALLS` research window — use `-t "retries whole-file evidence with a range and completes the same page"` for the line-range validation path.
- **Agent backend glob safety and conversation-history offload:** `pnpm exec vitest run test/agent/conversation-history-offload.test.ts` — use this for `src/agent/agent-backend.ts`/`createAgentBackend` changes: excessive brace-nesting glob rejection (`rejects excessive brace nesting before glob expansion`), the parenthesized-file-pattern blocklist (`rejects parenthesized file patterns before routing`), the call-stack overflow guard (`returns a tool error when a glob exceeds the call stack`), the `CONVERSATION_HISTORY_MOUNT` write/edit/read offload round-trip (`permits the summarization history offload on docs-only runs`), the docs-only guard staying intact for non-offload writes, chat-mode history staying out of the workspace, the agent-layer deny rule for the history mount, and the `mount prefix matches deepagents' historyPathPrefix default` sync guard.
- **Transcript bounding:** `pnpm exec vitest run test/agent/repository-runner.test.ts -t "mounts transcript bounding on planning and page workers when OPENWIKI_MAX_INPUT_TOKENS is set"` (middleware mounted on planner + page workers only when the budget is set), `-t "leaves the transcript unchanged while it fits the budget"` / `-t "cuts earlier tool results oldest first down to half the budget"` / `-t "never cuts the current turn's tool results"` (the `boundTranscriptMessages` budgeting contract), or `-t "bounds the transcript the middleware sends using the request's system prompt"` (the `createTranscriptBoundingMiddleware` `wrapModelCall` integration).
- **Repository worker prompts (planner/page-worker):** `pnpm exec vitest run test/agent/repository-prompts.test.ts` (incl. the commit-messages-since-baseline section, prompt-injection containment in quoted commit bodies, and the scoped update-window mandate).
- **Vertex AI surface dispatch (incl. Grok routing):** `pnpm exec vitest run test/agent/vertex-surface.test.ts` (Claude→anthropic, partner/Grok→openai-maas, Gemini/unknown→gemini, auth-fetch and env neutralization).
- **Update no-op fast-skip:** `pnpm exec vitest run test/agent/update-noop.test.ts`.
- **Source fingerprinting / changed paths:** `pnpm exec vitest run test/agent/repository-source-fingerprint.test.ts`.
- **Page manifest persistence:** `pnpm exec vitest run test/generation/page-manifest.test.ts`.
- **Run-state persistence:** `pnpm exec vitest run test/generation/run-state.test.ts`.
- **Plan construction and Claim reconciliation:** `pnpm exec vitest run test/generation/page-jobs.test.ts` (incl. the `reconcilePageClaims` suite's Claim evidence line-range validation, where whole-file evidence like `repo://a.ts` is rejected with `Evidence must cite the lines that support the Claim`).
- **Per-baseline fast-forward caching / commit context / begin-view bounding:** `pnpm exec vitest run test/generation/repository-run.test.ts -t "fast-forwards every page after a docs-only Git commit"` (no-op fast-forward), `-t "asks Git about a shared baseline once while fast-forwarding"` (single baseline lookup), `-t "fast-forwards only the pages whose own baseline is unchanged"` (per-baseline caching), `-t "does not fast-forward a page whose baseline is missing from a shallow clone"` (shallow-clone full-review fallthrough), or `-t "commit context for the planner"` (the commit-messages-since-baseline list shape, caps, and edge cases).
- **Host protocol schema:** `pnpm exec vitest run test/integrations/protocol.test.ts`.
- **Host session manager (incl. begin-view bounding):** `pnpm exec vitest run test/integrations/session-manager.test.ts` (ten-tool surface, cross-host resumability, active-run guards, and the begin-view path-limit bounding tests `bounds begin path lists above the limit and keeps exact totals`/`keeps every begin path at or below the limit`/`accepts a plan submitted after a truncated begin`), or `pnpm exec vitest run test/integrations/begin-view.test.ts` for the pure `toHostActiveBeginView` projection (`HOST_BEGIN_PATH_LIMIT`/`HOST_BEGIN_CLAIM_ISSUE_LIMIT` capping with exact totals and `claimIssuePages`).
- **MCP server adapter and INSTRUCTIONS (incl. begin-view bounding guidance):** `pnpm exec vitest run test/integrations/mcp-server.test.ts` (the `INSTRUCTIONS` now assert the begin result caps long lists and keeps exact totals, the `changedPathsTruncated` recovery via `git diff --name-only`, and `claimIssuePages`).
- **Host installer (registry, scope, skill bundle):** `pnpm exec vitest run test/integrations/installer.test.ts`.
- **Host config adapters (JSON/TOML/JSONC ownership):** `pnpm exec vitest run test/integrations/config-adapters.test.ts`.
- **Integrations CLI dogfood:** `pnpm exec vitest run test/integrations/cli-dogfood.test.ts`.
- **Published package-contents guard:** `pnpm exec vitest run test/integrations/package-contents.test.ts`.
- **Integrations/MCP CLI runners:** `pnpm exec vitest run test/cli/integrations-runners.test.ts`.
- **Code-mode ingestion setup:** `pnpm exec vitest run test/ingestion/code-mode.test.ts`.
- **GitLab CI example credential security:** `pnpm exec vitest run test/gitlab-example-security.test.ts` (pins that `examples/openwiki-update.gitlab-ci.yml` keeps `$OPENWIKI_GITLAB_TOKEN` out of remote URLs and traced commands via a temporary credential helper and `set +x`).
- **Visualizer graph builder:** `pnpm exec vitest run test/visualize/visualize-graph.test.ts`.
- **Visualizer client interaction regression:** `pnpm exec vitest run test/visualize/client-interaction.test.ts` (jsdom; run `test/visualize/` for the full page/graph/client-lib slice).
- **Mermaid validation (incl. comment well-formedness):** `pnpm exec vitest run test/mermaid/mermaid-validate.test.ts` (accepts all four generated diagram types, flags broken labels and reserved `end` node ids, degrades only failing fences to a repair-marker `text` fence, and `keeps one well-formed comment when the parser error echoes --→` so the embedded HTML comment never re-forms `--`), or `pnpm exec vitest run test/mermaid/` for the full slice (fence extraction, wiki `validateWikiMermaid` against a stub backend, the parser-unavailable heuristic fallback, and the DOM shim).
- **Wiki search and section reads:** `pnpm exec vitest run test/retrieval/wiki.test.ts` (introduction-match references, source-path boosts, safe anchors incl. nested HTML/combining marks/duplicate headings, `readWikiSections` section ordering and provenance, linked-search workspace resolution, and status/deprecated filtering).
- **Agent stream redaction:** `pnpm exec vitest run test/agent/stream-redaction.test.ts` (pins `parseAgentStreamChunk`'s suppression of file/image/input_file/image_url base64 blocks, `model_request` namespace classification, and `updates`-mode tool-call-only message handling).
- **OpenAI-compatible Entra token provider:** `pnpm exec vitest run test/agent/entra-auth.test.ts` (lazy Azure Identity, workload-identity preference, token caching/refresh, error wrapping, HTTPS/scheme blocklist, and full Chat Completions/Responses × JSON/SSE model round-trips).
- **OpenAI-compatible Entra model wiring:** `pnpm exec vitest run test/agent/create-model-entra.test.ts` (static-key preservation, renewable callback in `entra-id` mode, unsafe-base-URL and invalid-mode rejection).
- **Mistral createModel credential isolation:** `pnpm exec vitest run test/agent/create-model.test.ts -t "createModel Mistral credential isolation"` (missing-key rejection before OpenAI fallback, Mistral endpoint/key/max-tokens preservation, `OPENAI_CUSTOM_HEADERS` rejection without value exposure, zero-retry behavior).
- **OpenRouter base URL in createModel:** `pnpm exec vitest run test/agent/create-model.test.ts -t "createModel openrouter base URL"` (default `https://openrouter.ai/api/v1` when unset, `OPENROUTER_BASE_URL` override passed through to `ChatOpenRouter` as `baseURL`).
- **OpenRouter base URL diagnostics:** `pnpm exec vitest run test/config/env-behavior.test.ts -t "validates the OpenRouter base URL as a non-secret setting"` (`OPENROUTER_BASE_URL` previewed unredacted with an `invalid base URL` warning, mirroring the bob base-URL diagnostic).
- **OpenAI-compatible streaming transport opt-in:** `pnpm exec vitest run test/openai-compatible-streaming.test.ts` (`OPENWIKI_OPENAI_COMPATIBLE_STREAMING` gates `streaming: true` for the `openai-compatible` provider only, never leaking onto the plain `openai` provider; the streaming transport surfaces the roleless first SSE delta that `coerceRepositoryWorkerModelResponse` coerces).
- **OpenAI-compatible Responses API opt-in:** `pnpm exec vitest run test/openai-compatible-responses.test.ts` (`OPENWIKI_OPENAI_COMPATIBLE_USE_RESPONSES_API` switches `useResponsesApi` from the default `false` to `true` for the `openai-compatible` provider).
- **Ink components (expanded suite):** `pnpm exec vitest run test/cli/components/` (the shared primitives, the first-run telemetry notice, the header, the status/help/dry-run/error/auth panels, the run view, the Markdown renderer, and the interactive wiki-workspace manager), or scope by file — e.g. `pnpm exec vitest run test/cli/components/wiki-workspace-manager.test.tsx` for the workspace-selection keyboard flow, `test/cli/components/first-run-notice.test.tsx` for the telemetry-notice wrapper/width, `test/cli/components/header.test.tsx` for the compact header wordmark/provider/model, `test/cli/components/panels.test.tsx` for the status/help/dry-run/error views, `test/cli/components/run-view.test.tsx` for the ingestion summary and run view, or `test/cli/components/markdown.test.tsx` for the `MarkdownText`/`getTokenChildren`/`renderPlainTable` renderer.
- **Mistral API-key redaction:** `pnpm exec vitest run test/agent/redaction.test.ts -t "redacts the exact value of MISTRAL_API_KEY when set"` (`sanitizeDiagnosticText` replaces the secret with `[REDACTED:MISTRAL_API_KEY]`).
- **Mistral setup-wizard provider article:** `pnpm exec vitest run test/setup/credentials/steps.test.ts -t "orderedSetupSteps"` (the `mistral` provider's `provider` → `api-key` → `model` → `langsmith` step order).
- **Wiki internal-link validator (dogfood):** `pnpm exec vitest run test/agent/wiki-link-validator-dogfood.test.ts` (checks the checked-in `openwiki/` tree passes validation) or `pnpm exec vitest run test/agent/wiki-link-validator.test.ts` (scoped unit cases: valid relative links, repo-root-absolute flags, stamp/strip helpers, reserved-file skipping, output-mode scoping).
- **Wiki link normalizer:** `pnpm exec vitest run test/agent/wiki-link-normalizer.test.ts` (repo-root-absolute link rewriting to repository-relative paths, anchor/self-link preservation, single-edit idempotency, failed-rewrite reporting, and the normalize-then-validate flow).
- **Wiki translation middleware:** `pnpm exec vitest run test/agent/translation-middleware.test.ts` (resolveTranslationPlan switching/sweep rules, beforeAgent full-pass translation, pending-marker retry on model failure/output-limit truncation, per-page failure isolation, and array/structured content flattening).
- **CLI error diagnostics (`--debug`):** `pnpm exec vitest run test/cli/diagnostics/error-diagnostics.test.ts` (stack extraction/redaction/truncation, HTTP status, OpenRouter metadata, `previous_errors` cap).
- **Env parsing/formatting:** `pnpm exec vitest run test/config/env.test.ts` (double-quoted unescaping, carriage returns, Windows-path regression, the OpenAI-compatible Entra auth round-trip, `MANAGED_ENV_KEYS` membership including `OPENAI_COMPATIBLE_AUTH`/`OPENAI_COMPATIBLE_ENTRA_SCOPE`, `OPENWIKI_PAGE_CONCURRENCY`, `BOB_BASE_URL`, `MISTRAL_BASE_URL`, `OPENROUTER_BASE_URL`, and the hosted OpenAI-compatible base URLs).
- **Provider constants (incl. page-concurrency and Bob/Copilot/OpenRouter base-URL overrides):** `pnpm exec vitest run test/config/constants.test.ts` (model-id validation, provider resolution, `resolvePageConcurrency`, `resolveProviderBaseUrl` defaults/overrides for bob/baseten/fireworks/nvidia/copilot/openrouter, retry/max-token/stream-timeout/reasoning surfaces).
- **LEDGER eval harness:** `pnpm exec vitest run evals/ledger` (the offline Vitest suite for the LEDGER source; run `pnpm run eval:ledger:typecheck` for its isolated tsconfig typecheck). These sit outside the application `test/` tree and `pnpm test` gate — see [Evaluation Systems](../testing/evals.md).
- **DeepSWE eval harness:** `python -m unittest discover -s evals/deepswe/tests -p 'test_*.py'` inside the pinned Harbor environment (no npm/Vitest entry point; see [Evaluation Systems](../testing/evals.md)).

Because tests import `src/` directly, a focused Vitest run does not require a
prior `pnpm build`. Reserve the full `pnpm test` (typecheck + build + coverage)
for confirming the change end-to-end.

### Preserve complete failure output

When a scoped run fails, capture the **entire** Vitest failure block — the failed
test name, the full assertion diff (expected vs. received), and the complete stack
trace — not a summarized line. The diff and stack are what let a reviewer or
follow-up run locate the regression. Do not truncate an assertion diff or drop
stack frames when reporting a failure.

## End-to-end and gated tests

Most of the suite is offline unit and integration tests. A small number of files
are named `*.e2e.test.ts` (for example
`test/agent/gemini-enterprise-claude.e2e.test.ts`) and exercise a real vendor SDK
path rather than a mock — that test drives the real Anthropic Vertex SDK plus the
real Mermaid DOM shim to guard the browser-guard workaround, using a throwaway
offline credentials file so no real token or network request is involved. These
still run in the default suite; they are named to signal that they cross an
integration boundary rather than testing a unit in isolation.
