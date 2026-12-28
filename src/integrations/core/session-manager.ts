import { RepositoryRunError } from "../../generation/errors.js";
import {
  beginRepositoryRun,
  finishRepositoryRun,
  inspectRepositoryPageClaims,
  nextRepositoryPage,
  submitRepositoryPage,
  submitRepositoryPlan,
  type ActiveRepositoryRun,
} from "../../generation/repository-run.js";
import { PageLeases } from "./page-leases.js";
import { toHostActiveBeginView } from "./begin-view.js";
import { HostIntegrationError } from "./errors.js";
import {
  BeginInput,
  InspectPageClaimsInput,
  NextPageInput,
  RunInput,
  SubmitPageInput,
  SubmitPlanInput,
  isValidHostId,
  type BeginRequest,
  type InspectPageClaimsRequest,
  type NextPageRequest,
  type ProtocolTool,
  type RunRequest,
  type SubmitPageRequest,
  type SubmitPlanRequest,
} from "./protocol.js";
import { resolveRepositoryRoot } from "./repository-root.js";
import { createRetrievalTools } from "./retrieval-tools.js";
import { resolveLanguage } from "../../platform/language.js";
import { RepositoryWikiConfigError } from "../../repository-wiki/config.js";
import {
  normalizeRepositoryWikiDirectory,
  RepositoryWikiPathError,
} from "../../repository-wiki/paths.js";
import { prepareRepositoryWikiLocation } from "../../repository-wiki/preparation.js";

/**
 * Stable host identity and optional deterministic clock for the MCP adapter.
 */
export interface HostSessionManagerOptions {
  /**
   * Stable lowercase host identity used in protocol metadata.
   */
  host: string;

  /**
   * Provenance actor, defaulting to the host identity when omitted.
   */
  producerActor?: string;

  /**
   * Optional deterministic clock used by production metadata and tests.
   */
  now?: () => Date;
}

/**
 * Read-only repository memory plus a single-run generation lifecycle adapter.
 */
export class HostSessionManager {
  /**
   * Current process-local runtime for the active durable run.
   */
  private active: ActiveRepositoryRun | null = null;

  /**
   * Whether one lifecycle operation currently owns this adapter.
   */
  private operationInProgress = false;

  private leases?: PageLeases;
  private tail: Promise<void> = Promise.resolve();
  private queued = 0;

  /**
   * Validated host identity recorded in run metadata.
   */
  private readonly host: string;

  /**
   * Validated producer identity recorded in generated provenance.
   */
  private readonly producerActor: string;

  /**
   * Clock forwarded to the repository lifecycle core.
   */
  private readonly now: () => Date;

  /**
   * Stores validated host identity and clock dependencies for one adapter.
   *
   * @param host - Validated host identity.
   * @param producerActor - Validated generated-content producer identity.
   * @param now - Clock used by repository lifecycle operations.
   */
  private constructor(host: string, producerActor: string, now: () => Date) {
    this.host = host;
    this.producerActor = producerActor;
    this.now = now;
  }

  /**
   * Validates host identity and creates an empty single-run adapter.
   *
   * @param options - Host identity, optional producer, and optional clock.
   * @returns A validated rootless session manager.
   */
  static create(options: HostSessionManagerOptions): HostSessionManager {
    if (!isValidHostId(options.host)) {
      throw new HostIntegrationError(
        "invalid_input",
        "The host ID must contain lowercase letters, digits, or hyphens.",
      );
    }

    const producerActor = options.producerActor ?? options.host;
    if (!isValidHostId(producerActor)) {
      throw new HostIntegrationError(
        "invalid_input",
        "The producer actor must contain lowercase letters, digits, or hyphens.",
      );
    }

    return new HostSessionManager(
      options.host,
      producerActor,
      options.now ?? (() => new Date()),
    );
  }

  /**
   * Starts or resumes the addressed repository run.
   *
   * @param input - Validated repository and generation mode.
   * @returns Active run context or a proven update no-op.
   */
  async begin(input: BeginRequest): Promise<unknown> {
    return this.runOperation(async () => {
      if (this.leases?.hasActive())
        throw new HostIntegrationError(
          "conflict",
          "Release or submit active page leases before beginning another run.",
        );
      const root = await resolveRepositoryRoot(input.root);
      const language = resolveLanguage(input.language);
      if (language.kind === "unrecognized") {
        throw new HostIntegrationError("invalid_input", language.message);
      }
      const requestedDirectory = input.wikiDirectory
        ? normalizeRepositoryWikiDirectory(input.wikiDirectory)
        : undefined;
      if (
        this.active &&
        requestedDirectory &&
        requestedDirectory !== this.active.location.directory
      ) {
        throw new HostIntegrationError(
          "invalid_state",
          `The active OpenWiki run uses ${JSON.stringify(this.active.location.directory)}; finish it before selecting ${JSON.stringify(requestedDirectory)}.`,
        );
      }
      const prepared = await prepareRepositoryWikiLocation(root, {
        mode: input.mode,
        requestedDirectory,
      });
      const result = await beginRepositoryRun({
        root,
        mode: input.mode,
        wikiLocation: prepared.location,
        language: input.language,
        force: input.force,
        actor: {
          producerActor: this.producerActor,
          metadataModel: getHostAgentIdentity(this.host),
        },
        now: this.now,
      });

      this.leases = undefined;
      if (!("run" in result)) {
        this.active = null;
        return result.view;
      }

      this.active = result.run;
      const view = toHostActiveBeginView(result.view);
      if (input.pageConcurrency && input.pageConcurrency > 1) {
        this.leases = new PageLeases(input.pageConcurrency, this.now);
        return { ...view, pageConcurrency: this.leases.limit };
      }
      return view;
    });
  }

  /**
   * Validates and persists the active run's canonical plan.
   *
   * @param input - Run identity and complete proposed plan.
   * @returns The accepted queue size.
   */
  async submitPlan(input: SubmitPlanRequest): Promise<unknown> {
    return this.runOperation(async () => {
      const run = this.requireSession(input.runId);
      return submitRepositoryPlan(run, {
        pages: input.pages,
        deletePages: input.deletePages,
        deferUnplannedClaimIssues: input.deferUnplannedClaimIssues,
      });
    });
  }

  /**
   * Returns the active run's first pending page job.
   *
   * @param input - Exact active run identity.
   * @returns Current pending page context or queue completion.
   */
  async nextPage(input: NextPageRequest): Promise<unknown> {
    return this.runOperation(async () => {
      const run = this.requireSession(input.runId);
      if (this.leases) return this.leases.next(run, input);
      if (input.workerId || input.renewLeaseId || input.releaseLeaseId)
        throw new HostIntegrationError(
          "invalid_state",
          "Start a parallel run to use page leases.",
        );
      return nextRepositoryPage(run);
    });
  }

  /**
   * Returns a pending page job's complete Claims only when requested.
   */
  async inspectPageClaims(input: InspectPageClaimsRequest): Promise<unknown> {
    return this.runOperation(() => {
      const run = this.requireSession(input.runId);
      return Promise.resolve(inspectRepositoryPageClaims(run, input.jobId));
    });
  }

  /**
   * Submits sparse Claim decisions for the active page job.
   *
   * @param input - Active job identity and sparse Claim decisions.
   * @returns Completed page and remaining queue size.
   */
  async submitPage(input: SubmitPageRequest): Promise<unknown> {
    return this.runOperation(async () => {
      const run = this.requireSession(input.runId);
      if (this.leases) return this.leases.submit(run, input);
      if (input.workerId || input.leaseId || input.markdown !== undefined)
        throw new HostIntegrationError(
          "invalid_state",
          "This run does not accept leased drafts.",
        );
      return submitRepositoryPage(run, input);
    });
  }

  /**
   * Strictly finalizes the active run and clears process-local state.
   *
   * @param input - Exact active run identity.
   * @returns Successful durable completion result.
   */
  async finish(input: RunRequest): Promise<unknown> {
    return this.runOperation(async () => {
      const run = this.requireSession(input.runId);
      if (this.leases?.hasActive())
        throw new HostIntegrationError(
          "invalid_state",
          "Page workers are still active.",
        );
      const result = await finishRepositoryRun(run);
      this.leases = undefined;
      this.active = null;
      return result;
    });
  }

  /**
   * Returns read-only retrieval followed by the six generation lifecycle tools.
   *
   * @returns Ordered transport-neutral tool definitions.
   */
  tools(): readonly ProtocolTool[] {
    return [
      ...createRetrievalTools(),
      {
        name: "openwiki_begin",
        description:
          "Start or resume OpenWiki repository generation. Set pageConcurrency=2..8 only for one coordinating host with parallel draft workers. Pass wikiDirectory only when the user explicitly requests a repository-relative location; the returned wikiDirectory is authoritative for every later path. Returns status=noop for a clean update, otherwise the durable planning/generation run state. Long lists are capped, with exact changedPathCount and claimIssueCount totals: when a changedPathsTruncated flag is true, find the rest with `git diff --name-only <baseGitHead>..HEAD` (not on a fullReview window), `git diff --name-only HEAD` and `git ls-files --others --exclude-standard`, leaving out wikiDirectory and .openwikiignore paths; claimIssuePages names every page with a Claims issue. An unrecognized `language` or unsafe directory fails the call with invalid_input instead of starting a run.",
        schema: BeginInput,
        handle: async (input) => this.begin(BeginInput.parse(input)),
      },
      {
        name: "openwiki_submit_plan",
        description:
          "Submit the final canonical page plan using actual paths below the wikiDirectory returned by openwiki_begin. OpenWiki validates it and durably persists the ordered PageJob queue before accepting it.",
        schema: SubmitPlanInput,
        handle: async (input) => this.submitPlan(SubmitPlanInput.parse(input)),
      },
      {
        name: "openwiki_next_page",
        description:
          "In parallel mode pass workerId to lease a page for 5 minutes, optionally renewLeaseId or releaseLeaseId. Waiting means outstanding work. Return the first available pending page job with its actual writable path, Claim count, and only stale or unresolved Claims requiring an explicit decision; current issue-free Claims remain compact unless inspected on demand.",
        schema: NextPageInput,
        handle: async (input) => this.nextPage(NextPageInput.parse(input)),
      },
      {
        name: "openwiki_inspect_page_claims",
        description:
          "Return the pending page job's complete Claim set without opaque evidence versions. Use only before intentionally revising or removing otherwise-current content; focused updates normally need only the issue Claims returned by openwiki_next_page.",
        schema: InspectPageClaimsInput,
        handle: async (input) =>
          this.inspectPageClaims(InspectPageClaimsInput.parse(input)),
      },
      {
        name: "openwiki_submit_page",
        description:
          "For leased work send workerId, leaseId and complete markdown without writing files. Otherwise write the page before submitting. Submit only sparse decisions: confirmedClaimIds for rechecked issue Claims retained unchanged, claims for revisions or additions, and retractedClaimIds for removals. Other current Claims are retained automatically. Every new or revised Claim must cite supporting lines for each file using repo://<repository-relative-path>#Lx-Ly. The final page and reconciled Claim set must agree.",
        schema: SubmitPageInput,
        handle: async (input) => this.submitPage(SubmitPageInput.parse(input)),
      },
      {
        name: "openwiki_finish",
        description:
          "Finish only after every PageJob is complete. Runs deterministic deletion, validation, indexing, provenance, Claims finalization, and run metadata persistence.",
        schema: RunInput,
        handle: async (input) => this.finish(RunInput.parse(input)),
      },
    ];
  }

  /**
   * Returns the process-local run only when the durable run ID matches.
   *
   * @param runId - Run identity supplied by the host operation.
   * @returns Matching process-local repository runtime.
   */
  private requireSession(runId: string): ActiveRepositoryRun {
    if (!this.active || this.active.state.runId !== runId) {
      throw new HostIntegrationError(
        "invalid_state",
        "No matching OpenWiki run is active. Call openwiki_begin to start or resume the durable run first.",
      );
    }
    return this.active;
  }

  /**
   * Serializes one adapter operation and maps lifecycle errors at its boundary.
   *
   * @param task - Lifecycle operation that requires exclusive adapter access.
   * @returns The operation result.
   */
  private async runOperation<T>(task: () => Promise<T>): Promise<T> {
    if (!this.leases && !this.queued) return this.exclusive(task);
    // Queue only lifecycle RPCs. Research and drafting run on the host.
    if (this.queued >= 32)
      throw new HostIntegrationError(
        "conflict",
        "Too many pending lifecycle calls. Wait for an earlier response.",
      );
    this.queued++;
    const result = this.tail.then(() => this.exclusive(task));
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    try {
      return await result;
    } finally {
      this.queued--;
    }
  }

  private async exclusive<T>(task: () => Promise<T>): Promise<T> {
    this.startOperation();
    try {
      return await task();
    } catch (error) {
      throw mapRepositoryRunError(error);
    } finally {
      this.operationInProgress = false;
    }
  }

  /**
   * Acquires the adapter's single-operation guard or rejects concurrent work.
   */
  private startOperation(): void {
    if (this.operationInProgress) {
      throw new HostIntegrationError(
        "invalid_state",
        "Another OpenWiki lifecycle operation is already in progress.",
      );
    }
    this.operationInProgress = true;
  }
}

/**
 * Converts lifecycle-domain errors into stable host integration errors.
 *
 * @param error - Unknown error leaving the repository lifecycle core.
 * @returns The mapped integration error or the original unknown error.
 */
function mapRepositoryRunError(error: unknown): unknown {
  if (
    error instanceof RepositoryWikiConfigError ||
    error instanceof RepositoryWikiPathError
  ) {
    return new HostIntegrationError("invalid_input", error.message);
  }
  if (!(error instanceof RepositoryRunError)) return error;

  switch (error.code) {
    case "conflict":
      return new HostIntegrationError("conflict", error.message);
    case "invalid_input":
    case "not_found":
      return new HostIntegrationError("invalid_input", error.message);
    case "invalid_state":
      return new HostIntegrationError("invalid_state", error.message);
  }
}

/**
 * Derives the metadata model identity for one validated host.
 *
 * @param host - Validated host identity.
 * @returns Stable metadata model identity.
 */
function getHostAgentIdentity(host: string): string {
  return `host-agent/${host}`;
}
