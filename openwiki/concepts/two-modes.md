---
type: concept
title: Code vs Personal Modes
description: How OpenWiki chooses between code mode (a repository wiki written to a configurable wiki directory) and personal mode (a knowledge brain written to ~/.openwiki/wiki), including mode selection, state directories, and which capabilities apply to each mode.
tags: [modes, cli, configuration, repository-wiki, personal-wiki, output-mode]
sources:
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-12c17ed8ca9c89ec61f28df7
    resource: repo://src/agent/docs-only-backend.ts
  - id: openwiki-source-a953060a04ccefcf777de48e
    resource: repo://src/agent/index.ts
  - id: openwiki-source-8bf337d8927152d7d30230b4
    resource: repo://src/agent/prompt.ts
  - id: openwiki-source-5d1891104d4c886504a5cc7d
    resource: repo://src/agent/types.ts
  - id: openwiki-source-5f52dc71fb07ef4892914c46
    resource: repo://src/cli/app/app.tsx
  - id: openwiki-source-3fc16f0371ced4d94330f06c
    resource: repo://src/cli/commands.ts
  - id: openwiki-source-8d81ffb5996861d05633851c
    resource: repo://src/cli/run-mode.ts
  - id: openwiki-source-106c72a9cb6dd904077fc747
    resource: repo://src/cli/runners.ts
  - id: openwiki-source-7d433875b0854d0b8b951be0
    resource: repo://src/config/openwiki-home.ts
  - id: openwiki-source-e322f3319b9736ea1a0793af
    resource: repo://src/connectors/sources/langsmith/index.ts
  - id: openwiki-source-01c7d07d9800df0261f20efb
    resource: repo://src/connectors/tools.ts
  - id: openwiki-source-85064d6a188fa56bcc282f11
    resource: repo://src/ingestion/code-mode.ts
  - id: openwiki-source-c6189f89b3f67d0cbf87739f
    resource: repo://src/ingestion/ingestion.ts
  - id: openwiki-source-ada7fcb0bef11e183302d637
    resource: repo://src/integrations/core/begin-view.ts
  - id: openwiki-source-3c86ca0bb7fbb79f2be66a2b
    resource: repo://src/integrations/core/retrieval-tools.ts
  - id: openwiki-source-58835b77ce38a0dd1fed8d09
    resource: repo://src/integrations/core/session-manager.ts
  - id: openwiki-source-eab9328975981f427c4218d0
    resource: repo://src/integrations/mcp/server.ts
  - id: openwiki-source-242af4858d26d1fea5f91cd7
    resource: repo://src/repository-wiki/config.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
---

# Code vs Personal Modes

OpenWiki runs in exactly one of two modes per invocation. **Code** mode documents
the current repository and writes the generated wiki into a repository-relative
wiki directory (`openwiki/` by default, configurable per repository). **Personal**
mode maintains a personal knowledge brain from connected sources and writes it
into the local wiki directory under the OpenWiki home (`~/.openwiki/wiki` by
default). The mode chosen at parse time flows through the run as an internal
_output mode_ that determines the working directory, the wiki layout, which
tools are available, and whether grounded Claims apply.

## Two run modes and their internal output mode

The user-facing selector is `OpenWikiRunMode`, which is either `"personal"` or
`"code"`. Every parsed `run` command carries both the resolved `mode` and a
`modeSource` recording how that mode was chosen (`default`, `option`, or
`positional`).

Internally, the run mode is mapped to an `OpenWikiOutputMode`
(`"local-wiki" | "repository"`) by `getRunModeOutputMode`: `code` maps to
`repository` and `personal` maps to `local-wiki`. This output mode is the value
that the agent, prompts, finalizer, and backends branch on.

```mermaid
flowchart TD
  CLI["CLI args"] --> Parse["parseCommand / parseRunCommand"]
  Parse -->|"mode + modeSource"| RunMode{"OpenWikiRunMode"}
  RunMode -->|"code"| CodeOut["outputMode = repository"]
  RunMode -->|"personal"| PersOut["outputMode = local-wiki"]
  CodeOut --> CodeCwd["cwd = repository root (process.cwd)"]
  PersOut --> PersCwd["cwd = ~/.openwiki/wiki"]
  CodeOut --> CodeLayout["wiki under configured directory, grounded Claims, docs-only writes"]
  PersOut --> PersLayout["wiki at root, connector tools, no shell execute"]
```

## Default mode selection

Mode resolution happens entirely at argument-parse time. `parseCommand`
dispatches to `parseRunCommand`. When the first argument is a mode word
(`personal` or `code`), it is consumed as a positional mode with source
`positional`; otherwise parsing begins with `code` as the default mode and source
`default`.

Bare `openwiki`, `openwiki --init`, and `openwiki --update` therefore run in
`code` mode. In addition, when an `init` or `update` command is requested and the
mode is still at its `default` source, the parser explicitly pins the mode to
`code`. To operate on the personal brain, add the `personal` positional (for
example `openwiki personal --init`) or pass `--mode personal`.

## The personal positional and the --mode flag

There are two ways to request a non-default mode:

- **Positional mode word.** A mode word in the first positional slot selects the
  mode even when flags precede it (for example `openwiki --print code --update`).
  This positional handling is deliberate: without it the mode word would be
  swallowed into the user message and the run would silently keep the default
  `code` mode — so `openwiki --print personal --update` would update the
  repository wiki instead of the personal brain.
- **`--mode <personal|code>` flag.** The flag (and its `--mode=` form) validates
  the value and sets the mode with source `option`. An unrecognized value fails
  with `Invalid mode: ...`.

Mode requests must be consistent. `resolveExplicitMode` rejects a second explicit
mode that conflicts with an already-explicit one, producing a `Conflicting modes`
error; a request that merely repeats the current mode, or that overrides a
still-`default` mode, is accepted.

## How the output mode flows into the run

The parsed `run` command's `mode` is converted to an output mode once per run and
then carried as an option into the agent. Both dispatch paths compute it the same
way:

- The non-interactive (`--print`) path in `runPrintCommand` resolves
  `runtimeOutputMode = getRunModeOutputMode(command.mode)` and `runtimeCwd =
  getRunModeCwd(command.mode)`, then passes `outputMode` into
  `runOpenWikiAgent`'s `OpenWikiRunOptions`.
- The interactive TUI (`App`) computes the same `runtimeOutputMode` and
  `runtimeCwd` from the startup `runMode` and threads them through the same
  `runOptions` into `runOpenWikiAgent`.

Inside `runOpenWikiAgent`, `outputMode` defaults to `"local-wiki"` when an option
is not supplied, and selects two top-level behaviors before any agent is built:

- **Repository generation routing.** When `outputMode === "repository"` and the
  command is `init` or `update`, the run takes the native page-job generation
  path (`runNativeRepositoryGeneration`) instead of the conversational agent.
  `createOpenWikiAgent` refuses repository `init`/`update` for the same reason —
  those runs must go through the page-job runner.
- **`.openwikiignore` loading.** The ignore ruleset is loaded from the runtime
  cwd only in `repository` mode; `local-wiki` mode constructs an empty
  `OpenWikiIgnore`, so personal runs never apply repository ignore rules.

The output mode then reaches the `OpenWikiLocalShellBackend` (which stores it
and branches every constraint on it), the system prompt
(`createUserPrompt`/`formatRuntimeRootInstruction`), the connector tools
(`createOpenWikiConnectorTools`), and the middleware that constrains personal
runs to filesystem tools only.

## Working directory and wiki layout differ by mode

The resolved mode drives where the run reads and writes:

- **Working directory.** `getRunModeCwd` returns the code runtime's cwd
  (`process.cwd()` by default) in `code` mode, and the local wiki directory
  (`openWikiLocalWikiDir`) in `personal` mode.
- **Wiki content root.** In `repository` output mode the generated wiki lives
  under the configured repository-relative wiki directory (see below); in
  `local-wiki` output mode the wiki _is_ the root of the local wiki directory,
  with pages written directly under `/` (no nested `/openwiki` directory).

The agent prompt reflects this: in `local-wiki` mode the virtual `/` root is the
local wiki directory and pages are written at the root, while in `repository`
mode `/` is the repository root and the wiki lives under the configured wiki
directory's canonical root.

## The configurable code-mode wiki directory

Code mode writes the repository wiki into a repository-relative directory. The
default is `openwiki/` (`DEFAULT_REPOSITORY_WIKI_DIRECTORY`), but a repository
can override it in two ways, both code-mode only:

- **`.openwiki.json`.** A repository-root config file containing a single
  `wikiDirectory` string field records a durable custom directory. It is read
  with `O_NOFOLLOW`, validated as a non-symbolic regular file under 16 KiB, and
  must contain only the `wikiDirectory` key. Moving a wiki once configured is not
  supported: a request that conflicts with a saved config raises a
  `RepositoryWikiConfigError`.
- **`--wiki-dir <directory>`.** A one-shot CLI flag for `--init`/`--update` that
  selects (or, on `--init`, persists) a custom directory. The flag is rejected
  for `chat` runs and for `personal` mode (`--wiki-dir is only supported for
  repository code mode`), validated by `normalizeRepositoryWikiDirectory` (which
  forbids absolute paths, traversal segments, whitespace padding, control
  characters, and the reserved `.git` segment), and may be specified only once.

`resolveRepositoryWikiLocation` reconciles these with precedence: a configured
directory wins, then an explicit request, then the default. The resolved
location records its `source` as `config`, `option`, or `default`. On `--init`
with `--wiki-dir`, the chosen directory is persisted to `.openwiki.json` (unless
it is already the default); on `--update` with `--wiki-dir`, the flag recovers
an existing custom directory when `.openwiki.json` is missing. Personal mode is
unaffected — it always writes to the local wiki directory regardless of these
code-mode settings.

## Capabilities that apply to code mode only

Several capabilities are gated on `outputMode === "repository"` and therefore
apply to code repository wikis only:

- **Docs-only write boundary.** Repository init/update runs may only write under
  the configured wiki directory's canonical root; writes escaping that tree are
  refused (`OpenWiki repository runs may only write under ...`). In `local-wiki`
  mode the docs-only check is relaxed and writes are allowed.
- **Grounded Claims ownership.** Repository Claims state (the `/.claims` tree
  beneath the configured wiki root) is implementation-owned: generic
  read/write/edit/delete/ls/glob/grep operations into Claims state paths are
  refused via `getClaimsOwnershipError`/`isClaimsPath`, and shell `execute`
  commands that reference Claims state are rejected by `referencesClaimsState`.
  This ownership boundary is applied only in `repository` output mode —
  `isClaimsPath` returns false unless `outputMode === "repository"`.
- **Host-driven (coding-agent) runs.** Running OpenWiki inside Codex, Claude
  Code, OpenCode, and the other registered coding agents currently supports
  repository code wikis only, not personal brains. The MCP lifecycle the host
  drives (`openwiki_begin` → `openwiki_submit_plan` → `openwiki_next_page` →
  `openwiki_submit_page` → `openwiki_finish`) operates on a resolved Git
  repository root and its configured wiki directory, exposes read-only
  repository-wiki retrieval plus the page-job generation queue, and never hands
  the host the connector ingestion tools. The host researches the repository
  with its own native tools, so connector-sourced context (including LangSmith)
  is not yet supported in that path.

  The `openwiki_begin` result returned to a host is explicitly bounded so large
  lists do not overwhelm the host context: `toHostActiveBeginView` caps the top
  changed-path list and each update window's path list (at
  `HOST_BEGIN_PATH_LIMIT`, shared across windows) and the Claims-issue list (at
  `HOST_BEGIN_CLAIM_ISSUE_LIMIT`) while preserving the exact totals in
  `changedPathCount` and `claimIssueCount`, sets `changedPathsTruncated` /
  `claimIssuesTruncated` flags, and lists every page with a Claims issue in
  `claimIssuePages`. The MCP server's `INSTRUCTIONS` tell the host to recover
  omitted paths with its own Git (`git diff --name-only <baseGitHead>..HEAD`,
  `git diff --name-only HEAD`, and `git ls-files --others --exclude-standard`,
  excluding the wiki directory and `.openwikiignore`), and rely on
  `openwiki_next_page` for each page's Claims. Planning and page jobs read the
  run's own in-process state, so a bounded host view loses no required work.

## Code-mode connectors

Although code mode is never handed personal connector ingestion _tools_, a code
run can still pull connector evidence before the agent runs. Code-mode
connectors (currently LangSmith, `mode: "code"`) read their committed repository
config from the repo root, pull evidence within the window since the last update,
and append synthesis guidance to the agent's user message. This happens in both
the interactive and `--print` paths via `runCodeModeConnectors`, before the agent
is built, so `--print` behaves exactly like interactive. A connector that throws
is skipped (fail-open), and a repository that has not configured the connector
skips cleanly with no appended guidance. This is distinct from the personal
connector tools: code-mode connectors augment the agent message directly and are
not exposed as callable agent tools.

## Capabilities that apply to personal mode only

Connector ingestion tools are a personal/local-wiki capability. When the output
mode is `repository`, `createOpenWikiConnectorTools` returns no tools at all,
because a code-mode run documents a codebase and must never be handed connector
ingestion (which would otherwise throw on missing credentials and waste tokens
discovering sources it has no business touching). Personal ingestion runs (see
the ingestion pipeline) always run against the local wiki directory as their
working directory and use the `local-wiki` output mode.

### Shell execution is denied in personal mode at the backend

Personal mode denies shell execution at the backend level, not only at the tool
surface. `OpenWikiLocalShellBackend.execute` short-circuits any shell command
when `outputMode === "local-wiki"`, returning exit code 1 with the message
`Shell execution is disabled in personal mode. Use wiki filesystem tools and
openwiki_read_raw_item for connector evidence.`

This is distinct from the repository-mode Claims-state shell rejection and is
enforced deliberately at the backend because personal agents consume untrusted
connector content (including during unattended ingestion), so a delegated or
stale tool call must not be able to reach the host shell even if it bypasses the
tool layer. The conversational agent graph reinforces this by replacing the
general-purpose subagent's tools with a filesystem-only middleware
(`ls`, `read_file`, `glob`, `grep`, `write_file`, `edit_file`) in `local-wiki`
mode, so personal runs have no shell tool regardless of command.

## Local state directory and the OPENWIKI_CONFIG_DIR override

The personal wiki, credentials, connector data, conversation history, and skills
all live under the OpenWiki home directory. `resolveOpenWikiHomeDir` returns
`~/.openwiki` by default, but honors the `OPENWIKI_CONFIG_DIR` environment
variable when it is set, expanding a leading `~` and resolving relative paths.
For example:

```sh
OPENWIKI_CONFIG_DIR=/data/openwiki openwiki personal --init
```

The override simply selects a different state directory; OpenWiki does not move or
copy an existing `~/.openwiki`. `ensureOpenWikiHome` creates the home and its
subdirectories (`connectors`, `conversation_history`, `wiki`, `skills`) with
owner-only `0o700` permissions and restricts the home to the current user, so the
target should be a dedicated, writable directory such as a mounted container
volume. The personal wiki directory itself is always the `wiki` subdirectory of
whichever home directory is in effect.

## Related pages

- [Architecture overview](../architecture/overview.md)
- [Configuration](../operations/configuration.md)
- [Personal ingestion workflow](../workflows/personal-ingestion.md)
- [Repository generation workflow](../workflows/repository-generation.md)
