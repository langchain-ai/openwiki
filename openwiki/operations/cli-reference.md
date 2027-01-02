---
type: cli-reference
title: CLI Commands and Flags
description: Reference for the OpenWiki CLI surface, covering command and flag parsing, run mode selection, print versus interactive dispatch, host integrations, visualize, cron scheduling, and how parsed commands are wired to their runners.
tags: [cli, commands, flags, run-mode, integrations, visualize, cron, ink, mcp]
sources:
  - id: openwiki-source-5f52dc71fb07ef4892914c46
    resource: repo://src/cli/app/app.tsx
  - id: openwiki-source-5c43e3fe562cf274dd6a5564
    resource: repo://src/cli/cli.tsx
  - id: openwiki-source-3fc16f0371ced4d94330f06c
    resource: repo://src/cli/commands.ts
  - id: openwiki-source-9472f4eef69027c6849ac706
    resource: repo://src/cli/diagnostics/error-diagnostics.ts
  - id: openwiki-source-ada18c62d92003b613355e30
    resource: repo://src/cli/integrations.ts
  - id: openwiki-source-67e72f9455b70ea24879a8af
    resource: repo://src/cli/link.tsx
  - id: openwiki-source-8d81ffb5996861d05633851c
    resource: repo://src/cli/run-mode.ts
  - id: openwiki-source-106c72a9cb6dd904077fc747
    resource: repo://src/cli/runners.ts
  - id: openwiki-source-47858a188b6094caa3d1f9ed
    resource: repo://src/cli/schedule-format.ts
  - id: openwiki-source-d80f123259efa4712b198b63
    resource: repo://src/cli/startup.ts
  - id: openwiki-source-04a008dbe4969919f7141a55
    resource: repo://src/platform/diagnostics.ts
  - id: openwiki-source-349c953869b025f9d4935470
    resource: repo://src/platform/language.ts
  - id: openwiki-source-5d25ecd98f558445d230232f
    resource: repo://src/repository-wiki/paths.ts
  - id: openwiki-source-f5f9f9512cc2874a9127f6e1
    resource: repo://test/cli/diagnostics/error-diagnostics.test.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
---

# CLI Commands and Flags

The OpenWiki CLI is a single executable whose behavior is entirely determined by
a two-stage pipeline: a pure parser (`parseCommand` in `src/cli/commands.ts`)
turns `process.argv` into a discriminated `CliCommand` union, and the entrypoint
(`src/cli/cli.tsx`) dispatches that value to a runner or to the interactive Ink
application. This page documents the parsed command surface, the flags each
command accepts, how run mode is selected, when a run goes non-interactive, and
how each command reaches its executor.

## Entrypoint and dispatch

`src/cli/cli.tsx` is the shebang binary. It installs a crash guard, slices
`process.argv`, and calls `parseCommand`. Two host-facing commands —
`integrations` and `mcp` — are handled directly by `runIntegrationsCommand` and
`runMcpCommand` (from `src/cli/integrations.ts`); everything else flows through
`runStandardCommand`, which uses OpenWiki's own model credentials and rendering
pipeline.

`runStandardCommand` first conditionally loads the private OpenWiki environment
(`commandLoadsEnvironment`), then re-resolves the command through
`resolveStartupCommand` (which can downgrade a `run` to an `error` when a terminal
or credentials are missing), decides whether to show the one-time first-run
telemetry notice (`commandEmitsTelemetry`), and finally routes on
`command.kind`. `link` and `workspace` are dispatched first, ahead of the other
standard commands; `auth`, `ngrok`, `cron`, `ingest`, and `visualize` each map to
a dedicated runner; an `error` that `shouldPrintStartupError` selects is written
to stderr; a `run` that `shouldRunNonInteractively` selects goes to
`runPrintCommand`; otherwise the interactive Ink `App` is rendered.

```mermaid
flowchart TD
  A["parseCommand(argv)"] --> B{"command.kind"}
  B -->|integrations| C["runIntegrationsCommand"]
  B -->|mcp| D["runMcpCommand"]
  B -->|link workspace auth ngrok cron ingest visualize run error help| E["runStandardCommand"]
  E --> F["resolveStartupCommand"]
  F --> G{"kind after resolve"}
  G -->|link| LK["runLinkCommand"]
  G -->|workspace| WS["runWorkspaceCommand"]
  G -->|auth| H["runAuthCommand"]
  G -->|ngrok| I["runNgrokCommand"]
  G -->|cron| J["runCronCommand"]
  G -->|ingest| K["runIngestCommand"]
  G -->|visualize| V["runVisualizeCommand"]
  G -->|error printable| M["stderr message and exit code"]
  G -->|run non-interactive| N["runPrintCommand"]
  G -->|run interactive| O["render Ink App"]
```

Dispatch of a parsed CLI command to its runner or the interactive UI.

## The parsed command union

`parseCommand` returns a `CliCommand` — a discriminated union whose `kind`
selects one of: `integrations`, `mcp`, `link`, `workspace`, `auth`, `ngrok`,
`visualize`, `ingest`, `cron`, `help`, `run`, or `error`. Any bad flag or
malformed invocation is represented as `{ kind: "error", exitCode: 1, message }`
rather than throwing, so the entrypoint decides uniformly whether to print the
error to stderr or surface it in the UI. A leading `--help`/`-h` yields
`{ kind: "help" }`, and an argv that matches no subcommand is treated as a `run`.

### Run commands: init, update, print, mode, model, language

Any invocation that is not a recognized subcommand is parsed by
`parseRunCommand`, producing a `run` command whose `command` field is one of
`chat`, `init`, or `update` (default `chat`). `--init` and `--update` select the
respective run command; specifying both is a parse error. `-p`/`--print`
requests non-interactive output; because print needs something to do, it errors
unless a message, `--init`, or `--update` is present. `--language`/`-l` takes a
locale that is canonicalized via `resolveLanguage` when valid; an unrecognized
BCP-47 value is rejected with a parse error (`{ kind: "error", exitCode: 1 }`)
whose message names the offending value and suggests a BCP-47 code such as
`ko`, `zh-CN`, or `pt-BR`, so a typo can never quietly produce an English wiki. `--modelId`/`--model-id` (with
`=value` and space-separated forms) is normalized and validated against
`isValidModelId`. `--telemetry-file` records a run-event sink path. `--debug`
sets `OPENWIKI_DEBUG` at parse time, and the developer-only `--dry-run` is
rejected as an unknown option outside development mode
(`NODE_ENV=development` or `OPENWIKI_DEV=1`). Remaining positional words are
joined into the user message.

The `resolveLanguage`/`requireResolvedLanguage` internals — how
`getCanonicalLocales` and `DisplayNames` distinguish a recognized BCP-47 code
from a structurally valid but unregistered one — are documented in
[Configuration and Environment](./configuration.md).

### Run mode selection

Run mode is `personal` or `code`. It can be set three ways, tracked by
`modeSource` (`default`, `positional`, or `option`): a leading `code`/`personal`
positional word (`openwiki code ...`), a positional mode word in the first slot
even when flags precede it (`openwiki --print code --update`), or the `--mode`
flag (`--mode code` or `--mode=code`). An explicit `--mode` that conflicts with
an already-selected non-default mode is a parse error (`resolveExplicitMode`).
When no mode is given, `parseRunCommand` defaults to `personal` for interactive
chat but promotes to `code` for `init`/`update` runs that did not select a mode.
Mode determines the run's working directory and output target:
`getRunModeCwd`/`getRunModeOutputMode` map `code` to the current repository and
`repository` output, and `personal` to the local wiki directory and `local-wiki`
output.

### The `--wiki-dir` flag

`--wiki-dir <directory>` (or `--wiki-dir=<directory>`) sets the
repository-relative directory that a code-mode `init`/`update` run writes the
wiki into, stored on the parsed `run` command as `wikiDirectory`. It is parsed
inside `parseRunCommand` and may only be specified once; a second occurrence is
rejected with `--wiki-dir may only be specified once.`. The value is validated at
parse time through `normalizeRepositoryWikiDirectory`
([Repository wiki paths](../../src/repository-wiki/paths.ts)), which rejects absolute
paths (`/`, Windows drive roots such as `C:`, and `isAbsolute` results), path
traversal (`..` and `.` segments), empty segments, control characters
(`\p{Cc}`), leading/trailing whitespace on the whole value, whitespace-padded
individual segments, and the reserved `.git` directory, then returns a
slash-normalized path. A value that looks like another flag (begins with `-`),
or a missing value, is rejected with `--wiki-dir requires a repository-relative
directory.`

The flag is only meaningful for a real repository run: it is accepted on `init`
and `update`, and on the default `chat` command only when `--init` or `--update`
is also set (the parsed `command` is determined by those flags, so a bare chat
with `--wiki-dir` is rejected with `--wiki-dir requires --init or --update.`). It
is rejected in personal mode with `--wiki-dir is only supported for repository
code mode.`, so it never applies to the local-wiki target. The validated value is
forwarded to `prepareRepositoryWikiLocation` by both the print path
(`runPrintCommand`) and the interactive `App`, which pass it as
`requestedDirectory` so the repository wiki is laid out under the requested name
rather than the default `openwiki`.

### Non-interactive vs interactive runs

`shouldRunNonInteractively` returns true for a non-dry-run `run` when `--print`
was requested, or when stdin is not a TTY and the run was asked to start (CI,
cron, pipes). In that case the entrypoint calls `runPrintCommand`, which streams
events into a buffer, prints to stdout, and reports failures on stderr with auth
"how to fix" and error diagnostics (`writePrintAuthFix`,
`writePrintErrorDiagnostics`). Otherwise the entrypoint renders the Ink `App`.

`writePrintErrorDiagnostics` renders the `ErrorDiagnostic` list that
`getErrorDiagnostics` (in `src/cli/diagnostics/error-diagnostics.ts`) extracts
from the error. It always surfaces OpenRouter metadata (`provider_name`,
`is_byok`, `finish_reason`, the `raw` body, and a `previous_errors` list capped
at five) and any attached `openRouterDebug` payload — these are read regardless
of debug mode. When `OPENWIKI_DEBUG` is set and the error is an `Error`
instance, the panel additionally includes the error `name`, a sanitized
`message`, an inline HTTP status extracted from the message
(`httpStatusFromMessage`, the first 4xx/5xx value), and a `stack` diagnostic.
The stack is sanitized via `sanitizeDiagnosticText` — which redacts the live
values of secret-bearing environment variables (iterating a fixed key list that
includes the provider API-key env keys — OpenAI, Anthropic, Gemini, Mistral,
OpenRouter, and the OpenAI-compatible key — plus AWS/Bedrock credentials, the
Copilot, Fireworks, Nebius, Nvidia, and Baseten keys, `LANGSMITH_API_KEY`, and
the Azure client secret/certificate-password keys, replacing each with
`[REDACTED:<KEY>]`) and bearer-token / known provider key patterns such as
`sk-or-v1-…` — and truncated to 2,000 characters with a trailing `...` so a long
trace cannot flood the terminal. Debug mode also walks
the `cause` chain to its innermost error and reports it as `rootCause` (its
sanitized message plus allowlisted fields), so a generic wrapper like
"Connection error." is accompanied by the actual cause beneath it — DNS, a
refused connection, TLS — rather than the same message repeated at every level;
the same walk extends to nested `error`/`response` objects and other allowlisted
fields. The final list is deduped by `label:value`.

Interactive chat with no message still requires a TTY: `resolveStartupCommand`
converts such a run into an error telling the user to pass a message or use
`--init`/`--update`. `resolveStartupCommand` also fails non-interactive runs when
the configured provider's credentials are missing, with a narrow exception for a
clean `update` that can be skipped before credentials are needed.

`runPrintCommand` and the interactive `App` share the same run machinery: both
resolve mode-specific cwd/output, wrap the run in `withRunTelemetry`, perform
code-mode repo setup (`ensureCodeModeRepoSetup`, creating the workflow on
`init`), run code-mode connectors to augment the message, and then invoke
`runOpenWikiAgent`. The interactive `App` additionally handles help/error views,
credential setup, and auto-exit for a real init/update run
(`shouldAutoExitStartupRun`).

## Link and workspace management

`openwiki link [directory]` opens the interactive wiki-workspace manager
(`runLinkCommand` in `src/cli/link.tsx`). It requires an interactive terminal
(stdin and stdout both TTYs), resolves a repository finder root from the given
directory (default `.`), reads the existing workspace registry, and renders the
In `WikiWorkspaceManager` to let the user create and name workspaces of related
repository wikis. On submit it saves the updated workspace collection; on cancel
it exits cleanly. More than one argument, or a leading-dash argument, is a parse
error (`Usage: openwiki link [directory]`).

`openwiki workspace` manages the persistent active workspace for the current
repository (`runWorkspaceCommand` in `src/cli/link.tsx`). It resolves the
repository root and supports three actions:

- `workspace use <workspace>` — activate a workspace by ID or unique name,
  printing the active workspace name.
- `workspace current` — describe the active workspace, or report when none is
  set, when only the repository's own wiki is used, or when a single workspace
  is auto-selected.
- `workspace clear` — clear the active workspace, reporting whether one was
  set.

Any other form is a parse error
(`Usage: openwiki workspace <use <workspace>|current|clear>`). Neither `link` nor
`workspace` loads OpenWiki model credentials or emits telemetry.

## Host integrations

`openwiki integrations <install|list|uninstall>` is parsed by
`parseIntegrationsCommand` and executed by `runIntegrationsCommand`. `install`
and `uninstall` require a host target validated against the installation
registry (`getHostTarget`/`listHostTargets`); `list` takes no target and reports
each registered host's status. Scope defaults to `user` (installing into the home
directory) and switches to `project` when `--project` is supplied, with either an
explicit path (`--project <path>` or `--project=<path>`) or the current directory
(`--project` alone defaults to `.`). `--force` is accepted only for `install`
(allowing replacement of unmanaged skill content) and may appear at most once, as
may `--project`. On success the runner prints the changed/unchanged status plus
the skill directory and MCP config paths, and after an install prints
restart-and-confirm next steps scoped to user or project.

`openwiki mcp [--host <id>]` is parsed by `parseMcpCommand` and runs the local
stdio MCP server via `runMcpCommand`. The host id must be 1–64 lowercase
letters, digits, or hyphens (`isValidHostId`); it defaults to `unknown` and is
written into run metadata, with the host's `producerActor` looked up from the
registry when available. Integration and MCP commands deliberately do not load
OpenWiki model credentials, relying on the host's authenticated session.

## Auth

`openwiki auth` supports `oauth` (the default, per-provider), `configure`,
`tools`, and `list`. `auth list` (also `auth oauth list`) prints the provider
list; `auth configure <provider>` creates local connector config referencing
saved env vars; `auth tools <provider>` lists a provider's MCP tools; and
`auth <provider>` runs OAuth, saves credentials, writes connector config, and,
when applicable, discovers MCP tools. `--force` is valid for every action except
`tools`; providers are validated via `isAuthProviderId`, and unknown options or
providers produce action-specific usage errors. Execution is handled by
`runAuthCommand`.

## Ingestion and cron scheduling

`openwiki ingest <source|source-instance|all>` targets one connector, one source
instance, or all configured sources (`parseIngestionTarget`, default `all`). It
accepts `--print`/`-p`, `--scheduled` (limit to scheduled sources), and
`--modelId`/`--model-id`. `runIngestCommand` streams text events to stdout, then
prints a per-source summary and exits non-zero if any source errored.

`openwiki cron` manages saved connector schedules: `cron list` (no target) and
`cron pause|resume|delete all` (which require the literal `all` target). Any
other form is a usage error. `runCronCommand` reads the onboarding config, applies
the mutation (`pauseConnectorSchedules`, `resumeConnectorSchedules`,
`deleteConnectorSchedules`), persists the updated config, and prints results.
Listing and mutation output are formatted by `src/cli/schedule-format.ts`, which
renders the schedule header, the Mac wake-window (launchd power schedule) block,
each connector's cron/launchd status, and the mutation summary of changed,
skipped, and warned connectors.

## ngrok and visualize

`openwiki ngrok start [url] [--port <port>]` starts a tunnel (default port
`53682`, validated to the 1024–65535 range) for Slack OAuth; `runNgrokCommand`
delegates to `startNgrokTunnel`. `openwiki visualize [path] [--port <port>]
[--no-open] [--export <dir>]` serves a live graph and reader from the wiki
directory (default `openwiki`, default port `4321`, opens a browser unless
`--no-open`), or exports a static site when `--export <dir>` is given.
`--export` cannot be combined with `--port` or `--no-open`. `runVisualizeCommand`
resolves the wiki root against the cwd and either exports the static visualizer
or runs the visualize server.

## Environment loading and telemetry

`commandLoadsEnvironment` gates loading of OpenWiki's private credential
environment: real `run`, `auth`, `cron`, `ingest`, and `ngrok` commands load it,
while `integrations`, `mcp`, `link`, and `workspace` do not. `commandEmitsTelemetry`
restricts telemetry emission (and therefore the one-time first-run disclosure) to real
`init`/`update` runs; chat, auth, and ingest record nothing. These predicates,
`shouldRunNonInteractively`, and `shouldPrintStartupError` are the small set of
exported decision functions the entrypoint uses to keep parsing pure and side
effects at the edges.
