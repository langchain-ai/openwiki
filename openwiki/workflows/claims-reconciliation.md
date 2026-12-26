---
type: workflow
title: Claims Reconciliation on Update
description: How an OpenWiki update no-ops by checking persisted evidence versions, and how the page worker turns a sparse Claim decision payload into confirm, update, add, and retract operations that keep stable identifiers and refresh code-owned evidence versions.
tags:
  [
    claims,
    reconciliation,
    update,
    no-op,
    evidence,
    staleness,
    provenance,
    repository,
  ]
sources:
  - id: openwiki-source-a953060a04ccefcf777de48e
    resource: repo://src/agent/index.ts
  - id: openwiki-source-8b316b2a9d744597bffd9c56
    resource: repo://src/agent/repository-prompts.ts
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-69abc6f0f641147820a274bc
    resource: repo://src/agent/utils.ts
  - id: openwiki-source-3a2496f3cddf91f93a83147d
    resource: repo://src/claims/brains/code/preflight.ts
  - id: openwiki-source-239b2968fb2bcd073e89cedc
    resource: repo://src/claims/brains/code/runtime.ts
  - id: openwiki-source-2408f48009166e2b2c4a2aac
    resource: repo://src/claims/brains/code/session.ts
  - id: openwiki-source-2b28ddc861d155a44b3cc432
    resource: repo://src/claims/brains/code/store.ts
  - id: openwiki-source-150d513be5c4c81a6f926292
    resource: repo://src/claims/core/mutations.ts
  - id: openwiki-source-962367b575276437455942cc
    resource: repo://src/claims/core/types.ts
  - id: openwiki-source-75ba41da829774fe72b7a0af
    resource: repo://src/claims/evidence/repository/resolver.ts
  - id: openwiki-source-638173446de4138fa3a622a8
    resource: repo://src/claims/guidance.ts
  - id: openwiki-source-d80f123259efa4712b198b63
    resource: repo://src/cli/startup.ts
  - id: openwiki-source-1197594de038075f3570340c
    resource: repo://src/generation/page-jobs.ts
  - id: openwiki-source-674d6e5badef7368ab04f064
    resource: repo://src/generation/page-manifest.ts
  - id: openwiki-source-7c5ecb56558cc061dab24f9d
    resource: repo://src/generation/repository-run.ts
  - id: openwiki-source-eab9328975981f427c4218d0
    resource: repo://src/integrations/mcp/server.ts
  - id: openwiki-source-349c953869b025f9d4935470
    resource: repo://src/platform/language.ts
  - id: openwiki-source-cfc15a67b4c02c45974332dc
    resource: repo://test/generation/page-jobs.test.ts
generated: { by: "openwiki/0.10.0", at: "2026-12-19T08:04:23.900Z" }
verified:
  - by: openwiki/0.11.0
    at: 2026-12-26T08:04:48.429Z
---

# Claims Reconciliation on Update

An OpenWiki update run does not blindly regenerate pages. Before the model is
invoked it first proves that the persisted [Claims](../concepts/grounded-claims.md)
still match current repository evidence, and when a page is (re)written it
reconciles the worker's **sparse Claim decisions** against the page's persisted
Claims rather than replacing them wholesale. Reconciliation is what lets
unchanged, issue-free propositions keep their stable identifiers and merely
refresh their code-owned evidence versions, while genuinely changed, new, or
removed propositions are updated, created, or retracted — and it forces every
stale or unresolved Claim to receive one explicit decision.

This page explains two connected mechanisms:

1. **Update no-op detection**, and how stale or unresolved Claims override an
   otherwise skippable run.
2. **Per-page Claim reconciliation**, the sparse decision payload the worker
   submits, and the confirm / update / add / retract rules
   `reconcilePageClaims` derives from it.

## Where evidence versions come from

Every persisted Claim carries one or more `evidence` records, each pairing a
canonical `resource` identity with an opaque, resolver-owned `version` token
observed when the Claim was established. Persisted sidecars validate both fields
as canonical non-empty strings, and each page sidecar also stores a
`pageVersion` hash of the Markdown it grounds.

The version token is deliberately opaque to _reconciliation_: preflight and the
durability proofs compare tokens for equality but never interpret them. The
resolver, however, does interpret line-range versions it owns. Two evidence
shapes carry different version algorithms:

- A **whole-file** resource versions as a SHA-256 of the complete file content
  (`repo-file-v1:sha256:…`), so any edit to the file changes the token.
- A **line-range** resource (`repo://path#Lx-Ly`) versions as a content hash
  plus resolver-owned relocation metadata (`repo-lines-v1:sha256:…:<base64>`).
  The metadata records the selected line count, hashes of the first and last
  selected lines, and up to three lines of preceding and following context.
  When the cited block moved but is unchanged, `locateUnchangedLineRange`
  re-finds it by content hash and context anchors and returns the **same**
  version — so the Claim stays current and produces no stale issue. When the
  block's content changed, `locateChangedLineRange` relocates it between its
  unchanged exterior anchors and returns a **new** version (stale). When the
  anchors are ambiguous or the block cannot be safely relocated, the resolver
  returns `null` (unresolved). This is what keeps claim evidence line references
  in sync when cited blocks move.

So staleness is detected precisely when the resolver returns a _different_
token for the same resource — which for a moved-but-unchanged range it does
not.

## Preflight: checking persisted evidence before any work

Update and resumed-init runs begin by running `runClaimsPreflight`, which loads
every persisted page sidecar and, for each Claim's evidence, resolves the
`resource` against the recorded `version` exactly once per preflight. Each
resource yields one of three outcomes:

- The resolver returns `undefined` — the evidence no longer resolves — and the
  resource is recorded as **unresolved**.
- The resolver returns a **different** version token — the source changed — and
  the resource is recorded as **stale** (`changed`).
- The resolver returns the **same** version token — the Claim is still current
  and produces no issue.

A Claim with any unresolved resource emits an `unresolved` `GroundingIssue`; a
Claim with only changed resources emits a `stale` issue. Resolution _errors_
propagate rather than being swallowed, so a transient failure is never mistaken
for deleted evidence — with one deliberate exception. A containment refusal
(`EvidenceSecurityError`) is permanent for the cited resource rather than
operational, so preflight catches it and records the resource as **unresolved**
instead of aborting the run. The resolver raises `EvidenceSecurityError` when an
evidence path traverses a symbolic link or filesystem alias outside the
repository root, so a Claim whose evidence crosses a symlink is reported as
unresolved and routed to the page worker for reconciliation rather than crashing
the whole update. Preflight also inventories orphan sidecars whose generated
Markdown pages no longer exist. Its issues are sorted deterministically by page,
kind, and claim id.

```mermaid
flowchart TD
  A["runClaimsPreflight loads persisted sidecars"] --> B["resolve each evidence resource with its recorded version"]
  B --> C{"resolver result"}
  C -->|"undefined"| D["record unresolved resource"]
  C -->|"different version"| E["record changed resource"]
  C -->|"same version"| F["Claim still current, no issue"]
  B -->|"EvidenceSecurityError"| D
  D --> G["emit unresolved GroundingIssue"]
  E --> H{"any unresolved on this Claim?"}
  H -->|"yes"| G
  H -->|"no"| I["emit stale GroundingIssue"]
```

Preflight classifies each persisted Claim as current, stale, or unresolved; a
symlinked-evidence containment refusal is folded into the unresolved
classification so the worker can reconcile it.

## No-op detection and how stale Claims override it

Independently of Claims, `getUpdateNoopStatus` decides whether an update can skip
its model invocation. It refuses to skip when there is no previous update git
head, when the previous run was recorded as `interrupted`, when the requested
output language's primary subtag differs from the persisted wiki language's
primary subtag, when the working tree has meaningful changes, or when committed
changes since the last update touch source outside `openwiki/` and outside the
`openWikiIgnore` boundary. Changes that only touch generated wiki state or
ignored paths do not count as meaningful.

No-op detection is only consulted when there is **no explicit user request**.
`shouldCheckUpdateNoop` is true only when the run carries no `userMessage`, and
the native driver sets `force` from `Boolean(options.userMessage?.trim())`,
passing the message as `planningContext`. A user-driven update therefore always
bypasses the no-op gate and reaches planning; the no-op is a property of an
untended, diff-driven update. When the driver does consult the no-op, an
explicit `--force`/user request has already made `force !== true` false, so the
whole gate is skipped.

Because the CLI and `begin` reject unrecognized languages at the entry point,
`getUpdateNoopStatus` only ever receives a resolved-or-absent language. It still
runs the request through `requireResolvedLanguage` as a defensive boundary
check — which throws if an unrecognized value somehow slipped past an entry
point — before comparing primary subtags via `getPrimaryLanguageSubtag`. The
comparison is deliberately on the primary subtag (`zh` vs `zh-CN`), so a script
or region variant that keeps the same primary language is not treated as a
meaningful change, while a change of primary language is.

The repository run wires these signals together, and **Claims validation
precedes update no-op detection**. Before the no-op is even considered, the run
seeds the page manifest from the last successful git baseline and fast-forwards
coverage for unchanged pages, then computes `hasCompleteBaselineCoverage` —
true only when every initial page already has a manifest entry. A run is skipped
only when all three hold: the Git-based preflight says `shouldSkip`, the Claims
runtime reports `issueCount === 0`, **and** baseline coverage is complete. A
`force` request bypasses the whole gate and always proceeds to planning.

A clean Git status therefore cannot hide stale or unresolved grounding state —
if preflight found any stale or unresolved Claim, the run proceeds even on an
otherwise unchanged tree. The same is true of incomplete baseline coverage: a
legacy page lacking a manifest entry is routed to full review rather than
promoted by the no-op.

When all three conditions hold, the no-op path still proves its own stability
before returning. It snapshots the current source, finalizes Claims (refreshing
sidecars), and snapshots the source again; only if the fingerprint is unchanged
does it replace the page manifest with the stable checkpoint and snapshot once
more. Only if that published fingerprint still matches does it rewrite the
last-update metadata and return a `noop` result. Any concurrent source drift
falls out of the no-op and the run proceeds to planning instead.

```mermaid
flowchart TD
  A["update run, force !== true"] --> B{"getUpdateNoopStatus shouldSkip?"}
  B -->|"no"| P["proceed with planning and page work"]
  B -->|"yes"| C{"claimsRuntime issueCount == 0?"}
  C -->|"no, stale or unresolved"| P
  C -->|"yes"| E{"hasCompleteBaselineCoverage?"}
  E -->|"no"| P
  E -->|"yes"| F["snapshot source, finalize Claims"]
  F --> G{"source fingerprint stable?"}
  G -->|"no"| P
  G -->|"yes"| H["replace page manifest, re-snapshot"]
  H --> I{"published fingerprint stable?"}
  I -->|"no"| P
  I -->|"yes"| D["write last-update metadata, return noop"]
```

Stale or unresolved Claims, and incomplete baseline coverage, override an
otherwise skippable update.

## Turning issues into required page jobs

When a run does proceed, unresolved and stale issues become mandatory work —
unless the run explicitly defers them. During plan normalization,
`createRepositoryPlan` gates Claim-issue injection on the planner's
`deferUnplannedClaimIssues` flag. When the flag is false (the default), it calls
`addRequiredClaimIssueJobs`, which groups outstanding grounding issues by page
and, for any page the planner did not already schedule (and did not delete),
inserts a pending page job. Its seed paths are derived from the issue
resources — each evidence URI is stripped of its `repo://` scheme and `#Lx-Ly`
fragment — so the worker rereads exactly the sources whose evidence moved. A
stale or unresolved marker is thus treated as a requirement to recheck current
source, not as an instruction to retract the affected Claim automatically.

### The focused-update defer option

A focused update that asks the planner to regenerate only a few pages should not
be forced to also resolve every unrelated stale page elsewhere in the wiki. The
planner may submit `deferUnplannedClaimIssues: true` in
`ProposedRepositoryPlan` to opt out of required-issue injection. In that mode,
`createRepositoryPlan` skips `addRequiredClaimIssueJobs` entirely and instead
derives `deferredClaimPages` — the set of issue-bearing pages the planner did
_not_ schedule and did not delete — by mapping each outstanding Claim issue's
page through `normalizeWikiPagePath` and dropping any path the plan already
generates or deletes. The deferred set is stored on the run plan alongside
`pages` and `deletePages`.

Deferral is an update-only facility: an `init` run that submits
`deferUnplannedClaimIssues` is rejected with `invalid_input` ("Init cannot
defer Claim issues."), because an initial generation must establish every page's
grounding before the first durability proof. Required rewrite jobs are still
injected regardless of the flag, so language-rewrite work is never deferred.

The deferred pages are not silently forgotten — they are routed around the
persistence and durability machinery so a later full update can settle them:

- They are folded into the `skippedPages` set at `finishRepositoryRun`, alongside
  genuinely skipped page jobs, and excluded from `finalize` and
  `assertRepositoryClaimsDurable` (see [Durability at page
  completion](#durability-at-page-completion)).
- At each per-page `submitRepositoryPage`, the current job's
  `finalize`/durability proof excludes them too, so a deferred page is never
  stamped with another worker's verification projection or rehashed.
- Because their stale or unresolved issues are never rechecked, the run
  records itself as `interrupted` rather than `complete` whenever
  `skippedPages` is non-empty, so the next update resumes rather than no-ops.

A deferred page keeps its prior checkpoint and provenance through the manifest
restamp's `preserveSourcePages` branch (described below), since it was not
recompleted by this run.

### Update scoping to explicit requests

The planner is not a broad wiki refresher. When the run carries an explicit
user request, the planner prompt — built by `createRepositoryPlannerPrompt` in
`src/agent/repository-prompts.ts` — adds a **hard scoped-update mandate**: if
the planning context names files or OpenWiki pages, or otherwise limits the
requested documentation scope, the planner schedules only directly requested
pages/files and genuinely affected cross-references or navigation, preserving
unrelated page framing and the existing information architecture. It must not
refresh `/openwiki/quickstart.md` merely because a scoped update touches other
pages — only when the user explicitly requests it or the page map,
navigation, or task-routing links actually change. The same `force` flag that
bypasses no-op detection gates this mandate (it is injected only when the
planning context is non-empty), so an explicit request both prevents the skip
and constrains the plan. Required Claim-issue and rewrite jobs are still
injected around whatever the planner schedules, but the planner's own scope is
bounded by the request.

## The page-worker assignment: what the worker is told

Each page job is dispatched through `nextRepositoryPage`, which finds the first
pending job without reserving or mutating it and enriches it with compact
Claims context. Beyond the page path, title, purpose, seed paths, related pages,
and instructions, the pending job (`RepositoryPageWorkerJob` in
`src/agent/repository-prompts.ts`) carries:

- `mode` (`init` or `update`) and `existing` (whether the Markdown page already
  exists on disk),
- `existingClaimCount` — the number of persisted Claims currently owned by the
  page, and
- `claimsRequiringAttention` — the page's Claims that carry a stale or
  unresolved issue, projected without opaque evidence versions.

`createRepositoryPagePrompt` renders these into the page-worker system prompt.
It states how many Claims the page currently owns and lists the issue-bearing
Claims that require an explicit decision in this job. Issue-free Claims are
**not** repeated in the assignment; the worker is told they exist and will be
retained automatically.

When a worker needs the stable ids of otherwise-current issue-free Claims — for
example, to intentionally revise or remove a Claim whose prose it is editing —
it calls the on-demand `inspect_claims` tool, backed by
`inspectRepositoryPageClaims`. That function returns the complete compact Claim
set (statements and evidence resources, without opaque versions) for the
current pending page only, and throws `invalid_state` if the requested job is
not the current pending one. Ordinary focused updates that leave issue-free
Claims untouched should not call it.

## Per-page reconciliation: the sparse decision payload

When a page worker submits its finished page, it calls the `submit_page` tool,
whose schema (`ClaimReconciliationSchema`) accepts three optional sparse fields
that together form a `ProposedPageClaimReconciliation`:

- `confirmedClaimIds` — existing Claims explicitly rechecked and retained
  without content edits,
- `claims` — revised existing Claims (carrying an `id`) and genuinely new
  Claims (without an `id`), and
- `retractedClaimIds` — existing Claims explicitly removed from the page.

The worker declares only the sparse decisions its edits require; it does not
repeat issue-free Claims. The reconciliation standard the worker follows —
stale or unresolved markers require an explicit decision, omitted issue-free
Claims are retained, the final page body and reconciled Claim set must agree,
and `inspect_claims` is available on demand for intentional revision of
otherwise-current content — is codified in `CLAIMS_RECONCILIATION_GUIDANCE` in
`src/claims/guidance.ts`, the model-facing text embedded in both the native
agent page-worker prompt and the MCP host instructions. The substance standard
that governs which propositions are Claim-worthy lives alongside it in
`CLAIMS_SUBSTANCE_GUIDANCE`; this page references those modules rather than
duplicating the rules.

The repository run validates the page's front matter (repairing it
deterministically first), then calls `reconcilePageClaims` with that sparse
payload. `reconcilePageClaims` diffs the payload against the page's inspected
Claims and derives the confirm, update, add, and retract operations. After
applying them through the session it persists the page's dirty Claim state via
`finalize` and proves durability with `assertPageClaimsDurable` before the job
is recorded complete and the queue advances; any failure in that block is
wrapped in a `RepositoryRunError` with `invalid_input`.

The `submit_page` tool surfaces those `invalid_input` rejections as
**retryable** rather than fatal. When `submitRepositoryPage` throws an
`invalid_input` `RepositoryRunError`, the runner converts it into an error-status
`ToolMessage` (via `createSubmissionRejection`) with the error code, message,
and a concrete next-step instruction to correct the page or sparse decisions and
call `submit_page` again — keeping the worker loop active so the model can
repair and resubmit. Any other error (a `not_found`/`invalid_state` failure, or
a non-`RepositoryRunError` thrown by the store itself) sets a fatal flag and is
re-thrown: a store-level refusal would fail the same way on a second attempt, so
the worker is not retried and the run stops. A `submit_page` that already
succeeded throws if the model calls it again.

The per-page `finalize` call excludes the pages still owned by **other pending
jobs** (`otherPendingPages`) — the set of paths of every other job still
`pending`, plus every page in `deferredClaimPages`. A concurrent worker may be
mid-edit on a pending page, and a deferred page deliberately left its Claim
issues for a later run, so projecting a verification stamp into either's front
matter or rehashing its sidecar here would record transient bytes (or undo the
deferral). Their own `submit_page` (or the final `finish`) finalizes them.
Only the submitted page is durably proved at this point; the strict whole-run
proof waits until every job is complete.

### How a proposal is normalized and matched

`reconcilePageClaims` inspects the page's current Claims and builds an id index.
It then processes each sparse field in turn through one `targetExisting` helper
that enforces cross-field ownership and single-decision discipline:

- Every `confirmedClaimId` resolves to an existing page Claim and becomes a
  `confirm` operation.
- Each entry in `claims` is normalized by `normalizeProposedClaim`: the
  statement is trimmed, and each evidence `resource` is trimmed, deduplicated,
  and sorted so evidence is compared as an order-independent set. A proposal
  whose statement-plus-evidence fingerprint collides with an earlier proposal
  in the same payload is rejected as a duplicate.
- Each `retractedClaimId` resolves to an existing page Claim and becomes a
  `retract` operation.

`targetExisting` looks up the id in the page's existing Claims and throws
`invalid_input` when the id is not owned by the page. It also records every id
it hands out in a `targetedExistingIds` set and throws `invalid_input` when the
same id is targeted a second time across any field — so a Claim cannot receive
both a confirm and a retract, nor appear twice in `claims`.

Retraction is delete-like and idempotent: a `retractedClaimId` that the page no
longer owns (and that no page in the session owns) is silently skipped, so a
retry after the first submission reached durable persistence but failed later
checkpointing remains safe. Unknown confirm and update ids remain strict.

### The reconciliation rules

Once the explicit fields are processed, `reconcilePageClaims` walks every
existing page Claim not yet targeted:

- If the Claim carries an issue (stale or unresolved) and was not given an
  explicit decision, the call throws `invalid_input` — every issue-bearing Claim
  shown in the job must receive exactly one explicit confirm, update, or
  retract.
- Otherwise the Claim is **confirmed automatically** and added to the operation
  list. This is how omitted issue-free Claims are retained without the model
  repeating them.

Mapping each explicit field to its operation:

- **Confirm.** A `confirmedClaimId`, a `claims` entry that reuses an existing id
  with unchanged statement and evidence, or an id-less `claims` entry whose
  content exactly matches an existing Claim becomes a `confirm`. The Claim keeps
  its stable id, and confirming re-resolves its evidence so the persisted version
  tokens are refreshed to current source.
- **Update in place.** A `claims` entry that reuses an existing id but changed
  its statement, evidence, or both becomes an `update` carrying only the fields
  that actually changed. The id is preserved.
- **Add.** A `claims` entry with no id and no exact existing match becomes an
  `add`; OpenWiki allocates a fresh, globally unique identifier for it.
- **Retract.** A `retractedClaimId` (or the final fallback for an unmatched
  Claim that received no other decision) becomes a `retract`. Explicitly naming a
  Claim in `retractedClaimIds` is how it is removed; omitting an issue-free
  Claim does **not** retract it.

Before applying, `reconcilePageClaims` enforces a non-empty-result guard: a
completed factual page must retain or establish at least one material Claim, so
retracting every existing Claim while adding none is rejected. It then forwards
the derived operations to the session's `resolveClaims`.

```mermaid
flowchart TD
  A["sparse payload: confirmedClaimIds, claims, retractedClaimIds"] --> B["targetExisting enforces page ownership and one decision per id"]
  B --> C["confirmedClaimIds -> confirm"]
  B --> D["claims entries normalized and fingerprint-checked"]
  D --> E{"carries an existing id?"}
  E -->|"yes, unchanged"| F["confirm, keep id, refresh evidence versions"]
  E -->|"yes, changed"| G["update in place, keep id, only changed fields"]
  E -->|"no id, exact match to existing"| F
  E -->|"no id, no match"| H["add with a newly allocated id"]
  B --> I["retractedClaimIds -> retract (idempotent if already absent)"]
  J["remaining existing Claims not targeted"] --> K{"carries an issue?"}
  K -->|"yes, no explicit decision"| L["throw invalid_input: explicit decision required"]
  K -->|"no"| M["confirm automatically"]
```

How `reconcilePageClaims` maps a sparse decision payload onto confirm, update, add, and retract, and auto-confirms omitted issue-free Claims.

### Rejecting whole-file evidence

The reconciliation rules above govern _which_ operation each proposal maps to.
A separate guard governs _what_ evidence new and revised Claims may cite. After
the operations are derived but before they are applied, `reconcilePageClaims`
collects the resources of every proposal that is genuinely new or genuinely
changed — a `claims` entry carrying an existing id that `sameClaim` finds
identical is reconciled to a **confirm** and contributes nothing to this set,
because nothing about its evidence is being asserted. For each collected
resource it asks the resolver whether the evidence resolves, and flags any
`repo://` resource that has no `#Lx-Ly` line range — that is, a whole-file
citation. If any whole-file evidence is found, the call rejects with
`invalid_input` listing every offending resource once, sorted deterministically
by code-unit order, and applies no decisions: session state is left exactly as
it was before the call.

The rejection enforces the model-facing rule that every new or revised Claim
must cite the specific lines that support it, never a bare file path. A whole
file can change for reasons unrelated to a Claim, so a whole-file token is too
coarse to ground a precise proposition. Because the check only touches resources
from genuinely new or changed proposals, two things bypass it entirely:

- **Unchanged resubmissions** (`sameClaim`), whether submitted with the existing
  id or id-less and matched exactly to an existing Claim. These reconcile to a
  confirm and refresh their evidence versions without re-asserting the
  evidence, so a pre-existing whole-file Claim is not retroactively rejected
  merely for being resubmitted.
- **Omitted issue-free Claims**, which never enter the proposal set at all.

This is why a previously-allowed whole-file Claim survives unchanged
resubmission while a revision that alters only the statement still requires a
line range on every evidence resource it carries.

```mermaid
flowchart TD
  A["collect resources from add + changed-update proposals"] --> B["confirm-only resubmissions excluded"]
  B --> C{"resource resolves and has no #Lx-Ly range?"}
  C -->|"yes"| D["flag whole-file"]
  C -->|"no"| E["acceptable"]
  D --> F{"any whole-file flagged?"}
  F -->|"yes"| X["invalid_input: list offending resources, apply nothing"]
  F -->|"no"| G["resolveClaims applies operations atomically"]
```

`reconcilePageClaims` rejects whole-file evidence only from genuinely new or changed proposals, leaving unchanged resubmissions and omitted Claims untouched.

### Behavior confirmed by tests

The reconciliation contract is pinned by focused tests in
`test/generation/page-jobs.test.ts`: one call that omits one issue-free Claim,
revises another by id, adds a third without an id, and retracts an omitted one
produces exactly that outcome with stable ids preserved; an empty payload
preserves every current statement without model round-tripping; a worker cannot
paraphrase an omitted unchanged Claim while adding another; a stale Claim
omitted from the payload is rejected until it receives an explicit decision;
duplicate sparse proposals are rejected; conflicting decisions on the same id
are rejected; a factual page left with zero final Claims is rejected; an
already-absent retraction is an idempotent retry; fingerprint delimiters
(`\u0000`) do not conflate distinct Claims; a proposal or retraction naming
another page's id is rejected; and a mid-batch evidence resolution failure
leaves session state unchanged.

The whole-file guard is pinned in the same suite: a mixed payload whose new and
changed proposals cite whole-file resources is rejected once with every
offending resource listed and applies no decisions; an unchanged whole-file
Claim resubmitted either with or without its id confirms and preserves state; a
revision that changes only the statement is still rejected while its evidence
remains whole-file, and succeeds once the evidence carries a line range.

## Applying operations atomically

`reconcilePageClaims` forwards its derived operations to the session, which routes
them through `applyClaimOperations` — the generic, all-or-nothing mutation
boundary. It validates every operation first, rejects unknown ids and any id
targeted more than once in a batch, and resolves all evidence for `add`, `update`
(evidence change), and `confirm`/`update`-retained evidence _before_ touching a
cloned working set. `confirm` and `update`-without-evidence re-resolve the
Claim's current resources, which is precisely what refreshes their version
tokens. Because mutations run against a clone and are only returned on success,
a resolution failure mid-batch leaves session state unchanged.

```mermaid
stateDiagram-v2
  [*] --> Persisted: loaded by preflight
  Persisted --> Current: confirm, versions refreshed
  Persisted --> Revised: update in place
  Persisted --> Removed: explicitly retracted
  [*] --> New: add with allocated id
  New --> Current: persisted at finalize
  Current --> [*]
  Revised --> [*]
  Removed --> [*]
```

Lifecycle of a page Claim across one reconciliation pass. Only an explicit retract removes a Claim; omitting an issue-free Claim confirms it.

## Durability at page completion

Durability is enforced at two points. When a page worker submits its finished
page, the run calls `finalize` with the run's `startedAt` timestamp and then
`assertPageClaimsDurable` for that page before recording the job complete and
advancing the queue. When the whole queue is finished, `finishRepositoryRun`
calls `finalize` and `assertRepositoryClaimsDurable` once more for the
whole-run proof.

`finishRepositoryRun` guards the finish path with a **skipped-snapshot
validation**: before any work, it requires exactly one page snapshot for every
skipped page job, matched by job id and path, and throws an `invalid_state`
error if a skipped job lacks its original snapshot. The skipped page paths form
the `skippedPages` set that flows into both `finalize` and
`assertRepositoryClaimsDurable`. That set also includes `deferredClaimPages`,
so the pages a focused update deliberately left for a later run are excluded
from the whole-run proof on the same footing as genuinely skipped pages.

### Snapshot restore precedes claims finalization

The finish path runs its steps in a deliberate order:

1. Apply abandoned-page deletions, planned deletions, and deleted-claim-page
   reconciliation.
2. `finalizeWikiArtifacts` — the deterministic index/concept wiring using the
   session's current evidence map.
3. **Restore each skipped page's Markdown** from its snapshot — reverting
   skipped pages to their pre-run content.
4. `finalize` and `assertRepositoryClaimsDurable` with `skippedPages` — the
   Claims persistence and whole-run durability proof run **after** the snapshot
   restore, so skipped pages are excluded from persistence but their restored
   Markdown is already in place when the durability proof reads the working
   tree.
5. **Restamp the page manifest** — only pages the current run actually
   regenerated are restamped with this run's source checkpoint; skipped and
   untouched pages retain their prior checkpoint (see below).

This ordering matters because `assertRepositoryClaimsDurable` discovers current
pages from the working tree: by restoring skipped-page Markdown first, the
durability proof does not mistake a skipped page's absent Markdown for a
missing page and fail the run.

### Detecting partial persistence

Both durability proofs compare the session's authoritative projection against
what was actually written to disk; a mismatch means persistence was partial and
the run must be retried rather than recording a false success. The per-page gate
is `assertPageClaimsDurable`, invoked at `submit_page` for the page just
submitted and at `finish` for every page the session still owns. For one page it:

- loads the persisted sidecar and fails fast (`invalid_state`) if none exists —
  the Claims were "not durably persisted";
- re-hashes the current Markdown and rejects a `pageVersion` mismatch — the
  sidecar must ground the exact bytes on disk;
- requires a `verification` record on the sidecar, then confirms that
  verification was projected into the page frontmatter: the Markdown's `verified`
  field must contain an event whose `by` and `at` match the sidecar's
  `verification`, otherwise the Claim set was "not durably projected";
- runs the **session-projection comparison**: `inspectClaims(page)` is the
  authoritative complete Claim set. An id index of the persisted claims is built,
  and a count mismatch fails immediately. Each session Claim must have a
  persisted claim with the same id, an identical statement, and an evidence
  resource set that matches as an order-independent set via `sameResourceSet`
  (resources are deduplicated and sorted by UTF-16 code-unit order; only resource
  identity is compared, never opaque version tokens). Any missing id, changed
  statement, or divergent resource set throws `invalid_state` reporting the page
  was "only partially persisted."

`assertRepositoryClaimsDurable` is the whole-run gate. It discovers current
pages and sidecar pages from the working tree and rejects any sidecar whose
Markdown page no longer exists (an orphan sidecar). It then iterates every page
in the session's `getEvidenceResourcesByPage()` projection — the authoritative
set of pages the run still claims — skipping `excludedPages` and any page whose
session Claim count is zero. Every remaining page must still exist on disk and
pass `assertPageClaimsDurable`.

```mermaid
flowchart TD
  A["assertPageClaimsDurable(page)"] --> B{"sidecar persisted?"}
  B -->|"no"| X1["invalid_state: not durably persisted"]
  B -->|"yes"| C{"pageVersion == hashPage(page)?"}
  C -->|"no"| X2["invalid_state: bytes mismatch"]
  C -->|"yes"| D{"verification record?"}
  D -->|"no"| X3["invalid_state: not verified"]
  D -->|"yes"| E{"verification projected into frontmatter?"}
  E -->|"no"| X4["invalid_state: not durably projected"]
  E -->|"yes"| F["inspectClaims(page) = authoritative set"]
  F --> G{"persisted count == session count?"}
  G -->|"no"| X5["invalid_state: partially persisted"]
  G -->|"yes"| H["per Claim: same id, same statement, sameResourceSet(evidence)"]
  H --> I{"all match?"}
  I -->|"no"| X5
  I -->|"yes"| OK["page durable"]
```

How `assertPageClaimsDurable` proves one page's Claims, page version, and verification are durable, detecting partial persistence by diffing the session projection against the persisted sidecar.

`finalize` accepts an `excludedPages` set (empty by default) and skips every
page it names across all of its work, so callers can exclude pages whose
Markdown was not regenerated. The per-page submit path omits it. The finish
path passes the set of skipped page paths as `excludedPages`, and passes the
same set to `assertRepositoryClaimsDurable`, so skipped pages are excluded from
both final Claims persistence and the whole-run durability proof.

### Restamping only regenerated pages

The manifest restamp at the end of `finishRepositoryRun` no longer stamps every
surviving page with the current run's source checkpoint. Before restamping, the
finish path computes a `producerActorsByPage` map by reading the existing page
manifest and keeping only entries whose `completedRunId` equals the current
run's id — that is, exactly the pages this run actually regenerated (each
recorded by `recordRepositoryPageCompletion` with `run.state.runId`). The
regenerated-page set becomes the only set restamped with
`getRepositoryRunSourceCheckpoint(run.state)`.

Every other tracked page falls into a `preserveSourcePages` set and keeps its
prior checkpoint through `replaceRepositoryPageManifest`'s
`preserveSourcePages` branch: a page this run did not (re)complete — formally
skipped, left untouched because it was outside this run's plan, or already
durable from an earlier run — retains its previous `gitHead` and
`sourceFingerprint`, and its `completedBy`/`completedRunId` provenance is carried
forward unchanged. Because deterministic finalization (`finalizeWikiArtifacts`)
may still rewrite code-owned metadata on such a page, the restamp re-proves the
final Markdown/Claims pair and compares the resulting `pageVersion` against the
prior entry; only if the page bytes actually changed is a refreshed entry
written, otherwise the exact prior entry is retained. A page with no prior
coverage is best-effort seeded from its current durable state, and a seeding
failure is swallowed so a page the run never touched cannot fail the whole run.

Within a regenerated page, finalization persists only pages whose Claim state
actually changed (`dirty`), refuses to persist a page that still carries
unresolved evidence debt, and rechecks every dirty page's evidence against
current source and re-hashes its Markdown before writing the sidecar. Orphan
and deleted-page sidecars are removed in the same pass. This is the point at
which refreshed evidence versions become durable, so a subsequent update's
preflight sees current tokens and can correctly report the page as no longer
stale. A run that finishes with skipped pages or deferred Claim pages (or any
detected source drift) records itself as `interrupted` rather than `complete`,
so the next update resumes rather than no-ops.

## Related pages

- [Grounded Claims](../concepts/grounded-claims.md) — the Claim model, evidence
  resolution, and the store/session/runtime split.
- [Repository Generation](./repository-generation.md) — the init/update
  lifecycle that hosts planning, page workers, and finalization.
- [Source Map](../architecture/source-map.md) — where these modules live in the
  codebase.
