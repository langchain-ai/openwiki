---
type: operations-guide
title: CI Scheduling and Self-Update
description: How OpenWiki runs scheduled self-updates on GitHub Actions, GitLab CI, and Bitbucket Pipelines to open a docs pull request on change, how the scheduling module parses and manages cron expressions, and the ephemeral-runner resume caveat.
tags:
  [
    scheduling,
    cron,
    ci,
    github-actions,
    gitlab-ci,
    bitbucket-pipelines,
    self-update,
    launchd,
    pmset,
  ]
sources:
  - id: openwiki-source-6d4b4e707b8d60b6ccfa3425
    resource: repo://.github/workflows/openwiki-update.yml
  - id: openwiki-source-aef084bf3022fb942ad29b90
    resource: repo://examples/openwiki-update-auto-merge.yml
  - id: openwiki-source-0f426585cfb8a1150869ea30
    resource: repo://examples/openwiki-update.bitbucket-pipelines.yml
  - id: openwiki-source-d9da31b32fa9d32e1fa4564b
    resource: repo://examples/openwiki-update.gitlab-ci.yml
  - id: openwiki-source-dddc6b85a4725b9edbba5f88
    resource: repo://examples/openwiki-update.yml
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-3fc16f0371ced4d94330f06c
    resource: repo://src/cli/commands.ts
  - id: openwiki-source-106c72a9cb6dd904077fc747
    resource: repo://src/cli/runners.ts
  - id: openwiki-source-278e7e180eac811fc1a24f7a
    resource: repo://src/config/constants.ts
  - id: openwiki-source-c923e23504de7a6af7799a24
    resource: repo://src/scheduling/schedules.ts
  - id: openwiki-source-619574be5673e1bc96e66fd0
    resource: repo://test/gitlab-example-security.test.ts
  - id: openwiki-source-7cf549510278a62e11ae8280
    resource: repo://test/scheduling/schedules.test.ts
generated: { by: "openwiki/0.11.0", at: "2027-01-02T08:04:53.445Z" }
verified:
  - by: openwiki/0.11.0
    at: 2027-01-02T08:04:53.445Z
---

# CI Scheduling and Self-Update

OpenWiki can keep a committed wiki current without human intervention by running
itself on a schedule. There are two distinct scheduling surfaces:

1. **Hosted CI self-update** — a scheduled CI job (GitHub Actions, GitLab CI, or
   Bitbucket Pipelines) that runs `openwiki code --update` on the repository and
   opens a documentation pull/merge request whenever the generated wiki changes.
2. **Native local scheduling** — a macOS-only `launchd`/`pmset` scheduler,
   driven by the CLI `cron` subcommand and the scheduling module, that installs
   a recurring ingestion job on a developer's machine.

Both surfaces share the same cron parsing and validation code in
`src/scheduling/schedules.ts`. This page documents the cron mechanics, the
lifecycle of a native schedule, and what the CI example files do.

For the CLI surface that drives these flows see
[CLI reference](./cli-reference.md); for what
`code --update` actually regenerates see
[repository generation](../workflows/repository-generation.md); and for
the ingestion side used by native schedules see
[personal ingestion](../workflows/personal-ingestion.md).

## Cron parsing and validation

The scheduling module accepts standard five-field cron expressions and validates
them before any schedule is created. Validation runs in three steps in
`validateCronExpression`:

- The expression is normalized by trimming and collapsing runs of whitespace to
  single spaces (`normalizeCronExpression`). An empty result is rejected with the
  guidance message `Enter a cron expression like 0 2 * * *.`
- The normalized expression is parsed with `CronExpressionParser.parse` from the
  `cron-parser` package. A parse failure is surfaced as an invalid result
  carrying the parser's error message.
- A valid expression is described in human-readable, twelve-hour form via
  `cronstrue` (`describeCronExpression`), which is configured to throw on parse
  errors rather than return junk.

`getSuggestedCronExpression` supplies the default offered during onboarding: the
saved ingestion expression if one exists, otherwise `0 2 * * *` (2 AM daily).

```mermaid
flowchart TD
  A["cron expression string"] --> B["normalizeCronExpression trims and collapses whitespace"]
  B --> C{"empty result"}
  C -->|yes| D["invalid: enter a cron expression like 0 2 * * *"]
  C -->|no| E["CronExpressionParser.parse from cron-parser"]
  E -->|throws| F["invalid: parser error message"]
  E -->|ok| G["cronstrue describes it in 12-hour form"]
  G --> H["valid result with description and normalized expression"]
```

Cron validation flow in `validateCronExpression`.

## Native schedule lifecycle (macOS launchd)

On macOS, `installConnectorSchedule` turns a validated cron expression into a
`launchd` LaunchAgent that runs `openwiki ingest all --scheduled --print` on the
configured interval. The agent is written to
`~/Library/LaunchAgents/com.openwiki.ingestion.plist`, and is (re)loaded by first
`bootout`-ing any existing agent and then `bootstrap`-ing the new plist into the
per-user GUI launchd domain via `launchctl`.

Because `launchd`'s `StartCalendarInterval` cannot express everything cron can,
`installConnectorSchedule` degrades gracefully rather than installing a wrong
timer:

- On non-macOS platforms it returns a warning that the schedule was saved but
  native installation is macOS-only.
- If the expression is too complex to represent as a single
  `StartCalendarInterval` (`parseLaunchdCalendarInterval` returns `null`), it
  saves the schedule but warns that direct `launchd` installation is not
  possible.

The complexity check in `parseLaunchdCalendarInterval` deliberately rejects cron
expressions where **both** day-of-month and day-of-week are restricted. Cron
treats that combination as a logical OR ("the 1st OR any Monday"), while
`launchd` ANDs every field in a `StartCalendarInterval` ("the 1st AND a Monday"),
so emitting the plist would fire far less often than intended — often never. It
also rejects any field it cannot reduce to a single integer in range.

The CLI `cron` subcommand manages the lifecycle of the single "all ingestion"
schedule through `runCronCommand`, which dispatches to the scheduling module:

- `openwiki cron list` — renders the saved schedule and Mac wake window,
  reporting `launchd` status (loaded, plist exists but not loaded, plist missing,
  not installed, or paused).
- `openwiki cron pause all` — marks the schedule `pausedAt` and unloads the
  LaunchAgent, leaving the plist in place.
- `openwiki cron resume all` — reinstalls the LaunchAgent from the saved
  expression and clears the paused state.
- `openwiki cron delete all` — removes the schedule from config, unloads the
  agent, and deletes the plist.

Every mutation only accepts the target `all`; the CLI parser rejects any other
target with a usage error. After each mutation the config is saved and the macOS
repeat wake window is reconciled.

```mermaid
stateDiagram-v2
  [*] --> NotInstalled
  NotInstalled --> Installed: install (bootstrap plist)
  Installed --> Paused: cron pause all (bootout, keep plist)
  Paused --> Installed: cron resume all (reinstall)
  Installed --> NotInstalled: cron delete all (bootout, remove plist)
  Paused --> NotInstalled: cron delete all
```

Lifecycle of the single native ingestion schedule.

### Mac wake window reconciliation

Because a machine that is asleep will not run its LaunchAgent, the module keeps a
matching `pmset` repeat wake/sleep window in sync with the active schedule.
`reconcileOpenWikiPowerSchedule` runs after every schedule mutation: it installs
a wake window covering the active schedule when one exists and is representable,
or cancels the window when no active schedule remains. macOS supports only one
repeat power schedule, so OpenWiki overwrites it to cover the currently saved
schedule; the wake time is set a couple of minutes before the earliest run and
sleep a while after the latest. Schedules that restrict day-of-month or month, or
whose wake/sleep window would fall outside a single day, cannot be represented
and are skipped with a warning. `pmset` is invoked via `osascript` with
administrator privileges. Power scheduling, like `launchd` installation, is
macOS-only.

## Hosted CI self-update

The recommended way to keep a committed repository wiki fresh is a scheduled CI
job that runs `openwiki code --update`. Example configurations ship for the three
supported CI systems, plus a GitHub Actions variant that auto-merges successful
update PRs:

- `examples/openwiki-update.yml` — GitHub Actions (canonical example).
- `examples/openwiki-update-auto-merge.yml` — GitHub Actions variant that
  enables auto-merge for the update PR.
- `examples/openwiki-update.gitlab-ci.yml` — GitLab CI.
- `examples/openwiki-update.bitbucket-pipelines.yml` — Bitbucket Pipelines.

The live workflow the OpenWiki repository itself runs is
`.github/workflows/openwiki-update.yml`, which builds from the checked-out
source to dogfood unreleased changes rather than installing the published
package. The OpenWiki repository also runs its own release pipeline in
`.github/workflows/release.yml`, the npm trusted-publishing pipeline; the
examples above are what an external repository should copy, and the live repo
runs both workflows separately.

### What the scheduled job does

Every example follows the same shape:

1. **Check out full history.** All three configs force a non-shallow clone
   (`fetch-depth: 0` on GitHub, `GIT_DEPTH: "0"` on GitLab, `depth: full` on
   Bitbucket). `openwiki code --update` diffs `HEAD` against the commit it last
   documented; a shallow clone hides that commit and the update runs against an
   empty change summary.
2. **Install and run OpenWiki.** The examples install `openwiki` globally (plus
   optional `mermaid` and `jsdom` for high-fidelity Mermaid validation) and run
   `openwiki code --update --print`. Provider and model are supplied through
   environment variables/secrets (for example `OPENWIKI_PROVIDER`,
   `OPENROUTER_API_KEY`, `OPENWIKI_MODEL_ID`), with LangSmith tracing variables
   set for observability.

   The examples all write to the default `openwiki/` directory and never pass
   `--wiki-dir`. To keep the generated wiki in another directory in CI, commit a
   `.openwiki.json` to the repository root recording that selection — later
   commands read it automatically, so a normal `openwiki code --update` continues
   to use the custom directory and CI needs no `--wiki-dir` flag on every run.
   Repositories without the config file remain fully compatible and keep using
   `openwiki/`.
3. **Open a docs PR only on change.** The GitHub example uses
   `peter-evans/create-pull-request`, which no-ops when nothing changed. The
   GitLab and Bitbucket examples make the change check explicit: they run
   `git diff --quiet` over the documentation paths (`openwiki`, `AGENTS.md`,
   `CLAUDE.md`, and the workflow file) and exit early with "OpenWiki is already up
   to date." when there is no diff; otherwise they create a branch, commit,
   push, and open a merge/pull request through the provider's REST API.
4. **Annotate and propagate the outcome.** All GitHub workflows emit a run
   notice linking the created PR (`::notice title=OpenWiki update pull request`)
   when a PR was opened, then a trailing **"Propagate OpenWiki failure"** step
   runs `exit 1` when the update outcome is `failure` so a real error is not
   hidden by the partial PR. The GitLab and Bitbucket examples end at the
   merge/pull-request API call.

The PR is scoped to the documentation paths (`openwiki`, `AGENTS.md`, `CLAUDE.md`,
and the workflow file), branched under `openwiki/update` (GitHub) or
`openwiki/update-<pipeline id>` (GitLab/Bitbucket), with the commit and title
`docs: update OpenWiki`. On GitHub, the workflow path is listed only when present
(`AGENTS.md` and `CLAUDE.md` are optional); the explicit `git diff --quiet` check
in the GitLab and Bitbucket examples lists the fixed path set including the
workflow file.

#### GitLab push credentials: ephemeral helper

The GitLab example does **not** embed the push token in the remote URL or rely
on shell tracing staying off. Instead, before pushing the update branch it
writes a temporary credential helper to a `mktemp` file (mode `0700`), keeps
shell tracing disabled with `set +x` while that helper can read the token, and
passes it to git inline:

```sh
set +x
credential_helper="$(mktemp)"
trap 'rm -f "$credential_helper"' EXIT
chmod 700 "$credential_helper"
cat > "$credential_helper" <<'EOF'
#!/bin/sh
case "$1" in
  get)
    printf 'username=%s\n' oauth2
    printf 'password=%s\n' "$OPENWIKI_GITLAB_TOKEN"
    ;;
esac
EOF
git -c credential.helper= -c credential.helper="$credential_helper" \
  push "https://${CI_SERVER_HOST}/${CI_PROJECT_PATH}.git" "$OPENWIKI_BRANCH"
```

The helper clears any inherited `credential.helper`, then answers only `get`
requests by emitting `oauth2` as the username and the `OPENWIKI_GITLAB_TOKEN`
CI/CD variable as the password. Because the token is read from the environment
inside the helper rather than interpolated into the push URL, the push command
line contains no embedded credentials (`https://${CI_SERVER_HOST}/${CI_PROJECT_PATH}.git`),
and the remote reflog and remote URL never carry the token. An `EXIT` trap
removes the helper file, and the trap is cleared (`trap - EXIT`) immediately
after the push so later commands are unaffected.

The `OPENWIKI_GITLAB_TOKEN` should be a protected, masked CI/CD variable scoped
with at least the `api` scope (for the merge-request call) and push access to
the project. The merge request itself is opened through GitLab's REST API with
`PRIVATE-TOKEN: ${OPENWIKI_GITLAB_TOKEN}`.

The security test `test/gitlab-example-security.test.ts` pins this contract:
the example must define `openwiki_update.script` as an array, must **not** match
an `https://user:token@host` URL, must contain `set +x`, the literal
`credential.helper="$credential_helper"` assignment, the `<<'EOF'` heredoc, the
`"$OPENWIKI_GITLAB_TOKEN"` reference, and the credential-free push URL
`push "https://${CI_SERVER_HOST}/${CI_PROJECT_PATH}.git"`. This guarantees the
token never reaches a remote URL and is not printed while tracing is enabled.

The GitHub example also models a **failure-tolerant** run. The `openwiki code
--update` step sets `continue-on-error: true` so a failed generation does not
abort the job; the PR step still runs (`if: ${{ !cancelled() }}`) and its body
reports `steps.openwiki.outcome`. When the outcome is `failure`, the PR
intentionally preserves only the pages completed before the failure, so merging
it makes that partial progress the baseline for the next scheduled run. A
trailing **"Propagate OpenWiki failure"** step (`exit 1` when the outcome is
`failure`) then fails the job so a real error is not hidden by the partial PR.
Both the example and the live workflow delete the transient `openwiki/.run.json`
run-state file before creating the PR, so the partial progress that survives is
the committed wiki, not leftover in-process state.

#### Trace thread per update

Each scheduled update is one repository run, and OpenWiki groups all of that
run's traces into a single LangSmith thread so the planner and the per-page
workers collapse into one grouped trace rather than one root trace per agent.
The thread id is the run's durable `runId` (which a resumed run keeps),
overridable via the `OPENWIKI_TRACE_THREAD_ID` environment variable. Because CI
runs are not resumed (see the caveat below), the default run id already gives one
thread per scheduled update. The override exists so CI can name the thread after
the change that caused it — for example, deriving a thread id from the commit
that triggered the run — but none of the shipped example or live workflows set
it today. The planner agent streams as `"planning agent"` and each page worker as
`"worker agent: <page>"` within that shared thread; because repository workers
have no checkpointer, sharing one thread id across concurrent workers is safe —
it only affects LangSmith grouping, not execution state.

#### Auto-merge variant

`examples/openwiki-update-auto-merge.yml` extends the canonical GitHub Actions
example with two extra steps that manage the PR's auto-merge state through the
`gh` CLI after the PR is created:

- **Enable auto-merge after a successful update** runs `gh pr merge --auto
  --squash` when `steps.openwiki.outcome == 'success'` and a PR was created
  (`steps.create-pr.outputs.pull-request-number` is non-empty).
- **Disable auto-merge after a failed update** runs `gh pr merge --disable-auto`
  when the outcome is `failure` and a PR was created, so the partial-progress PR
  opened on a failed run is not silently auto-merged; a reviewer must still
  review and merge it manually.

The `Propagate OpenWiki failure` step still runs after both, so a failed run
fails the job and the next scheduled run starts fresh.

The auto-merge variant differs from the canonical `examples/openwiki-update.yml`
in three ways beyond the auto-merge steps:

1. **PR token.** It authenticates both `peter-evans/create-pull-request` and `gh`
   with a dedicated `OPENWIKI_PR_TOKEN` secret (the canonical example relies on
   the default `GITHUB_TOKEN`). The token needs `pull-requests: write` to enable
   auto-merge.
2. **Workflow file excluded from the PR.** `code --update` regenerates the
   workflow file from an internal template, which would otherwise drop the
   fork guard on the live repo. The variant restores the protected file with
   `git checkout -- .github/workflows/openwiki-update.yml` before the PR step
   (`if: ${{ !cancelled() }}`) and omits it from `add-paths`, so only
   `openwiki`, `AGENTS.md`, and `CLAUDE.md` are committed.
3. **Concurrency control.** It adds a `concurrency` group
   (`openwiki-update`, `cancel-in-progress: false`) so overlapping scheduled and
   manual runs queue rather than clobber each other, and pins
   `peter-evans/create-pull-request` to the v8.1.1 commit SHA
   (`5f6978faf089d4d20b00c7766989d076bb2fc7f1`).

#### Auto-merge setup requirements

Auto-merge is repository infrastructure rather than an OpenWiki runtime
feature: the example creates a docs-only PR and only enables GitHub auto-merge
after OpenWiki finishes successfully, so required branch checks and reviews
still gate when the PR actually merges. Before using the variant, configure the
repository once:

1. Enable **Allow auto-merge** in the repository's pull request settings.
2. Add branch protection or a ruleset for the default branch. Require the
   checks that should gate generated docs, and decide whether OpenWiki PRs still
   require human review.
3. Create a fine-grained personal access token or GitHub App token scoped to the
   target repository with permissions for **Contents: read and write** and
   **Pull requests: read and write**, and save it as the `OPENWIKI_PR_TOKEN`
   Actions secret.
4. Copy the example to `.github/workflows/openwiki-update.yml`, pin the OpenWiki
   version and provider, and add the provider secret.

The dedicated token is deliberate: pull requests created with the default
`GITHUB_TOKEN` do not start most `pull_request` workflows, so required PR checks
may never run. Organization policies may require a GitHub App token instead of a
personal access token. Keep the workflow's `add-paths` restricted to generated
documentation, pin every action and package version, and do not auto-merge
changes to executable workflow files.

### Scheduling and gating

- **GitHub Actions** triggers on `schedule` (`cron: "0 8 * * *"`, interpreted in
  UTC) plus `workflow_dispatch`. The live repo workflow gates scheduled runs so
  they only fire in the origin repository (`langchain-ai/openwiki`) or when a fork
  opts in via the `OPENWIKI_ENABLE_SCHEDULED_UPDATE` repository variable, so
  contributor forks do not silently arm a daily job needing a provider secret;
  manual dispatch always remains available.
- **GitLab CI** has no built-in `on: schedule`; the job runs only for pipeline
  sources `schedule` or `web`, and you attach a schedule in the project's
  CI/CD → Schedules settings. The example pushes the update branch through an
  ephemeral credential helper (see [GitLab push credentials](#gitlab-push-credentials-ephemeral-helper))
  so `OPENWIKI_GITLAB_TOKEN` never reaches the remote URL or shell tracing.
- **Bitbucket Pipelines** likewise relies on a repository Pipeline schedule that
  invokes the `openwiki-update` custom pipeline. Unlike the GitLab example, it
  pushes with `https://x-token-auth:${OPENWIKI_BITBUCKET_TOKEN}@bitbucket.org/…`,
  embedding the token in the push URL.

The live GitHub workflow also builds OpenWiki from the checked-out source and
runs `node dist/cli/cli.js code --update` rather than the published package, so
the daily run dogfoods unreleased changes. This is the key difference between
the three GitHub workflows: `examples/openwiki-update.yml` installs the published
`openwiki` package globally (`npm install --global openwiki …`) and is what an
external repository should copy; `examples/openwiki-update-auto-merge.yml` does
the same but adds the auto-merge/disable-auto-merge pattern; whereas
`.github/workflows/openwiki-update.yml` runs `pnpm install --frozen-lockfile &&
pnpm build` against the checked-out OpenWiki source to dogfood main. The live
workflow additionally enables the Socket Firewall (`socketdev/action` in
`firewall-free` mode) before installing dependencies, restores the protected
workflow file with `git checkout --
.github/workflows/openwiki-update.yml` after the run because `code --update`
regenerates that file from an internal template and would otherwise drop the
fork guard; the discard runs `if: ${{ !cancelled() }}` so the guard survives
whether the run succeeded or failed.

The dogfood run is currently configured for OpenRouter with the model
`z-ai/glm-5.2` (`OPENWIKI_PROVIDER: openrouter`, `OPENWIKI_MODEL_ID:
z-ai/glm-5.2`, keyed by `OPENROUTER_API_KEY`). The workflow file documents a
GitHub Copilot alternative in comments: set the `COPILOT_API_KEY` repository
secret (a GitHub OAuth token) and switch to `OPENWIKI_PROVIDER: copilot` with
`OPENWIKI_MODEL_ID: claude-sonnet-5`. The published-package examples use the
same OpenRouter/GLM defaults, so external repositories can keep them or
substitute their own provider and model.

### Ephemeral-runner resume caveat

Repository generation and update are resumable: on a persistent checkout
OpenWiki records in-progress generation in `.run.json` beneath the wiki
directory (for example `openwiki/.run.json`) and can resume the durable page
queue when the same checkout persists across a rerun. **CI runners are
ephemeral** — their workspace is discarded after the job ends — so a scheduled
CI run that fails does not retain uncommitted run state and the next run
starts fresh rather than resuming. (The live GitHub workflow also deletes the
transient `openwiki/.run.json` before creating the PR, so the partial progress
that survives is the committed wiki, not leftover in-process state.) Resume
only helps on a persistent checkout (for example a developer's machine). This
is why the CI examples treat each run as a full pass and rely on the committed
wiki, plus full git history, as the only durable state carried between runs.

## Focused tests

The pure cron and power-schedule surface of `src/scheduling/schedules.ts` is
pinned by `test/scheduling/schedules.test.ts`, which deliberately excludes the
`launchctl`/`pmset`-shelling install/list/pause/resume/delete helpers (those
belong in integration tests):

- `validateCronExpression` — accepts a valid five-field expression and describes
  it (`0 2 * * *` → `2:00 AM`), collapses surrounding/repeated whitespace before
  validating, rejects empty/whitespace-only input with the
  `Enter a cron expression like 0 2 * * *.` guidance, and rejects unparseable
  input while echoing back what was entered.
- `getSuggestedCronExpression` — returns the saved ingestion expression when one
  exists, otherwise falls back to `0 2 * * *` (2 AM daily).
- `describeCronExpression` — renders a twelve-hour human description and throws
  on an unparseable expression rather than returning junk.
- `getSavedPowerScheduleStatus` — returns `null` when no `pmset` schedule is
  saved and mirrors the saved `pmset` fields into a status object otherwise.

`test/gitlab-example-security.test.ts` statically pins the GitLab CI example's
credential hygiene: it parses `examples/openwiki-update.gitlab-ci.yml` and asserts
`openwiki_update.script` is an array, that the file contains no
`https://user:token@host` URL, that it contains `set +x`, the
`credential.helper="$credential_helper"` assignment, the `<<'EOF'` heredoc, the
`"$OPENWIKI_GITLAB_TOKEN"` reference, and the credential-free push URL
`push "https://${CI_SERVER_HOST}/${CI_PROJECT_PATH}.git"`.

The shared LangSmith thread grouping that gives one trace thread per update is
pinned by the repository-runner suite, not the scheduling suite; see
[repository generation](../workflows/repository-generation.md) and
[testing overview](../testing/overview.md) for those tests.

## Related pages

- [CLI reference](./cli-reference.md) — the `cron`, `ingest`,
  and `code --update` commands invoked by these schedules.
- [Repository generation](../workflows/repository-generation.md) — what
  `code --update` regenerates and its resumable page-job architecture.
- [Personal ingestion](../workflows/personal-ingestion.md) — the
  ingestion run that native macOS schedules trigger.
