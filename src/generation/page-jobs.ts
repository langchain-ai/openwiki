import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  normalizeClaimsToolPagePath,
  normalizeWikiPagePath,
} from "../claims/brains/code/paths.js";
import type { ClaimSession } from "../claims/brains/code/session.js";
import type {
  GroundingIssue,
  InspectedClaim,
} from "../claims/brains/code/types.js";
import type { ClaimOperation } from "../claims/core/types.js";
import {
  parseRepositoryEvidenceResource,
  REPOSITORY_EVIDENCE_PREFIX,
} from "../claims/evidence/repository/resource.js";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  RepositoryWikiPaths,
} from "../repository-wiki/paths.js";
import { RepositoryRunError } from "./errors.js";
import type {
  PageJob,
  RepositoryRunMode,
  RepositoryRunPlan,
} from "./run-state.js";

/**
 * Backward-compatible path policy for unconfigured repository wikis.
 */
const DEFAULT_PAGE_JOB_WIKI_PATHS = new RepositoryWikiPaths(
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
);

/**
 * Model/host proposal for one final generated Markdown page.
 */
export interface ProposedPlanPage {
  /**
   * Canonical or normalizable Markdown path below the configured wiki root.
   */
  path: string;

  /**
   * Human-readable title for the generated page.
   */
  title: string;

  /**
   * Page-specific documentation objective.
   */
  purpose: string;

  /**
   * Repository-relative starting points for page research.
   */
  seedPaths?: string[];

  /**
   * Generated pages whose context is relevant to this job.
   */
  relatedPages?: string[];

  /**
   * Relevant global constraints that the page worker must follow.
   */
  instructions?: string[];
}

/**
 * One proposed material proposition with code-owned evidence versions omitted.
 */
export interface ProposedPageClaim {
  /**
   * Stable Claim identifier, generated when the proposal omits it.
   */
  id?: string;

  /**
   * Material factual proposition asserted by the completed page.
   */
  statement: string;

  /**
   * Complete evidence-resource set supporting the proposition.
   */
  evidence: Array<{
    /**
     * Canonical repository evidence resource resolved by Claims.
     */
    resource: string;
  }>;
}

/**
 * Sparse model/host reconciliation for one completed factual page.
 *
 * Existing issue-free Claims omitted from every field are confirmed
 * deterministically. Claims with a stale or unresolved issue must be named by
 * one of the explicit fields so required grounding work cannot be skipped.
 */
export interface ProposedPageClaimReconciliation {
  /**
   * Existing Claims explicitly rechecked and retained without content edits.
   */
  confirmedClaimIds?: string[];

  /**
   * Revised existing Claims (with id) and genuinely new Claims (without id).
   */
  claims?: ProposedPageClaim[];

  /**
   * Existing Claims explicitly removed from the completed page.
   */
  retractedClaimIds?: string[];
}

/**
 * Complete planner submission before normalization and required-job insertion.
 */
export interface ProposedRepositoryPlan {
  /**
   * Proposed ordered page queue before validation and augmentation.
   */
  pages: ProposedPlanPage[];

  /**
   * Existing generated pages explicitly selected for deletion.
   */
  deletePages?: string[];

  /** Leave unrelated stale Claim pages for a later full update. */
  deferUnplannedClaimIssues?: boolean;
}

/**
 * Validates and deterministically normalizes the persisted ordered page queue.
 *
 * @param mode - Repository lifecycle mode owning the proposed plan.
 * @param proposed - Complete proposed page and deletion set.
 * @param claimIssues - Stable preflight issues that require page work.
 * @param requiredRewritePages - Existing pages requiring language rewrites.
 * @param lockedPagePaths - When set, the only page paths the plan may use.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 * @returns Complete normalized plan ready for durable persistence.
 * @throws RepositoryRunError when paths, deletion intent, or init shape is invalid.
 */
export function createRepositoryPlan(
  mode: RepositoryRunMode,
  proposed: ProposedRepositoryPlan,
  claimIssues: readonly GroundingIssue[],
  requiredRewritePages: readonly string[] = [],
  lockedPagePaths?: readonly string[],
  wikiPaths: RepositoryWikiPaths = DEFAULT_PAGE_JOB_WIKI_PATHS,
): RepositoryRunPlan {
  const pages = proposed.pages.map((page) =>
    normalizePlanPage(page, wikiPaths),
  );
  const deletePages = uniqueSorted(
    (proposed.deletePages ?? []).map((page) =>
      normalizePlanPagePath(page, wikiPaths),
    ),
  );

  if (mode === "init" && deletePages.length > 0) {
    throw new RepositoryRunError(
      "invalid_input",
      "Init plans cannot delete generated pages.",
    );
  }

  if (deletePages.includes(wikiPaths.quickstartPage)) {
    throw new RepositoryRunError(
      "invalid_input",
      `The canonical ${wikiPaths.quickstartPage} page cannot be deleted.`,
    );
  }

  const pagePaths = new Set<string>();
  for (const page of pages) {
    if (pagePaths.has(page.path)) {
      throw new RepositoryRunError(
        "invalid_input",
        `Duplicate planned page: ${page.path}`,
      );
    }
    pagePaths.add(page.path);
  }

  for (const deleted of deletePages) {
    if (pagePaths.has(deleted)) {
      throw new RepositoryRunError(
        "invalid_input",
        `A page cannot be both generated and deleted: ${deleted}`,
      );
    }
  }

  if (mode === "init" && !pagePaths.has(wikiPaths.quickstartPage)) {
    throw new RepositoryRunError(
      "invalid_input",
      `Init plan must include ${wikiPaths.quickstartPage}.`,
    );
  }

  if (mode === "update") {
    const deleted = new Set(deletePages);
    if (!proposed.deferUnplannedClaimIssues) {
      addRequiredClaimIssueJobs(
        pages,
        pagePaths,
        deleted,
        claimIssues,
        wikiPaths,
      );
    }
    addRequiredRewriteJobs(
      pages,
      pagePaths,
      deleted,
      requiredRewritePages,
      wikiPaths,
    );
  } else if (proposed.deferUnplannedClaimIssues) {
    throw new RepositoryRunError(
      "invalid_input",
      "Init cannot defer Claim issues.",
    );
  }

  if (lockedPagePaths) {
    const allowed = new Set(lockedPagePaths);
    const outside = [
      ...pagePaths,
      ...pages.flatMap((page) => page.relatedPages),
    ].filter((page) => !allowed.has(page));
    const missing =
      mode === "init"
        ? lockedPagePaths.filter((page) => !pagePaths.has(page))
        : [];
    if (deletePages.length || outside.length || missing.length) {
      throw new RepositoryRunError(
        "invalid_input",
        `Preserve the existing page layout. Remove deletions: ${JSON.stringify(deletePages)}. Remove unexpected paths: ${JSON.stringify(outside)}. Include missing pages: ${JSON.stringify(missing)}.`,
      );
    }
  }

  // Quickstart is the synthesis/navigation page; generate it after domain pages.
  pages.sort((left, right) => {
    const leftQuickstart = left.path === wikiPaths.quickstartPage;
    const rightQuickstart = right.path === wikiPaths.quickstartPage;
    if (leftQuickstart !== rightQuickstart) return leftQuickstart ? 1 : -1;
    return compareCodeUnits(left.path, right.path);
  });

  const deferredClaimPages = proposed.deferUnplannedClaimIssues
    ? uniqueSorted(
        claimIssues.map((issue) =>
          normalizeWikiPagePath(issue.page, wikiPaths),
        ),
      ).filter((page) => !pagePaths.has(page) && !deletePages.includes(page))
    : [];
  return { pages, deletePages, deferredClaimPages };
}

/**
 * Validates and canonicalizes one proposed page into a pending queue job.
 *
 * @param page - Model/host page proposal.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 * @returns Normalized pending page job.
 */
function normalizePlanPage(
  page: ProposedPlanPage,
  wikiPaths: RepositoryWikiPaths,
): PageJob {
  const canonicalPath = normalizePlanPagePath(page.path, wikiPaths);
  const title = page.title.trim();
  const purpose = page.purpose.trim();
  if (!title || !purpose) {
    throw new RepositoryRunError(
      "invalid_input",
      `Planned page requires title and purpose: ${canonicalPath}`,
    );
  }

  return {
    id: randomUUID(),
    path: canonicalPath,
    title,
    purpose,
    seedPaths: uniqueSorted((page.seedPaths ?? []).map(normalizeSeedPath)),
    relatedPages: uniqueSorted(
      (page.relatedPages ?? []).map((related) =>
        normalizePlanPagePath(related, wikiPaths),
      ),
    ),
    instructions: uniqueSorted(
      (page.instructions ?? [])
        .map((instruction) => instruction.trim())
        .filter(Boolean),
    ),
    status: "pending",
  };
}

/**
 * Converts one proposed wiki page path into its canonical non-working form.
 *
 * @param value - Candidate generated Markdown path.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 * @returns Canonical factual page path.
 */
function normalizePlanPagePath(
  value: string,
  wikiPaths: RepositoryWikiPaths,
): string {
  try {
    const canonical = normalizeClaimsToolPagePath(value, wikiPaths);
    if (path.posix.basename(canonical).startsWith("_")) {
      throw new Error("reserved working page");
    }
    return canonical;
  } catch {
    throw new RepositoryRunError(
      "invalid_input",
      `Invalid or reserved OpenWiki page path: ${value}`,
    );
  }
}

/**
 * Inserts jobs required to reconcile unresolved Claims omitted by the planner.
 *
 * @param pages - Mutable normalized page queue.
 * @param pagePaths - Canonical paths already present in the queue.
 * @param deletePages - Canonical paths explicitly selected for deletion.
 * @param issues - Stable preflight issues grouped into required page work.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 */
function addRequiredClaimIssueJobs(
  pages: PageJob[],
  pagePaths: Set<string>,
  deletePages: Set<string>,
  issues: readonly GroundingIssue[],
  wikiPaths: RepositoryWikiPaths,
): void {
  const grouped = new Map<string, GroundingIssue[]>();
  for (const issue of issues) {
    const page = normalizeWikiPagePath(issue.page, wikiPaths);
    const list = grouped.get(page) ?? [];
    list.push(issue);
    grouped.set(page, list);
  }

  for (const [page, pageIssues] of grouped) {
    if (pagePaths.has(page) || deletePages.has(page)) continue;

    pages.push({
      id: randomUUID(),
      path: page,
      title: titleFromPath(page),
      purpose:
        "Reconcile stale or unresolved Claims and update this page from current repository evidence while preserving unaffected accurate content.",
      seedPaths: uniqueSorted(
        pageIssues.flatMap((issue) =>
          issue.resources.map(evidenceResourceToSeedPath),
        ),
      ),
      relatedPages: [],
      instructions: [],
      status: "pending",
    });
    pagePaths.add(page);
  }
}

/**
 * Inserts rewrite jobs required by a documentation-language change.
 *
 * @param pages - Mutable normalized page queue.
 * @param pagePaths - Canonical paths already present in the queue.
 * @param deletePages - Canonical paths explicitly selected for deletion.
 * @param requiredPages - Existing pages that must be rewritten.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 */
function addRequiredRewriteJobs(
  pages: PageJob[],
  pagePaths: Set<string>,
  deletePages: Set<string>,
  requiredPages: readonly string[],
  wikiPaths: RepositoryWikiPaths,
): void {
  for (const pageInput of requiredPages) {
    const page = normalizeWikiPagePath(pageInput, wikiPaths);
    if (pagePaths.has(page) || deletePages.has(page)) continue;

    pages.push({
      id: randomUUID(),
      path: page,
      title: titleFromPath(page),
      purpose:
        "Rewrite this existing page in the run's target language while preserving every accurate repository-supported fact and reconciling its complete Claim set.",
      seedPaths: [],
      relatedPages: [],
      instructions: [],
      status: "pending",
    });
    pagePaths.add(page);
  }
}

/**
 * Normalizes one non-escaping repository-relative research seed path.
 *
 * @param value - Candidate repository-relative seed path.
 * @returns Slash-normalized non-empty seed path.
 */
function normalizeSeedPath(value: string): string {
  const trimmed = value.trim().replaceAll("\\", "/").replace(/^\/+/, "");
  if (!trimmed || trimmed.split("/").some((part) => part === "..")) {
    throw new RepositoryRunError(
      "invalid_input",
      `Invalid seed path: ${value}`,
    );
  }
  return trimmed;
}

/**
 * Converts a repository evidence resource into a page-job seed path.
 *
 * @param resource - Repository evidence URI with an optional line fragment.
 * @returns Repository-relative seed path without its line fragment.
 */
function evidenceResourceToSeedPath(resource: string): string {
  const withoutScheme = resource.replace(/^repo:\/\//u, "");
  return normalizeSeedPath(withoutScheme.replace(/#L\d+(?:-L\d+)?$/u, ""));
}

/**
 * Derives a readable fallback title from a canonical Markdown page path.
 *
 * @param page - Canonical factual Markdown path.
 * @returns Title-cased basename without its extension.
 */
function titleFromPath(page: string): string {
  const basename = path.posix.basename(page, ".md");
  return basename
    .split(/[-_]/u)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
    .join(" ");
}

/**
 * Compares strings by deterministic JavaScript UTF-16 code-unit order.
 *
 * @param left - Left comparison value.
 * @param right - Right comparison value.
 * @returns Negative, zero, or positive ordering result.
 */
function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * Returns unique strings in deterministic code-unit order.
 *
 * @param values - Candidate values that may contain duplicates.
 * @returns Deduplicated, deterministically sorted values.
 */
function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort(compareCodeUnits);
}

/**
 * Reconciles one page's sparse Claim decisions into complete session operations.
 *
 * Existing issue-free Claims omitted from the payload are confirmed without
 * requiring the model to repeat their statements or evidence. Claims carrying
 * a grounding issue require an explicit confirm, update, or retract decision.
 *
 * @param session - Active process-local Claims session.
 * @param pageInput - Page owning the proposed Claim reconciliation.
 * @param proposedInput - Sparse explicit Claim decisions for the page.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 */
export async function reconcilePageClaims(
  session: ClaimSession,
  pageInput: string,
  proposedInput: ProposedPageClaimReconciliation,
  wikiPaths: RepositoryWikiPaths = DEFAULT_PAGE_JOB_WIKI_PATHS,
): Promise<void> {
  const page = normalizeWikiPagePath(pageInput, wikiPaths);
  const existing = session.inspectClaims(page);
  const existingById = new Map(existing.map((claim) => [claim.id, claim]));
  const targetedExistingIds = new Set<string>();
  const proposedFingerprints = new Set<string>();
  const proposedResources = new Set<string>();
  const operations: ClaimOperation[] = [];

  const targetExisting = (rawId: string, decision: string): InspectedClaim => {
    const id = rawId.trim();
    const current = existingById.get(id);
    if (!current) {
      throw new RepositoryRunError(
        "invalid_input",
        `Claim ${id || "(empty)"} is not owned by ${page}.`,
      );
    }
    if (targetedExistingIds.has(id)) {
      throw new RepositoryRunError(
        "invalid_input",
        `Claim ${id} has more than one reconciliation decision for ${page} (${decision}).`,
      );
    }
    targetedExistingIds.add(id);
    return current;
  };

  for (const id of proposedInput.confirmedClaimIds ?? []) {
    const current = targetExisting(id, "confirm");
    operations.push({ op: "confirm", id: current.id });
  }

  for (const raw of proposedInput.claims ?? []) {
    const proposed = normalizeProposedClaim(raw);
    const fingerprint = claimFingerprint(proposed.statement, proposed.evidence);
    if (proposedFingerprints.has(fingerprint)) {
      throw new RepositoryRunError(
        "invalid_input",
        `Duplicate proposed Claim for ${page}: ${proposed.statement}`,
      );
    }
    proposedFingerprints.add(fingerprint);

    if (proposed.id) {
      const current = targetExisting(proposed.id, "update");

      if (sameClaim(current, proposed)) {
        operations.push({ op: "confirm", id: current.id });
      } else {
        for (const { resource } of proposed.evidence) {
          proposedResources.add(resource);
        }
        const statementChanged = current.statement !== proposed.statement;
        const evidenceChanged = !sameEvidence(
          current.evidence,
          proposed.evidence,
        );
        operations.push({
          op: "update",
          id: current.id,
          ...(statementChanged ? { statement: proposed.statement } : {}),
          ...(evidenceChanged ? { evidence: proposed.evidence } : {}),
        });
      }
      continue;
    }

    const exactExisting = existing.find((candidate) =>
      sameClaim(candidate, proposed),
    );
    if (exactExisting) {
      const current = targetExisting(exactExisting.id, "confirm");
      operations.push({ op: "confirm", id: current.id });
    } else {
      for (const { resource } of proposed.evidence) {
        proposedResources.add(resource);
      }
      operations.push({
        op: "add",
        statement: proposed.statement,
        evidence: proposed.evidence,
      });
    }
  }

  for (const rawId of proposedInput.retractedClaimIds ?? []) {
    const id = rawId.trim();
    const current = existingById.get(id);
    if (!current && id && !session.hasClaim(id)) {
      // Retraction is delete-like: a retry after the first submission reached
      // durable Claims persistence must remain safe even when later page-job
      // checkpointing failed. Unknown update/confirm ids remain strict.
      continue;
    }
    const targeted = targetExisting(id, "retract");
    operations.push({ op: "retract", id: targeted.id });
  }

  for (const current of existing) {
    if (targetedExistingIds.has(current.id)) continue;
    if (current.issue) {
      throw new RepositoryRunError(
        "invalid_input",
        `Claim ${current.id} is ${current.issue.kind} and requires an explicit confirm, update, or retract decision.`,
      );
    }
    operations.push({ op: "confirm", id: current.id });
  }

  const retractedCount = operations.filter(({ op }) => op === "retract").length;
  const addedCount = operations.filter(({ op }) => op === "add").length;
  if (existing.length - retractedCount + addedCount === 0) {
    throw new RepositoryRunError(
      "invalid_input",
      `Completed factual page ${page} must retain or establish at least one material Claim.`,
    );
  }

  const wholeFiles: string[] = [];
  for (const resource of proposedResources) {
    if (
      resource.startsWith(REPOSITORY_EVIDENCE_PREFIX) &&
      !parseRepositoryEvidenceResource(resource).range &&
      (await session.evidenceResolves(resource))
    ) {
      wholeFiles.push(resource);
    }
  }
  if (wholeFiles.length > 0) {
    throw new RepositoryRunError(
      "invalid_input",
      `Evidence must cite the lines that support the Claim, e.g. repo://src/agent/index.ts#L12-L18. Whole-file evidence: ${wholeFiles.sort(compareCodeUnits).join(", ")}`,
    );
  }

  await session.resolveClaims({ page, operations });
}

/**
 * Validates and canonicalizes one model-proposed Claim.
 *
 * @param claim - Raw page Claim proposal.
 * @returns Trimmed statement, optional identifier, and canonical evidence set.
 */
function normalizeProposedClaim(claim: ProposedPageClaim): {
  id?: string;
  statement: string;
  evidence: Array<{ resource: string }>;
} {
  const statement = claim.statement.trim();
  if (!statement) {
    throw new RepositoryRunError("invalid_input", "Claim statement is empty.");
  }

  const resources = uniqueSorted(
    claim.evidence.map(({ resource }) => resource.trim()).filter(Boolean),
  );
  if (resources.length === 0) {
    throw new RepositoryRunError(
      "invalid_input",
      `Claim requires repository evidence: ${statement}`,
    );
  }

  return {
    ...(claim.id?.trim() ? { id: claim.id.trim() } : {}),
    statement,
    evidence: resources.map((resource) => ({ resource })),
  };
}

/**
 * Compares a persisted Claim with one normalized proposal by full content.
 *
 * @param existing - Current model-facing Claim state.
 * @param proposed - Normalized replacement proposal.
 * @returns Whether statement and evidence sets are identical.
 */
function sameClaim(
  existing: InspectedClaim,
  proposed: { statement: string; evidence: Array<{ resource: string }> },
): boolean {
  return (
    existing.statement === proposed.statement &&
    sameEvidence(existing.evidence, proposed.evidence)
  );
}

/**
 * Compares evidence resources as canonical sets independent of input order.
 *
 * @param existing - Existing resolver resource identities.
 * @param proposed - Normalized proposed evidence resources.
 * @returns Whether both inputs contain the same unique resources.
 */
function sameEvidence(
  existing: readonly string[],
  proposed: readonly { resource: string }[],
): boolean {
  const left = uniqueSorted([...existing]);
  const right = uniqueSorted(proposed.map(({ resource }) => resource));
  return (
    left.length === right.length && left.every((value, i) => value === right[i])
  );
}

/**
 * Produces a deterministic exact-match key for a statement and evidence set.
 *
 * @param statement - Normalized material proposition.
 * @param evidence - Normalized evidence-resource set.
 * @returns Collision-safe serialized Claim identity.
 */
function claimFingerprint(
  statement: string,
  evidence: readonly { resource: string }[],
): string {
  return JSON.stringify([
    statement,
    uniqueSorted(evidence.map(({ resource }) => resource)),
  ]);
}
