---
type: workflow
title: Repository Generation Lifecycle
description: How OpenWiki drives resumable repository wiki generation through the six durable operations begin, submit_plan, next_page, inspect_page_claims, submit_page, and finish, backed by an ordered PageJob queue in openwiki/.run.json with source-fingerprint invalidation, sparse Claim reconciliation, skipped-page handling, worker tool-call recovery, transcript bounding, and optional parallel page workers.
tags:
  [
    repository-generation,
    lifecycle,
    resumable,
    page-jobs,
    run-state,
    source-fingerprint,
    claims,
    parallel-workers,
    worker-recovery,
    transcript-bounding,
  ]
sources:
  - id: openwiki-source-8b316b2a9d744597bffd9c56
    resource: repo://src/agent/repository-prompts.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-69abc6f0f641147820a274bc
    resource: repo://src/agent/utils.ts
  - id: openwiki-source-0a92e09462f540e5e005c7e4
    resource: repo://src/agent/wiki-link-validator.ts
  - id: openwiki-source-9697823032111d36e2d4caa9
    resource: repo://src/agent/wiki-replacement.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-ed90c6fa13119927ecd82845
    resource: repo://src/generation/errors.ts
  - id: openwiki-source-1197594de038075f3570340c
    resource: repo://src/generation/page-jobs.ts
  - id: openwiki-source-674d6e5badef7368ab04f064
    resource: repo://src/generation/page-manifest.ts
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
  - id: openwiki-source-5835357b69a5869be210533b
    resource: repo://src/okf/index-sync.ts
  - id: openwiki-source-349c953869b025f9d4935470
    resource: repo://src/platform/language.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
  - id: openwiki-source-ec5a58d1a89689ead79b8150
    resource: repo://test/agent/repository-runner.test.ts
  - id: openwiki-source-dc16b63edff640369faec755
    resource: repo://test/agent/repository-worker-recovery.test.ts
  - id: openwiki-source-77febf5d49f26cc2405db8dd
    resource: repo://test/generation/repository-run.test.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
---

# Repository Generation Lifecycle

Repository generation is a resumable, checkpointed workflow that turns a Git
repository into a grounded OpenWiki. It is expressed as a small transport-neutral
core in `src/generation/` that owns durable state, and two thin drivers — a
native agent runner and a host/MCP adapter — that call the same six operations.
The core is the source of truth for ordering, durability, and failure semantics;
the drivers only supply models, prompts, and transport.

## The six-operation lifecycle

The whole workflow is six operations, each a function in
`src/generation/repository-run.ts`:

- `beginRepositoryRun` — start a fresh durable run or reconstruct an interrupted
  one, or prove that a clean update needs no work.
- `submitRepositoryPlan` — validate, normalize, and durably install the ordered
  page queue, moving the run from `planning` to `generating`.
- `nextRepositoryPage` — read the first pending job without reserving or mutating
  it, or report queue completion.
- `inspectRepositoryPageClaims` — on-demand, return the current pending page's
  complete Claim set without opaque evidence versions. This is the only
  non-mutating lifecycle operation; normal focused updates do not need it because
  `next_page` already surfaces issue Claims and issue-free Claims are retained
  automatically. A worker calls it only before intentionally revising or removing
  otherwise-current content, so it can reuse the owning Claim ids.
- `submitRepositoryPage` — repair the page's front matter, reconcile the page's
  sparse Claim decisions, persist and prove the page's Claims durable, then mark
  that job complete.
- `finishRepositoryRun` — run deterministic deletion, indexing, provenance,
  Claims finalization, and metadata persistence, then remove the checkpoint.

The host adapter surfaces these under stable protocol names
(`openwiki_begin`, `openwiki_submit_plan`, `openwiki_next_page`,
`openwiki_inspect_page_claims`, `openwiki_submit_page`, `openwiki_finish`).
`inspectRepositoryPageClaims` is restricted to the current pending job: any other
job id is rejected with `invalid_state`, so a worker can never inspect a page it
does not own.

```mermaid
stateDiagram-v2
    [*] --> planning: begin fresh or resume
    planning --> planning: source drift clears plan
    planning --> generating: submit_plan installs queue
    generating --> generating: next_page then submit_page per job
    generating --> skipped: worker fails or exits without submit_page
    skipped --> pending: resume resets skipped jobs
    generating --> done: finish after every job complete or skipped
    planning --> noop: clean update preflight
    noop --> [*]
    done --> [*]
```

Lifecycle phases and per-job status transitions of one repository-generation run.
A `skipped` job is not a terminal run state — resume resets it to `pending`.
Source drift during finish finalizes the wiki and records a later update due rather than resetting to planning.
`inspect_page_claims` is an on-demand read inside `generating` and does not
appear here because it changes no phase or job status.

## Durable run state: openwiki/.run.json

A run's entire resumable state lives in a single JSON checkpoint,
`openwiki/.run.json`, whose basename and schema version are fixed constants. The
checkpoint carries the run's identity (`runId`, `mode`, `phase`), resolved
language, the pre-run page inventory (`initialPages`), the source fingerprint,
planning context, the stable actor, prior successful metadata, a pre-run content
snapshot, serialized wiki-preparation state, and — once installed — the ordered
`plan`.

### Configurable wiki directory

The checkpoint path, the page manifest, and the Claims sidecar are all scoped to
one configurable repository wiki directory. `beginRepositoryRun` receives a
`RepositoryWikiLocation` (a directory plus resolved root and source).
`RepositoryWikiPaths` provides the canonical page-path policy for that
directory — its `canonicalRoot` (for example `/openwiki`), the invariant
`quickstartPage` and `instructionsPage` paths, and the
`normalizePage`/`normalizePath`/`contains` operations that every layer of the
lifecycle shares. The run-state checkpoint path is resolved beneath that
directory (`repositoryRunStatePath` joins `resolveRepositoryWikiRoot(root,
directory)` with the fixed `.run.json` basename), so two runs in different wiki
directories keep independent checkpoints. The page manifest and Claims sidecar
are likewise rooted in the configured directory, and the Zod checkpoint schema
asserts every persisted page identity is canonical and below the wiki root
(`assertRepositoryRunStatePaths`).

Because plan validation uses `wikiPaths`, `createRepositoryPlan` enforces the
mode-specific quickstart rules against the configured directory's
`quickstartPage`: an init plan must include it, it can never be deleted, and the
queue is sorted with that page last. The same `wikiPaths` threads into every
prompt (`createRepositoryPlannerPrompt` and `createRepositoryPagePrompt` inject
the directory's `canonicalRoot` and `quickstartPage`), the source snapshot (which
excludes the configured wiki root from the fingerprint), the docs-only backend
(which confines writes to the wiki tree), and the host adapter (which validates
`wikiDirectory` and routes the begin view through `toHostActiveBeginView`).
`begin` also records the resolved `wikiDirectory` in every begin view so later
operations know the authoritative root.

The checkpoint is loaded and schema-validated on read; a malformed checkpoint
raises `invalid_state` rather than being silently discarded, so resumable work is
never thrown away by accident. Writes are atomic: state is written to a
per-process temporary file with an exclusive-create flag and then renamed over
the target. The checkpoint is removed idempotently only after successful
completion or an init rollback.

The in-memory `ActiveRepositoryRun` is only advanced after the next durable state
is written; every mutating operation writes `openwiki/.run.json` first and
replaces `run.state` afterward, so a crash never leaves memory ahead of disk.

## The durable ordered page queue

`submitRepositoryPlan` turns a proposed plan into a normalized `RepositoryRunPlan`
via `createRepositoryPlan`. Normalization canonicalizes and deduplicates page
paths, rejects reserved working pages, forbids a page being both generated and
deleted, and enforces mode-specific shape rules — init plans may not delete pages
and must include `/openwiki/quickstart.md`, and `/openwiki/quickstart.md` can
never be deleted. Each page becomes a `PageJob` with a fresh UUID `id` and
`status: "pending"`.

For update runs, the plan is augmented with jobs the planner omitted.
`addRequiredRewriteJobs` always inserts rewrite jobs for pages that must change
language. Claim-issue reconciliation is conditional on the planner's
`deferUnplannedClaimIssues` flag (an update-only option; `init` rejects it):

- When `deferUnplannedClaimIssues` is false (the default),
  `addRequiredClaimIssueJobs` inserts a reconciliation job for every page with
  unresolved grounding issues that the planner neither generated nor deleted.
- When `deferUnplannedClaimIssues` is true, those unplanned Claim-issue jobs are
  _not_ added to the queue. Instead `createRepositoryPlan` records the affected
  page paths in `deferredClaimPages` — the issue pages filtered to those neither
  generated nor deleted — so a focused update can leave stale-Claim pages for a
  later full update rather than forcing the planner to enumerate them.

`deferredClaimPages` is an optional string array persisted on the plan and
schema-validated in the run-state checkpoint. The queue is then deterministically
sorted by code-unit path order, with `/openwiki/quickstart.md` placed last so the
navigation page is generated after the domain pages it routes to.

The installed plan is the run's persisted ordered queue: jobs are consumed in
order, and completion is tracked per job. A duplicated `submit_plan` is tolerated
only if it describes the same semantic plan (compared while ignoring generated
job IDs and progress, but _including_ `deferredClaimPages`); a different plan
against an already-installed queue is rejected with `invalid_state`.

## Page completion is the durability boundary

`nextRepositoryPage` returns the first `pending` job enriched with the context a
worker needs to decide its work, but it does not reserve or mutate anything, so
it is safe to call repeatedly. The job carries `mode`, `existing` (whether the
target page already exists on disk), `existingClaimCount` (the page's current
Claim count), and `claimsRequiringAttention` — only the Claims that currently
carry a grounding issue. Issue-free Claims are intentionally _not_ returned here;
they are retained deterministically on submit, so a focused update never needs to
repeat them. When a worker must see the full set (to revise or remove
otherwise-current content), it calls `inspectRepositoryPageClaims` on demand. A
queue whose only remaining jobs are `complete` or `skipped` reports
`status: "complete"`.

`submitRepositoryPage` is where a page becomes durable, and it is strict about
ordering: only the current pending job may be submitted, an already-complete job
is idempotently acknowledged, and an unknown job id is `not_found`. Before
recording completion it requires the page's Markdown to be present and readable,
then deterministically repairs its front matter via `repairPersistedFile` (using
the run's resolved concept-type label) and rejects with `invalid_input` if the
repair cannot produce valid front matter. It then reconciles the page's sparse
Claim decisions into the process-local Claims session via `reconcilePageClaims`,
finalizes (persists) that Claim state while excluding other pending pages owned
by concurrent workers _and_ `deferredClaimPages` (so a concurrent or deferred
page's transient bytes are never stamped), proves durability via
`assertPageClaimsDurable`, records the page completion in the manifest, and only
then writes a new checkpoint marking the job `complete`. Persisting the page's
Claims _before_ marking the job complete is what makes each page a self-contained
durability unit: a checkpoint whose job is `complete` is sufficient proof that the
page's Markdown and Claim sidecar agree.

`assertPageClaimsDurable` checks that a sidecar was persisted, that its page
version matches the current Markdown bytes, that a verification event was
projected into the page front matter, and that every expected Claim's statement
and evidence set match exactly. Because per-job completion is persisted, page
completion is the workflow's durability boundary and recovery unit: once the run
state is durable, already-completed pages are the recovery mechanism. An
interrupted run resumes by simply replaying `next_page`/`submit_page` for the
remaining pending jobs rather than restarting the whole wiki.

## Sparse Claim reconciliation on submit

`reconcilePageClaims` treats the worker's payload as **sparse** Claim decisions,
not a complete replacement set. Existing issue-free Claims omitted from every
field are confirmed automatically — the model never repeats their statements or
evidence. The three explicit fields are:

- `confirmedClaimIds` — existing Claims rechecked and retained without content
  edits.
- `claims` — revised existing Claims (carrying their `id`) and genuinely new
  Claims (without an `id`). A proposal whose `id` matches an existing Claim
  updates it when content changed, or confirms it when statement and evidence are
  unchanged. A proposal without an `id` that exactly matches an existing Claim
  confirms that Claim; otherwise it is added.
- `retractedClaimIds` — existing Claims explicitly removed.

A Claim that currently carries a stale or unresolved issue _must_ be named by one
of the three fields; if it is omitted, reconciliation rejects with
`invalid_input` so required grounding work cannot be skipped silently. Duplicate
proposed Claims, ids not owned by the page, conflicting decisions on the same id,
and proposals lacking evidence resources are all rejected as `invalid_input`.
Retraction is delete-like and idempotent: retraction of an id that is already
absent (for example, after a retry whose first submission reached durable
persistence) is tolerated, while unknown update/confirm ids remain strict. A
completed factual page must retain or establish at least one material Claim, so a
payload that would empty the page is rejected. This is why callers should reuse
ids for unchanged or revised Claims and omit ids only for genuinely new ones.

## Skipped pages: failing workers without losing progress

Not every page worker succeeds. A worker may throw a recoverable error, or it may
exit cleanly without ever calling `submit_page` (for example, because the model
stopped early). The lifecycle never lets such a worker leave partial Markdown or
Claims behind, and it never blocks the run from finishing — instead it marks the
job `skipped` and restores the page, deferring that page to a future run.

### Per-job status

A `PageJobStatus` is one of `pending`, `skipped`, or `complete`. `skipped` is a
third durable per-job status, distinct from `complete`, that records "this page
was attempted, failed or abandoned, and was rolled back to its pre-worker state."

### Retry before skip

`runPageAgent` captures a single `RepositoryPageSnapshot` before any model work,
then loops up to `PAGE_WORKER_ATTEMPT_LIMIT` (2) times. Each iteration runs one
fresh bounded worker via `runPageWorkerAttempt`. If an attempt returns
`submitted`, the page is done and the loop returns immediately. If an attempt
returns `skipped` and it is not the last attempt and the failure was not a
provider rate limit, the runner restores the page to its pre-worker snapshot via
`restoreRepositoryPage` — which writes back the snapshot Markdown (or deletes the
page if none existed) and restores the Claims sidecar, but does not write a
checkpoint or change the job status — so both attempts start from identical
state. A rate-limit failure breaks the loop immediately rather than retrying at
once, so the provider can recover. Only after the loop is exhausted does
`runPageAgent` call `skipRepositoryPage`, which durably marks the job `skipped`
and writes the checkpoint, then emits a deferred-page warning.

```mermaid
flowchart TD
    Start([runPageAgent]) --> Snap[captureRepositoryPageSnapshot once]
    Snap --> Loop{attempt less than or equal to 2}
    Loop -- yes --> Attempt[runPageWorkerAttempt fresh worker]
    Attempt --> Check{outcome}
    Check -- submitted --> Done([return submitted])
    Check -- skipped --> RL{rate limit or last attempt}
    RL -- no, retryable --> Restore[restoreRepositoryPage to snapshot]
    Restore --> Loop
    RL -- yes, give up --> Skip[skipRepositoryPage with snapshot]
    Skip --> Warn[emit deferred page warning]
    Warn --> Ret([return skipped])
    Loop -- no --> Skip
```

`runPageAgent` retry-before-skip control flow. A single snapshot is captured
once; `restoreRepositoryPage` resets the page between attempts without touching
the checkpoint; `skipRepositoryPage` is called only after every attempt is
exhausted.

The test "retries a failed page worker once before completing the page" verifies
the recovery path: `pageRestoreCalls` is 1 (the between-attempts restore),
`restoreCalls` (skip) is 0, and both pages end `complete`. The test "skips a page
worker that fails every attempt and continues the queue" verifies the skip path:
`pageRestoreCalls` is 1, `restoreCalls` is 1, and the failed page is `skipped`
while its sibling completes. The test "retries once when a worker exits without
submitting and completes the page" verifies the clean-exit retry path: the first
page gets two workers (attempt plus retry), the deferred-page warning is never
emitted, and both pages end `complete`.

### Four failure modes per attempt

Inside each `runPageWorkerAttempt`, four failure modes preserve the per-job
durability guarantee differently:

1. **Non-fatal pre-submit error** — the worker throws a recoverable error before
   calling `submit_page`. The catch block returns a `skipped` outcome carrying
   the error, which the retry loop may recover from on the next attempt.
2. **Exit without submit** — the worker returns cleanly without ever calling
   `submit_page` (for example, because the model stopped early). The post-try
   guard returns a `skipped` outcome, same as above.
3. **Fatal pre-submit error** — a fatal submission failure (an error from
   `submitRepositoryPage` that is not a correctable `invalid_input`) sets
   `fatalSubmissionFailure` and is rethrown, because it signals a
   durable-invariant violation the worker cannot correct. `submit_page`
   rejections with `invalid_input` are by design returned to the worker as
   failed tool results so its loop stays active; only a non-`invalid_input`
   failure triggers a rethrow. A rethrown fatal error propagates past
   `runPageAgent` to `runWorkerLoop`, which records it in `pool.fatal`.
4. **Post-submit failure (durability guarantee)** — a worker that throws after
   `submit_page` succeeds does NOT get rolled back. The `submitted` flag is set
   before `submitRepositoryPage` returns, so the catch block checks
   `if (submitted) return { status: "submitted" };` and the post-try guard does
   the same — neither returns a `skipped` outcome, and the page stays durably
   complete. The page is already a self-contained durability unit: its Claims
   were persisted and proven durable by `assertPageClaimsDurable` before the job
   was marked `complete`, so a later failure cannot undo that durability. The
   test "keeps a durably completed page after a later worker failure" (the
   `pageWorkerPostSubmitFailures` harness field) verifies that `restoreCalls`
   stays zero and the page's status remains `complete`.

### Snapshot capture, skip, and restore

Before any model-owned work runs, the runner captures a `RepositoryPageSnapshot`
via `captureRepositoryPageSnapshot`, which records the current pending job id, the
page path, the pre-worker Markdown (or `null` if the page does not yet exist),
and the page's existing Claims sidecar (or `null`). Snapshotting is itself
strict: only the current pending job may be snapshotted, and the page must be
text (a snapshot of a non-text page rejects with `invalid_state`).

Two functions restore from that snapshot. `restoreRepositoryPage` rolls the
Markdown and Claims sidecar back to the snapshot — `restoreRepositoryPageMarkdown`
writes back the snapshot Markdown, or deletes the page if the snapshot had none,
and the store writes back or deletes the Claims sidecar — but it leaves the
pending checkpoint and run metadata untouched. It is the between-attempts reset
inside `runPageAgent`. When the page is finally given up on, `skipRepositoryPage`
calls `restoreRepositoryPage` and then rebuilds a fresh process-local Claims
runtime from durable state, writes `interrupted` last-update metadata, and writes
a new checkpoint marking the job `skipped` without advancing the queue. The
restore, Claims rebuild, and checkpoint write all run under the `withRunMutation`
lock so a concurrent worker's submission is fully durable before the shared
Claims session is rebuilt from disk. `nextRepositoryPage` then sees the next
`pending` job, so the run continues with the remaining pages.

### Tolerant not-found handling on restore and deletion

Rollback and planned deletion tolerate a "not found" backend error so a missing
page never aborts the run. `restoreRepositoryPageMarkdown` deletes the page when
the snapshot Markdown is `null`; if the backend reports that the file is already
absent, that error is swallowed rather than thrown. `isNotFoundBackendError`
recognizes the canonical `"file_not_found"` error code, the human-readable
`"Error: File '...' not found"` string that DeepAgents filesystem backends return
(issue #765), and the Node `ENOENT` code that filesystem backends surface when a
file or its parent directory is missing (issue #871) — for example
`"Error deleting '...': ENOENT: no such file or directory, lstat '...'"`. The
`ENOENT_ERROR_PATTERN` is anchored to the start of the message or right after a
`'<path>':` prefix so a page whose name contains "enoent" never matches. With
this, rolling back a worker that never wrote its page — or whose parent
directory was never created — succeeds. The same tolerance applies to
`applyAbandonedGeneratedPageDeletions` (pages left over by a superseded plan)
and `applyPlannedDeletions` (explicit deletions in the plan): a not-found error
during either deletion is ignored, while any other backend error rejects with
`invalid_state`. `captureRepositoryPageSnapshot` is likewise tolerant: a read
error that is a not-found or file-not-found error is swallowed (the snapshot
records `markdown: null`) rather than failing the snapshot.

### finish with skipped pages

`finishRepositoryRun` refuses to run while any job is `pending` (a `skipped` job
is allowed). The native runner collects every `RepositoryPageSnapshot` produced by
its page loop and passes them to `finishRepositoryRun` as `skippedPageSnapshots`.
Finish validates that the snapshots exactly cover the `skipped` jobs — the counts
must match and every snapshot's path must match its job's path — and rejects with
`invalid_state` otherwise.

After deleting abandoned pages, applying planned deletions, reconciling sidecars,
and finalizing wiki artifacts, finish restores each skipped page's Markdown from
its snapshot, so the finalized wiki reflects the pre-worker page rather than
partial worker output. It then finalizes Claims while excluding the `skippedPages`
set — the union of formally skipped job paths and `deferredClaimPages` — and runs
the whole-repository durability proof excluding that same set, so a skipped or
deferred-claim page is never required to have durable Claims. Deferred-claim pages
are also excluded from producer-actor restamping: because `skippedPages` feeds
both the Claims-finalization exclusion and the `preserveSourcePages` computation,
a deferred page retains its prior source checkpoint and prior coverage rather
than being restamped with this run's baseline. If at least one page was skipped
or source changed during the finish window, finish writes `interrupted`
metadata instead of `complete` metadata, and then removes `openwiki/.run.json`
last as usual. The run therefore completes deterministically, but the persisted
`interrupted` status tells a later `begin` that work remains.

### Restamping only pages the run regenerated

Finish does not restamp every surviving page with the run's own source checkpoint.
Before finalization it reads the page manifest and builds `producerActorsByPage`
keyed by the pages whose manifest entry records `completedRunId === run.state.runId`
— that is, only the pages this run actually (re)completed. After Claims finalization
and the whole-run durability proof, finish partitions the surviving page inventory
into three sets:

- **Regenerated pages** (`producerActorsByPage` keys) are restamped with this run's
  source checkpoint — they earned new coverage by completing a job.
- **Skipped and deferred-claim pages** are excluded from the
  `producerActorsByPage`/regenerated set via `skippedPages`; skipped pages are
  restored from their snapshots and deferred-claim pages keep their prior
  content, so like other excluded pages neither is required to carry durable
  Claims and both keep their prior coverage.
- **Untouched pages** — pages outside this run's plan, or already durable from an
  earlier run — keep their prior source checkpoint via `preserveSourcePages`, so a
  disjoint run that touched an unrelated page never advances a neighbor's baseline.

`replaceRepositoryPageManifest` receives the run checkpoint for regenerated pages,
the `skippedPages` set, and the `preserveSourcePages` set. For a preserved-source
page it re-proves the final Markdown/Claims pair: if deterministic finalization
rewrote code-owned metadata (for example, repaired a broken internal link) the entry
refreshes its `pageVersion` to match the final durable bytes while keeping the prior
`gitHead` and `sourceFingerprint`; if nothing changed the exact prior entry is
retained. This is why a later `begin` sees the correct per-page update window: a
page a run did not regenerate is not advanced to this run's baseline, so a
subsequent update only re-evaluates it against its own prior checkpoint.

### Resume resets skipped jobs to pending

Because `skipped` is not terminal, resume treats it as work to retry. When
`begin` resumes a run whose plan contains any `skipped` job, it resets every
`skipped` job back to `pending` (`resetSkippedPages`) before reconstructing the
run. The reset is persisted as part of resume's state write, so a crash between
resume and the first `next_page` still leaves the job retryable. The next
`nextRepositoryPage` then returns that job as the current pending work, and the
runner re-runs a fresh worker for it.

## begin: fresh run, resume, and clean-update no-op

`beginRepositoryRun` resolves the requested language via `resolveLanguage`
_before anything else_, and an unrecognized language (a malformed tag or a
recognized-but-unregistered one such as `Korean`) is rejected with an
`invalid_input` `RepositoryRunError` before the repository is touched or any run
state is created. This happens first because falling back to English would
persist the wrong language in run state, and resume refuses to change a started
run's language — so a typo could never be corrected without deleting OpenWiki's
own state files. Both the native runner and the host adapter reach `begin` with
an unvalidated language string, so this gate is the single point that protects
both entry points.

After the language gate, `begin` ensures code-mode repository setup, then reads
`openwiki/.run.json`. If a checkpoint exists, it resumes; otherwise it starts
fresh.

For a fresh **update**, Claims preflight runs before Git-status no-op detection:
`begin` returns a `noop` view only when the working tree is clean, there are
zero grounding issues, _and_ every existing page has complete baseline coverage
in the page manifest — so a clean Git status alone cannot hide stale grounding
state or partial prior-run page coverage.

For a fresh **init**, the existing wiki is first replaced with a blank target via
a recoverable transaction that backs up `openwiki/`, preserves user-owned
`INSTRUCTIONS.md`, and installs SIGINT/SIGTERM handlers that restore the backup on
cancellation. Writing the checkpoint and the `interrupted` metadata is the
durability point; only after both are durable is the init backup committed, so
from then on partial pages — not the backup — are the recovery mechanism. If the
fresh path fails before commit, an init rollback removes any written state and
restores the previous wiki, while a failed update never deletes a successfully
written checkpoint.

### Layout preservation

A fresh run may lock the existing page layout so a repeat run with unchanged
inputs keeps the prior wiki paths. `resolvePreserveLayout` reads
`OPENWIKI_PRESERVE_LAYOUT` (which must be `true` or `false`); when it is `true`,
or when the prior run's `layoutFingerprint` is unchanged, `begin` records a
`pageLayout` on the run state whose `paths` are the surviving non-working pages
plus the configured `quickstartPage`, and marks it `forced` only when
`OPENWIKI_PRESERVE_LAYOUT=true`. The planner prompt then carries a locked-layout
directive (from the begin view's `lockedPagePaths`) that pins the planner to
those existing paths and forbids adding, moving, renaming, or deleting pages.
`createRepositoryPlan` enforces that directive: with `lockedPagePaths` it
rejects any deletions, any `pages`/`relatedPages` outside the allowed set, and
(init only) any locked path the planner omitted. On resume, a non-forced
`pageLayout` whose layout fingerprint has drifted is dropped, so a source change
frees the planner to re-architect; a `forced` layout survives drift because the
operator asked for it explicitly. `OPENWIKI_PRESERVE_LAYOUT=true` therefore keeps
paths even as the repository changes.

Resume validates that the caller owns the durable run: a mode mismatch raises
`conflict`, and a requested language change is refused with `conflict` by
`requireResolvedLanguage`, which compares the resolved language against the
checkpoint's `state.language`. A different producer actor is _not_ a conflict —
resume carries the new actor forward along with the caller's current
`metadataModel` and planning context, so work can continue across producers
(everything except the original producer identity is updated). Because the
language gate ran first, an unrecognized resume language is already rejected at
the top of `begin`, so the interrupted run is never mutated by a typo.

## Resume on the same checkout and source-fingerprint invalidation

`createRepositorySourceSnapshot` (wrapped by `createRepositorySourceFingerprint`)
hashes every model-visible repository source input for the active plan — Git
HEAD, tracked and untracked source files, and porcelain status — while
excluding generated OpenWiki state and ignored paths. Git, stat, symlink, and
read failures reject, because the fingerprint is a correctness gate rather than
a hint.

The fingerprint makes resume safe only on the same checkout. When `begin` resumes
and the current fingerprint differs from the checkpoint's, the whole plan is
invalidated: the phase is reset to `planning`, the new fingerprint is stored, and
`plan` is deleted from the state. Plan absence — not fingerprint equality — is the
durable signal that new planning context may replace the prior context. Skipped
jobs are reset to pending before this drift check, but a source change always
wins: when source has drifted the plan is deleted regardless of skipped status.

`finishRepositoryRun` guards the same drift at both ends of its deterministic
window: it re-checks the fingerprint before doing any finalization and again
after Claims are finalized, closing the check/use race so source cannot change
midway. When source has drifted, finish does **not** raise a conflict or reset
the plan. It persists `interrupted` metadata (so a later `begin` sees work
remains), removes `openwiki/.run.json`, and returns `sourceChanged: true` so the
caller can inform the user that a later update reconciles the drift.

## finish: deterministic finalization

`finishRepositoryRun` refuses to run while any job is still `pending` (skipped
jobs are permitted and handled as above). Once the queue has no pending work, it
checks the source fingerprint before and after finalization to close the
check/use race. It then deletes pages abandoned by a superseded plan (never
touching `initialPages`), applies the plan's explicit deletions, reconciles
Claims sidecars for deleted pages, finalizes wiki artifacts (indexes and
provenance), restores any skipped pages, finalizes Claims (excluding the
`skippedPages` union of skipped job paths and `deferredClaimPages`), and proves
the whole repository has no orphaned or partially durable Claims via
`assertRepositoryClaimsDurable` (excluding that same union).
During the deterministic index-sync pass finish also captures a
`WikiFrontmatterReport` — which pages still carry code-derived
`openwiki_generated: true` front matter and which indexed pages have no usable
`description`. It then rebuilds the page manifest so that only pages this run
actually regenerated are restamped with this run's source checkpoint, while
skipped, deferred-claim, and untouched pages retain their prior checkpoint via
`preserveSourcePages` (a deterministic-finalization rewrite still refreshes
`pageVersion`). It then persists completion metadata — `interrupted` when any
page was skipped or source changed during the finish window, otherwise
`complete` — and, last of all, removes `openwiki/.run.json`. The checkpoint is
deleted last on purpose: every earlier failure leaves the run resumable so
`begin` can reconstruct and retry.

### Page-relative link normalization

Page workers link by repository-root path: the page-worker prompt tells them to
write links like `[Repository runner](/src/agent/repository-runner.ts)` and
`[Model Providers](/openwiki/concepts/model-providers.md)`. Deterministic
finalization converts those absolute wiki links into paths relative to each
page, at any folder depth. The wiki-link normalizer (`normalizePageLinks` in
`src/agent/wiki-link-validator.ts`) extracts every Markdown link, resolves
absolute in-wiki destinations (stripping a `repo://` scheme), computes
`path.posix.relative(directory, target)` from the page's own directory, and
rewrites the destination in place. A link from `/openwiki/workflows/x.md` to
`/openwiki/concepts/model-providers.md` becomes `../concepts/model-providers.md`.
External links and already-relative destinations are left unchanged. This runs
during the finalization pass, so the on-disk wiki the run persists uses
page-relative links regardless of how deeply the worker nested the page.

After the checkpoint is removed, finish emits the captured frontmatter report
as a non-fatal `text` event (when an `onEvent` consumer was supplied) listing
the affected pages, using the same operator-visible channel as the
source-changed notice. The report only describes metadata quality the
deterministic pass leaves as-is by design; it never changes what the run
persisted.

## One lifecycle, two drivers

Both entrypoints drive the identical durable core.

The **native runner** (`runNativeRepositoryGeneration`) begins the run with a
stable OpenWiki producer actor, then loops: it runs a bounded planning agent when
the phase is `planning`, runs every remaining page job via
`runPendingPageAgents` (up to `pageConcurrency` fresh non-delegating workers at
once, each bounded to writing only its assigned page and calling `submit_page`,
with `inspect_claims` available on demand), and then calls `finish`, forwarding
its own `onEvent` consumer so finish can surface frontmatter-quality signals.
When `finish` reports `sourceChanged: true`, the runner emits a user-facing
message explaining that the wiki was finalized without advancing the source
checkpoint and a later `--update` will reconcile the drift. Workers reuse the
supplied model but keep no repository-generation state beyond the durable core.

The **host integration** (`HostSessionManager`) exposes the same six operations
as the OpenWiki MCP tools, including `openwiki_inspect_page_claims`. It holds one
active `ActiveRepositoryRun`, requires the caller's `runId` to match before every
operation, serializes operations with a single-operation guard, and maps
lifecycle `RepositoryRunError` codes onto stable host-integration errors.
`submitPlan` passes the host's `pages`, `deletePages`, and the update-only
`deferUnplannedClaimIssues` flag straight through to `submitRepositoryPlan`, so a
host-driven update may defer unplanned Claim-issue pages exactly as the native
runner does. Because both drivers call `beginRepositoryRun`,
`submitRepositoryPlan`, `nextRepositoryPage`, `inspectRepositoryPageClaims`,
`submitRepositoryPage`, and `finishRepositoryRun`, they share the exact same
ordering, durability boundary, and source-fingerprint invalidation semantics. The host adapter does not, however,
participate in skipped-page handling: it calls `finishRepositoryRun` without
`skippedPageSnapshots`, so a skipped job in a host-driven run makes finish report
the missing-snapshot `invalid_state` unless the host supplies snapshots itself.

### Host begin view capping

A host transport (MCP) cannot stream arbitrarily large begin views to a model the
way the in-process native runner can. The adapter therefore routes every active
begin view through `toHostActiveBeginView` (in
`src/integrations/core/begin-view.ts`) before returning it. Capping keeps totals
exact while bounding only the lists a model must read:

- `changedPaths` is capped to `HOST_BEGIN_PATH_LIMIT` (200), split evenly across
  update windows (`Math.floor(200 / pageUpdateWindows.length)` per window). The
  view still carries the exact `changedPathCount` and a per-window
  `changedPathCount`, plus `changedPathsTruncated` flags (top-level and per
  window) that are true when the corresponding list was trimmed.
- `claimIssues` is capped to `HOST_BEGIN_CLAIM_ISSUE_LIMIT` (50), while the exact
  `claimIssueCount`, `claimIssuesTruncated`, and `claimIssuePages` (every page
  with a Claims issue, including pages whose issues were omitted) are preserved.

The host loses no required work from the trimming: omitted changed paths come
from its own Git, and each page's Claims come back from `openwiki_next_page`.
Planning and page jobs read the run's own durable state, not the capped view, so
the cap affects only what the model sees.

### The `tools()` block and tool descriptions

`HostSessionManager.tools()` returns the read-only retrieval tools followed by
the six generation lifecycle tools, each with a model-facing description and a
strict Zod input schema. The `openwiki_begin` description records the begin-view
capping contract: it states that long lists are capped with exact
`changedPathCount` and `claimIssueCount` totals, and gives the recovery commands
for a truncated `changedPathsTruncated` flag — `git diff --name-only
<baseGitHead>..HEAD` (not on a fullReview window), `git diff --name-only HEAD`,
and `git ls-files --others --exclude-standard`, excluding `openwiki/` and
`.openwikiignore` paths. It names `claimIssuePages` as every page with a Claims
issue, and notes that an unrecognized `language` fails the call with
`invalid_input` instead of starting a run. The other five tool descriptions
(`openwiki_submit_plan`, `openwiki_next_page`, `openwiki_inspect_page_claims`,
`openwiki_submit_page`, `openwiki_finish`) describe their operation contracts and
are unchanged across the capping work.

## Parallel page workers

The native runner drives page generation through `runPendingPageAgents`, which
runs up to `pageConcurrency` worker loops at once (default 1). Each worker still
owns exactly one page; concurrency is about how many pages are in flight, not
about splitting a single page.

### Worker pool ownership

`PageWorkerPool` is the process-local bookkeeping shared by the worker loops of
one run. Nothing in it is durable: the checkpoint only records `pending`,
`skipped`, and `complete` job statuses, and a resumed run rebuilds ownership from
scratch. The pool tracks:

- `concurrent` — whether the run was configured with more than one worker.
- `claimed` — job ids handed to a worker in this process, never offered again.
- `acquiring` — a promise that serializes job acquisition so two loops never
  select the same job. `nextRepositoryPage` selects before its first `await`, so
  concurrent calls in one tick would all see the same unclaimed head of the queue.
- `inFlight` — canonical pages currently being written, in start order.
- `size` — live worker limit; lowered after rate-limit failures, never below 1.
- `fatal` — first fatal error; once set, loops stop taking new jobs.
- `skipped` — snapshots of pages whose worker exited without submitting.

### Job acquisition

`acquireNextJob` chains each call onto the pool's `acquiring` promise so only
one loop at a time calls `nextRepositoryPage`. It passes an `exclude` set built
from the pool's `claimed` ids and the `heldBack` ids, so each call yields a
distinct pending job. When `nextRepositoryPage` returns `status: "complete"`
(no unowned pending job remains), the loop exits. A concurrent pool also
temporarily holds back the quickstart page so its task-routing map links to
pages that already exist.

### Worker start stagger

The first wave of worker starts is spread by `workerStartStaggerMs` (default
1 000 ms) so concurrent workers do not hit the provider at the same instant.
Each slot waits `slot * workerStartStaggerMs` before its first job; the delay is
ignored for a single worker (`slot === 0`).

### Rate-limit backoff

When a worker is skipped due to a provider rate-limit error (`isRateLimitError`),
the pool shrinks its live `size` by one (never below 1) and emits a user-facing
message. The remaining workers continue; the fatal-error guard ensures the run
never finalizes with pending jobs. `isRateLimitError` recognizes HTTP 429 across
providers: it checks a `status`/`statusCode` field and a numeric `code === 429`,
matches the AWS Bedrock `ThrottlingException` name (which is all a mid-stream
throttle carries) and `$metadata.httpStatusCode === 429`, matches string `code`
values and `message` text containing "429", "rate limit", or "too many
requests", and walks `cause` chains so wrapped SDK errors are recognized too.
Bedrock's token-quota message ("Too many tokens") deliberately matches no
rate-limit text, so it is treated as a page problem rather than a throttle.

### Fatal-error handling

A fatal submission error (any error from `runPageAgent` that is not a skipped
`PageAgentOutcome`) stops new work: `runWorkerLoop` records it in `pool.fatal`,
removes the in-flight page, and returns. `runPendingPageAgents` rethrows
`pool.fatal.error` before calling `finishRepositoryRun`, so the run never
finalizes with pending jobs. In-flight workers that have already submitted or
will skip are allowed to complete before the rethrow.

### Quickstart holdback

With more than one worker, `runPendingPageAgents` holds back the quickstart page
(`/openwiki/quickstart.md`) until every other page has finished, then runs a
single-worker pass for it. With one worker the queue order already places
quickstart last, so no explicit holdback is needed.

### Snapshot capture and restore

The native runner captures a `RepositoryPageSnapshot` via
`captureRepositoryPageSnapshot` before each worker attempt, recording the current
pending job id, the page path, the pre-worker Markdown (or `null` if the page
does not yet exist), and the page's existing Claims sidecar (or `null`).
Snapshotting is itself strict: only the current pending job may be snapshotted,
and the page must be text (a snapshot of a non-text page rejects with
`invalid_state`).

When a worker is skipped after exhausting its retries, the runner calls
`skipRepositoryPage` with that snapshot. `skipRepositoryPage` verifies the caller
still owns the current pending job, then restores the page exactly via
`restoreRepositoryPage` (which writes back or deletes the Markdown and Claims
sidecar), rebuilds a fresh process-local Claims runtime from durable state,
writes `interrupted` last-update metadata, and writes a new checkpoint marking
the job `skipped` without advancing the queue. The restore, Claims rebuild, and
checkpoint write run under the `withRunMutation` lock so a concurrent worker's
submission is fully durable before the shared Claims session is rebuilt from
disk. `nextRepositoryPage` then sees the next `pending` job, so the run continues
with the remaining pages.

```mermaid
sequenceDiagram
    autonumber
    participant Runner as runPendingPageAgents
    participant Pool as PageWorkerPool
    participant Worker as runWorkerLoop slot N
    participant Agent as runPageAgent
    participant Core as nextRepositoryPage and submitRepositoryPage
    Runner ->> Pool: initialize claimed, acquiring, size, inFlight
    Runner ->> Worker: runWorkerLoops starts pool.size loops
    loop until queue drained or fatal
        Worker ->> Pool: acquireNextJob serialized
        Pool ->> Core: nextRepositoryPage exclude claimed
        Core -->> Pool: pending job or complete
        Worker ->> Agent: captureRepositoryPageSnapshot then runPageAgent
        loop up to PAGE_WORKER_ATTEMPT_LIMIT
            Agent ->> Agent: runPageWorkerAttempt fresh worker
            Agent ->> Agent: boundTranscriptMessages then recovery middleware
            Agent ->> Agent: streamWorkerTools threads resolveTraceThreadId
            alt submit_page succeeds
                Agent ->> Core: submitRepositoryPage
                Core -->> Agent: complete
            else truncated or malformed tool call
                Agent ->> Agent: recovery retries up to 2 times in place
            else non-fatal error or clean exit without submit
                Agent ->> Agent: restoreRepositoryPage to snapshot if retry remains
            else fatal error
                Agent -->> Worker: rethrow sets pool.fatal
            end
        end
        alt all attempts skipped
            Agent ->> Core: skipRepositoryPage with snapshot
            Pool ->> Pool: pool.skipped.push snapshot
        end
    end
    Runner ->> Runner: rethrow pool.fatal if set
    Runner ->> Runner: finishRepositoryRun with skipped snapshots
```

One pass of `runPendingPageAgents` with a concurrent worker pool. Job
acquisition is serialized; model work runs in parallel; skip and submit mutate
shared state under the `withRunMutation` lock. Each model call first bounds the
transcript to the `OPENWIKI_MAX_INPUT_TOKENS` budget and then runs the
tool-call recovery middleware before the agent router can treat an empty turn
as finished. `runPageAgent` retries a skipped attempt once after restoring the
page to its snapshot; only an exhausted retry
loop calls `skipRepositoryPage`. `streamWorkerTools` threads
`configurable.thread_id` (the run's `resolveTraceThreadId`) into every worker's
`agent.stream` call so the planner and all page workers group into one LangSmith
thread per run, and worker narration is never surfaced — only bounded tool
lifecycle events pass through `parseWorkerToolEvent`.

## Progress events

The native runner reports lifecycle progress to CLI and event consumers through
`RepositoryGenerationProgressEvent` (a variant of `OpenWikiRunEvent`). Each event
carries a `stage` discriminator and a `resumed` flag:

- `stage` — one of `planning`, `generating`, `finalizing`, `replanning`, or
  `noop`. `noop` is emitted exactly once when a clean update preflight proves no
  generation is needed; `planning`/`generating`/`finalizing` mark the native
  runner's three lifecycle phases; `replanning` is reserved for a source-drift
  re-plan triggered by invalidation during `begin`.
- `resumed` — `true` only when the stage is continuing a previously interrupted
  durable run (the `resumed` flag from the begin view). It defaults to `false`
  and is omitted from the no-op event.

During `generating`, the event is enriched with `page` (the canonical page owned
by the active worker), `pageIndex` (its one-based position in the queue), and
`pageCount` (the total queue size). A sequential worker reports at most one
in-flight page, so consumers rely on `page` and `pageIndex`. A concurrent worker
pool additionally emits `completedCount` (page jobs already complete or skipped)
and `inFlightPages` (the canonical pages currently owned by in-flight workers,
in start order), so a renderer never has to pretend a single queue position
describes the whole run. `emitGeneratingProgress` keeps the sequential event
shape unchanged when `pool.concurrent` is false; only a pool configured with
more than one worker adds the concurrent fields.

```mermaid
stateDiagram-v2
    [*] --> noop: clean update preflight
    [*] --> planning: begin fresh or resume
    planning --> replanning: source drift clears plan
    planning --> generating: submit_plan installs queue
    generating --> generating: next_page then submit_page per job
    generating --> finalizing: queue drained
    finalizing --> [*]: complete or interrupted metadata
    finalizing --> [*]: sourceChanged writes interrupted metadata
    noop --> [*]
```

Native-runner stage progression reported through `RepositoryGenerationProgressEvent`.
`replanning` is reachable only when a resumed run's source fingerprint has
drifted, which deletes the plan and resets the phase to `planning`.

## Planner and worker prompts

The native runner bounds the planning agent with `createRepositoryPlannerPrompt`,
which builds the complete planner system prompt from the durable begin/resume
view and any user/connector planning context. The prompt instructs the planner
that its only output action is `submit_plan`: it must not write documentation,
delegate work, or emit narrative or conversational text, and must invoke
`submit_plan` directly. It directs the planner to explore the repository first —
manifests, major directories, entrypoints, and public surfaces — then trace
representative end-to-end flows and inspect focused tests before submitting the
smallest complete information architecture. Update-specific context appends the
committed per-page update windows and Claims requiring attention, so the planner
can decide which pages actually need work.

### Scoped update mandate and locked layout

For an update run, the prompt carries a **locked layout** directive whenever
the begin view supplies `lockedPagePaths`. When present, the existing layout is
locked: the planner may use only those paths for `pages` and `relatedPages`,
must regenerate every listed page on `init`, may select a subset on `update`,
and must not add, move, rename, or delete pages. When `lockedPagePaths` is
absent, the planner may reuse existing paths for existing topics but is told
not to reorganize pages merely to change naming or grouping. This keeps a
structure-preserving update from drifting into an unsolicited re-architecture.

A **scoped update mandate** is injected when the run is an update and the
user/connector planning context is non-empty. It treats a narrow request — one
that names files or OpenWiki pages, says to document only specific files, or
otherwise limits the documentation scope — as a hard constraint. The planner
must preserve unrelated page framing/theme and the existing information
architecture, schedule only directly requested pages/files and genuinely
affected cross-references or navigation, and must not refresh
`/openwiki/quickstart.md` merely because a scoped update touches other pages
(it is included only when the user explicitly requests it or when the page map,
navigation, or task-routing links actually change). A narrow request is
therefore never a license for a broad wiki refresh.

The page-worker prompt (`createRepositoryPagePrompt`) bounds each worker to
exactly its assigned page, injects the sparse-Claim reconciliation guidance, and
requires `submit_page` with canonical `repo://` evidence resources.

### Worker tool-call recovery

Both the planner and each page worker are wrapped in
`createWorkerToolCallRecoveryMiddleware`, which retries a model turn in place
before LangGraph's default router treats an empty `tool_calls` array as a
finished turn and exits silently. Three turn-ending failures trigger a retry,
bounded by `MAX_INCOMPLETE_TOOL_CALL_RETRIES` (2):

- **Output-token limit** — the response stopped at the output limit
  (`stoppedAtOutputTokenLimit` recognizes provider stop reasons such as
  `max_tokens`/`length` and the OpenAI `incomplete_details.reason ===
  "max_output_tokens"`). The retry prompt tells the worker to keep reasoning
  brief and make a more concise tool call so it fits within the limit; for the
  planner it suggests a shorter plan, for a page worker smaller edits or a
  more concise payload.
- **Unparseable tool calls only** — the response carried only
  `invalid_tool_calls` with no valid `tool_calls`. The retry prompt names the
  offending tool(s) and error(s) (capped to three, truncated to 160 chars each,
  never echoing truncated args) and asks for a single valid JSON tool call.
- **Plain-text turn before completion (planner only)** — the planner's
  middleware is constructed with a `hasCompleted` callback (`() => submitted`).
  When the turn ends in plain text with no invalid calls and the plan has not
  been accepted, the retry prompt reminds it that work is only recorded once
  `submit_plan` succeeds. A page worker is not given this callback, so a plain
  text turn without invalid calls passes through as a normal finish.

A turn that has valid `tool_calls`, or a plain-text turn after the completion
tool succeeded, passes through unchanged. When retries are exhausted the
middleware throws an error naming the underlying failure — for an output-limit
exhaustion it suggests raising `OPENWIKI_MAX_OUTPUT_TOKENS`. That error
propagates as a worker failure: from the planner it aborts the run (planning
without a plan throws), and from a page worker it surfaces through
`runPageWorkerAttempt` as a skipped (or, for a fatal submission failure,
rethrown) outcome. The test suite in
`test/agent/repository-worker-recovery.test.ts` verifies the happy path — a
truncated `submit_plan` then a valid one, then a malformed `submit_page` then
a valid one, completes the run in seven model calls — and the exhaustion path,
where three consecutive invalid `submit_plan` calls throw
`"Repository planning worker produced invalid tool calls without a valid tool
call (...)"`.

### Transcript bounding

When `OPENWIKI_MAX_INPUT_TOKENS` is set (resolved by `resolveMaxInputTokens`
from the `OPENWIKI_MAX_INPUT_TOKENS` env var, which must be a positive integer),
both the planner and page workers mount `createTranscriptBoundingMiddleware`.
Before each model call it runs `boundTranscriptMessages`, which estimates the
prompt size at roughly four characters per token (plus the system prompt) and,
when the estimate exceeds the budget, cuts earlier tool results to their first
`DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT` (2 000) characters, oldest first.
Cutting is batched rather than tight: it continues until the estimate fits half
the budget (`CUT_TARGET_BUDGET_SHARE` = 0.5, so `targetChars = budgetChars *
0.5`), not the full budget. The room this leaves lets several turns pass before
the next cut is needed, so prompt-cache hits are not invalidated on every turn.
Tool results after the latest assistant message belong to the current turn and
are never cut. Because a worker transcript only grows between model calls, the
cut set only extends forward: a message cut on one turn is cut identically on
every later turn, so the prompt prefix sent on earlier turns stays the same and
provider prompt caching stays effective. The full results are retained in
stored agent state; only the prompt sent to the provider is bounded. When the
budget is unset no middleware is mounted, so the transcript is unbounded.

### Research-stall steering

Each page worker mounts a `PageModelCallBudget` (`pageMiddleware`) that counts
model calls and steers a worker that is spinning rather than finishing. It
combines three guards that tighten as the budget runs out:

- **Duplicate lookup skipping** — every research tool call (`read_file`, `ls`,
  `glob`, `grep`) is keyed by name plus sorted args and remembered in a
  per-attempt `lookups` map. A repeat of the exact same call is rejected with a
  `ToolMessage` telling the worker to reuse the earlier result or narrow the
  lookup; the underlying backend is never called again. The map is rebuilt when
  a page write/edit succeeds (the result set may have changed), and trimmed
  results dropped from the transcript are forgotten so a genuinely re-issued
  read is allowed again. A failed or error-status lookup is retried once before
  it is suppressed, and an `ls` that reports a directory error as text is
  treated as a retryable failure rather than a cached result.
- **Research limit** — the middleware records each distinct research call and
  flags the worker as `repeating` once it sees the same key three times. It
  also defines a `researchLimit` of `Math.min(12, Math.ceil(limit / 2))`
  distinct lookups. When the worker hits that limit or is repeating, it is
  reminded to write what it has verified into the page now and continue with the
  next uncovered seed path or gap, submitting only when the seed paths are
  covered or deliberately excluded. A successful page write or edit resets the
  research history, so a worker that drafts then verifies again gets a fresh
  research window.
- **Progressive tool restriction** — if a worker reaches the halfway point of
  its call budget without having written the page, its tool set narrows to
  `DRAFT_PAGE_TOOLS` (`write_file`, `edit_file`, `inspect_claims`,
  `submit_page`, plus `read_file`); at a quarter of the budget remaining it
  narrows again to `FINISH_PAGE_TOOLS` (the same set without `read_file`).
  Restricted research tools are rejected with a message telling the worker to
  use `read_file` only for a specific gap, write from verified evidence, and
  call `submit_page`. In the last five calls a stronger reminder tells the
  worker to stop searching and finish immediately. Tool restriction is a soft
  nudge, not a hard gate: a worker that drafts early keeps discovery tools
  available, and a successful write resets the window.

These guards keep a page worker from burning its entire model-call budget on
repeated searches and nudge it toward drafting from already-verified evidence.

### Seed-coverage gate

Before a worker can submit, the same `pageMiddleware` enforces a seed-coverage
gate (issue #1266): the first `submit_page` attempt — when tools are still
unrestricted and more than ten calls remain — is rejected with `invalid_input`
if any of the page's `seedPaths` have not been read. A seed path counts as
covered when a `read_file` returned the exact path _or_ a descendant directory
read covered it: the check normalizes the seed path (stripping a trailing `/`),
then treats a seed as read when a recorded read equals it or starts with
`${seed}/`. So reading `/docs/guide/` covers the seed `docs/guide/`, and an
ancestor-directory read covers its descendants, but a partial prefix or a
sibling file does not. The rejection names the unread seeds and asks the worker
to cover them or state why they are irrelevant, then submit again. The gate
fires only once per attempt (it sets a `checkedCoverage` flag), so a worker is
not re-blocked after correcting the issue, and reads accumulated across writes
are counted so a seed read before drafting still satisfies a later submission.

### Shared LangSmith trace thread

Every planner and page worker in one run groups into a single LangSmith thread.
The planner agent is created with the name `PLANNER_AGENT_NAME`
(`"planning agent"`), and each page worker is created with
`workerAgentName(job.path)` — a human-readable name derived from the page it
owns, such as `worker agent: architecture/agent-runtime`. Both the planner's
`streamWorkerTools` call and every page worker's call thread the same
`configurable.thread_id` into `agent.stream`: `resolveTraceThreadId(run.state.runId)`,
which returns the `OPENWIKI_TRACE_THREAD_ID` env override when set (so CI can name
the thread after the change that caused the run) or the run id otherwise. Because
the workers have no checkpointer, sharing one thread id across concurrent workers
is safe — it only affects LangSmith grouping, not execution state.

`streamWorkerTools` streams with `streamMode: ["tools"]` and `subgraphs: true`,
so worker narration (assistant text, reasoning) is never surfaced to the event
consumer. Only bounded tool lifecycle events pass through: `parseWorkerToolEvent`
keeps `on_tool_start`/`on_tool_end`/`on_tool_error` events for the approved
worker tool names (`read_file`, `ls`, `glob`, `grep`, `write_file`, `edit_file`,
`submit_plan`, `inspect_claims`, `submit_page`) and discards everything else,
tagging each retained event with the owning page path.

## Failure semantics

Lifecycle failures are reported with stable `RepositoryRunError` codes —
`invalid_input`, `invalid_state`, `conflict`, and `not_found` — that the host
adapter maps to protocol errors and the native runner uses to drive worker
retries. Correctable input rejections (bad plan or bad Claim payload) are
returned to workers as failed tool results so their loop stays active, while
`invalid_state` and `conflict` protect the durable invariants: submit in phase
order, submit only the current pending job, never finish with pending jobs or
without covering skipped-job snapshots, and never resume a run with a
mismatched mode or a requested language change. Source drift detected at finish time is
not a failure: the wiki is finalized, `interrupted` metadata is persisted, and
`sourceChanged: true` tells the caller a later update is due.
