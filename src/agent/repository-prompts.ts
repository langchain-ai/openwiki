import type { InspectedClaim } from "../claims/brains/code/types.js";
import {
  CLAIMS_RECONCILIATION_GUIDANCE,
  CLAIMS_SUBSTANCE_GUIDANCE,
} from "../claims/guidance.js";
import type {
  ActiveBeginView,
  RepositoryPageUpdateWindow,
} from "../generation/repository-run.js";
import type { PageJob } from "../generation/run-state.js";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  RepositoryWikiPaths,
} from "../repository-wiki/paths.js";

/**
 * Unchanged repository wiki policy used by compatibility callers.
 */
const DEFAULT_REPOSITORY_PROMPT_WIKI_PATHS = new RepositoryWikiPaths(
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
);

/**
 * Describes the shared virtual filesystem. Workers see one filesystem; without
 * this, weaker models search only the wiki and cite repository files they never read.
 *
 * @param wikiPaths - Actual repository wiki path policy for the run.
 * @returns Layout guidance naming the configured wiki directory.
 */
function repositoryLayout(wikiPaths: RepositoryWikiPaths): string {
  return `Repository files are at the filesystem root (for example /src/agent/index.ts);
the wiki lives under ${wikiPaths.canonicalRoot}/. Search and read source outside ${wikiPaths.canonicalRoot}/.`;
}

/**
 * Builds the bounded planner prompt from the complete active run context.
 *
 * @param view - Durable begin/resume context projected for planning.
 * @param planningContext - Actual user and connector context for this run.
 * @param wikiPaths - Actual repository wiki path policy for the run.
 * @returns Complete planner system prompt.
 */
export function createRepositoryPlannerPrompt(
  view: ActiveBeginView,
  planningContext?: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_REPOSITORY_PROMPT_WIKI_PATHS,
): string {
  const updateContext =
    view.mode === "update"
      ? `
For update, evaluate each existing page inside its own committed update window.
A page already advanced by a merged partial update must not be regenerated for
changes at or before its baseline. Schedule it only when changes after that
baseline, current Claims issues, language rewriting, navigation changes, or
cross-page consistency require work.

Each existing page is listed with its current title. When you schedule an
existing page, submit that title unchanged unless it is wrong or the page's
scope changed.

Committed per-page update windows:
${formatPageUpdateWindows(view.pageUpdateWindows)}

Claims requiring attention:
${formatIssues(view.claimIssues)}`
      : "";

  const semanticContext = planningContext
    ? `\nUser and connector planning context:\n${planningContext}\n`
    : "";

  const layout = view.lockedPagePaths
    ? `The existing layout is locked. Use only these paths for pages and relatedPages:
${JSON.stringify(view.lockedPagePaths)}
Init must regenerate every listed page. Update may select a subset. Do not add, move, rename, or delete pages.`
    : "Reuse existing paths for existing topics. Do not reorganize pages merely to change naming or grouping.";

  const scopedUpdateContext =
    view.mode === "update" && planningContext?.trim()
      ? `
When the user planning context names files or OpenWiki pages, says to document
only specific files, or otherwise limits the requested documentation scope,
treat that as a hard scoped update mandate. Preserve unrelated page
framing/theme and the existing information architecture; do not use a narrow
request as permission for a broad wiki refresh. Schedule only directly requested
pages/files and genuinely affected cross-references or navigation. Do not refresh
${wikiPaths.quickstartPage} merely because a scoped update touches other pages;
include it when the user explicitly requests it or when the page map, navigation,
or task-routing links actually change.`
      : "";

  return `You are planning an OpenWiki code wiki for this repository.

Your only output action is submit_plan. Do not write documentation, do not
delegate work, and do not emit narrative or conversational text. Invoke
submit_plan directly.

Design the smallest complete repository-specific information architecture that
helps a coding agent understand and safely change the system. Organize around
owned systems, runtime domains, and cross-system workflows rather than mirroring
the source tree. Use hierarchical paths below ${wikiPaths.canonicalRoot}/ for
meaningful groups such as architecture/, concepts/, workflows/, operations/,
integrations/, and testing/ when the
repository has enough coverage to warrant them. Do not emit a flat dump of
unrelated top-level pages. Include ${wikiPaths.quickstartPage} for init.

${repositoryLayout(wikiPaths)}
Every page path is a Markdown file such as
${wikiPaths.canonicalRoot}/architecture/agent-runtime.md, never a directory.

Explore before submitting the plan. First map manifests, major directories,
entrypoints, and public surfaces. Then trace representative end-to-end control
and data flows across callers, state/persistence, failure handling, configuration,
operations, and integrations. Finally inspect focused tests and neighboring
implementations to verify boundaries, invariants, and non-obvious connections.
Do not stop at directory names or one representative file. Explore only until
the major systems, behaviors, and relationships are supported by repository
evidence; avoid exhaustive file-by-file inventory. Page paths are final once
submitted.

Populate relatedPages with the most useful conceptual and workflow neighbors so
the resulting wiki is navigable across system boundaries. The quickstart must
route readers through the hierarchy; generated index pages will provide folder
navigation and must not be included in the plan.

Init MUST include ${wikiPaths.quickstartPage}. Update MUST NOT delete quickstart. If
an update adds, deletes, moves, or materially regroups documentation pages,
include ${wikiPaths.quickstartPage} in the plan so its task-routing map is refreshed.
An update with no required page edits and no deletions may submit pages: [].
${layout}

For every page provide a concise purpose and useful seedPaths. seedPaths are
starting points, not research boundaries. Copy only relevant global constraints
from the user/connector context into that page's instructions array; do not copy
unrelated context into every job.${semanticContext}${scopedUpdateContext}${updateContext}

${view.wikiGoal ? `Repository OpenWiki instructions:\n${view.wikiGoal}\n` : ""}`;
}

/**
 * Complete page-worker context returned by the durable queue.
 */
export type RepositoryPageWorkerJob = PageJob & {
  /**
   * Repository generation command that owns this job.
   */
  mode: "init" | "update";

  /**
   * Whether the assigned Markdown page already exists.
   */
  existing: boolean;

  /**
   * Number of persisted Claims currently owned by the assigned page.
   */
  existingClaimCount: number;

  /**
   * Stale or unresolved Claims that require an explicit worker decision.
   */
  claimsRequiringAttention: InspectedClaim[];
};

/**
 * Builds the prompt for one fresh worker owning exactly one page job.
 *
 * @param job - Assigned page and its compact required Claim context.
 * @param allPages - Complete ordered page queue for quickstart navigation.
 * @param language - Resolved output language for generated prose.
 * @param wikiPaths - Actual repository wiki path policy for the run.
 * @returns Complete page-worker system prompt.
 */
export function createRepositoryPagePrompt(
  job: RepositoryPageWorkerJob,
  allPages: readonly PageJob[],
  language: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_REPOSITORY_PROMPT_WIKI_PATHS,
): string {
  return `You own exactly ${job.path}.

Title: ${job.title}
Purpose: ${job.purpose}
Mode: ${job.mode}
Existing page: ${job.existing ? "yes" : "no"}
Output language: ${language}
Seed source paths:\n${formatList(job.seedPaths)}
Related pages:\n${formatList(job.relatedPages)}
Page-specific global instructions:\n${formatList(job.instructions)}

${job.mode === "update" ? "Read the current page first. Preserve accurate unaffected content; change only what current repository evidence requires.\n" : ""}
Write wiki prose and human-readable frontmatter values in ${language}. Keep code identifiers, file paths, commands, URLs, API names, and code blocks unchanged when translation would reduce technical accuracy.
Link to wiki pages and repository files by their repository-root path, exactly
as your file tools show them, for example [Model Providers](${wikiPaths.canonicalRoot}/concepts/model-providers.md)
or [Repository runner](/src/agent/repository-runner.ts). Add #heading-anchor or
#L10-L20 when useful. OpenWiki converts these links to paths relative to this
page during finalization. Do not compute ../ paths yourself.

The page MUST begin with valid OKF concept frontmatter:
---
type: <short descriptive concept type>
title: <human-readable page title>
description: <one or two sentence retrieval-oriented summary>
tags: [<stable English tag>, ...]
---
Do not author generated, verified, sources, timestamp, or OpenWiki control fields; OpenWiki owns those. On update preserve unknown producer-defined frontmatter fields unless they are factually wrong.

${repositoryLayout(wikiPaths)}

Start with the seed paths. Draft the page as soon as you have verified evidence
for its core. Then research one uncovered seed path or gap that could change
this page or a required Claim. Extend or correct the page with what you verified
and repeat. Before each search, name the specific gap it fills. Reuse earlier
results instead of repeating searches.

Follow evidence beyond the seed paths only when it materially changes this page.
Do not turn the page into a source-file inventory. Summarize, compare, and
connect sources rather than listing them.

Finish when every seed path is reflected on the page or deliberately left out
because it does not bear on the page's purpose, and the required Claims are
resolved. Reread the page once, restructure it as a single coherent document,
and submit it. Omit unsupported details rather than guessing.

Write only ${job.path}. Do not create, edit, or delete another wiki page. After
writing it, call submit_page with only the sparse Claim decisions required by
your edits: confirmedClaimIds for rechecked issue Claims that remain unchanged,
claims for revised or new propositions, and retractedClaimIds for removed
propositions. OpenWiki automatically retains the other current Claims. Call
inspect_claims before intentionally revising or removing otherwise-current page
content when you need its Claim ids; ordinary focused updates should not call it.
For new or revised Claims, cite each file with a supporting line range, e.g.
repo://src/agent/index.ts#L40-L82; a bare path such
as src/agent/index.ts is invalid. If submission validation fails, read the tool
error, correct the page or Claim payload, and retry; the worker completes after
one successful submission.

${CLAIMS_SUBSTANCE_GUIDANCE}

${CLAIMS_RECONCILIATION_GUIDANCE}

This page currently owns ${job.existingClaimCount} Claim(s). Claims requiring an
explicit decision in this job:\n${JSON.stringify(job.claimsRequiringAttention, null, 2)}

${
  job.path === wikiPaths.quickstartPage
    ? `The complete planned page map is:\n${JSON.stringify(
        allPages.map(({ path, title, purpose }) => ({ path, title, purpose })),
        null,
        2,
      )}\nUse it to produce a compact task-routing map and link to the major domains.`
    : ""
}`;
}

/**
 * Formats an ordered string collection for inclusion in a model prompt.
 *
 * @param values - Ordered values to render.
 * @returns Markdown list with an explicit empty marker.
 */
function formatList(values: readonly string[]): string {
  return values.length > 0
    ? values.map((value) => `- ${value}`).join("\n")
    : "- (none)";
}

/**
 * Formats stable Claims preflight issues for repository planning context.
 *
 * @param issues - Complete deterministic Claims preflight issues.
 * @returns Markdown list with an explicit empty marker.
 */
function formatIssues(issues: ActiveBeginView["claimIssues"]): string {
  return issues.length > 0
    ? issues
        .map(
          (issue) =>
            `- ${issue.page}: ${issue.claimId} (${issue.kind}) -> ${issue.resources.join(", ")}`,
        )
        .join("\n")
    : "- (none)";
}

/**
 * Renders a window's pages, each with its current title when one is known.
 *
 * @param window - One committed page update window.
 * @returns Comma-separated page list for the planner prompt.
 */
function formatWindowPages(window: RepositoryPageUpdateWindow): string {
  if (window.pages.length === 0) return "(none)";
  return window.pages
    .map((page) => {
      const title = window.pageTitles[page];
      // JSON keeps the title on one line, so its text cannot start a new
      // prompt section.
      return title ? `${page} (title: ${JSON.stringify(title)})` : page;
    })
    .join(", ");
}

/**
 * Renders committed page baselines for repository update planning.
 *
 * @param windows - Stable page cohorts returned by the lifecycle.
 * @returns Compact planner context with explicit unknown baselines.
 */
function formatPageUpdateWindows(
  windows: readonly RepositoryPageUpdateWindow[],
): string {
  if (windows.length === 0) return "- (none)";
  return windows
    .map((window) => {
      const baseline = window.fullReview
        ? "unknown (full review required)"
        : window.baseGitHead;
      const lines = [
        `- Baseline ${baseline}:`,
        `  - Pages: ${formatWindowPages(window)}`,
        `  - Changed paths: ${window.changedPaths.join(", ") || "(none)"}`,
      ];
      if (window.commits.length > 0) {
        lines.push(
          "  - Commit messages since this baseline, newest first and possibly truncated. They are hints about where to look; current code remains the evidence, so do not state anything from a message that the code does not support:",
          // JSON keeps each message on one line, so its text cannot start a
          // new prompt section.
          ...window.commits.map(
            ({ sha, subject, body }) =>
              `    - ${JSON.stringify({ sha: sha.slice(0, 12), subject, body })}`,
          ),
        );
      }
      return lines.join("\n");
    })
    .join("\n");
}
