---
type: workflow
title: Wiki Finalization and Link Integrity
description: How OpenWiki deterministically finalizes a run — persisting Claims, projecting them into OKF sources, synchronizing indexes and generated provenance, validating internal wiki links, and re-proving the whole run before deleting .run.json.
tags: [finalization, wiki, okf, link-validation, provenance, claims]
sources:
  - id: openwiki-source-6cb3236b8c1412a26d832fcf
    resource: repo://src/agent/repository-runner.ts
  - id: openwiki-source-adcadc660c1888613ec50f9a
    resource: repo://src/agent/wiki-finalizer.ts
  - id: openwiki-source-0a92e09462f540e5e005c7e4
    resource: repo://src/agent/wiki-link-validator.ts
  - id: openwiki-source-2b28ddc861d155a44b3cc432
    resource: repo://src/claims/brains/code/store.ts
  - id: openwiki-source-674d6e5badef7368ab04f064
    resource: repo://src/generation/page-manifest.ts
  - id: openwiki-source-7c5ecb56558cc061dab24f9d
    resource: repo://src/generation/repository-run.ts
  - id: openwiki-source-080c4525024a9b689e361cbb
    resource: repo://src/generation/run-state.ts
  - id: openwiki-source-9bac7069736f3ea19ed36748
    resource: repo://src/okf/claim-sources.ts
  - id: openwiki-source-54432f9303757678a104d85f
    resource: repo://src/okf/frontmatter.ts
  - id: openwiki-source-bed0edb2a7279f0e40a56c2f
    resource: repo://src/okf/generated-provenance.ts
  - id: openwiki-source-5835357b69a5869be210533b
    resource: repo://src/okf/index-sync.ts
  - id: openwiki-source-5027ec27e972cdf8d0384471
    resource: repo://src/platform/atomic-rename.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
---

# Wiki Finalization and Link Integrity

Finalization is the deterministic, code-owned phase that runs _after_ the agent
has authored page bodies. It never asks the model to make decisions: every
output it writes — directory indexes, OKF `sources`, the `generated` provenance
stamp, broken-link stamps — is derived mechanically from the current wiki bytes
and a snapshot captured before authoring. Its job is to make the wiki internally
consistent and to prove the run is durable before any run state is discarded.

Two functions bracket a run. `prepareWikiForAuthoring` migrates existing
concepts to OKF and captures a pre-authoring baseline; `finalizeWikiArtifacts`
runs the post-authoring pipeline against that baseline. Both live in
`src/agent/wiki-finalizer.ts` and accept an optional `runOperation` wrapper so
callers can attach telemetry to each named step.

## Preparation: migrate, then snapshot

`prepareWikiForAuthoring` runs two ordered operations, `"migrate"` then
`"provenance_snapshot"`. Migration (`migrateWikiToOkf`) normalizes every concept
page's OKF front matter up front, so the agent reads and enriches an
already-conformant wiki instead of a mix of legacy and OKF pages. The snapshot
(`snapshotGeneratedProvenance`) records, for every concept present before the
run, a SHA-256 hash of its Markdown body (front matter excluded) and any valid
prior `generated` producer event. Only hashes and prior events are retained, so
the baseline stays bounded and no temporary files appear beside the
documentation.

The baseline is `PreparedWikiState`. It is serialized into `.run.json` via
`serializePreparedWikiState` (entries sorted by page path for determinism) and
rehydrated with `deserializePreparedWikiState` after a process restart, so a
resumed run finalizes against the same pre-authoring bytes it started with.

## Finalization pipeline

`finalizeWikiArtifacts` first rejects an empty producer actor, then runs its
operations in a fixed internal order: `"mermaid"`, `"index_sync"`, a
repository-only `"link_normalization"`, `"link_validation"`, an optional
`"claims_sources"`, and finally `"generated_provenance"`.

```mermaid
sequenceDiagram
    participant Caller as finishRepositoryRun
    participant Fin as finalizeWikiArtifacts
    participant Mermaid as validateWikiMermaid
    participant Index as synchronizeWikiIndexes
    participant Norm as normalizeRepositoryWikiLinks
    participant LinkVal as validateWikiInternalLinks
    participant Claims as synchronizeClaimSources
    participant Prov as finalizeGeneratedProvenance
    Caller->>Caller: validate skipped jobs match snapshots
    Caller->>Caller: skippedPages = skipped job paths ∪ deferredClaimPages
    Caller->>Caller: createRepositorySourceSnapshot before finish
    Caller->>Caller: build producerActorsByPage from manifest
    Caller->>Caller: apply deletions and reconcile deleted claims
    Caller->>Caller: wrap index_sync to capture frontmatter report
    Caller->>Fin: prepared baseline, at, producerActor, producerActorsByPage, claimSources (minus skippedPages)
    Fin->>Mermaid: validate fenced diagrams
    Fin->>Index: rebuild directory indexes
    Fin->>Norm: rewrite repo-root links to page-relative (repository mode)
    Fin->>LinkVal: stamp broken internal links
    Fin->>Claims: project Claims evidence into OKF sources
    Fin->>Prov: reconcile generated stamps vs baseline
    Caller->>Caller: restore skipped page Markdown from snapshots
    Caller->>Caller: finalize Claims with excludedPages=skippedPages
    Caller->>Caller: assertRepositoryClaimsDurable (excludes skippedPages)
    Caller->>Caller: replaceRepositoryPageManifest (regenerated / preserveSource / preserve skippedPages)
    Caller->>Caller: createRepositorySourceSnapshot again (unless already drifted)
    Caller->>Caller: write interrupted or complete metadata
    Caller->>Caller: remove .run.json last
    Caller->>Caller: emit frontmatter report advisory
```

Whole-run finish sequence. `finalizeWikiArtifacts` runs the ordered
deterministic operations shown in the middle; `finishRepositoryRun` brackets it
with skipped-page validation, Markdown restore, Claims finalization, the
whole-run durability proof, manifest rebuild, and metadata. The caller wraps
the `index_sync` operation so it can capture the `WikiFrontmatterReport`
`finalizeWikiArtifacts` does not itself return, then surfaces that report as a
non-fatal advisory after the run is complete.

The order matters. Mermaid and index synchronization can rewrite page and index
bytes; in `repository` mode, `link_normalization` then rewrites any
repository-root-absolute Markdown destinations to page-relative paths before
links are checked, and link validation runs over the final structure,
including the freshly regenerated indexes. Claims-source projection and
generated-provenance reconciliation both read page bodies, so they run last,
after all other body edits have settled. Because index synchronization may add
or change links, link normalization and validation are both placed after it so
they see the final set of hrefs.

`"claims_sources"` only runs when the caller passes `claimSources`; the
repository run supplies the session's per-page evidence resources (filtered to
exclude the `skippedPages` set, so skipped and deferred-claim pages keep their
prior OKF `sources` projection), while a personal-mode run may omit it.

## What finalization writes deterministically

**Directory indexes.** `synchronizeWikiIndexes` walks every wiki directory and
rebuilds its `index.md` from the directory's entries. Each file link uses the
page's front-matter `title` (falling back to the basename) and `description`;
subdirectory links point at the child directory. Links are sorted by href and an
index is only rewritten when its rendered content actually changed. `index.md`,
`log.md`, and `INSTRUCTIONS.md` are reserved and never treated as concepts.

Only the bundle-root `index.md` carries the OKF marker. Per SPEC §8.1 a
regenerating producer must keep the existing root front matter rather than
discard it, so `renderRootFrontmatter` does not write a fresh block when a
parseable one already exists. Its first choice is a *line edit* — it runs the
block through `setFrontmatterField("okf_version", OKF_VERSION)`, which replaces
or appends only that one `okf_version` line and preserves every other key,
value, and line byte-for-byte (the same line-preserving helper the translation
middleware uses for `openwiki_translation_pending`). Bundle metadata such as
`title`, `description`, `license`, and producer extension keys therefore
survives a regenerating run. When a layout defeats the line edit (a quoted key,
an alias, a flow-style or indented root), it falls back to re-serializing the
parsed mapping with every key and value preserved but its layout, anchors, and
YAML comments not. A missing or unparseable block is replaced with a fresh one
holding just `okf_version: "0.3"` (the current `OKF_VERSION`). Subdirectory
indexes carry no front matter at all. See [OKF Output](../concepts/okf-output.md)
for the validator/repairer internals this builds on.

`synchronizeWikiIndexes` also returns a `WikiFrontmatterReport` — two
report-only signal lists that *do not* affect the OKF repair it feeds. It
records wiki-root-relative paths of pages still carrying `openwiki_generated:
true` after the pass (their `type`/`title` were code-derived rather than
authored) and pages indexed without a usable `description` (matching what the
index actually renders). Because `finalizeWikiArtifacts` does not return these
signals, `finishRepositoryRun` wraps the `index_sync` operation to capture the
report, then emits both lists as a single non-fatal operator-facing text
advisory after the run completes (via the same event channel used for the
source-changed notice). Neither signal changes what the run persisted; it only
reports metadata the deterministic pass leaves as-is by design.

**OKF `sources`.** `synchronizeClaimSources` projects each page's Claims
evidence files into that page's OKF `sources` front matter. Precise line ranges
are collapsed to whole-file repository resources, and each projected entry gets a
deterministic id (`openwiki-source-` + a truncated SHA-256 of the resource).
Producer-authored source entries are preserved; only OpenWiki-owned entries
(identified by that id prefix) are replaced, so a later reconciliation touches
only its own projection. Pages without Claims state are left untouched, and a
page is skipped if its resource set is already equal.

**Generated provenance.** `finalizeGeneratedProvenance` compares each concept's
current body hash against the pre-authoring baseline. A new page, or one whose
body changed in any way, receives the run stamp — `generated: {by, at}` with the
producer actor and the shared run timestamp — and its `timestamp` field is
removed. An unchanged body keeps its prior stamp: if the agent rewrote or dropped
the `generated` field on a body it did not otherwise change, the pre-run event is
restored (or removed if the page was previously unstamped) so provenance never
advances for a no-op edit. Body hashing excludes front matter and retains
whitespace, so any real prose change advances the stamp.

For a multi-session run, `finishRepositoryRun` builds a per-page producer-actor
map (`producerActorsByPage`) from the page manifest, recording the actor that
actually completed each page in this run. `finalizeGeneratedProvenance` uses that
map to stamp each changed page with its completing actor, falling back to the
run-level `producerActor` when no page-specific override exists.

Provenance finalization is best-effort: if a page cannot be read during the pass,
the rest of the finalized wiki is preserved rather than failing the complete run,
since generated provenance is optional trust metadata. For changed pages, only
terminal line endings are canonicalized; prose wrapping, indentation, and every
other producer-authored Markdown choice remain untouched.

## Page-relative link normalization

Before links are validated, a repository-mode run rewrites every
repository-root-absolute Markdown destination to a path *relative to the page
that links it*. `normalizeRepositoryWikiLinks`
(`src/agent/wiki-link-validator.ts`) walks every Markdown file under `/openwiki`
— concept pages *and* regenerated `index.md` files — and, for each inline link
whose destination is an absolute path (a leading `/`, or a `repo://`-prefixed
source locator stripped to `/`), replaces it with the `posix.relative` path from
the source file's own directory. A link to the repository root itself becomes
`./`. Only the path segment is rewritten; anchors and trailing slashes are
preserved, and links already relative or external are left untouched. Edits
are applied right-to-left within each line so earlier
destination offsets stay valid, and a file is rewritten only when its content
actually changes.

This is why link normalization sits between `index_sync` and
`link_validation` in the pipeline. Index synchronization may emit fresh
root-absolute destinations (its directory links point at child directories), and
those destinations must be page-relative before the validator flags
root-absolute hrefs as broken. The normalization pass is repository-only: in
`local-wiki` mode the backend root already *is* the wiki root, so there is no
separate repository root to rewrite away.

The normalization also underpins how authors write repository links during
generation. Page workers link by repository-root path (a leading `/`) or with a
`repo://`-prefixed source locator — the same form used in Claims evidence —
which keeps authoring independent of where the wiki folder sits. At finalization,
`finalizeWikiArtifacts` converts every such root-absolute destination to a path
relative to the linking page, so links resolve at any wiki folder depth without
the author computing `../` paths by hand. The validator then refuses any link
that escapes the root: `resolveRepoLinkPath` resolves a relative path against
the source file's directory _before_ normalization and returns an `ABOVE_ROOT`
sentinel when the joined path still begins with `..`, so a link whose `..`
segments climb above the repository or wiki root is flagged *"climbs above the
… root"* rather than being silently truncated.

## Link-validation invariants

`validateWikiInternalLinks` (`src/agent/wiki-link-validator.ts`) checks relative
internal links and GitHub-style heading anchors. It does not fail the run on a
broken link; instead it stamps each break in place with an HTML comment
(`<!-- openwiki: broken internal link ... -->`) directly above the offending
line, so a later update run can find and repair it inline. Prior stamps are
stripped before each pass, so a fixed link leaves no residual comment and stamps
never accumulate across runs.

The validator enforces these invariants on generated pages:

- **External and empty links are ignored.** Any href with a URI scheme or a
  protocol-relative `//` prefix, and any empty href, is skipped.
- **Link syntax inside code is ignored.** Fenced code blocks (backtick or tilde
  fences) and inline code spans are masked before link extraction, so
  `[text](url)` appearing inside code is never treated as a link. Heading
  extraction preserves inline code text because it contributes to anchor slugs,
  so a heading like `## Use \`foo\`` exposes the `#use-foo` anchor.
- **Targets are checked against the whole repository, not just the wiki.** A
  wiki page may legitimately link to a repo file (a design doc, a source file);
  a link is broken only when its target genuinely does not exist. Paths are
  resolved leading-slash-absolute from the virtual filesystem root or relative
  to the source file, then normalized and required to stay under the repo root.
  A relative path whose `..` segments climb above the backend root is flagged
  with *"climbs above the … root"* (resolved by `resolveRepoLinkPath` before the
  existence check, so excess `..` segments survive normalization), and an
  unresolvable path yields *"cannot be resolved"*.
- **Root-absolute links are flagged in `repository` mode but tolerated in
  `local-wiki` mode.** In `repository` mode a leading-slash path (e.g.
  `/openwiki/foo.md`) is flagged outright, *before* existence is even checked,
  because no real consumer resolves it against the repository root: a coding
  agent reads the page relative to its own directory, GitHub's Markdown
  renderer treats a leading `/` as relative to the `github.com` domain, and
  local viewers agree. In `local-wiki` mode the backend root already *is* the
  wiki root, so a root-absolute path there can be the consumer's intended
  convention and is left unflagged. Either way the existence check resolves the
  target against the whole repo, so this rule is purely about flagging the
  *form* of the href, not its resolvability.
- **Heading anchors are validated only against Markdown targets.** Same-page
  anchors are checked against the source's own headings; cross-file anchors are
  checked against the target's headings only when the target is a `.md` file.
  Anchors on directories are out of scope and never flagged. GitHub line anchors
  (`#L10`, `#L10-L20`, `#L10C2-L20C8`) are recognized by the `LINE_ANCHOR_PATTERN`
  and left unflagged on *every* target, including `.md` files: GitHub resolves
  them against the file's source lines, not its headings, so they are never
  treated as broken heading anchors.
- **Anchor slugs mirror GitHub exactly.** Slugs are lowercased with punctuation
  removed, each whitespace character replaced by a single hyphen (not collapsed),
  duplicates suffixed `-1`, `-2`, …, and Unicode letters, numbers, and combining
  marks kept — matching `github-slugger` so non-English and decomposed-accent
  anchors resolve.

Reserved control files (`index.md`, `log.md`, `INSTRUCTIONS.md`) and dotfiles
are excluded from scanning. A `WikiLinkReport` records files scanned, links
checked, issues found, and which files were stamped.

## The whole-run proof before .run.json is removed

Finalization is invoked from `finishRepositoryRun`
(`src/generation/repository-run.ts`), which wraps it in a strict durability
proof. Each `submit_page` already persists and proves that one page's Claims
match its Markdown bytes (`assertPageClaimsDurable`), but the strict whole-run
proof deliberately waits until every page job is complete — every job is
`complete` or `skipped`, with none left `pending` — before running once more
across the whole wiki.

At finish, the sequence is:

1. **Refuse without a plan or with pending jobs.** `finishRepositoryRun` throws
   if no plan was submitted or if any page job is still `pending`.
2. **Validate the skipped-page-snapshot contract.** A page job may be `skipped`
   (via `skipRepositoryPage`, which rolls a failed worker back from its
   `RepositoryPageSnapshot` and writes `"interrupted"` metadata). `finish`
   accepts an optional `skippedPageSnapshots` list and requires that the
   formally skipped jobs and the supplied snapshots agree exactly — one snapshot
   per skipped job, each snapshot's `jobId` and `path` matching the job. Mismatched
   counts or paths fail the run with *"Every skipped OpenWiki page job requires
   its original page snapshot before finish."* before any wiki bytes are touched.
   The snapshot carries the page's pre-worker Markdown (or `null` when it did not
   exist) and its pre-worker Claims sidecar.

   `finish` then builds the `skippedPages` set that flows through every later
   exclusion. It is the union of the formally skipped job paths and the plan's
   `deferredClaimPages` — pages the planner routed around this run because their
   Claim issues were not resolvable here. Deferred-claim pages are *not* skipped
   jobs and need no snapshot: they were never opened by a worker, so their
   Markdown and Claims sidecar already sit at their prior checkpoint. They are
   folded into `skippedPages` so the same exclusions apply to them — they are
   dropped from the authoritative Claim set, from the session's per-page
   evidence resources projected into OKF `sources`, and from the per-page
   producer-actor map (`producerActorsByPage` only records pages this run
   actually completed), so a deferred page keeps its prior source checkpoint and
   verification rather than being re-proved against bytes this run did not
   regenerate.
3. **Record the pre-finish source state and build per-page producers.**
   `createRepositorySourceSnapshot` recomputes the model-visible repository source
   fingerprint; `finishRepositoryRun` compares it against the planned
   `run.state.sourceFingerprint` and captures the boolean
   `sourceChangedBeforeFinish` before any finalization runs. This is a *recording*
   check, not a gate: it never throws. `finishRepositoryRun` then reads the page
   manifest and builds `producerActorsByPage`, mapping each page completed in this
   run to the actor that completed it, so provenance stamps record the actual
   completing session.
4. **Apply deletions and reconcile deleted Claims.** Abandoned generated pages
   and the plan's explicit `deletePages` are removed, and
   `reconcileDeletedClaimPages` records deletions for any sidecar whose Markdown
   page no longer exists. The two backend-deletion helpers
   (`applyAbandonedGeneratedPageDeletions` and `applyPlannedDeletions`) tolerate
   a not-found backend error via `isNotFoundBackendError`, so deleting a page
   that no longer exists on disk does not abort finalization.
   `reconcileDeletedClaimPages` performs no backend delete itself — it only
   records Claim-session deletions for orphaned sidecars — so it needs no
   not-found tolerance. `isNotFoundBackendError` matches the standard
   `"file_not_found"` code, the human-readable `"not found"` string, and
   filesystem-backend ENOENT messages (via the anchored `ENOENT_ERROR_PATTERN`,
   which matches `ENOENT:` only at the start of the message or right after a
   `'<path>':` prefix, so a page whose name contains "enoent" never matches);
   the ENOENT arm covers a missing file _or_ a missing parent directory.
5. **Run `finalizeWikiArtifacts`** against the rehydrated pre-authoring
   baseline, the run timestamp, the producer actor, the per-page producer-actor
   map, and the session's per-page evidence resources. The repository run wraps
   the `index_sync` operation in `captureFrontmatterReport` so it can intercept
   the `WikiFrontmatterReport` `finalizeWikiArtifacts` does not itself return —
   the wrapper passes every other operation through unchanged — and stash the
   index-sync report for the advisory emitted at the end.
6. **Restore skipped page Markdown.** After finalization, each skipped job's
   snapshot is replayed through `restoreRepositoryPageMarkdown`, writing the
   original bytes back (or deleting the file when the snapshot Markdown is
   `null`; a missing file on that delete is tolerated via
   `isNotFoundBackendError`, so a page already removed by a deletion step does
   not abort the restore). This runs _after_
   `finalizeWikiArtifacts` so index synchronization and provenance stamping see
   the final wiki structure; the skipped pages are then returned to their
   pre-worker state, which is the structure the snapshot contract guaranteed.
   Only the Markdown is restored here — the Claims sidecar was already restored
   by `skipRepositoryPage`, and the Claims runtime is re-prepared to drop the
   skipped pages from the authoritative set.
7. **Finalize the Claims runtime** with `excludedPages` set to `skippedPages`
   (the union of formally skipped job paths and `deferredClaimPages`), so those
   pages are dropped from the authoritative Claim set rather than verified against
   bytes that were just restored (skipped jobs) or that this run never touched
   (deferred-claim pages).
8. **`assertRepositoryClaimsDurable`** (also excluding `skippedPages`) confirms
   no orphaned Claims sidecars remain and that every non-empty Claim set matches
   a durable sidecar and the final Markdown bytes exactly.
9. **Rebuild the page manifest.** After the durability proof,
   `finishRepositoryRun` discovers the surviving factual pages from the Claims
   store (`store.discoverPages()`) and partitions them before calling
   `replaceRepositoryPageManifest`. It computes two sets from that inventory:

   - **`regeneratedPages`** — pages this run actually (re)completed, taken from
     `producerActorsByPage.keys()` (manifest entries whose
     `completedRunId === run.state.runId`). These are the only pages restamped with
     the current run's source checkpoint
     (`getRepositoryRunSourceCheckpoint(run.state)`), so a stale manifest entry can
     never promote a page this run did not re-prove.
   - **`preserveSourcePages`** — every other tracked current page: pages left
     untouched because they were outside this run's plan, plus pages already
     durable from an earlier run, minus the skipped pages. These keep their _prior_
     `gitHead`/`sourceFingerprint` checkpoint rather than being advanced to the
     current run's, but deterministic finalization may have rewritten code-owned
     metadata on their body, so their final Markdown/Claims pair is re-proved and
     `pageVersion` is refreshed only when the final bytes actually changed.

   `skippedPages` is passed as `preservePages`. Inside
   `replaceRepositoryPageManifest`, each surviving page falls into exactly one of
   three branches: a `preservePages` entry is copied verbatim from the previous
   manifest (so a later update can fast-forward a skipped page from its intact
   prior coverage); a `preserveSourcePages` entry re-invokes `buildManifestEntry`
   against the entry's _own_ prior checkpoint (re-hashing the final Markdown and
   re-checking the Claims sidecar) and keeps the previous entry when the refreshed
   `pageVersion` is identical, otherwise writes the refreshed entry — or, if no
   prior coverage exists, attempts to seed a first entry from the current run's
   checkpoint and tolerates a `RepositoryRunError` by leaving the page uncovered for
   full review; every other page is restamped with the current run's source
   checkpoint. The net effect is that untouched pages keep their prior source
   coverage while every retained entry still matches the final durable bytes.
10. **Recompute source drift after finalization.** When
    `sourceChangedBeforeFinish` was already true the run skips the second snapshot
    entirely (its checkpoint would not be advanced anyway); otherwise
    `createRepositorySourceSnapshot` runs a second time and the final
    `sourceChanged` is `sourceChangedBeforeFinish || (<changed after finalization>)`,
    where the second check compares the new snapshot's fingerprint against
    `run.state.sourceFingerprint`. Source drift does **not** fail or re-plan the
    run — the run still completes, but records `"interrupted"` metadata (below)
    and returns `{ status: "complete", sourceChanged: true }` so the native
    runner can surface a message telling the user to run `openwiki --update` to
    reconcile the drifted source.
11. **Write run metadata.** When any pages were skipped **or** the source
    drifted, `writeLastUpdateMetadata` records `"interrupted"` (no content
    snapshot, so the next update's no-op check will not skip a retry). Otherwise
    `persistRunMetadataIfChanged` records `"complete"` against the pre-run
    content snapshot, clearing any prior interrupted status.
12. **Delete `.run.json` last** (`removeRepositoryRunState`). Removing the run
    state after every gate passes is what makes finalization crash-safe: the run
    is never marked complete until the finalized wiki has been re-proven durable.
13. **Emit the frontmatter report advisory.** Only after `.run.json` is removed
    does `finishRepositoryRun` call `emitFrontmatterReportEvent`, surfacing the
    index-sync report captured in step 5 (code-derived frontmatter, missing
    descriptions) as a non-fatal text event on the same channel as the
    source-changed notice. It is deliberately last and outside the durability
    gates because it changes nothing this run persisted.

The **source fingerprint is checked up to twice** — before finalization, and
again after the durability proof unless the pre-finish check already detected
drift — so a run cannot finalize against one source state while the
model-visible source has since drifted without that drift being recorded. The
run always completes; drift is reported through the return value and the
`"interrupted"` checkpoint rather than by re-planning. Any earlier failure
leaves the run state on disk, so `begin()` can reconstruct and retry.

## Atomic writes and the Windows rename retry

Finalization's durable guarantees rest on atomic file replacement. Each
code-owned artifact — the Claims sidecar, the page manifest, `.run.json`,
the update-metadata file, and the OKF integrations manifest — is written to a
temporary sibling and then renamed over the destination with
`renameAtomicFile` (`src/platform/atomic-rename.ts`). A rename is the only
operation that makes a file appear atomically, so a crash between the temporary
write and the rename can never leave a half-written artifact that the
durability proof would mistake for complete.

On Windows the final rename can fail transiently: antivirus scanners, search
indexers, and other handles can briefly hold the destination, producing
`EPERM` or `EBUSY`. A raw throw there would skip a page or interrupt the run
over a lock the process does not actually own. `renameAtomicFile` therefore
retries those two codes, but only on `win32`, with a small exponential backoff
(`[10, 20, 40, 80, 160]` ms) and only while an entry remains. Any other
platform, any other error code, or exhausting the backoff schedule rethrows
immediately, so a genuinely broken write is never masked as a transient lock.
The retry lets the atomic write finish without skipping a page or
interrupting the run.

## Related

- [Grounded Claims](../concepts/grounded-claims.md) — the Claim model whose
  evidence finalization projects into OKF `sources`.
- [OKF Output](../concepts/okf-output.md) — the front-matter and index format
  finalization writes.
- [Repository Generation](repository-generation.md) — the run lifecycle that
  brackets authoring with preparation and finalization.
