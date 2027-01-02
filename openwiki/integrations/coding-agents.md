---
type: integration guide
title: Coding-Agent Integrations (IBM Bob/Codex/Claude/OpenCode/Cursor/Kiro/Oh My Pi/Antigravity/Copilot)
description: How OpenWiki runs inside a host coding agent through the ten-tool MCP page-job protocol, how install writes host config and the shared skill bundle, the Pi package extension, the AGENTS.md/CLAUDE.md managed markers, and the divided ownership between host research and OpenWiki finalization.
tags: [integrations, mcp, coding-agents, installation, page-job, host, copilot]
sources:
  - id: openwiki-source-f317ee207e1653d2033c81a4
    resource: repo://CONTRIBUTING.md
  - id: openwiki-source-77c4fabfc00b27b92aa6311c
    resource: repo://integrations/openwiki/agents/bob.yaml
  - id: openwiki-source-da19cf14a1041f6d06ffc9a5
    resource: repo://integrations/openwiki/agents/openai.yaml
  - id: openwiki-source-438fff4d79b8ab99f5c88c73
    resource: repo://integrations/openwiki/SKILL.md
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-638173446de4138fa3a622a8
    resource: repo://src/claims/guidance.ts
  - id: openwiki-source-ada18c62d92003b613355e30
    resource: repo://src/cli/integrations.ts
  - id: openwiki-source-1197594de038075f3570340c
    resource: repo://src/generation/page-jobs.ts
  - id: openwiki-source-7c5ecb56558cc061dab24f9d
    resource: repo://src/generation/repository-run.ts
  - id: openwiki-source-85064d6a188fa56bcc282f11
    resource: repo://src/ingestion/code-mode.ts
  - id: openwiki-source-ada7fcb0bef11e183302d637
    resource: repo://src/integrations/core/begin-view.ts
  - id: openwiki-source-5c32d5425e61a6c32d810844
    resource: repo://src/integrations/core/errors.ts
  - id: openwiki-source-410e7efbe6dee8c4d43e9b4d
    resource: repo://src/integrations/core/protocol.ts
  - id: openwiki-source-ce169075085dcc1a24c7601d
    resource: repo://src/integrations/core/repository-root.ts
  - id: openwiki-source-3c86ca0bb7fbb79f2be66a2b
    resource: repo://src/integrations/core/retrieval-tools.ts
  - id: openwiki-source-58835b77ce38a0dd1fed8d09
    resource: repo://src/integrations/core/session-manager.ts
  - id: openwiki-source-2d3b31afd763da198a5938b7
    resource: repo://src/integrations/install/config-json.ts
  - id: openwiki-source-e750121933b611f9b383236a
    resource: repo://src/integrations/install/config-opencode.ts
  - id: openwiki-source-a3f1e802707868b30976fb6a
    resource: repo://src/integrations/install/config-toml.ts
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
  - id: openwiki-source-6f06cc988142430d18f2233e
    resource: repo://src/integrations/mcp/stdio.ts
  - id: openwiki-source-4072ea10a7d7d1352adfe32c
    resource: repo://src/integrations/pi/openwiki.ts
  - id: openwiki-source-349c953869b025f9d4935470
    resource: repo://src/platform/language.ts
  - id: openwiki-source-964ae6efe5fedf7f60c60d02
    resource: repo://src/repository-wiki/preparation.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
---

# Coding-Agent Integrations (IBM Bob/Codex/Claude/OpenCode/Cursor/Kiro/Oh My Pi/Antigravity/Copilot)

OpenWiki can run _inside_ a host coding agent (IBM Bob, Codex, Claude Code,
OpenCode, Cursor, Kiro, Oh My Pi, Antigravity CLI, or GitHub Copilot CLI)
instead of as a standalone process. The host agent supplies the model, native repository tools, and Markdown
authoring; OpenWiki supplies a deterministic, resumable **page-job lifecycle** over
the Model Context Protocol (MCP). The two sides communicate through four read-only retrieval tools plus six
generation lifecycle tools (ten in all), and installation wires a local stdio
MCP server plus a shared skill bundle into each host's own configuration.

This page documents the protocol operations, the divided ownership of research
versus finalization, repository-root resolution, install/uninstall mechanics, and
the scope model. For the internal generation engine these tools drive, see
[Repository generation workflow](../workflows/repository-generation.md)
and [Architecture overview](../architecture/overview.md). For the
`openwiki mcp` and `openwiki integrations` commands, see the
[CLI reference](../operations/cli-reference.md).

> Note: This is the **host integration** path. It is unrelated to the
> `write-connector` skill, which adds a new _source connector_ for ingesting
> external content. To add a new host, follow
> `CONTRIBUTING.md` §"Adding a coding-agent integration".

## Ownership boundary

The integration keeps a deliberately narrow boundary. The host model researches
and authors **only the current PageJob**; OpenWiki owns durable run state, the
page queue, Claims validation and reconciliation, indexes, provenance,
finalization, and all managed setup files. This split is stated in the shared
skill (`integrations/openwiki/SKILL.md`) and reinforced in the MCP server
instructions advertised at initialization
(`src/integrations/mcp/server.ts`), which embed the shared
`CLAIMS_RECONCILIATION_GUIDANCE` from `src/claims/guidance.ts` so the sparse
reconciliation rules reach the host model through the transport as well as the
skill bundle. The server instructions also carry workspace-aware retrieval
guidance — directing the host not to enumerate or preload wikis at task start,
to use `openwiki_search` only when a concrete architecture or dependency
uncertainty materially affects the task, and to resolve workspace ambiguity via
`openwiki_list_workspaces` and `openwiki_list_wikis` — so the four read-only
tools and the six lifecycle tools share one coherent guidance surface. The
instructions also describe the **bounded begin result** — exact
`changedPathCount`/`claimIssueCount` totals, the `changedPathsTruncated`/
`claimIssuesTruncated` flags with the `git` recovery commands for omitted
paths, and the `claimIssuePages` list — so the host knows how to plan from a
capped view, and direct the host not to edit OpenWiki-owned Claims sidecars,
indexes, logs, provenance, run metadata, setup blocks, or scheduled workflows.

## The MCP tool set

`HostSessionManager.tools()` exposes an ordered, transport-neutral tool set:
four read-only retrieval tools followed by six generation lifecycle tools. The
`ProtocolToolName` type enumerates all ten names and is the single source of
truth for the set; `tools()` returns `...createRetrievalTools()` (the four
read-only tools) followed by the six lifecycle tools, each parsing its input
against a strict Zod schema before delegating to the repository-generation
core.

### Read-only retrieval tools

The four retrieval tools — `openwiki_list_workspaces`, `openwiki_list_wikis`,
`openwiki_search`, and `openwiki_read` — never start a generation run or invoke
a model. `openwiki_search` searches an existing repository OpenWiki (resolving
workspace membership automatically), `openwiki_read` returns complete Markdown
sections selected from search refs, and the two `list_*` tools discover the
named workspaces a wiki belongs to and the wikis within one. They share the same
`resolveRepositoryRoot` safety as the lifecycle tools and map retrieval failures
to bounded `HostIntegrationError` codes. The host is directed to use retrieval
only when a concrete architecture or dependency uncertainty materially affects
the task, then stop once grounded.

### The six generation lifecycle tools

In order, the six lifecycle tools are: `openwiki_begin`,
`openwiki_submit_plan`, `openwiki_next_page`, `openwiki_inspect_page_claims`,
`openwiki_submit_page`, and `openwiki_finish`.

- **`openwiki_begin`** — Starts or resumes a run for an absolute Git root in
  mode `init` or `update`, with optional `language`, `force`, and
  `wikiDirectory`. It validates the optional `language` via `resolveLanguage`
  and rejects an unrecognized BCP-47 value with `invalid_input` before any run
  state is created, so a rejected request leaves nothing to clean up and can
  simply be retried with a real code. It then resolves the root, prepares the
  wiki location, calls `beginRepositoryRun`, and either records the active run
  or returns a proven update **no-op** (`status=noop`) without an active run. A
  clean update returns no-op so the host reports "no update required" and stops.
  For an active run the begin result is **bounded** by
  `toHostActiveBeginView` (`src/integrations/core/begin-view.ts`):
  `changedPaths` is capped at `HOST_BEGIN_PATH_LIMIT` (200) and `claimIssues`
  at `HOST_BEGIN_CLAIM_ISSUE_LIMIT` (50), each carrying exact
  `changedPathCount`/`claimIssueCount` totals and
  `changedPathsTruncated`/`claimIssuesTruncated` flags, plus a
  `claimIssuePages` list naming every page with a Claims issue. When a
  `changedPathsTruncated` flag is true the host recovers omitted paths from its
  own Git (`git diff --name-only <baseGitHead>..HEAD`, not on a `fullReview`
  window; `git diff --name-only HEAD` and
  `git ls-files --others --exclude-standard`), excluding the run's
  `wikiDirectory` and `.openwikiignore`. The host loses no required work:
  planning and page jobs read the run's own state, and each page's Claims come
  back from `openwiki_next_page`.
- **`openwiki_submit_plan`** — Persists the run's final canonical page plan.
  `pages` may be empty (a valid update with no page work or only deletions), and
  `deletePages` is optional. The optional `deferUnplannedClaimIssues` flag
  (in `SubmitPlanInput`) is an **update-only** opt-out: when true, the planner
  skips inserting regeneration jobs for stale/unresolved Claim-issue pages the
  host did not plan (`createRepositoryPlan` in
  `src/generation/page-jobs.ts` omits the `addRequiredClaimIssueJobs` step and
  instead collects those pages into `deferredClaimPages`, excluding pages the
  plan already generates or deletes). Those deferred pages are left for a later
  full update. Init rejects the flag with `invalid_input` ("Init cannot defer
  Claim issues."). The deferred set travels in the durable plan and finalization
  treats it like skipped work — `finishRepositoryRun` folds
  `plan.deferredClaimPages` into its `skippedPages` exclusion, so deferred
  pages are excluded from index/provenance/Claims finalization and their prior
  source checkpoint and Claims are preserved.
- **`openwiki_next_page`** — Returns the first pending page job with its Claim
  count and **only the stale or unresolved Claims requiring an explicit
  decision**; current issue-free Claims are retained automatically and stay
  compact. Returns `status=complete` when the queue is drained.
- **`openwiki_inspect_page_claims`** — On-demand tool that returns the current
  pending page's complete Claim set **without opaque evidence versions**, scoped
  to the current pending job only (`jobId` must match the first pending page, or
  the call fails with `invalid_state`). Focused updates normally need only the
  issue Claims already returned by `openwiki_next_page`; this tool exists for the
  case where the worker intentionally revises or removes otherwise-current
  content whose Claim ids are not in the pending job.
- **`openwiki_submit_page`** — Completes the active job after its Markdown is
  written. It takes a **sparse** payload — `confirmedClaimIds` for rechecked
  issue Claims kept unchanged, `claims` for revised/new propositions, and
  `retractedClaimIds` for removals — and retains every other current Claim
  automatically. At least one material, repository-grounded Claim must remain
  after reconciliation; structural `index.md` pages are generated
  deterministically and never become jobs. Every new or revised Claim must cite
  supporting lines for each file using `repo://<repository-relative-path>#Lx-Ly`
  (a bare path is not enough), and the final page body and reconciled Claim set
  must agree — both requirements are stated in the tool's own description so
  they reach the host model through the transport, not only the shared skill.
  If validation rejects the page or payload, the worker corrects it and
  retries; completion requires one successful submission.
- **`openwiki_finish`** — Finalizes the run only after every job is complete:
  deletion, validation, indexing, provenance, Claims finalization, and metadata
  persistence, then clears process-local state.

```mermaid
sequenceDiagram
    participant Host as Host Agent
    participant SM as HostSessionManager
    participant Core as Repository Run Core
    Host->>SM: openwiki_begin(root, mode, wikiDirectory?)
    SM->>Core: resolve root + prepare wiki location + beginRepositoryRun
    Core-->>Host: noop OR planning run (bounded view)
    Host->>SM: openwiki_submit_plan(pages, deletePages, deferUnplannedClaimIssues?)
    SM->>Core: submitRepositoryPlan
    loop until complete
        Host->>SM: openwiki_next_page
        SM->>Core: nextRepositoryPage
        Core-->>Host: pending job (issue Claims only) OR complete
        opt revise otherwise-current content
            Host->>SM: openwiki_inspect_page_claims(jobId)
            SM->>Core: inspectRepositoryPageClaims
            Core-->>Host: full Claim set (no evidence versions)
        end
        Host->>SM: openwiki_submit_page(jobId, sparse decisions)
        SM->>Core: submitRepositoryPage
    end
    Host->>SM: openwiki_finish
    SM->>Core: finishRepositoryRun
    Core-->>Host: complete
```

The MCP page-job lifecycle a host agent drives end to end. The inspect step is
optional and used only before intentionally revising or removing
otherwise-current page content.

## The `wikiDirectory` parameter

`openwiki_begin` accepts an optional `wikiDirectory` on `BeginInput` (and the
protocol schema declares it). It is passed through only when the user
**explicitly** requests a repository-relative location: for `init`, when the
user asks to initialize the wiki in a specific directory; for `update`, when
the user explicitly identifies an existing custom wiki whose configuration must
be recovered. A generic `docs/` or `wiki/` folder is never enough to infer a
directory — the host must not guess.

The returned `wikiDirectory` is **authoritative for every later path** in the
run: the host reads it from the `openwiki_begin` response and uses actual page
paths below that directory, never assuming the repository wiki is named
`openwiki`. Planning, page jobs, and finalization all read the run's own
resolved location, so the begin view is the only place the host learns it.

Before `beginRepositoryRun`, `HostSessionManager.begin` normalizes the requested
directory and resolves the wiki location through
`prepareRepositoryWikiLocation`
(`src/repository-wiki/preparation.ts`). This function **unifies wiki directory
selection across the native CLI and host integrations**: it resolves the
location (config, requested, or default), asserts the path is safe, and — when
the selection is a custom (non-default, non-config) directory — inspects
ownership via `inspectRepositoryWikiOwnership` and persists the choice to the
repository config. Selection is refused when ownership is `unsafe`; `update`
additionally requires an existing OpenWiki-**managed** wiki (so configuration
can be recovered), while `init` refuses an `unmanaged` directory that already
contains foreign entries. A plain default-`openwiki` selection or an
already-configured location needs no config write.

Because the directory is part of the active run's identity, `begin` rejects a
conflicting selection: if an active run is already in process and the caller
passes a `wikiDirectory` that differs from `this.active.location.directory`,
the call fails with `invalid_state` ("…finish it before selecting…"). The host
must finish the current run before selecting a different directory. The MCP
server INSTRUCTIONS and the `openwiki_begin` tool description both instruct the
host to pass `wikiDirectory` only for an explicit user-selected location and to
treat the returned value as the actual wiki directory.

## Session lifecycle and invariants

`HostSessionManager` is a **single-run** adapter over the transport-neutral
lifecycle core. It holds one process-local `ActiveRepositoryRun` and enforces
several invariants:

- **Single active run.** `requireSession(runId)` rejects any operation whose
  `runId` does not match the currently active run with an `invalid_state` error,
  telling the caller to `openwiki_begin` first. `begin` clears the active run on
  no-op and sets it on a real run; `finish` clears it on success.
- **Serialized operations.** `runOperation` acquires a single-operation guard
  (`startOperation`) and rejects concurrent lifecycle calls with `invalid_state`;
  the guard is always released in a `finally` block.
- **Bounded, mapped errors.** `mapRepositoryRunError` converts internal
  `RepositoryRunError` codes into stable `HostIntegrationError` codes
  (`conflict`, `invalid_input`, `invalid_state`), and also maps
  `RepositoryWikiConfigError`/`RepositoryWikiPathError` to `invalid_input`. The
  MCP transport further wraps any non-`HostIntegrationError` as a generic
  "OpenWiki MCP operation failed." so unexpected exception detail never leaks
  through the transport.

The begin result is the one place the host-visible view diverges from the
in-process planner's view. `HostSessionManager.begin` passes an active run
through `toHostActiveBeginView` (`src/integrations/core/begin-view.ts`), the
**begin-view bounding layer** that sits between `beginRepositoryRun` and the
host. It bounds the begin lists for host transports while keeping exact totals:
`changedPaths` is capped at `HOST_BEGIN_PATH_LIMIT` (200) and `claimIssues` at
`HOST_BEGIN_CLAIM_ISSUE_LIMIT` (50), each `pageUpdateWindow`'s paths at an equal
share of the path limit, with `changedPathCount`/`claimIssueCount` totals and
`changedPathsTruncated`/`claimIssuesTruncated` flags, plus a `claimIssuePages`
list of every page with a Claims issue. The no-op view is returned unchanged.
Planning and page jobs read the run's own state, so the host loses no required
work: omitted paths come from its own Git, and each page's Claims come back from
`openwiki_next_page`.

`HostSessionManager.create` validates the host identity against a lowercase
`[a-z0-9-]{1,64}` pattern (`isValidHostId`) and derives the metadata model
identity as `host-agent/<host>`; the producer actor defaults to the host id when
not supplied.

## Repository-root resolution and safety

`resolveRepositoryRoot` turns a host-supplied path into a canonical Git worktree
root before any run begins. It requires an absolute path, canonicalizes it with
`realpath`, verifies it is a directory, and asks Git for the top-level worktree
via `git -C <dir> rev-parse --show-toplevel` (a bounded, read-only query with a
10-second timeout). It then **refuses the filesystem root and the user's home
directory** so a globally installed integration cannot treat an ambiguous launch
directory as a wiki repository. All failures surface as `invalid_input` errors
without exposing the offending path.

## Connector context is not yet supported here

The repository-generation core accepts an optional `planningContext` (user and
connector context) for planning and replanning, but `HostSessionManager.begin`
does not forward one — it passes only `root`, `mode`, `wikiLocation`,
`language`, `force`, and actor identities. Host-driven runs therefore run
without connector context in this path today.

## The MCP transport

`runOpenWikiMcp` starts the local stdio server: it creates a
`HostSessionManager`, builds the MCP server with `createOpenWikiMcpServer`, and
connects a `StdioServerTransport`. The adapter registers each tool's schema and
description with the MCP SDK and executes it through `executeTool`. The server
is invoked by the CLI's `openwiki mcp --host <id>` command, which looks up the
host's registry entry to supply the correct provenance actor; an unregistered
id (such as `pi`) falls back to using the host id itself as the producer actor.

```mermaid
sequenceDiagram
    participant CLI as openwiki mcp --host id
    participant Stdio as runOpenWikiMcp
    participant SM as HostSessionManager
    participant Srv as createOpenWikiMcpServer
    participant SDK as McpServer
    CLI->>Stdio: runOpenWikiMcp(host, producerActor?)
    Stdio->>SM: HostSessionManager.create(host, producerActor)
    SM-->>Stdio: manager (validated id)
    Stdio->>Srv: createOpenWikiMcpServer(manager)
    Srv->>SDK: new McpServer(name, version, instructions=INSTRUCTIONS)
    loop each ProtocolTool from manager.tools()
        Srv->>SDK: registerTool(name, description, inputSchema, executeTool)
    end
    Srv-->>Stdio: server
    Stdio->>SDK: connect(new StdioServerTransport())
    Note over SDK: INSTRUCTIONS + tool schemas advertised at init
    loop tool calls
        SDK->>Srv: executeTool(tool, input)
        Srv->>SM: tool.handle(input) via provider.tools()
        SM-->>Srv: result OR HostIntegrationError
        alt HostIntegrationError
            Srv-->>SDK: toolError(code: message)
        else unexpected throw
            Srv-->>SDK: toolError("OpenWiki MCP operation failed.")
        else success
            Srv-->>SDK: content + structuredContent
        end
    end
```

MCP server construction and tool registration. `HostSessionManager.tools()`
supplies the ordered ten-tool set (four retrieval via `createRetrievalTools()`
then six lifecycle), and the server advertises the `INSTRUCTIONS` guidance
(embedding `CLAIMS_RECONCILIATION_GUIDANCE`) plus each tool's schema at
initialization; `executeTool` bounds transport-visible errors to
`HostIntegrationError` codes or a generic failure string.

## Installation: host config and the skill bundle

Installing an integration writes two managed artifacts into a host's chosen
scope: a **skill directory** (a copy of the canonical `integrations/openwiki`
bundle) and a **managed MCP server entry** in the host's config file. The
`HostIntegrationInstaller` performs this transactionally.

### The host registry

`HOST_TARGETS` in `src/integrations/install/registry.ts` is the immutable
registry of supported hosts. Each entry declares its display name, provenance
actor, per-scope skill directory and MCP config, and a documentation URL:

- **IBM Bob** — user config at `.bob/settings/mcp.json` and project at
  `.bob/mcp.json` (`json`); skill under `.agents/skills/openwiki` at
  both scopes; `producerActor` `bob`. IBM Bob additionally ships an agent manifest
  at `integrations/openwiki/agents/bob.yaml` (`display_name`, `short_description`,
  `default_prompt`) consumed by the Bob host to surface the OpenWiki agent.
- **Codex** — `.codex/config.toml` (`codex-toml`), skill under
  `.agents/skills/openwiki`, at both user and project scope; `producerActor`
  `codex`.
- **Claude Code** — user config `.claude.json` and project config `.mcp.json`
  (both `json`), skill under `.claude/skills/openwiki`;
  `producerActor` `claude-code`.
- **OpenCode** — user config `.config/opencode/opencode.jsonc` and project config
  `opencode.jsonc` (both `opencode-json`), with distinct user/project skill
  directories (`.config/opencode/skills/openwiki` vs `.opencode/skills/openwiki`);
  `producerActor` `opencode`.
- **Cursor** — `.cursor/mcp.json` (`json`), skill under
  `.cursor/skills/openwiki`, at both user and project scope;
  `producerActor` `cursor`.
- **Kiro** — `.kiro/settings/mcp.json` (`json`) at both user and project scope,
  skill under `.kiro/skills/openwiki` at both scopes; `producerActor` `kiro`.
- **Oh My Pi** — `.omp/agent/mcp.json` (`json`) at user scope (the default
  profile), skill under `.omp/agent/skills/openwiki`; project scope uses
  `.omp/mcp.json` with skill under `.omp/skills/openwiki`; `producerActor` `omp`.
  User-scope installation targets Oh My Pi's default profile only — named
  profiles and `PI_CODING_AGENT_DIR` overrides use another agent directory, so
  install with `--project` when that is the intended repository-local
  configuration. The `omp` install target is distinct from upstream Pi
  (`@earendil-works/pi-coding-agent`): upstream Pi is not a `HOST_TARGETS`
  entry and is not installed by the integration CLI — it consumes the
  separate Pi package extension described below.
- **Antigravity CLI** — user config `.gemini/config/mcp_config.json` (`json`)
  with skill under `.gemini/antigravity-cli/skills/openwiki`; project scope uses
  `.agents/mcp_config.json` with skill under `.agents/skills/openwiki`;
  `producerActor` `antigravity`.
- **GitHub Copilot CLI** — user config `.copilot/mcp-config.json` (`json`) with
  skill under `.copilot/skills/openwiki`; project scope uses `.github/mcp.json`
  with skill under `.github/skills/openwiki`; `producerActor` `copilot`. The
  user/project skill paths diverge because GitHub Copilot CLI keeps global
  skills under `~/.copilot/skills` but per-repository skills under `.github/skills`.

`defaultMcpServerCommand(target)` produces the published invocation
`openwiki mcp --host <target>`, which is what installed configs launch.

### The Pi package extension

Upstream Pi (`@earendil-works/pi-coding-agent`) is **not** a `HOST_TARGETS`
entry and is not installed by `openwiki integrations install`. It consumes
OpenWiki as a Pi package extension declared in `package.json` under the `pi`
key, which points the host at `dist/integrations/pi/openwiki.js` and the shared
`integrations/openwiki` skill bundle. The extension
(`src/integrations/pi/openwiki.ts`) is a thin in-process bridge: it registers
all ten tools — the four read-only retrieval tools plus the six generation
lifecycle tools — with Pi's tool API, lazily spawns one stdio MCP client
transport using `process.execPath` to run the CLI at
`dist/cli/cli.js mcp --host pi`, and forwards each tool call to the MCP server,
surfacing `isError` results as thrown errors. Because a Pi host may be an
Electron or Bun-compiled executable whose `process.execPath` is not a plain
Node binary, `bridgeEnvironment()` re-exports `ELECTRON_RUN_AS_NODE` or
`BUN_BE_BUN` (Bun >= 1.2.16) so the child runs the CLI script rather than the
host application; without it the child starts the host app and exits, which
the host reports as `MCP error -32000: Connection closed`. The bridge is a
singleton per Pi session — `bridge()` caches one
`StdioClientTransport`/`Client` pair and resets it on transport close or a call
failure; `session_shutdown` closes the bridge. Because `--host pi` is not in
`HOST_TARGETS`, `getHostTarget("pi")` returns `undefined` and the MCP command
falls back to `producerActor: "pi"`, so Pi-authored pages are stamped with the
`pi` producer actor. The CLI accepts any `[a-z0-9-]{1,64}` host id for
`openwiki mcp --host`, which is how the non-registered `pi` host reaches the
same `HostSessionManager` lifecycle as the nine installed targets.

### Config adapters

Three adapters own the managed entry per config kind, each preserving unrelated
user configuration and enforcing exact ownership:

- **`json`** adds/removes an `mcpServers.openwiki` entry and refuses to touch an
  `openwiki` entry it does not own.
- **`codex-toml`** writes a fenced block delimited by `# OPENWIKI:MCP:START` /
  `# OPENWIKI:MCP:END` and refuses to replace a modified block or an unmanaged
  `openwiki` table.
- **`opencode-json`** edits the `mcp.openwiki` local-server entry in JSONC while
  preserving surrounding comments.

Each adapter reports whether its entry is `not-installed`, `installed`, or
`modified`, and refuses to overwrite or remove content it did not author.

### Skill bundle and ownership receipt

The canonical bundle is resolved relative to the installer module
(`resolveCanonicalSkillBundle`) and inventoried into a deterministic SHA-256
hash map keyed by relative path (`inventorySkill`), which requires a `SKILL.md`
at the root. The bundle root is restricted to `SKILL.md`, an `agents/` tree
(host agent manifests such as `agents/bob.yaml` and `agents/openai.yaml`), and a
`references/` tree; any other path is rejected. On install, a
`.openwiki-install.json` **receipt** records the owning package, OpenWiki
version, host target, installed MCP command, and per-file hashes.
`inspectInstallation` uses the receipt to classify a destination as
`not-installed`, `installed` (intact), or `modified` (present but altered or
unmanaged).

### Transactional install/uninstall

`install` stages the bundle into a private sibling directory, verifies the staged
copy matches the canonical inventory, writes the receipt, then commits by
snapshotting the config, mutating it, moving any prior skill aside, and atomically
moving the staged skill into place. On any failure it rolls back the config and
prior skill; an incomplete rollback is surfaced as an `AggregateError`. When the
installed state already matches the requested version, command, and files, it
only reconciles config and reports whether anything changed. A `modified`
destination is refused unless `--force`, which preserves the prior skill as a
timestamped backup.

`uninstall` refuses to remove a `modified` skill or a modified/unmanaged config
entry, snapshots the config for rollback, removes the managed entry, moves the
skill to a cleanup backup, and prunes now-empty skill parent directories.
`status` reports `installed` only when both the skill and the config entry are
intact, `modified` when either is partially present, and `unsupported` when the
requested scope does not exist for the host.

```mermaid
sequenceDiagram
    participant CLI as integrations install
    participant I as HostIntegrationInstaller
    participant Ctx as resolveInstallContext
    participant Cfg as Config Adapter
    CLI->>I: install(target, scope, root, force?)
    I->>Ctx: resolveInstallContext(target, scope, root)
    Ctx-->>I: skillDirectory + mcpConfig
    I->>I: inspectInstallation + inventorySkill(canonical)
    alt modified and not force
        I-->>CLI: conflict
    else already current
        I->>Cfg: installManagedConfig
        Cfg-->>I: changed?
        I-->>CLI: unchanged OR installed
    else fresh install/upgrade
        I->>I: cp bundle to staging sibling
        I->>I: inventorySkill(staging) == canonical?
        I->>I: writeReceipt(staging)
        I->>Cfg: snapshotTextFile(config)
        I->>Cfg: installManagedConfig
        opt prior skill exists
            I->>I: move prior skill aside (rollback OR forced backup)
        end
        I->>I: move staging into skillDirectory
        alt commit fails
            I->>I: rollbackInstall (restore config + prior skill, remove staging)
            I-->>CLI: AggregateError on incomplete rollback
        end
        I->>I: cleanupPriorSkill (remove rollback OR keep forced backup)
        I-->>CLI: installed (paths, backup?)
    end
```

The install transaction. The installer stages the skill into a private sibling,
verifies the staged copy, writes the receipt, then commits by mutating the
config and atomically moving the staged skill into place; any pre-commit
failure rolls both back, and an incomplete rollback surfaces as an
`AggregateError`.

## User-level vs project scope

Every host supports **project** scope; user scope is optional (`user` may be
`null` in the registry, though all nine current hosts support both). For
**project** scope the installer resolves the root through the same
`resolveRepositoryRoot` used by runs, so a project install always lands at the
Git worktree root; for **user** scope it anchors at the home directory. When a
host does not support the requested scope, `resolveInstallContext` raises an
`invalid_input` error directing the user to re-run with `--project`.

User-scope destinations match each host's own conventions: IBM Bob writes the
skill under `~/.agents` and the MCP entry under `~/.bob`, Codex writes under
`~/.agents` and `~/.codex`, Claude Code under `~/.claude`, OpenCode under
`~/.config/opencode` (OpenCode's global configuration directory on every
supported platform), Cursor under `~/.cursor`, Kiro under `~/.kiro`, Oh My Pi
under `~/.omp/agent` (default profile), Antigravity CLI under `~/.gemini`, and
GitHub Copilot CLI under `~/.copilot`.

## AGENTS.md / CLAUDE.md managed markers

Separate from per-host installation, OpenWiki's code-mode ingestion keeps the
repository's root agent-instruction files pointed at the generated wiki. When
`openwiki code` runs, `writeCodeModeAgentSnippets` refreshes two files in place
— `AGENTS.md` (created when missing) and `CLAUDE.md` (refreshed only when it
already exists, because Claude Code reads `AGENTS.md` only when no `CLAUDE.md`
shadows it). Each file carries a managed block delimited by the markers
`<!-- OPENWIKI:START -->` and `<!-- OPENWIKI:END -->`.

The `AGENTS.md` block holds the full just-in-time retrieval guidance (prefer
`openwiki_search`/`openwiki_read` over eager loading, treat source as
authoritative). The `CLAUDE.md` block is intentionally minimal — a single
`@AGENTS.md` import — because Claude Code expands its own `@path` syntax but
not Markdown links, so a link would leave the block inert. When `CLAUDE.md` is a
filesystem link to `AGENTS.md` (a common convention), the import would
self-reference, so the block carries the full `AGENTS.md` snippet instead.

`prepareCodeModeAgentSnippet` validates markers before writing either file so
setup fails atomically rather than half-refreshing a sibling: it accepts either
no markers (appends a fresh block) or exactly one ordered `START`/`END` pair
(replaces the block in place). Malformed or duplicated markers abort with an
error and leave the file unchanged. Legacy pre-marker (0.0.x) `## OpenWiki`
sections are detected by their heading plus the exact released template
sentence and removed before marker validation, so an old bare section never
sits beside a fresh managed block. A CLAUDE.md that reduces to only the
`@AGENTS.md` import after legacy removal is kept as that import rather than
gaining a managed block.

## Contributing a new host

Adding a host is a registry-and-config change, not a new skill or new tools:
hosts share one canonical skill, four read-only retrieval tools, and the six
lifecycle tools — add the id to `HostTargetId`, add the entry to `HOST_TARGETS`,
reuse an existing config adapter when possible (add a focused one only for a
genuinely different format), and add focused registry/install/status/uninstall/config-conflict tests.
The full procedure, including the local dogfooding command
`pnpm integrations:dev <bob|codex|claude|opencode|cursor|kiro|omp|antigravity|copilot>`, lives in
`CONTRIBUTING.md` §"Adding a coding-agent integration". `pnpm integrations:dev`
builds OpenWiki, refreshes the host skill, and records absolute paths to the
current Node executable and `dist/cli/cli.js`; all nine current hosts install at
user scope, and later source changes only require `pnpm build` unless the bundled
skill itself changes.

## Focused tests

Behavior is pinned by the integration test suite under `test/integrations/`:
`session-manager.test.ts` drives the full lifecycle over real temporary Git
repositories; `mcp-server.test.ts` and `mcp-stdio.test.ts` cover the transport
adapter; `protocol.test.ts` covers schema validation; `repository-root.test.ts`
covers root resolution and its safety refusals; and `installer.test.ts`,
`config-adapters.test.ts`, `skill.test.ts`, and `package-contents.test.ts` cover
the transactional installer, config ownership, and packaged bundle.
