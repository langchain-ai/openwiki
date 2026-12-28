import { z } from "zod";
import { MAX_PAGE_CONCURRENCY } from "../../config/constants.js";

const HOST_ID_PATTERN = /^[a-z0-9-]{1,64}$/u;
const CanonicalString = z.string().trim().min(1);

/**
 * Lifecycle modes supported by host-authored repository runs.
 */
export type HostRunMode = "init" | "update";

/**
 * The complete repository retrieval and generation MCP tool set.
 */
export type ProtocolToolName =
  | "openwiki_list_workspaces"
  | "openwiki_list_wikis"
  | "openwiki_search"
  | "openwiki_read"
  | "openwiki_begin"
  | "openwiki_submit_plan"
  | "openwiki_next_page"
  | "openwiki_inspect_page_claims"
  | "openwiki_submit_page"
  | "openwiki_finish";

/**
 * Validated host request to start or resume a repository run.
 */
export interface BeginRequest {
  /**
   * User-supplied path resolved to an absolute Git repository root.
   */
  root: string;

  /**
   * Repository generation command to start or resume.
   */
  mode: HostRunMode;

  /**
   * Optional repository-relative wiki directory explicitly requested by the
   * user for initialization or configuration recovery.
   */
  wikiDirectory?: string;

  /**
   * Optional requested documentation language, as a BCP-47 code (for example
   * `ko`, `zh-CN`, `pt-BR`) rather than an English language name. An
   * unrecognized value fails the call with `invalid_input` and starts no run,
   * so a rejected request leaves nothing to clean up and can simply be retried
   * with a real code. Omit it to keep the wiki's existing language.
   */
  language?: string;

  /**
   * Whether update no-op detection must be bypassed.
   */
  force?: boolean;

  /** Maximum simultaneous page leases for a single coordinating host. */
  pageConcurrency?: number;
}

/**
 * Validated request addressing one active durable run.
 */
export interface RunRequest {
  /**
   * Stable UUID returned by `openwiki_begin` for the active run.
   */
  runId: string;
}

/**
 * Strict MCP schema for `openwiki_begin`.
 */
export const BeginInput: z.ZodType<BeginRequest> = z
  .object({
    root: CanonicalString,
    mode: z.enum(["init", "update"]),
    wikiDirectory: CanonicalString.describe(
      'Repository-relative wiki directory, e.g. "docs".',
    ).optional(),
    language: CanonicalString.describe(
      'BCP-47 code, e.g. "ko" (not "Korean").',
    ).optional(),
    force: z.boolean().optional(),
    pageConcurrency: z
      .number()
      .int()
      .min(1)
      .max(MAX_PAGE_CONCURRENCY)
      .describe(
        "Opt in to host-managed parallel drafts on one connection. Omit for sequential writes.",
      )
      .optional(),
  })
  .strict();

/**
 * Strict run-identity schema for finish.
 */
export const RunInput: z.ZodType<RunRequest> = z
  .object({
    runId: z.string().uuid(),
  })
  .strict();

/**
 * Strict model/host proposal for one final factual page.
 */
export const PlanPageInput = z
  .object({
    path: CanonicalString,
    title: CanonicalString,
    purpose: CanonicalString,
    seedPaths: z.array(CanonicalString).optional(),
    relatedPages: z.array(CanonicalString).optional(),
    instructions: z.array(CanonicalString).optional(),
  })
  .strict();

/**
 * Strict MCP schema for `openwiki_submit_plan`.
 */
export const SubmitPlanInput = z
  .object({
    runId: z.string().uuid(),
    // Empty is valid for an update that has no documentation page work or only
    // planned deletions. Init validation still requires quickstart downstream.
    pages: z.array(PlanPageInput),
    deletePages: z.array(CanonicalString).optional(),
    deferUnplannedClaimIssues: z.boolean().optional(),
  })
  .strict();

/**
 * Strict MCP schema for `openwiki_next_page`.
 */
export const NextPageInput = z
  .object({
    runId: z.string().uuid(),
    workerId: CanonicalString.max(64).optional(),
    renewLeaseId: z.string().uuid().optional(),
    releaseLeaseId: z.string().uuid().optional(),
  })
  .strict();

/**
 * Strict MCP schema for inspecting a pending page job's Claims on demand.
 */
export const InspectPageClaimsInput = z
  .object({
    runId: z.string().uuid(),
    jobId: z.string().uuid(),
  })
  .strict();

/**
 * Strict proposed material Claim with code-owned version omitted.
 */
export const ProposedPageClaimInput = z
  .object({
    id: CanonicalString.optional(),
    statement: CanonicalString,
    evidence: z.array(z.object({ resource: CanonicalString }).strict()).min(1),
  })
  .strict();

/**
 * Strict MCP schema for `openwiki_submit_page`.
 */
export const SubmitPageInput = z
  .object({
    runId: z.string().uuid(),
    jobId: z.string().uuid(),
    workerId: CanonicalString.max(64).optional(),
    leaseId: z.string().uuid().optional(),
    markdown: z
      .string()
      .min(1)
      .max(1_048_576)
      .describe(
        "Complete Markdown for a leased page only. The server owns the path.",
      )
      .optional(),
    confirmedClaimIds: z.array(CanonicalString).optional(),
    claims: z.array(ProposedPageClaimInput).optional(),
    retractedClaimIds: z.array(CanonicalString).optional(),
  })
  .strict();

/**
 * Validated plan submission payload.
 */
export type SubmitPlanRequest = z.infer<typeof SubmitPlanInput>;

/**
 * Validated next-page request payload.
 */
export type NextPageRequest = z.infer<typeof NextPageInput>;

/** Validated request for a pending page job's complete Claims. */
export type InspectPageClaimsRequest = z.infer<typeof InspectPageClaimsInput>;

/**
 * Validated page completion payload.
 */
export type SubmitPageRequest = z.infer<typeof SubmitPageInput>;

/**
 * Returns whether a host/producer identifier is safe for protocol metadata.
 *
 * @param value - Candidate host or producer identifier.
 * @returns Whether the identifier is canonical and bounded.
 */
export function isValidHostId(value: string): boolean {
  return HOST_ID_PATTERN.test(value);
}

/**
 * One of the complete repository retrieval and generation MCP tools.
 */
export interface ProtocolTool {
  /**
   * Canonical MCP lifecycle tool name.
   */
  name: ProtocolToolName;

  /**
   * Model-facing description of the lifecycle operation.
   */
  description: string;

  /**
   * Strict runtime schema for the tool input.
   */
  schema: z.ZodType;

  /**
   * Validates and executes one lifecycle operation.
   *
   * @param input - Untrusted transport input.
   * @returns The structured lifecycle result.
   */
  handle(input: unknown): Promise<unknown>;
}
