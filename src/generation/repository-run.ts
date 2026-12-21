import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { OpenWikiLocalShellBackend } from "../agent/docs-only-backend.js";
import { OpenWikiIgnore } from "../agent/openwiki-ignore.js";
import type { OpenWikiRunEvent, RunContext } from "../agent/types.js";
import type {
  RepositoryCommitContext,
  UpdateNoopStatus,
} from "../agent/utils.js";
import {
  createOpenWikiContentSnapshot,
  createRepositorySourceSnapshot,
  createRunContext,
  getRepositoryChangedPaths,
  getRepositoryCommitContext,
  isReadableGitCommit,
  getUpdateNoopStatus,
  persistRunMetadataIfChanged,
  writeLastUpdateMetadata,
} from "../agent/utils.js";
import {
  deserializePreparedWikiState,
  finalizeWikiArtifacts,
  prepareWikiForAuthoring,
  serializePreparedWikiState,
  type WikiFinalizerOperationRunner,
} from "../agent/wiki-finalizer.js";
import { beginRepositoryWikiReplacement } from "../agent/wiki-replacement.js";
import {
  prepareClaimsRuntime,
  type ClaimsRuntime,
} from "../claims/brains/code/runtime.js";
import { normalizeWikiPagePath } from "../claims/brains/code/paths.js";
import { ClaimsStore } from "../claims/brains/code/store.js";
import type {
  GroundingIssue,
  InspectedClaim,
  PageClaims,
} from "../claims/brains/code/types.js";
import { resolvePreserveLayout } from "../config/constants.js";
import { ensureCodeModeRepoSetup } from "../ingestion/code-mode.js";
import {
  parseFrontmatterFields,
  readFrontmatterField,
  repairPersistedFile,
} from "../okf/frontmatter.js";
import {
  resolveConceptTypeLabel,
  resolveIndexLabels,
} from "../okf/index-labels.js";
import type { WikiFrontmatterReport } from "../okf/index-sync.js";
import {
  getPrimaryLanguageSubtag,
  requireResolvedLanguage,
  resolveLanguage,
} from "../platform/language.js";
import { isFileNotFoundError } from "../platform/fs-errors.js";
import type { RepositoryWikiLocation } from "../repository-wiki/config.js";
import { assertRepositoryWikiPathSafe } from "../repository-wiki/ownership.js";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  normalizeRepositoryWikiDirectory,
  RepositoryWikiPaths,
  resolveRepositoryWikiRoot,
} from "../repository-wiki/paths.js";
import { RepositoryRunError } from "./errors.js";
import {
  getCurrentRepositoryPageCompletion,
  readRepositoryPageManifest,
  recordRepositoryPageCompletion,
  replaceRepositoryPageManifest,
  seedRepositoryPageManifest,
  type RepositorySourceCheckpoint,
} from "./page-manifest.js";
import {
  createRepositoryPlan,
  reconcilePageClaims,
  type ProposedPageClaimReconciliation,
  type ProposedRepositoryPlan,
} from "./page-jobs.js";
import {
  readRepositoryRunState,
  removeRepositoryRunState,
  writeRepositoryRunState,
  type PageJob,
  type RepositoryRunActor,
  type RepositoryRunMode,
  type RepositoryRunState,
} from "./run-state.js";

/**
 * Inputs required to start or resume one repository-generation run.
 */
export interface BeginRepositoryRunInput {
  /**
   * Absolute Git repository root for the run.
   */
  root: string;

  /**
   * Prepared physical wiki location, omitted by callers not yet directory-aware.
   */
  wikiLocation?: RepositoryWikiLocation;

  /**
   * Repository generation command to start or resume.
   */
  mode: RepositoryRunMode;

  /**
   * Requested documentation language, resolved before persistence.
   */
  language?: string;

  /**
   * Whether update no-op detection must be bypassed.
   */
  force?: boolean;

  /**
   * Actual user and connector context supplied to planning.
   */
  planningContext?: string;

  /**
   * Producer and metadata identities for the current session.
   */
  actor: RepositoryRunActor;

  /**
   * Optional deterministic clock used by production metadata and tests.
   */
  now?: () => Date;
}

/**
 * Process-local runtime rebuilt from one durable repository checkpoint.
 */
export interface ActiveRepositoryRun {
  /**
   * Absolute Git repository root owned by the run.
   */
  root: string;

  /**
   * Physical repository wiki location resolved once for this run.
   */
  location: RepositoryWikiLocation;

  /**
   * Canonical actual-path policy shared by every durable subsystem.
   */
  wikiPaths: RepositoryWikiPaths;

  /**
   * Current authoritative state, replaced only after persistence succeeds.
   */
  state: RepositoryRunState;

  /**
   * Repository backend used by code-owned lifecycle operations.
   */
  backend: OpenWikiLocalShellBackend;

  /**
   * Ignore boundary loaded for source and evidence access.
   */
  ignore: OpenWikiIgnore;

  /**
   * Strict process-local Claims runtime rebuilt from durable state.
   */
  claimsRuntime: ClaimsRuntime;
}

/**
 * Pages sharing one committed source baseline and changed-path window.
 */
export interface RepositoryPageUpdateWindow {
  /**
   * Last committed Git HEAD through which these pages are known correct.
   *
   * @default undefined when no trustworthy baseline exists.
   */
  baseGitHead?: string;

  /**
   * Canonical pages that share this baseline.
   */
  pages: string[];

  /**
   * Current front-matter titles of `pages`, keyed by canonical page path.
   *
   * Pages without a readable, non-empty title are absent.
   */
  pageTitles: Record<string, string>;

  /**
   * Visible repository paths changed after the shared baseline.
   */
  changedPaths: string[];

  /**
   * Newest commit messages after the baseline, as hints for the planner.
   *
   * Empty for full-review windows, while `.openwikiignore` is active, and when
   * the history lookup fails.
   */
  commits: RepositoryCommitContext[];

  /**
   * Whether the planner must review without a bounded historical baseline.
   */
  fullReview: boolean;
}

/**
 * Page-local durable state captured before a bounded worker starts.
 */
export interface RepositoryPageSnapshot {
  jobId: string;
  path: string;
  markdown: string | null;
  claims: PageClaims | null;
}

/**
 * Host/model-facing view of an active planning or generation run.
 */
export interface ActiveBeginView {
  /**
   * Discriminator for a run that requires planning or generation.
   */
  status: "active";

  /**
   * Stable UUID required by subsequent lifecycle operations.
   */
  runId: string;

  /**
   * Absolute Git repository root owned by the run.
   */
  root: string;

  /**
   * Actual repository-relative directory containing this wiki.
   */
  wikiDirectory: string;

  /**
   * Repository generation command being executed.
   */
  mode: RepositoryRunMode;

  /**
   * Resolved documentation language.
   */
  language: string;

  /**
   * Whether the language differs from the previous successful run.
   */
  languageChanged: boolean;

  /**
   * Current durable lifecycle phase.
   */
  phase: "planning" | "generating";

  /**
   * Whether this view reconstructs an interrupted durable run.
   */
  resumed: boolean;

  /**
   * Successful update metadata that preceded this run, when present.
   */
  lastUpdate: RunContext["lastUpdate"];

  /**
   * Repository-level OpenWiki instructions supplied to planning.
   */
  wikiGoal?: string;

  lockedPagePaths?: string[];

  /**
   * Repository paths changed since the previous successful Git HEAD.
   */
  changedPaths: string[];

  /**
   * Existing factual pages grouped by their committed update baseline.
   */
  pageUpdateWindows: RepositoryPageUpdateWindow[];

  /**
   * Stable Claims preflight issues supplied to planning.
   */
  claimIssues: readonly GroundingIssue[];

  /**
   * Number of durable page jobs already completed.
   */
  completedPages: number;

  /**
   * Total ordered page jobs, absent until a plan is submitted.
   */
  totalPages?: number;
}

/**
 * Clean update result produced only after strict Claims preflight.
 */
export interface NoopBeginView {
  /**
   * Discriminator for a clean update that requires no generation.
   */
  status: "noop";

  /**
   * Absolute Git repository root checked by preflight.
   */
  root: string;

  /**
   * Actual repository-relative directory containing this wiki.
   */
  wikiDirectory: string;

  /**
   * Fixed mode for no-op lifecycle results.
   */
  mode: "update";

  /**
   * Resolved documentation language used by no-op detection.
   */
  language: string;

  /**
   * Complete successful no-op preflight result.
   */
  updatePreflight: Extract<UpdateNoopStatus, { shouldSkip: true }>;
}

/**
 * Result of beginning/resuming a run or proving a clean update no-op.
 */
export type BeginRepositoryRunResult =
  { view: ActiveBeginView; run: ActiveRepositoryRun } | { view: NoopBeginView };

/**
 * Process-local serialization of durable run mutations, keyed by run identity.
 *
 * Page workers may run concurrently, but every read-modify-write of the run
 * checkpoint, the page manifest, and the shared Claims session must observe
 * the previous mutation's result. Keying by object identity keeps the durable
 * state shape unchanged and lets the drivers stay unaware of the lock.
 */
const runMutations = new WeakMap<ActiveRepositoryRun, Promise<void>>();

/**
 * Runs one durable mutation after every earlier mutation on the same run.
 *
 * The model-owned work of a page worker happens outside this lock; only the
 * bookkeeping that advances shared state is serialized, so concurrent workers
 * cost nothing here while still never losing a completion.
 *
 * @param run - Active run whose shared state the operation mutates.
 * @param operation - Mutation that reads `run.state` only once it holds the lock.
 * @returns The operation's result.
 */
async function withRunMutation<T>(
  run: ActiveRepositoryRun,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = runMutations.get(run) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  runMutations.set(run, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

/**
 * Finds one page job that a worker may still act on.
 *
 * Any pending job qualifies, not only the first one in queue order, so several
 * workers can own distinct jobs at the same time. Ownership is process-local;
 * the durable checkpoint only records `pending`, `skipped`, and `complete`.
 *
 * @param run - Active run with a durably installed plan.
 * @param jobId - Page job identifier supplied by the worker.
 * @param action - Past-tense verb named in the rejection message.
 * @returns The pending page job.
 */
function requirePendingJob(
  run: ActiveRepositoryRun,
  jobId: string,
  action: string,
): PageJob {
  const job = run.state.plan?.pages.find(({ id }) => id === jobId);
  if (!job || job.status !== "pending") {
    throw new RepositoryRunError(
      "invalid_state",
      `Only a pending OpenWiki page job may be ${action}.`,
    );
  }
  return job;
}

/**
 * Projects the active run's immutable source identity into page coverage.
 *
 * @param state - Durable active repository run state.
 * @returns Source checkpoint shared by every page in the current plan.
 */
export function getRepositoryRunSourceCheckpoint(
  state: RepositoryRunState,
): RepositorySourceCheckpoint {
  return {
    sourceFingerprint: state.sourceFingerprint,
    ...(state.targetGitHead ? { gitHead: state.targetGitHead } : {}),
  };
}

function layoutFingerprint(
  content: string,
  state: Pick<RepositoryRunState, "wikiGoal" | "planningContext">,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        content,
        state.wikiGoal ?? "",
        state.planningContext?.trim() ?? "",
      ]),
    )
    .digest("hex");
}

/**
 * Starts a fresh durable run or reconstructs an interrupted run.
 *
 * Fresh init releases its rollback backup only after run state and interrupted
 * metadata are durable. Resume invalidates the whole plan on source drift.
 *
 * @param input - Repository, mode, context, actor, and optional test clock.
 * @returns Active resumable state or a strictly proven update no-op.
 */
export async function beginRepositoryRun(
  input: BeginRepositoryRunInput,
): Promise<BeginRepositoryRunResult> {
  const now = input.now ?? (() => new Date());
  // Reject an unrecognized language before touching the repository. Falling
  // back to English here would persist the wrong language in run state, and
  // resume refuses to change a started run's language, so the caller could not
  // correct the typo without deleting OpenWiki's own state files.
  const resolvedRequest = resolveLanguage(input.language);
  if (resolvedRequest.kind === "unrecognized") {
    throw new RepositoryRunError("invalid_input", resolvedRequest.message);
  }
  const requestedLanguage =
    resolvedRequest.kind === "resolved" ? resolvedRequest.language : undefined;
  const location = resolveRunWikiLocation(input);
  await assertRepositoryWikiPathSafe(input.root, location.directory);
  const wikiPaths = new RepositoryWikiPaths(location.directory);

  await ensureCodeModeRepoSetup(input.root, {
    createWorkflow: input.mode === "init",
    wikiLocation: location,
  });

  const persisted = await readRepositoryRunState(input.root, wikiPaths);
  if (persisted) {
    return resumeRepositoryRun(input, persisted, location, wikiPaths);
  }

  const context = await createRunContext(
    input.root,
    "repository",
    input.language,
    wikiPaths,
  );
  const language = context.language ?? "en";
  const languageChanged =
    requestedLanguage !== undefined &&
    getPrimaryLanguageSubtag(requestedLanguage) !==
      getPrimaryLanguageSubtag(context.lastUpdate?.language);
  const ignore = await OpenWikiIgnore.load(input.root);

  const preserveLayout = resolvePreserveLayout();
  const claimsStore = new ClaimsStore(input.root, wikiPaths);
  const previousPages =
    input.mode === "init" &&
    (preserveLayout ?? context.lastUpdate?.layoutFingerprint)
      ? await claimsStore.discoverPages()
      : undefined;
  const replacement =
    input.mode === "init"
      ? await beginRepositoryWikiReplacement(input.root, location)
      : undefined;
  let runStateWritten = false;
  let replacementCommitted = false;

  try {
    const backend = createRepositoryBackend(input.root, ignore, wikiPaths);
    const claimsRuntime = await prepareClaimsRuntime(
      input.mode,
      "repository",
      input.root,
      ignore,
      () => undefined,
      { resumeInit: false, wikiPaths },
    );
    if (!claimsRuntime) {
      throw new Error("Repository Claims runtime was not prepared.");
    }

    const initialPages = await claimsStore.discoverPages();
    const source = await createRepositorySourceSnapshot(
      input.root,
      ignore,
      wikiPaths,
    );
    if (
      input.mode === "update" &&
      context.lastUpdate?.gitHead &&
      context.lastUpdate.status === "complete"
    ) {
      await seedRepositoryPageManifest(
        input.root,
        initialPages,
        context.lastUpdate.gitHead,
        wikiPaths,
      );
    }
    if (input.mode === "update") {
      await fastForwardUnchangedRepositoryPageCoverage(
        input.root,
        ignore,
        initialPages,
        {
          sourceFingerprint: source.fingerprint,
          ...(source.gitHead ? { gitHead: source.gitHead } : {}),
        },
        wikiPaths,
      );
    }
    const seededManifest =
      input.mode === "update"
        ? await readRepositoryPageManifest(input.root, wikiPaths)
        : undefined;
    const hasCompleteBaselineCoverage =
      input.mode !== "update" ||
      initialPages.every((page) => seededManifest?.pages[page] !== undefined);

    // Claims validation precedes update no-op detection. A clean Git status
    // cannot hide stale or unresolved grounding state.
    if (input.mode === "update" && input.force !== true) {
      const preflight = await getUpdateNoopStatus(
        input.root,
        ignore,
        input.language,
        wikiPaths,
      );
      if (
        preflight.shouldSkip &&
        claimsRuntime.issueCount === 0 &&
        hasCompleteBaselineCoverage
      ) {
        const source = await createRepositorySourceSnapshot(
          input.root,
          ignore,
          wikiPaths,
        );
        await claimsRuntime.finalize(now().toISOString());
        const stableSource = await createRepositorySourceSnapshot(
          input.root,
          ignore,
          wikiPaths,
        );
        if (stableSource.fingerprint === source.fingerprint) {
          await replaceRepositoryPageManifest(
            input.root,
            initialPages,
            {
              sourceFingerprint: source.fingerprint,
              ...(source.gitHead ? { gitHead: source.gitHead } : {}),
            },
            undefined,
            undefined,
            wikiPaths,
          );
          const publishedSource = await createRepositorySourceSnapshot(
            input.root,
            ignore,
            wikiPaths,
          );
          if (publishedSource.fingerprint === source.fingerprint) {
            await writeLastUpdateMetadata(
              "update",
              input.root,
              preflight.model,
              "repository",
              "complete",
              preflight.language,
              undefined,
              context.lastUpdate?.layoutFingerprint,
              wikiPaths,
            );
            return {
              view: {
                status: "noop",
                root: input.root,
                wikiDirectory: wikiPaths.directory,
                mode: "update",
                language,
                updatePreflight: preflight,
              },
            };
          }
        }
      }
    }

    const beforeContentSnapshot = await createOpenWikiContentSnapshot(
      input.root,
      "repository",
      wikiPaths,
    );
    const preparedWiki = await prepareWikiForAuthoring({
      backend,
      outputMode: "repository",
      conceptType: resolveConceptTypeLabel(language),
      wikiPaths,
    });
    const requiredRewritePages =
      input.mode === "update" && languageChanged ? initialPages : [];

    const state: RepositoryRunState = {
      schemaVersion: 1,
      runId: randomUUID(),
      mode: input.mode,
      phase: "planning",
      startedAt: now().toISOString(),
      language,
      languageChanged,
      requiredRewritePages,
      initialPages,
      sourceFingerprint: source.fingerprint,
      ...(source.gitHead ? { targetGitHead: source.gitHead } : {}),
      ...(input.planningContext
        ? { planningContext: input.planningContext }
        : {}),
      actor: { ...input.actor },
      previousLastUpdate: context.lastUpdate,
      ...(context.lastUpdate?.gitHead
        ? { baseGitHead: context.lastUpdate.gitHead }
        : {}),
      ...(context.wikiGoal ? { wikiGoal: context.wikiGoal } : {}),
      beforeContentSnapshot,
      preparedWiki: serializePreparedWikiState(preparedWiki),
    };

    const unchanged =
      context.lastUpdate?.status === "complete" &&
      context.lastUpdate.layoutFingerprint ===
        layoutFingerprint(source.contentFingerprint, state);
    if (preserveLayout ?? unchanged) {
      const paths = (previousPages ?? initialPages).filter(
        (page) => !path.posix.basename(page).startsWith("_"),
      );
      if (paths.length > 0) {
        if (!paths.includes(wikiPaths.quickstartPage))
          paths.push(wikiPaths.quickstartPage);
        state.pageLayout = { paths, forced: preserveLayout === true };
      }
    }

    // This is the durability point. For init, the existing replacement backup
    // remains recoverable until both state and interrupted metadata are durable.
    await writeRepositoryRunState(input.root, state, wikiPaths);
    runStateWritten = true;
    await writeLastUpdateMetadata(
      input.mode,
      input.root,
      input.actor.metadataModel,
      "repository",
      "interrupted",
      language,
      context.lastUpdate?.gitHead ?? null,
      undefined,
      wikiPaths,
    );

    // Critical: do NOT hold the old init backup until finish. Once the run state
    // is durable, partial pages are the recovery mechanism.
    if (replacement) {
      await replacement.commit();
      replacementCommitted = true;
    }

    const run: ActiveRepositoryRun = {
      root: input.root,
      location,
      wikiPaths,
      state,
      backend,
      ignore,
      claimsRuntime,
    };
    return {
      run,
      view: await toActiveBeginView(run, false),
    };
  } catch (error) {
    if (replacement && !replacementCommitted) {
      // A rolled-back init must never leave resumable state for the discarded
      // replacement wiki. Remove the new state before restoring the old wiki.
      if (runStateWritten) {
        await removeRepositoryRunState(input.root, wikiPaths);
      }
      await replacement.rollback();
    }
    // For update, never delete a successfully-written .run.json here. If a late
    // preparation/metadata step failed, that state is exactly what makes the
    // next begin resumable. Atomic state writes mean there is no partial file to
    // clean up.
    throw error;
  }
}

/**
 * Validates a prepared wiki location or creates the unchanged default location.
 *
 * @param input - Repository run input with an optional prepared location.
 * @returns Contained physical location used throughout the active run.
 */
function resolveRunWikiLocation(
  input: BeginRepositoryRunInput,
): RepositoryWikiLocation {
  const directory = normalizeRepositoryWikiDirectory(
    input.wikiLocation?.directory ?? DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  );
  const root = resolveRepositoryWikiRoot(input.root, directory);
  if (input.wikiLocation && path.resolve(input.wikiLocation.root) !== root) {
    throw new RepositoryRunError(
      "invalid_input",
      "Prepared repository wiki location does not match its repository root and directory.",
    );
  }
  return {
    directory,
    root,
    source: input.wikiLocation?.source ?? "default",
  };
}

/**
 * Matches Node's `ENOENT` code where a filesystem backend places it: at the
 * start of the message or right after the backend's own `'<path>':` prefix.
 * Anchoring it there keeps a page whose name contains "enoent" from matching.
 */
const ENOENT_ERROR_PATTERN = /(?:^|:\s)ENOENT:/u;

/**
 * True when a backend result error indicates a file or directory does not exist.
 *
 * Matches:
 * - Standard `"file_not_found"` error code used by some backends
 * - Human-readable `"Error: File '...' not found"` string (see #765)
 * - Filesystem backend ENOENT messages when a file or its parent directory is missing:
 *   e.g. `"Error deleting '...': ENOENT: no such file or directory, lstat '...'"` (see #871)
 */
export function isNotFoundBackendError(error: string): boolean {
  return (
    error === "file_not_found" ||
    error.includes("not found") ||
    ENOENT_ERROR_PATTERN.test(error)
  );
}

/**
 * Reconstructs a durable run and invalidates its complete plan on source drift.
 *
 * @param input - Current begin request used to validate the durable owner.
 * @param state - Valid persisted repository run state.
 * @param location - Physical repository wiki location resolved for this run.
 * @param wikiPaths - Canonical actual-path policy for the resolved location.
 * @returns Reconstructed active run and host-facing resume view.
 */
async function resumeRepositoryRun(
  input: BeginRepositoryRunInput,
  state: RepositoryRunState,
  location: RepositoryWikiLocation,
  wikiPaths: RepositoryWikiPaths,
): Promise<BeginRepositoryRunResult> {
  let activeState = state;
  if (state.mode !== input.mode) {
    throw new RepositoryRunError(
      "conflict",
      `An interrupted OpenWiki ${state.mode} run already exists. Resume that run before starting ${input.mode}.`,
    );
  }

  const requestedLanguage = requireResolvedLanguage(input.language);
  if (requestedLanguage && requestedLanguage !== state.language) {
    throw new RepositoryRunError(
      "conflict",
      `Interrupted OpenWiki run uses ${state.language}; resume it before changing the wiki language to ${requestedLanguage}.`,
    );
  }

  const ignore = await OpenWikiIgnore.load(input.root);
  const currentSource = await createRepositorySourceSnapshot(
    input.root,
    ignore,
    wikiPaths,
  );
  const sourceChanged = currentSource.fingerprint !== state.sourceFingerprint;
  const resetSkippedPages =
    state.plan?.pages.some(({ status }) => status === "skipped") ?? false;
  let nextState: RepositoryRunState = {
    ...state,
    actor: { ...input.actor },
    ...(state.plan && resetSkippedPages
      ? {
          plan: {
            ...state.plan,
            pages: state.plan.pages.map((page) =>
              page.status === "skipped"
                ? { ...page, status: "pending" as const }
                : page,
            ),
          },
        }
      : {}),
  };
  if (sourceChanged) {
    nextState.phase = "planning";
    nextState.sourceFingerprint = currentSource.fingerprint;
    if (currentSource.gitHead) {
      nextState.targetGitHead = currentSource.gitHead;
    } else {
      delete nextState.targetGitHead;
    }
    delete nextState.plan;
  } else {
    if (!nextState.targetGitHead && currentSource.gitHead) {
      nextState.targetGitHead = currentSource.gitHead;
    }
    nextState = await reconcileManifestPageJobs(
      input.root,
      nextState,
      state.actor.producerActor,
      wikiPaths,
    );
  }
  // A finish-time drift check already stores the replacement fingerprint, so
  // the next begin may see sourceChanged=false. Plan absence is the durable
  // signal that new planning context may replace the prior context.
  if (!nextState.plan && input.planningContext) {
    nextState.planningContext = input.planningContext;
  }
  if (
    nextState.pageLayout &&
    !nextState.pageLayout.forced &&
    nextState.previousLastUpdate?.layoutFingerprint !==
      layoutFingerprint(currentSource.contentFingerprint, nextState)
  ) {
    delete nextState.pageLayout;
  }
  if (JSON.stringify(nextState) !== JSON.stringify(state)) {
    await writeRepositoryRunState(input.root, nextState, wikiPaths);
    activeState = nextState;
  }

  const backend = createRepositoryBackend(input.root, ignore, wikiPaths);
  const claimsRuntime = await prepareClaimsRuntime(
    activeState.mode,
    "repository",
    input.root,
    ignore,
    () => undefined,
    { resumeInit: activeState.mode === "init", wikiPaths },
  );
  if (!claimsRuntime) {
    throw new Error("Repository Claims runtime was not prepared.");
  }

  const run: ActiveRepositoryRun = {
    root: input.root,
    location,
    wikiPaths,
    state: activeState,
    backend,
    ignore,
    claimsRuntime,
  };
  return {
    run,
    view: await toActiveBeginView(run, true),
  };
}

/**
 * Reconciles the transient queue with authoritative completed-page coverage.
 *
 * @param root - Absolute repository root.
 * @param state - Durable run state for the unchanged active source.
 * @param legacyCompletedBy - Producer used for legacy completed jobs.
 * @param wikiPaths - Canonical actual-path policy for the active run.
 * @returns State with manifest-proven pending jobs promoted to complete.
 * @throws RepositoryRunError when a completed job cannot re-prove durable state.
 */
async function reconcileManifestPageJobs(
  root: string,
  state: RepositoryRunState,
  legacyCompletedBy: string,
  wikiPaths: RepositoryWikiPaths,
): Promise<RepositoryRunState> {
  if (!state.plan) return state;
  const source = getRepositoryRunSourceCheckpoint(state);
  let changed = false;
  const pages: PageJob[] = [];
  for (const page of state.plan.pages) {
    let current = await getCurrentRepositoryPageCompletion(
      root,
      page.path,
      source,
      wikiPaths,
    );
    if (page.status === "complete" && !current) {
      // Deterministic finish may rewrite a completed page and its sidecar before
      // a later failure leaves `.run.json` in place. Re-prove those exact bytes
      // instead of rejecting a safely resumable finish. Unpaired edits still
      // fail closed inside recordRepositoryPageCompletion.
      current = await recordRepositoryPageCompletion(
        root,
        page.path,
        source,
        page.completedBy ?? legacyCompletedBy,
        state.runId,
        wikiPaths,
      );
    }
    if (
      page.status === "complete" &&
      current &&
      (!current.completedBy || current.completedRunId !== state.runId)
    ) {
      current = await recordRepositoryPageCompletion(
        root,
        page.path,
        source,
        page.completedBy ?? legacyCompletedBy,
        state.runId,
        wikiPaths,
      );
    }
    if (page.status === "pending" && current?.completedRunId === state.runId) {
      pages.push({
        ...page,
        status: "complete" as const,
        completedBy: current.completedBy ?? legacyCompletedBy,
      });
      changed = true;
    } else if (page.status === "complete" && !page.completedBy) {
      pages.push({
        ...page,
        completedBy: current?.completedBy ?? legacyCompletedBy,
      });
      changed = true;
    } else {
      pages.push(page);
    }
  }
  if (!changed) return state;
  return { ...state, plan: { ...state.plan, pages } };
}

/**
 * Creates the docs-only backend used by code-owned repository lifecycle work.
 *
 * @param root - Absolute repository root.
 * @param ignore - Loaded repository read boundary.
 * @param wikiPaths - Canonical actual-path policy for the active run.
 * @returns Confined backend for deterministic wiki mutations.
 */
function createRepositoryBackend(
  root: string,
  ignore: OpenWikiIgnore,
  wikiPaths: RepositoryWikiPaths,
): OpenWikiLocalShellBackend {
  return new OpenWikiLocalShellBackend({
    docsOnly: true,
    maxOutputBytes: 100_000,
    openWikiIgnore: ignore,
    outputMode: "repository",
    rootDir: root,
    timeout: 120,
    virtualMode: true,
    wikiPaths,
  });
}

/**
 * Projects process-local run state into the host/model-facing begin response.
 *
 * @param run - Active process-local repository run.
 * @param resumed - Whether the run was rebuilt from durable state.
 * @returns Planning/generation view with changed paths and Claims issues.
 */
async function toActiveBeginView(
  run: ActiveRepositoryRun,
  resumed: boolean,
): Promise<ActiveBeginView> {
  const pages = run.state.plan?.pages ?? [];
  const pageUpdateWindows =
    run.state.mode === "update"
      ? await getRepositoryPageUpdateWindows(
          run.root,
          run.ignore,
          run.backend,
          run.state.initialPages,
          run.wikiPaths,
        )
      : [];
  const changedPaths = [
    ...new Set(pageUpdateWindows.flatMap((window) => window.changedPaths)),
  ].sort(compareCodeUnits);
  return {
    status: "active",
    runId: run.state.runId,
    root: run.root,
    wikiDirectory: run.wikiPaths.directory,
    mode: run.state.mode,
    language: run.state.language,
    languageChanged: run.state.languageChanged,
    phase: run.state.phase,
    resumed,
    lastUpdate: run.state.previousLastUpdate,
    ...(run.state.pageLayout
      ? { lockedPagePaths: run.state.pageLayout.paths }
      : {}),
    ...(run.state.wikiGoal ? { wikiGoal: run.state.wikiGoal } : {}),
    changedPaths,
    pageUpdateWindows,
    claimIssues: run.claimsRuntime.issues,
    completedPages: pages.filter(({ status }) => status === "complete").length,
    ...(run.state.plan ? { totalPages: pages.length } : {}),
  };
}

/**
 * Groups existing pages by their committed Git baseline for update planning.
 *
 * @param root - Absolute repository root.
 * @param ignore - Active repository read boundary.
 * @param backend - Confined backend used to read current page titles.
 * @param pages - Factual pages present when the run began.
 * @param wikiPaths - Canonical actual-path policy for the active run.
 * @returns Stable baseline cohorts with their visible changed paths.
 */
async function getRepositoryPageUpdateWindows(
  root: string,
  ignore: OpenWikiIgnore,
  backend: OpenWikiLocalShellBackend,
  pages: readonly string[],
  wikiPaths: RepositoryWikiPaths,
): Promise<RepositoryPageUpdateWindow[]> {
  const manifest = await readRepositoryPageManifest(root, wikiPaths);
  const pagesByBaseline = new Map<string, string[]>();
  for (const page of pages) {
    const baseline = manifest.pages[page]?.gitHead ?? "";
    const group = pagesByBaseline.get(baseline) ?? [];
    group.push(page);
    pagesByBaseline.set(baseline, group);
  }

  const windows: RepositoryPageUpdateWindow[] = [];
  const baselines = [...pagesByBaseline.keys()].sort(compareCodeUnits);
  for (const baseline of baselines) {
    const fullReview =
      baseline.length === 0 || !(await isReadableGitCommit(root, baseline));
    const windowPages = [...(pagesByBaseline.get(baseline) ?? [])].sort(
      compareCodeUnits,
    );
    const pageTitles: Record<string, string> = {};
    for (const page of windowPages) {
      const title = await readRepositoryPageTitle(backend, page);
      if (title) pageTitles[page] = title;
    }
    windows.push({
      ...(baseline ? { baseGitHead: baseline } : {}),
      pages: windowPages,
      pageTitles,
      changedPaths: await getRepositoryChangedPaths(
        root,
        ignore,
        baseline || undefined,
        wikiPaths,
      ),
      commits: fullReview
        ? []
        : await getRepositoryCommitContext(root, ignore, baseline, wikiPaths),
      fullReview,
    });
  }
  return windows;
}

/**
 * Reads one existing page's current front-matter title for update planning.
 *
 * @param backend - Confined backend for the active run.
 * @param page - Canonical factual page path.
 * @returns Trimmed title, or undefined when the page or its title is unusable.
 */
async function readRepositoryPageTitle(
  backend: OpenWikiLocalShellBackend,
  page: string,
): Promise<string | undefined> {
  try {
    const read = await backend.readRaw(page);
    const content = read.data?.content;
    if (read.error || typeof content !== "string") return undefined;
    return readFrontmatterField(content, "title")?.trim() || undefined;
  } catch {
    // A missing title only costs the planner a hint; never fail the run.
    return undefined;
  }
}

/**
 * Advances page coverage across commits that changed only generated wiki files.
 *
 * @param root - Absolute repository root.
 * @param ignore - Active repository read boundary.
 * @param pages - Factual pages present when the run began.
 * @param source - Current source checkpoint to fast-forward to.
 * @param wikiPaths - Canonical actual-path policy for the active run.
 */
async function fastForwardUnchangedRepositoryPageCoverage(
  root: string,
  ignore: OpenWikiIgnore,
  pages: readonly string[],
  source: RepositorySourceCheckpoint,
  wikiPaths: RepositoryWikiPaths,
): Promise<void> {
  if (!source.gitHead) return;

  const manifest = await readRepositoryPageManifest(root, wikiPaths);
  // Pages usually share a baseline, and every Git lookup starts a process.
  const unchangedByBaseline = new Map<string, boolean>();
  for (const page of [...pages].sort(compareCodeUnits)) {
    const entry = manifest.pages[page];
    if (!entry?.gitHead || entry.gitHead === source.gitHead) continue;

    let unchanged = unchangedByBaseline.get(entry.gitHead);
    if (unchanged === undefined) {
      // An unreadable baseline (shallow clone, rewritten history) hides which
      // paths changed, so the page keeps its checkpoint and gets reviewed.
      unchanged =
        (await isReadableGitCommit(root, entry.gitHead)) &&
        (
          await getRepositoryChangedPaths(
            root,
            ignore,
            entry.gitHead,
            wikiPaths,
          )
        ).length === 0;
      unchangedByBaseline.set(entry.gitHead, unchanged);
    }
    if (!unchanged) continue;

    await recordRepositoryPageCompletion(
      root,
      page,
      source,
      entry.completedBy,
      entry.completedRunId,
      wikiPaths,
    );
  }
}

/**
 * Validates and durably installs the ordered PageJob queue.
 *
 * @param run - Active planning or generation run.
 * @param input - Complete proposed repository plan.
 * @returns Accepted queue size.
 */
export async function submitRepositoryPlan(
  run: ActiveRepositoryRun,
  input: ProposedRepositoryPlan,
): Promise<{ status: "accepted"; totalPages: number }> {
  if (run.state.plan) {
    // Do not silently replace a persisted plan. A duplicated host tool call is
    // safe only when it describes the same semantic plan.
    const proposed = createRepositoryPlan(
      run.state.mode,
      input,
      run.claimsRuntime.issues,
      run.state.requiredRewritePages,
      undefined,
      run.wikiPaths,
    );
    if (!samePlanIgnoringJobIds(run.state.plan, proposed)) {
      throw new RepositoryRunError(
        "invalid_state",
        "This OpenWiki run already has a different persisted plan.",
      );
    }
    return { status: "accepted", totalPages: run.state.plan.pages.length };
  }

  if (run.state.phase !== "planning") {
    throw new RepositoryRunError(
      "invalid_state",
      "OpenWiki plan can only be submitted during planning.",
    );
  }

  const plan = createRepositoryPlan(
    run.state.mode,
    input,
    run.claimsRuntime.issues,
    run.state.requiredRewritePages,
    run.state.pageLayout?.paths,
    run.wikiPaths,
  );
  const nextState: RepositoryRunState = {
    ...run.state,
    phase: "generating",
    plan,
  };
  await writeRepositoryRunState(run.root, nextState, run.wikiPaths);
  run.state = nextState;
  return { status: "accepted", totalPages: plan.pages.length };
}

/**
 * Compares semantic plans while ignoring generated job IDs and progress state.
 *
 * @param left - Existing durable semantic plan.
 * @param right - Newly normalized duplicate submission.
 * @returns Whether both plans express identical ordered work.
 */
function samePlanIgnoringJobIds(
  left: NonNullable<RepositoryRunState["plan"]>,
  right: NonNullable<RepositoryRunState["plan"]>,
): boolean {
  const simplify = (plan: NonNullable<RepositoryRunState["plan"]>) => ({
    pages: plan.pages.map(
      ({ path, title, purpose, seedPaths, relatedPages, instructions }) => ({
        path,
        title,
        purpose,
        seedPaths,
        relatedPages,
        instructions,
      }),
    ),
    deletePages: [...plan.deletePages],
    deferredClaimPages: [...(plan.deferredClaimPages ?? [])],
  });
  return JSON.stringify(simplify(left)) === JSON.stringify(simplify(right));
}

/**
 * Next pending job with current page context, or queue completion.
 */
export type NextRepositoryPageResult =
  | {
      status: "pending";
      job: PageJob & {
        mode: RepositoryRunMode;
        existing: boolean;
        existingClaimCount: number;
        claimsRequiringAttention: InspectedClaim[];
      };
    }
  | { status: "complete" };

/**
 * Options for selecting the next pending page job.
 */
export interface NextRepositoryPageOptions {
  /**
   * Job ids already owned by in-flight workers and therefore not offered.
   *
   * A driver running several workers passes the ids it has handed out so each
   * call yields a distinct job. Ownership stays process-local: the durable
   * checkpoint never records who is working on a pending job.
   *
   * @default empty
   */
  exclude?: ReadonlySet<string>;
}

/**
 * Returns the first pending job not excluded, without reserving or mutating it.
 *
 * @param run - Active run with a durably installed plan.
 * @param options - Optional in-flight job ids to skip.
 * @returns Next available pending job context, or completion when none remains.
 */
export async function nextRepositoryPage(
  run: ActiveRepositoryRun,
  options: NextRepositoryPageOptions = {},
): Promise<NextRepositoryPageResult> {
  const plan = run.state.plan;
  if (!plan || run.state.phase !== "generating") {
    throw new RepositoryRunError(
      "invalid_state",
      "Submit the OpenWiki plan before requesting page work.",
    );
  }

  const exclude = options.exclude ?? new Set<string>();
  const job = plan.pages.find(
    ({ id, status }) => status === "pending" && !exclude.has(id),
  );
  if (!job) return { status: "complete" };

  let existing = false;
  try {
    const read = await run.backend.readRaw(job.path);
    existing = !read.error && read.data?.content !== undefined;
  } catch (error) {
    if (!isFileNotFoundError(error)) throw error;
  }

  const existingClaims = run.claimsRuntime.session.inspectClaims(job.path);
  return {
    status: "pending",
    job: {
      ...job,
      mode: run.state.mode,
      existing,
      existingClaimCount: existingClaims.length,
      claimsRequiringAttention: existingClaims.filter(({ issue }) => issue),
    },
  };
}

/**
 * Returns the complete compact Claim set for one pending page on demand.
 *
 * Normal focused updates do not need this payload: current issue-free Claims
 * are retained deterministically. Workers use this only when they intentionally
 * revise or remove otherwise-current page content and need the owning Claim ids.
 *
 * @param run - Active run with a durably installed plan.
 * @param jobId - Pending page job identifier owned by the caller.
 * @returns Complete model-facing Claims without opaque evidence versions.
 */
export function inspectRepositoryPageClaims(
  run: ActiveRepositoryRun,
  jobId: string,
): { page: string; claims: InspectedClaim[] } {
  const current = requirePendingJob(run, jobId, "inspected");
  return {
    page: current.path,
    claims: run.claimsRuntime.session.inspectClaims(current.path),
  };
}

/**
 * Captures one pending page and its Claims sidecar before model-owned work.
 */
export async function captureRepositoryPageSnapshot(
  run: ActiveRepositoryRun,
  jobId: string,
): Promise<RepositoryPageSnapshot> {
  const current = requirePendingJob(run, jobId, "snapshotted");

  let markdown: string | null = null;
  try {
    const read = await run.backend.readRaw(current.path);
    if (read.error && !isNotFoundBackendError(read.error)) {
      throw new RepositoryRunError(
        "invalid_state",
        `Could not snapshot ${current.path}: ${read.error}`,
      );
    }
    const content = read.data?.content;
    if (content !== undefined && typeof content !== "string") {
      throw new RepositoryRunError(
        "invalid_state",
        `Could not snapshot non-text Markdown page ${current.path}.`,
      );
    }
    markdown = content ?? null;
  } catch (error) {
    if (!isFileNotFoundError(error)) throw error;
  }

  return {
    jobId: current.id,
    path: current.path,
    markdown,
    claims: await new ClaimsStore(run.root, run.wikiPaths).loadPage(
      current.path,
    ),
  };
}

/**
 * Rolls one page's Markdown and Claims back to what its pre-run snapshot
 * captured, leaving the pending checkpoint and run metadata untouched. Used to
 * reset a page between worker attempts; `skipRepositoryPage` reuses it when the
 * page is finally given up on.
 */
export async function restoreRepositoryPage(
  run: ActiveRepositoryRun,
  snapshot: RepositoryPageSnapshot,
): Promise<void> {
  await restoreRepositoryPageMarkdown(run, snapshot);

  const store = new ClaimsStore(run.root, run.wikiPaths);
  if (snapshot.claims) {
    await store.writePage(snapshot.path, snapshot.claims);
  } else {
    await store.deletePage(snapshot.path);
  }
}

/**
 * Rolls a failed page worker back without advancing its pending checkpoint.
 *
 * The restore, Claims runtime rebuild, and checkpoint write run under the run
 * mutation lock so a concurrent worker's submission is fully durable before
 * the shared Claims session is rebuilt from disk.
 */
export async function skipRepositoryPage(
  run: ActiveRepositoryRun,
  snapshot: RepositoryPageSnapshot,
): Promise<void> {
  const owned = run.state.plan?.pages.find(({ id }) => id === snapshot.jobId);
  if (!owned || owned.status !== "pending" || owned.path !== snapshot.path) {
    throw new RepositoryRunError(
      "invalid_state",
      "The failed page worker no longer owns a pending job.",
    );
  }

  await withRunMutation(run, async () => {
    const plan = run.state.plan;
    const current = plan?.pages.find(({ id }) => id === snapshot.jobId);
    if (!plan || !current || current.status !== "pending") {
      throw new RepositoryRunError(
        "invalid_state",
        "The failed page worker no longer owns a pending job.",
      );
    }

    await restoreRepositoryPage(run, snapshot);

    const claimsRuntime = await prepareClaimsRuntime(
      run.state.mode,
      "repository",
      run.root,
      run.ignore,
      () => undefined,
      { resumeInit: run.state.mode === "init", wikiPaths: run.wikiPaths },
    );
    if (!claimsRuntime) {
      throw new Error("Repository Claims runtime was not restored.");
    }
    run.claimsRuntime = claimsRuntime;

    await writeLastUpdateMetadata(
      run.state.mode,
      run.root,
      run.state.actor.metadataModel,
      "repository",
      "interrupted",
      run.state.language,
      run.state.baseGitHead ?? null,
      undefined,
      run.wikiPaths,
    );

    const nextState: RepositoryRunState = {
      ...run.state,
      plan: {
        ...plan,
        pages: plan.pages.map((page) =>
          page.id === snapshot.jobId
            ? { ...page, status: "skipped" as const }
            : page,
        ),
      },
    };
    await writeRepositoryRunState(run.root, nextState, run.wikiPaths);
    run.state = nextState;
  });
}

/**
 * Restores one page's Markdown bytes without changing its Claims sidecar.
 *
 * @param run - Active run whose backend owns the page.
 * @param snapshot - Exact pre-worker Markdown state to restore.
 */
async function restoreRepositoryPageMarkdown(
  run: ActiveRepositoryRun,
  snapshot: RepositoryPageSnapshot,
): Promise<void> {
  const result =
    snapshot.markdown === null
      ? await run.backend.delete(snapshot.path)
      : await run.backend.write(snapshot.path, snapshot.markdown);
  if (
    result.error &&
    !(snapshot.markdown === null && isNotFoundBackendError(result.error))
  ) {
    throw new RepositoryRunError(
      "invalid_state",
      `Could not restore ${snapshot.path}: ${result.error}`,
    );
  }
}

/**
 * Persists and proves one page's Claims before completing its job.
 *
 * Page-local validation and front matter repair run without the run mutation
 * lock because they touch only the submitted page. Claim reconciliation, the
 * manifest entry, and the checkpoint write run under the lock so concurrent
 * workers never lose each other's completions. The in-memory checkpoint
 * changes only after the complete next state is durable.
 *
 * @param run - Active generation run owning the ordered queue.
 * @param input - Pending job identifier and sparse page Claim decisions.
 * @returns Completed page and remaining queue length.
 */
export async function submitRepositoryPage(
  run: ActiveRepositoryRun,
  input: { jobId: string } & ProposedPageClaimReconciliation,
): Promise<{ status: "complete"; page: string; remaining: number }> {
  const plan = run.state.plan;
  if (!plan || run.state.phase !== "generating") {
    throw new RepositoryRunError(
      "invalid_state",
      "Submit the OpenWiki plan before submitting pages.",
    );
  }

  const requested = plan.pages.find(({ id }) => id === input.jobId);
  if (!requested) {
    throw new RepositoryRunError("not_found", "Unknown OpenWiki page job.");
  }

  if (requested.status === "complete") {
    return {
      status: "complete",
      page: requested.path,
      remaining: plan.pages.filter(({ status }) => status === "pending").length,
    };
  }

  const current = requirePendingJob(run, requested.id, "submitted");

  let pageReadable = false;
  try {
    const read = await run.backend.readRaw(current.path);
    const content = read.data?.content;
    pageReadable =
      !read.error && content !== undefined && !(content instanceof Uint8Array);
  } catch (error) {
    if (!isFileNotFoundError(error)) throw error;
  }
  if (!pageReadable) {
    throw new RepositoryRunError(
      "invalid_input",
      `Write ${current.path} before submitting its page job.`,
    );
  }

  const frontmatter = await repairPersistedFile(
    run.backend,
    current.path,
    resolveConceptTypeLabel(run.state.language),
  );
  if (!frontmatter.validation.valid) {
    const details = frontmatter.validation.issues
      .map(
        ({ code, line, message }) =>
          `[${code}]${line ? ` line ${line}:` : ""} ${message}`,
      )
      .join("; ");
    throw new RepositoryRunError(
      "invalid_input",
      `Could not deterministically repair front matter in ${current.path}: ${details}`,
    );
  }

  return withRunMutation(run, async () => {
    // Re-read shared state: another worker may have advanced the checkpoint
    // while this submission waited for the lock.
    const latestPlan = run.state.plan;
    const latest = latestPlan?.pages.find(({ id }) => id === current.id);
    if (!latestPlan || !latest) {
      throw new RepositoryRunError("not_found", "Unknown OpenWiki page job.");
    }
    if (latest.status === "complete") {
      return {
        status: "complete" as const,
        page: latest.path,
        remaining: latestPlan.pages.filter(({ status }) => status === "pending")
          .length,
      };
    }
    if (latest.status !== "pending") {
      throw new RepositoryRunError(
        "invalid_state",
        "Only a pending OpenWiki page job may be submitted.",
      );
    }

    try {
      await reconcilePageClaims(
        run.claimsRuntime.session,
        current.path,
        input,
        run.wikiPaths,
      );
      // Persist the page's dirty Claim state before recording job completion.
      // Prove this page is durable before advancing the queue; the strict
      // whole-run proof waits until every PageJob is complete.
      //
      // Pages still owned by other pending jobs are excluded: a concurrent
      // worker may be mid-edit on them, so projecting a verification stamp
      // into their front matter or rehashing their sidecar here would record
      // transient bytes. Their own submit (or finish) finalizes them.
      const otherPendingPages = new Set([
        ...latestPlan.pages
          .filter(({ id, status }) => status === "pending" && id !== current.id)
          .map(({ path }) => path),
        ...(latestPlan.deferredClaimPages ?? []),
      ]);
      await run.claimsRuntime.finalize(run.state.startedAt, otherPendingPages);
      await assertPageClaimsDurable(run, current.path);
    } catch (error) {
      if (error instanceof RepositoryRunError) throw error;
      throw new RepositoryRunError(
        "invalid_input",
        error instanceof Error ? error.message : "Claims validation failed.",
      );
    }

    await recordRepositoryPageCompletion(
      run.root,
      current.path,
      getRepositoryRunSourceCheckpoint(run.state),
      run.state.actor.producerActor,
      run.state.runId,
      run.wikiPaths,
    );

    const nextPlan = {
      ...latestPlan,
      pages: latestPlan.pages.map((page) =>
        page.id === current.id
          ? {
              ...page,
              status: "complete" as const,
              completedBy: run.state.actor.producerActor,
            }
          : page,
      ),
    };
    const nextState: RepositoryRunState = {
      ...run.state,
      plan: nextPlan,
    };
    await writeRepositoryRunState(run.root, nextState, run.wikiPaths);
    run.state = nextState;

    return {
      status: "complete" as const,
      page: current.path,
      remaining: nextPlan.pages.filter(({ status }) => status === "pending")
        .length,
    };
  });
}

/**
 * Proves one page's complete Claims, page version, and verification are durable.
 *
 * @param run - Active run containing authoritative process-local Claims.
 * @param page - Canonical factual page path to prove.
 * @param retryOperation - Lifecycle operation named in retry diagnostics.
 */
async function assertPageClaimsDurable(
  run: ActiveRepositoryRun,
  page: string,
  retryOperation: "submit_page" | "finish" = "submit_page",
): Promise<void> {
  const store = new ClaimsStore(run.root, run.wikiPaths);
  const persisted = await store.loadPage(page);
  if (!persisted) {
    throw new RepositoryRunError(
      "invalid_state",
      `Claims for ${page} were not durably persisted; retry ${retryOperation}.`,
    );
  }

  const currentPageVersion = await store.hashPage(page);
  if (persisted.pageVersion !== currentPageVersion) {
    throw new RepositoryRunError(
      "invalid_state",
      `Claims for ${page} do not match the current Markdown bytes; retry ${retryOperation}.`,
    );
  }

  if (!persisted.verification) {
    throw new RepositoryRunError(
      "invalid_state",
      `Claims for ${page} were not verified; retry ${retryOperation}.`,
    );
  }

  const verified: unknown = parseFrontmatterFields(
    await store.readMarkdown(page),
  )?.verified;
  const verificationEvents: unknown[] = Array.isArray(verified)
    ? verified
    : verified === undefined
      ? []
      : [verified];
  const verificationProjected = verificationEvents.some(
    (event) =>
      isVerificationEvent(event) &&
      event.by === persisted.verification?.by &&
      event.at === persisted.verification?.at,
  );
  if (!verificationProjected) {
    throw new RepositoryRunError(
      "invalid_state",
      `Claims verification for ${page} was not durably projected; retry ${retryOperation}.`,
    );
  }

  const expected = run.claimsRuntime.session.inspectClaims(page);
  const persistedById = new Map(
    persisted.claims.map((claim) => [claim.id, claim]),
  );
  if (persistedById.size !== expected.length) {
    throw new RepositoryRunError(
      "invalid_state",
      `Claims for ${page} were only partially persisted; retry ${retryOperation}.`,
    );
  }

  for (const claim of expected) {
    const durable = persistedById.get(claim.id);
    if (
      !durable ||
      durable.statement !== claim.statement ||
      !sameResourceSet(
        durable.evidence.map(({ resource }) => resource),
        claim.evidence,
      )
    ) {
      throw new RepositoryRunError(
        "invalid_state",
        `Claims for ${page} were only partially persisted; retry ${retryOperation}.`,
      );
    }
  }
}

/**
 * Narrows one frontmatter value to a complete verification event.
 *
 * @param value - Unknown parsed frontmatter value.
 * @returns Whether the value carries string actor and timestamp fields.
 */
function isVerificationEvent(
  value: unknown,
): value is { by: string; at: string } {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "by" in value &&
    typeof value.by === "string" &&
    "at" in value &&
    typeof value.at === "string"
  );
}

/**
 * Proves the final repository has no orphaned or partially durable Claims.
 *
 * @param run - Active run after final Claims persistence.
 */
async function assertRepositoryClaimsDurable(
  run: ActiveRepositoryRun,
  excludedPages: ReadonlySet<string> = new Set(),
): Promise<void> {
  const store = new ClaimsStore(run.root, run.wikiPaths);
  const currentPages = new Set(await store.discoverPages());
  const sidecarPages = await store.discoverSidecarPages();

  for (const page of sidecarPages) {
    if (!currentPages.has(page)) {
      throw new RepositoryRunError(
        "invalid_state",
        `Deleted or missing page ${page} still has a Claims sidecar; retry finish.`,
      );
    }
  }

  // The session projection is the authoritative complete Claim set after all
  // jobs and deletions. Empty sets need no verification event; every non-empty
  // set must match a durable sidecar and the final Markdown bytes exactly.
  for (const page of run.claimsRuntime.session
    .getEvidenceResourcesByPage()
    .keys()) {
    if (excludedPages.has(page)) continue;
    if (run.claimsRuntime.session.inspectClaims(page).length === 0) continue;
    if (!currentPages.has(page)) {
      throw new RepositoryRunError(
        "invalid_state",
        `Claimed page ${page} is missing; retry finish.`,
      );
    }
    await assertPageClaimsDurable(run, page, "finish");
  }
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
 * Compares two evidence-resource collections as deterministic sets.
 *
 * @param left - First evidence-resource collection.
 * @param right - Second evidence-resource collection.
 * @returns Whether both collections contain the same unique resources.
 */
function sameResourceSet(
  left: readonly string[],
  right: readonly string[],
): boolean {
  const normalize = (values: readonly string[]) =>
    [...new Set(values)].sort(compareCodeUnits);
  const a = normalize(left);
  const b = normalize(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Deterministically finalizes a complete run and records any source drift.
 *
 * `.run.json` is removed last; every earlier failure leaves the run resumable.
 *
 * @param run - Active run whose ordered page queue is complete.
 * @returns Successful completion result after all durable gates pass.
 */
export async function finishRepositoryRun(
  run: ActiveRepositoryRun,
  options: {
    skippedPageSnapshots?: readonly RepositoryPageSnapshot[];
    onEvent?: (event: OpenWikiRunEvent) => void;
  } = {},
): Promise<{ status: "complete"; sourceChanged?: true }> {
  const plan = run.state.plan;
  if (!plan) {
    throw new RepositoryRunError(
      "invalid_state",
      "OpenWiki cannot finish before a plan is submitted.",
    );
  }
  const pending = plan.pages.filter(({ status }) => status === "pending");
  if (pending.length > 0) {
    throw new RepositoryRunError(
      "invalid_state",
      `OpenWiki cannot finish with ${pending.length} pending page job(s).`,
    );
  }

  const skippedJobs = plan.pages.filter(({ status }) => status === "skipped");
  const snapshots = options.skippedPageSnapshots ?? [];
  const snapshotsByJobId = new Map(
    snapshots.map((snapshot) => [snapshot.jobId, snapshot]),
  );
  if (
    skippedJobs.length !== snapshots.length ||
    skippedJobs.some((job) => snapshotsByJobId.get(job.id)?.path !== job.path)
  ) {
    throw new RepositoryRunError(
      "invalid_state",
      "Every skipped OpenWiki page job requires its original page snapshot before finish.",
    );
  }
  const skippedPages = new Set([
    ...skippedJobs.map(({ path }) => path),
    ...(plan.deferredClaimPages ?? []),
  ]);
  const sourceBeforeFinish = await createRepositorySourceSnapshot(
    run.root,
    run.ignore,
    run.wikiPaths,
  );
  const sourceChangedBeforeFinish =
    sourceBeforeFinish.fingerprint !== run.state.sourceFingerprint;
  const producerActorsByPage = new Map<string, string>();
  for (const [page, entry] of Object.entries(
    (await readRepositoryPageManifest(run.root, run.wikiPaths)).pages,
  )) {
    if (entry.completedBy && entry.completedRunId === run.state.runId) {
      producerActorsByPage.set(page, entry.completedBy);
    }
  }

  await applyAbandonedGeneratedPageDeletions(run, plan);
  await applyPlannedDeletions(run, plan.deletePages);
  await reconcileDeletedClaimPages(run);

  // Captures the deterministic index-sync pass's frontmatter signals so they
  // can be surfaced to the operator below, without changing what
  // `finalizeWikiArtifacts` itself returns.
  let frontmatterReport: WikiFrontmatterReport = {
    generatedPages: [],
    missingDescriptionPages: [],
  };
  const captureFrontmatterReport: WikiFinalizerOperationRunner = (
    operation,
    task,
  ) => {
    if (operation !== "index_sync") return task();
    return task().then((result) => {
      frontmatterReport = result as WikiFrontmatterReport;
      return result;
    });
  };

  await finalizeWikiArtifacts({
    backend: run.backend,
    outputMode: "repository",
    labels: resolveIndexLabels(run.state.language),
    conceptType: resolveConceptTypeLabel(run.state.language),
    prepared: deserializePreparedWikiState(run.state.preparedWiki),
    at: run.state.startedAt,
    producerActor: run.state.actor.producerActor,
    producerActorsByPage,
    claimSources: new Map(
      [...run.claimsRuntime.session.getEvidenceResourcesByPage()].filter(
        ([page]) => !skippedPages.has(page),
      ),
    ),
    runOperation: captureFrontmatterReport,
    wikiPaths: run.wikiPaths,
  });

  for (const snapshot of snapshots) {
    await restoreRepositoryPageMarkdown(run, snapshot);
  }

  await run.claimsRuntime.finalize(run.state.startedAt, skippedPages);
  await assertRepositoryClaimsDurable(run, skippedPages);
  const store = new ClaimsStore(run.root, run.wikiPaths);
  const currentPages = await store.discoverPages();
  // Only pages this run actually regenerated (recorded above as
  // `producerActorsByPage`, keyed by `completedRunId === run.state.runId`)
  // may be restamped with this run's checkpoint. Every other tracked page —
  // formally skipped, left untouched because it was outside this run's plan,
  // or already durable from an earlier run — keeps its prior source checkpoint.
  // Pages changed by deterministic finalization still refresh their pageVersion,
  // so every retained manifest entry matches the final durable bytes.
  const regeneratedPages = new Set(producerActorsByPage.keys());
  const preserveSourcePages = new Set(
    currentPages
      .map((page) => normalizeWikiPagePath(page, run.wikiPaths))
      .filter((page) => !regeneratedPages.has(page) && !skippedPages.has(page)),
  );
  await replaceRepositoryPageManifest(
    run.root,
    currentPages,
    getRepositoryRunSourceCheckpoint(run.state),
    skippedPages,
    preserveSourcePages,
    run.wikiPaths,
  );
  const finalSource = sourceChangedBeforeFinish
    ? undefined
    : await createRepositorySourceSnapshot(run.root, run.ignore, run.wikiPaths);
  const sourceChanged =
    finalSource?.fingerprint !== run.state.sourceFingerprint;
  if (skippedPages.size > 0 || sourceChanged) {
    await writeLastUpdateMetadata(
      run.state.mode,
      run.root,
      run.state.actor.metadataModel,
      "repository",
      "interrupted",
      run.state.language,
      run.state.baseGitHead ?? null,
      undefined,
      run.wikiPaths,
    );
  } else {
    await persistRunMetadataIfChanged(
      run.state.mode,
      run.root,
      run.state.actor.metadataModel,
      "repository",
      run.state.beforeContentSnapshot,
      "complete",
      run.state.language,
      layoutFingerprint(finalSource.contentFingerprint, run.state),
      run.wikiPaths,
    );
  }

  // Delete this LAST. If anything above fails, begin() can reconstruct and retry.
  await removeRepositoryRunState(run.root, run.wikiPaths);

  emitFrontmatterReportEvent(frontmatterReport, options.onEvent);

  return sourceChanged
    ? { status: "complete", sourceChanged: true }
    : { status: "complete" };
}

/**
 * Surfaces which pages this run left with code-derived frontmatter or no
 * description, via the same operator-visible text-event channel already used
 * for other non-fatal run advisories (see the source-changed notice emitted
 * by `runNativeRepositoryGeneration` after this function returns). Neither
 * signal changes what this run persisted; it only reports it.
 */
function emitFrontmatterReportEvent(
  report: WikiFrontmatterReport,
  onEvent?: (event: OpenWikiRunEvent) => void,
): void {
  if (!onEvent) return;

  const lines: string[] = [];
  if (report.generatedPages.length > 0) {
    lines.push(
      `${report.generatedPages.length} OpenWiki page(s) still carry code-derived frontmatter (openwiki_generated: true) and await enrichment on a later run: ${report.generatedPages.join(", ")}`,
    );
  }
  if (report.missingDescriptionPages.length > 0) {
    lines.push(
      `${report.missingDescriptionPages.length} OpenWiki page(s) have no description yet, so their index link shows none: ${report.missingDescriptionPages.join(", ")}`,
    );
  }
  if (lines.length === 0) return;

  onEvent({ type: "text", source: "main", text: `${lines.join("\n")}\n` });
}

/**
 * Removes current-run pages abandoned by a superseded plan, never initial pages.
 *
 * @param run - Active replacement-plan run.
 * @param plan - Current durable replacement plan.
 */
async function applyAbandonedGeneratedPageDeletions(
  run: ActiveRepositoryRun,
  plan: NonNullable<RepositoryRunState["plan"]>,
): Promise<void> {
  const initial = new Set(run.state.initialPages);
  const planned = new Set(plan.pages.map(({ path }) => path));
  const store = new ClaimsStore(run.root, run.wikiPaths);
  for (const page of await store.discoverPages()) {
    if (initial.has(page) || planned.has(page)) continue;
    const result = await run.backend.delete(page);
    if (result.error && !isNotFoundBackendError(result.error)) {
      throw new RepositoryRunError(
        "invalid_state",
        `Could not remove page abandoned by an invalidated plan ${page}: ${result.error}`,
      );
    }
    await run.claimsRuntime.session.recordDeletion(page);
  }
}

/**
 * Applies the replacement plan's explicit existing-page deletion set.
 *
 * @param run - Active run owning the deletion operation.
 * @param pages - Canonical pages explicitly selected for deletion.
 */
async function applyPlannedDeletions(
  run: ActiveRepositoryRun,
  pages: readonly string[],
): Promise<void> {
  for (const page of pages) {
    const result = await run.backend.delete(page);
    if (result.error && !isNotFoundBackendError(result.error)) {
      throw new RepositoryRunError(
        "invalid_state",
        `Could not delete planned OpenWiki page ${page}: ${result.error}`,
      );
    }
    await run.claimsRuntime.session.recordDeletion(page);
  }
}

/**
 * Records deletions for Claims sidecars whose Markdown pages no longer exist.
 *
 * @param run - Active run whose final page/sidecar inventory is reconciled.
 */
async function reconcileDeletedClaimPages(
  run: ActiveRepositoryRun,
): Promise<void> {
  const store = new ClaimsStore(run.root, run.wikiPaths);
  const currentPages = new Set(await store.discoverPages());
  for (const page of await store.discoverSidecarPages()) {
    if (!currentPages.has(page)) {
      await run.claimsRuntime.session.recordDeletion(page);
    }
  }
}
