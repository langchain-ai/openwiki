---
type: concept
title: Open Knowledge Format Output
description: How OpenWiki produces OKF v0.3-compliant pages — validated YAML frontmatter, code-owned generation provenance, synchronized directory indexes, and Mermaid diagrams that are validated and degraded before they reach a renderer.
tags: [okf, frontmatter, provenance, index, mermaid, wiki-finalization]
verified:
  - by: openwiki/0.11.0
    at: 2026-12-26T08:04:48.429Z
sources:
  - id: openwiki-source-adcadc660c1888613ec50f9a
    resource: repo://src/agent/wiki-finalizer.ts
  - id: openwiki-source-239b2968fb2bcd073e89cedc
    resource: repo://src/claims/brains/code/runtime.ts
  - id: openwiki-source-1324a62ac93d0625148b498e
    resource: repo://src/mermaid/dom-shim.ts
  - id: openwiki-source-4fbeebe90bb8c6910ecd1b3d
    resource: repo://src/mermaid/fences.ts
  - id: openwiki-source-3a971b24f14be56fa16b8e4b
    resource: repo://src/mermaid/validate.ts
  - id: openwiki-source-3fe3d5f6fe125af314c54067
    resource: repo://src/mermaid/wiki.ts
  - id: openwiki-source-95484b6dcd037757691dcbb2
    resource: repo://src/okf/claims-verification.ts
  - id: openwiki-source-54432f9303757678a104d85f
    resource: repo://src/okf/frontmatter.ts
  - id: openwiki-source-bed0edb2a7279f0e40a56c2f
    resource: repo://src/okf/generated-provenance.ts
  - id: openwiki-source-e7e998b0add0bd5faea5e634
    resource: repo://src/okf/index-labels.ts
  - id: openwiki-source-5835357b69a5869be210533b
    resource: repo://src/okf/index-sync.ts
  - id: openwiki-source-4a038504622ac182ad669f20
    resource: repo://src/okf/version.ts
generated: { by: "openwiki/0.11.0", at: "2026-12-26T08:04:48.429Z" }
---

# Open Knowledge Format Output

OpenWiki emits documentation in the Open Knowledge Format (OKF): every concept
page begins with a validated YAML frontmatter block, carries code-owned
generation provenance, is reachable through a deterministically synchronized
directory `index.md`, and may embed Mermaid diagrams that are validated (and, if
broken, degraded) before the wiki is finalized. These guarantees are applied by
deterministic post-authoring passes rather than by the authoring agent, so the
persisted wiki is conformant regardless of what the agent wrote.

These passes run in a fixed order inside the wiki finalizer: a pre-run
preparation phase migrates existing pages to OKF and snapshots provenance, and a
post-authoring phase validates Mermaid, synchronizes indexes, normalizes
repository wiki links, validates internal links, synchronizes claim sources, and
finalizes generated provenance. See
[wiki finalization](../workflows/wiki-finalization.md) for the surrounding
lifecycle and [architecture overview](../architecture/overview.md) for where OKF
output sits in the system.

```mermaid
flowchart LR
    A["migrate frontmatter to OKF"] --> B["snapshot generated provenance"]
    B --> C["agent authors pages"]
    C --> D["validate Mermaid fences"]
    D --> E["synchronize indexes"]
    E --> F["normalize repository links"]
    F --> G["validate internal links"]
    G --> H["synchronize claim sources"]
    H --> I["finalize generated provenance"]
```

Preparation migrates pages and snapshots provenance; finalization then runs
Mermaid validation, index sync, repository link normalization (repository output
only), link validation, claim-source sync, and provenance finalization in that
fixed order.

## Frontmatter fields and validation

`validateOkfFrontmatter` parses the leading `---` block and reports structured
issues (each with a stable code, optional line, and message) rather than
throwing, so callers get machine-readable validation results. The one required
field is `type`; when it is absent the validation fails with a `missing_type`
issue. Optional string fields (`type`, `title`, `description`, `resource`, and
the tolerated legacy `timestamp`) must be non-empty strings when present, and
`tags`, when present, must be a YAML list of non-empty strings.

Beyond the core fields, the validator checks the OKF v0.3 provenance, trust, and
lifecycle families when they appear (SPEC §5): `generated` must be an actor
event — a mapping with a non-empty string `by` and an optional `at` timestamp;
`verified` may be a single such event or a list of them, each tolerating an
absent `at` (§11.2 rule 3 lets consumers ignore an at-less event, which is no
reason for repair to delete it); `sources` must be a list of mappings each with a
non-empty `resource`; `status` must not be null, blank, or an empty list (an
absent `status` means `stable`), while any value outside `draft`/`stable` —
including an unrecognized one — is kept rather than rejected, because readers
treat it as not-current through `isCurrentOkfStatus`; and `stale_after` must be
an OKF timestamp (an RFC 3339 datetime with an explicit offset, or a
`YYYY-MM-DD` date). Unknown producer-defined keys inside these entries are
tolerated so extensions (such as `superseded_by` on a deprecated page, or an
`x-acme-ticket` inside a `verified` event) survive round trips.

Timestamps are validated against real calendar components, not just a regex
shape, and the date-time form requires an explicit offset so freshness
comparisons never depend on a consumer's local timezone. The grammar accepts
the RFC 3339 `date-time` form — case-insensitive `T`/`Z`, optional fractional
seconds, a trailing `Z` or numeric offset, and leap second `60` — plus the
date-only `YYYY-MM-DD` form meaning the start of that day in UTC. This widened
grammar applies to `stale_after`, `generated.at`, and `verified[].at`.

`isCurrentOkfStatus` reports whether a concept's `status` leaves it current
(§5.4): `undefined`, an absent-equivalent value (null, blank, or empty list), or
the strings `draft`/`stable` are current; `deprecated` and any unrecognized
value are not current. `isAbsentEquivalent` defines exactly the values repair
removes from `status`, so repair never changes what `isCurrentOkfStatus`
reports — a page hidden from current-knowledge filters stays hidden, and a
visible page stays visible, across a repair.

Authors own `type`, `title`, `description`, and `tags`. OpenWiki owns the
provenance/trust fields (`generated`, `verified`, `sources`) and control
markers, and writes them deterministically — pages should not hand-author them.

## Repairing non-conformant pages

Before the agent runs, `migrateWikiToOkf` normalizes every concept page so the
agent operates over an already-conformant wiki. `normalizeConceptContent`
delegates to `repairOkfFrontmatter`, which applies a conservative rule: if the
frontmatter already parses and validates, the page is left byte-for-byte
unchanged. When the YAML mapping is parseable but a recognized field is invalid,
the repair is surgical — only the offending recognized field is rewritten or
removed through the line-preserving setters, so every unrelated line (including
producer extension fields such as `openwiki_translation_pending`) survives
byte-for-byte. A missing or invalid `type` receives the localized fallback and
stamps `openwiki_generated: true` (via `OPENWIKI_GENERATED_FIELD`) so the agent
knows the metadata was code-derived; an invalid `title` is re-derived from the
first H1 or filename; invalid optional scalars are removed; a scalar `tags`
value is read as a single tag (never split at commas) and non-string entries are
filtered; non-conformant `verified` and `sources` entries are filtered to the
conformant subset and re-rendered; an absent-equivalent `status` is removed;
and an unprovable `stale_after` is removed rather than rewritten into a false
assertion.

Because repair only widens — it removes or rewrites exactly what the validator
rejects and never touches what the validator accepts — valid producer
extensions and valid provenance survive. A page that already declares a usable
`type` is never rewritten even when optional fields contain junk; the index
generator simply ignores unusable optional values.

Only when the YAML mapping itself is unparseable, or the surgical repair still
cannot produce a valid block, does `repairOkfFrontmatter` fall back to
`rebuildMinimalConcept`: the entire frontmatter is discarded and replaced with
the smallest truthful valid block — just `type`, `title`, and
`openwiki_generated: true`, emitted by `renderFrontmatter` — prepended to the
original body. In this fallback path producer extensions are lost, which is why
it is reserved for genuinely unusable YAML. `renderFrontmatter` emits the
`openwiki_generated: true` marker through `OPENWIKI_GENERATED_FIELD` so the flag
is named consistently with the surgical path.

`deriveMinimalFrontmatter` supplies only `type` (defaulting to a localized
"Reference") and a `title` taken from the first H1 or the filename; it
deliberately omits `description`, since a code-guessed one is usually poor.

## Editing frontmatter without destroying it

Most frontmatter writes edit the raw block line-by-line rather than parsing and
re-rendering, because a full re-render only knows a fixed set of fields and would
drop producer extensions. `setFrontmatterField` sets or replaces one scalar field
(JSON-quoting the value so colons stay safe) while preserving every other line;
`setGeneratedEvent` writes the `generated` mapping as a single-line flow mapping;
`setOkfSources` and `setOkfVerified` replace an entire structured field, rendering
only that field through YAML and removing it when given an empty list;
`removeFrontmatterField` drops a field (and the whole block if it becomes empty);
and `setFrontmatterValue` renders one structured YAML field (used internally by
repair for `tags` and the `openwiki_generated` marker). This byte-preserving
discipline is what lets deterministic producers stamp code-owned metadata without
normalizing author-written frontmatter.

Each of those writers funnels through `replaceFrontmatterFieldBlock`, which
locates the target top-level field and its full span of continuation lines, then
splices only that span. A continuation line is a blank line, an indented line,
or a compact block-sequence item (`- ` written at the parent key's own column —
the form PyYAML emits by default for unindented list items). Treating those
unindented `- ` items as continuations is what keeps a multi-line `sources` or
`verified` list written by an external producer from being split when a single
field is rewritten; without it, the orphaned sequence items would survive as
stray top-level lines after the field is removed.

## Generation provenance

The `generated` frontmatter event records who produced a page's body and when.
It is reconciled deterministically around the run so it advances only when a body
actually changes. Before authoring, `snapshotGeneratedProvenance` records, for
every existing concept, a SHA-256 hash of the exact Markdown body (frontmatter
excluded, whitespace retained) and the prior valid `generated` event.

After authoring, `finalizeGeneratedProvenance` walks every concept again and
compares body hashes: a new page or any page whose body changed receives the run
stamp (`{by: producerActor, at: now}`, and any legacy `timestamp` field is
removed); an unchanged body has its prior stamp restored, so an agent rewrite
that removed or altered the event cannot spuriously advance it, and a page that
was previously unstamped stays unstamped. The finalizer refuses to run with an
empty producer actor (or an empty page-specific override). The snapshot is
serialized in a deterministic sorted order so it survives a process restart
between the two phases.

```mermaid
sequenceDiagram
    participant Prep as Preparation
    participant Agent
    participant Final as Finalization
    Prep->>Prep: snapshot body hash and prior generated event
    Agent->>Agent: author or rewrite page bodies
    Final->>Final: rehash each body
    alt body changed or new page
        Final->>Final: stamp generated by producer at run time and drop timestamp
    else body unchanged
        Final->>Final: restore prior generated event
    end
```

Provenance is reconciled by comparing pre-run and post-run body hashes.

## Verification provenance

The `verified` stamp records who attested to a page's Claims and when. Like
`generated`, it is code-owned metadata that a deterministic pass reconciles
against durable state rather than something the agent authors by hand. The
projection is driven by the Claims runtime after it finalizes page versions:
`synchronizeClaimsVerification` receives the active durable verification event
per page and rewrites each concept's `verified` field through the OKF
frontmatter writer.

The projector is selective about what it owns. For every participating page it
reads the current `verified` events, drops only those whose `by` actor belongs
to the OpenWiki family (matched by the `openwiki/` prefix), and keeps every
other event — human attestations, CI bot events, and producer extensions —
untouched. The active event from the run (if any) is appended to that retained
set; a page with no active durable event simply keeps its retained set. Only
OpenWiki-owned attestations are ever replaced, so a verifier outside the
`openwiki/` family is never silently overwritten. The final field is written
through `setOkfVerified` and re-repaired, so the same byte-preserving setter
discipline that protects `generated` protects `verified`.

To avoid diff noise, the projector is idempotent and no-op-skipping. When the
computed event list already equals the existing one and the existing field is
already in canonical list form, the page is left unchanged; otherwise only the
`verified` field is re-rendered. It also repairs frontmatter before reading
(`repairOkfFrontmatter`) so malformed producer YAML is normalized while
projecting. If a page's Claims sidecar hash refresh fails after the stamp is
written, `rollbackClaimsVerification` restores the exact pre-projection Markdown
captured for that page, so a stale version cannot persist alongside a fresh
stamp. See [grounded claims](grounded-claims.md) for the Claims lifecycle this
projection closes.

## Index synchronization

`synchronizeWikiIndexes` renders an `index.md` for every directory in the wiki.
It recursively collects directories, and for each one lists concept files and
subdirectories, skipping hidden entries and the reserved `index.md`, `log.md`,
and `INSTRUCTIONS.md`. Each file link uses the page's `title` (falling back to the
basename) and its `description` from validated frontmatter as the link caption;
subdirectory links point at the child folder. Links are sorted by href, and file
labels are Markdown-escaped. An index is written only when its rendered content
differs from what already exists, so unchanged indexes produce no diff noise.

Index synchronization also normalizes each concept file it visits (via the same
`normalizeConceptFile`/`normalizeConceptContent` path) so it can read clean
metadata. Only the root directory's index carries an `okf_version: "0.3"`
frontmatter marker (the value of `OKF_VERSION`); nested directory indexes have no
frontmatter. `renderRootFrontmatter` preserves existing root index front matter
per SPEC §8.1: a regenerating producer keeps every other key, value, and line as
written. Its first choice is a line edit that replaces or appends only the
`okf_version` line through `setFrontmatterField`; when a layout defeats the line
edit (a quoted key, alias, flow-style or indented root) it falls back to
re-serializing the parsed mapping with every key and value preserved (its layout,
anchors, and comments are not). A missing or unparseable block is replaced with a
fresh one declaring only `okf_version`.

`synchronizeWikiIndexes` is the post-authoring counterpart of the pre-run
`migrateWikiToOkf`. `migrateWikiToOkf` normalizes every concept page's
frontmatter in place without touching indexes, so the agent authors over an
already-conformant wiki; `synchronizeWikiIndexes` runs after authoring, re-normalizes
each concept file it visits (to read a clean `title`/`description` for the index
links), and renders the directory indexes. Both passes share the same
`normalizeConceptFile`/`normalizeConceptContent` repair path, so a page is
normalized at least once per run regardless of which pass reaches it first.

While synchronizing, `synchronizeWikiIndexes` also collects report-only
frontmatter signals into a `WikiFrontmatterReport`: `generatedPages` lists
pages still carrying `openwiki_generated: true` (meaning their `type`/`title`
were code-derived rather than authored), and `missingDescriptionPages` lists
pages indexed without a usable `description`, matching what the index actually
renders. These signals let an operator see metadata quality the deterministic
pass leaves as-is by design; they do not affect `validateOkfFrontmatter` or the
OKF repair it feeds, and they never fail the run — a page with a code-derived
type or a missing description is still indexed and still finalized.

The two section headings ("Files" and "Directories") and the derived concept
`type` word ("Reference") are treated as structural navigation chrome rather than
translated prose. `resolveIndexLabels` and `resolveConceptTypeLabel` look them up
from curated per-language tables keyed by BCP-47 tag, trying the full tag, then
the primary subtag, then falling back to English — so an unlisted or malformed
language degrades to English headings deterministically and without a model call.

## Mermaid validation pipeline

Diagrams embedded in generated pages pass through a validation pipeline before
the wiki is finalized, so a broken diagram never reaches a renderer.

`extractMermaidFences` scans a Markdown document line-by-line and returns every
fenced `mermaid` block, recording line indices, indentation, and the backtick
marker so fences round-trip on rewrite. It tracks generic fences too, so a
`mermaid` example nested inside a longer `markdown` fence is ignored rather
than mistaken for a real diagram.

`findInvalidMermaidFences` parses each extracted fence. When the optional
`mermaid` and `jsdom` peer dependencies are installed, `loadMermaid` returns the
authoritative parser and each fence is checked with `mermaid.parse`. When they
are absent, validation falls back to `heuristicError`, a deliberately
conservative check that flags only near-certain breakages (a reserved `end` used
as a flowchart node id, a semicolon inside a label, or an unescaped angle bracket
inside a label) so a valid diagram is never degraded.

`loadMermaid` imports mermaid lazily and memoizes the result, and it always calls
`ensureDomGlobals` first. The DOM shim installs a jsdom `window` and `document`
because Mermaid's flowchart and state-diagram parsers call DOMPurify, which
requires a DOM; in bare Node those diagram types otherwise fail to parse. Because
ordering matters — the globals must exist before mermaid is first imported —
mermaid must be loaded only through `loadMermaid` and never imported directly
elsewhere. A missing peer dependency (or any load failure) resolves to
`undefined` and falls back to heuristics rather than crashing the run.

```mermaid
flowchart TD
    A["extract mermaid fences"] --> B{"any fences?"}
    B -->|no| Z["document unchanged"]
    B -->|yes| C{"mermaid and jsdom installed?"}
    C -->|yes| D["parse each fence with mermaid"]
    C -->|no| E["heuristic check per fence"]
    D --> F{"any invalid?"}
    E --> F
    F -->|no| Z
    F -->|yes| G["degrade invalid fences to text plus comment"]
```

Fence extraction feeds parser or heuristic validation, and only invalid fences are degraded.

When a fence is invalid, `degradeInvalidMermaidFences` rewrites the document
bottom-up (so earlier line indices stay valid), replacing each broken `mermaid`
fence with a plain `text` fence carrying the original body, preceded by an HTML
comment beginning `openwiki: mermaid parse failed` that embeds the parser error.
The comment lets a later update run find the degraded diagram inline and repair
it. A document whose every fence parses is returned unchanged. Parser errors are
made safe for the comment by `sanitizeMermaidError`, which redacts secrets via
`sanitizeDiagnosticText`, flattens the message to one line while keeping the
useful `Expecting ... got ...` diagnosis and dropping caret-underline noise,
collapses every run of two or more hyphens to one (so `--` never terminates the
comment), and length-caps the result.

`validateWikiMermaid` drives this across the whole generated wiki. It walks the
wiki through the backend virtual filesystem (rooted at `/` for `local-wiki`
output and at the configured repository wiki root — `/openwiki` by default — for
`repository` output), scans every non-reserved Markdown file, degrades invalid
fences in place, and reports how many files were scanned, how many fences were
checked, how many were degraded, and which files were rewritten. Files with no
failing fences are left byte-for-byte unchanged, and a missing wiki root yields
an empty scan rather than an error.
