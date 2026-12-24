import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants as fsConstants,
  type BigIntStats,
  type Dirent,
} from "node:fs";
import { lstat, open, readdir, readFile, readlink } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  RepositoryWikiPaths,
} from "../repository-wiki/paths.js";
import { writeTextAtomic } from "../integrations/install/atomic-file.js";
import {
  isExpectedSnapshotRaceError,
  isFileNotFoundError,
} from "../platform/fs-errors.js";
import {
  getPrimaryLanguageSubtag,
  requireResolvedLanguage,
} from "../platform/language.js";
import { readOpenWikiOnboardingConfig } from "../setup/onboarding.js";
import { OPENWIKI_IGNORE_FILE, OpenWikiIgnore } from "./openwiki-ignore.js";
import type {
  OpenWikiCommand,
  OpenWikiOutputMode,
  OpenWikiRunOptions,
  RunContext,
  UpdateMetadata,
  UpdateRunStatus,
} from "./types.js";
const execFileAsync = promisify(execFile);
const LOCAL_WIKI_METADATA_PATH = ".last-update.json";
const REPOSITORY_PAGE_MANIFEST_BASENAME = ".page-manifest.json";
const REPOSITORY_RUN_STATE_BASENAME = ".run.json";
const DEFAULT_AGENT_WIKI_PATHS = new RepositoryWikiPaths(
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
);

export type OpenWikiContentSnapshot = string;

export type UpdateNoopStatus =
  | {
      shouldSkip: true;
      gitHead: string;
      model: string;

      /**
       * The wiki's persisted language, carried through so a no-op metadata
       * refresh re-writes `.last-update.json` without dropping it.
       *
       * @default undefined - the previous run recorded no language (a wiki
       * created before language tracking); the refresh omits the field too.
       */
      language?: string;
    }
  | {
      shouldSkip: false;
      reason: string;
    };

/**
 * Builds the persisted per-run context used by the prompt.
 *
 * @param cwd - Absolute repository or local-wiki root.
 * @param outputMode - Current output target.
 * @param language - Optional requested documentation language.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Persisted language, metadata, and wiki instructions context.
 */
export async function createRunContext(
  cwd: string,
  outputMode: OpenWikiOutputMode = "repository",
  language?: string | null,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<RunContext> {
  const lastUpdate = await readLastUpdate(cwd, outputMode, wikiPaths);
  // A validated flag wins; otherwise inherit the wiki's persisted language so an
  // update without --language keeps the existing wiki consistent instead of
  // producing a mix of the old and new language. An unrecognized value never
  // reaches here: every entry point rejects one before any run work starts.
  const requestedLanguage = requireResolvedLanguage(language);
  // English is materialized as "en" rather than encoded by an absent key, so the
  // wiki's language is always explicit in metadata and every run inherits a
  // concrete value.
  const effectiveLanguage = requestedLanguage ?? lastUpdate?.language ?? "en";
  const languageContext = { language: effectiveLanguage };
  const wikiGoal = await readRunWikiGoal(cwd, outputMode, wikiPaths);

  return {
    lastUpdate,
    ...languageContext,
    wikiGoal,
  };
}

/**
 * Reads repository instructions or the personal-wiki onboarding goal.
 *
 * @param cwd - Absolute repository or local-wiki root.
 * @param outputMode - Current output target.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Trimmed wiki goal when one exists.
 */
async function readRunWikiGoal(
  cwd: string,
  outputMode: OpenWikiOutputMode,
  wikiPaths: RepositoryWikiPaths,
): Promise<string | undefined> {
  if (outputMode === "repository") {
    try {
      const content = (
        await readFile(
          path.join(cwd, wikiPaths.instructionsPage.slice(1)),
          "utf8",
        )
      ).trim();
      return content.length > 0 ? content : undefined;
    } catch (error) {
      if (isFileNotFoundError(error)) return undefined;
      throw error;
    }
  }

  return (await readOpenWikiOnboardingConfig()).wikiGoal;
}

/**
 * Decides whether an update can skip its model invocation.
 *
 * An explicit request whose primary language differs from the persisted wiki
 * language is meaningful even on a clean tree, because the translation pass
 * must run before the update agent.
 *
 * Working-tree and committed changes that only touch the configured repository
 * wiki or paths excluded by `openWikiIgnore` do not count as meaningful, so an
 * ignored path changing on its own never forces a rebuild.
 *
 * @param cwd - Absolute repository root.
 * @param openWikiIgnore - Active repository read boundary.
 * @param requestedLanguage - Optional output language requested for this run.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Skip decision and diagnostic reason.
 */
export async function getUpdateNoopStatus(
  cwd: string,
  openWikiIgnore = new OpenWikiIgnore([]),
  requestedLanguage?: string | null,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<UpdateNoopStatus> {
  const lastUpdate = await readLastUpdate(cwd, "repository", wikiPaths);

  if (!lastUpdate?.gitHead) {
    return { shouldSkip: false, reason: "missing previous update git head" };
  }

  if (lastUpdate.status === "interrupted") {
    return { shouldSkip: false, reason: "previous update was interrupted" };
  }

  const resolvedRequestedLanguage = requireResolvedLanguage(requestedLanguage);
  if (
    resolvedRequestedLanguage !== undefined &&
    getPrimaryLanguageSubtag(resolvedRequestedLanguage) !==
      getPrimaryLanguageSubtag(lastUpdate.language)
  ) {
    return { shouldSkip: false, reason: "output language changed" };
  }

  const head = await getGitHead(cwd);

  if (!head) {
    return { shouldSkip: false, reason: "missing current git head" };
  }

  const status = await runGit(cwd, [
    "status",
    "--short",
    "--untracked-files=all",
  ]);
  const meaningfulStatus = status
    .split("\n")
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .filter((line) => !isUpdateMetadataStatusLine(line, wikiPaths))
    .filter((line) => !lineReferencesIgnoredPath(line, openWikiIgnore));

  if (meaningfulStatus.length > 0) {
    return { shouldSkip: false, reason: "worktree has changes" };
  }

  if (head !== lastUpdate.gitHead) {
    const committedPaths = await getChangedPathsSinceLastUpdate(
      cwd,
      lastUpdate.gitHead,
    );

    if (
      committedPaths.length === 0 ||
      committedPaths.some(
        (changedPath) =>
          !isOpenWikiPath(changedPath, wikiPaths) &&
          !openWikiIgnore.ignores(changedPath),
      )
    ) {
      return { shouldSkip: false, reason: "git head changed" };
    }
  }

  return {
    shouldSkip: true,
    gitHead: head,
    model: lastUpdate.model,
    language: lastUpdate.language,
  };
}

export function shouldCheckUpdateNoop(options: OpenWikiRunOptions): boolean {
  return !options.userMessage?.trim();
}

/**
 * Records an init/update run so future updates can diff from this git head.
 * Interrupted runs are recorded with status "interrupted" so the update
 * no-op check knows the wiki may be partial and does not skip the retry.
 * A `null` override deliberately omits the checkpoint when no successful
 * repository baseline exists.
 *
 * @param command - Repository generation command that produced the metadata.
 * @param cwd - Absolute repository or local-wiki root.
 * @param modelId - Stable model identity for the run.
 * @param outputMode - Current output target.
 * @param status - Whether the run completed or was interrupted.
 * @param language - Optional persisted documentation language.
 * @param gitHeadOverride - Optional explicit repository checkpoint.
 * @param layoutFingerprint - Optional fingerprint of the planned page layout.
 * @param wikiPaths - Actual repository wiki path policy.
 */
export async function writeLastUpdateMetadata(
  command: OpenWikiCommand,
  cwd: string,
  modelId: string,
  outputMode: OpenWikiOutputMode = "repository",
  status: UpdateRunStatus = "complete",
  language?: string,
  gitHeadOverride?: string | null,
  layoutFingerprint?: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<void> {
  const metadataFile = getMetadataFilePath(cwd, outputMode, wikiPaths);
  const gitHead =
    outputMode !== "repository"
      ? undefined
      : gitHeadOverride === null
        ? undefined
        : (gitHeadOverride ?? (await getGitHead(cwd)));
  const metadata: UpdateMetadata = {
    updatedAt: new Date().toISOString(),
    command,
    gitHead,
    model: modelId,
    status,
    ...(layoutFingerprint ? { layoutFingerprint } : {}),
    ...(language ? { language } : {}),
  };

  await writeTextAtomic(metadataFile, `${JSON.stringify(metadata, null, 2)}\n`);
}

/**
 * Persists run metadata after an update/init run. Always refreshes the
 * `.last-update.json` timestamp so freshness checks reflect the actual last
 * run, even when the wiki content is unchanged (a no-op update still means
 * OpenWiki ran). A completed run also clears any previous interrupted status
 * so the update no-op check can skip again. Returns whether metadata was
 * written (always true for non-chat runs).
 *
 * @param command - Command whose run metadata is being persisted.
 * @param cwd - Absolute repository or local-wiki root.
 * @param modelId - Stable model identity for the run.
 * @param outputMode - Current output target.
 * @param snapshotBefore - Content snapshot captured before the run.
 * @param status - Whether the run completed or was interrupted.
 * @param language - Optional persisted documentation language.
 * @param layoutFingerprint - Optional fingerprint of the planned page layout.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Whether metadata was written.
 */
export async function persistRunMetadataIfChanged(
  command: OpenWikiCommand,
  cwd: string,
  modelId: string,
  outputMode: OpenWikiOutputMode,
  snapshotBefore: OpenWikiContentSnapshot | null,
  status: UpdateRunStatus = "complete",
  language?: string,
  layoutFingerprint?: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<boolean> {
  if (command === "chat" || snapshotBefore === null) {
    return false;
  }

  await writeLastUpdateMetadata(
    command,
    cwd,
    modelId,
    outputMode,
    status,
    language,
    undefined,
    layoutFingerprint,
    wikiPaths,
  );

  return true;
}

/**
 * Hashes OpenWiki content, excluding run metadata, to detect real documentation changes.
 *
 * @param cwd - Absolute repository or local-wiki root.
 * @param outputMode - Current output target.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Stable content digest.
 */
export async function createOpenWikiContentSnapshot(
  cwd: string,
  outputMode: OpenWikiOutputMode = "repository",
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<OpenWikiContentSnapshot> {
  const openWikiDir = getWikiContentRoot(cwd, outputMode, wikiPaths);
  const hash = createHash("sha256");

  await addDirectoryToSnapshot(hash, openWikiDir, "");

  return hash.digest("hex");
}

const SOURCE_FINGERPRINT_VERSION = "openwiki-source-fingerprint-v1";
const SOURCE_FINGERPRINT_MAX_BUFFER_BYTES = 64 * 1024 * 1024;

interface SourceStatusEntry {
  /**
   * Two-column Git porcelain status code for the path.
   */
  code: string;

  /**
   * Repository-relative path decoded from NUL-delimited Git output.
   */
  path: string;
}

/**
 * Exact repository source identity captured for one semantic plan.
 */
export interface RepositorySourceSnapshot {
  /**
   * Versioned hash of every model-visible source input.
   */
  fingerprint: string;

  /** Source content independent of Git HEAD and staging, for layout reuse. */
  contentFingerprint: string;

  /**
   * Git commit observed by the fingerprint operation.
   *
   * @default undefined for an unborn branch.
   */
  gitHead?: string;
}

/**
 * Hashes model-visible source input and returns its observed Git commit.
 *
 * Generated OpenWiki state and ignored paths are excluded. Git, stat, symlink,
 * and file-read failures reject because the fingerprint is a correctness gate.
 *
 * @param cwd - Absolute Git repository root.
 * @param openWikiIgnore - Ignore rules loaded for this run.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Paired source fingerprint and Git HEAD.
 */
export async function createRepositorySourceSnapshot(
  cwd: string,
  openWikiIgnore: OpenWikiIgnore,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<RepositorySourceSnapshot> {
  if (!path.isAbsolute(cwd)) {
    throw new Error("Repository source fingerprint requires an absolute root.");
  }

  const [head, trackedOutput, untrackedOutput, statusOutput] =
    await Promise.all([
      readFingerprintHead(cwd),
      runFingerprintGit(cwd, ["ls-files", "--cached", "-z"]),
      runFingerprintGit(cwd, [
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
      ]),
      runFingerprintGit(cwd, [
        "status",
        "--porcelain=v1",
        "--untracked-files=all",
        "--no-renames",
        "-z",
      ]),
    ]);

  const trackedPaths = new Set(
    splitFingerprintNul(trackedOutput).map(assertFingerprintGitPath),
  );
  const candidatePaths = new Set([
    ...trackedPaths,
    ...splitFingerprintNul(untrackedOutput).map(assertFingerprintGitPath),
  ]);
  if (await fingerprintEntryExists(path.join(cwd, OPENWIKI_IGNORE_FILE))) {
    candidatePaths.add(OPENWIKI_IGNORE_FILE);
  }

  const visiblePaths = [...candidatePaths]
    .filter((candidate) =>
      isFingerprintSourcePath(candidate, openWikiIgnore, wikiPaths),
    )
    .sort(compareFingerprintStrings);
  const statusEntries = parseFingerprintStatus(statusOutput)
    .filter(({ path: candidate }) =>
      isFingerprintSourcePath(candidate, openWikiIgnore, wikiPaths),
    )
    .sort((left, right) =>
      compareFingerprintStrings(
        `${left.code}\u0000${left.path}`,
        `${right.code}\u0000${right.path}`,
      ),
    );

  const hash = createHash("sha256");
  updateFingerprintField(hash, "format", SOURCE_FINGERPRINT_VERSION);
  updateFingerprintField(hash, "head", head);
  for (const entry of statusEntries) {
    updateFingerprintField(hash, "status-code", entry.code);
    updateFingerprintField(hash, "status-path", entry.path);
  }
  const content = createHash("sha256");
  const addField = (label: string, value: string | Buffer) => {
    updateFingerprintField(hash, label, value);
    updateFingerprintField(content, label, value);
  };
  for (const sourcePath of visiblePaths) {
    await updateFingerprintSourceEntry(
      addField,
      cwd,
      sourcePath,
      trackedPaths.has(sourcePath),
    );
  }

  const fingerprint = `sha256:${hash.digest("hex")}`;
  return {
    fingerprint,
    contentFingerprint: content.digest("hex"),
    ...(head.startsWith("unborn:") ? {} : { gitHead: head }),
  };
}

/**
 * Hashes every model-visible repository source input for one semantic plan.
 *
 * @param cwd - Absolute Git repository root.
 * @param openWikiIgnore - Ignore rules loaded for this run.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns A versioned `sha256:` fingerprint.
 */
export async function createRepositorySourceFingerprint(
  cwd: string,
  openWikiIgnore: OpenWikiIgnore,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<string> {
  return (await createRepositorySourceSnapshot(cwd, openWikiIgnore, wikiPaths))
    .fingerprint;
}

/**
 * Resolves the current commit identity, including a stable unborn-branch form.
 */
async function readFingerprintHead(cwd: string): Promise<string> {
  try {
    const head = (
      await runFingerprintGit(cwd, ["rev-parse", "--verify", "HEAD"])
    ).trimEnd();
    if (!head) throw new Error("Git returned an empty HEAD.");
    return head;
  } catch (headError) {
    try {
      const symbolicHead = (
        await runFingerprintGit(cwd, ["symbolic-ref", "-q", "HEAD"])
      ).trimEnd();
      if (symbolicHead) return `unborn:${symbolicHead}`;
    } catch {
      // The original rev-parse failure is the actionable correctness error.
    }
    throw new Error("Unable to resolve repository HEAD for fingerprinting.", {
      cause: headError,
    });
  }
}

/**
 * Runs one bounded Git query required by source fingerprint construction.
 */
async function runFingerprintGit(
  cwd: string,
  args: readonly string[],
): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["--no-pager", ...args], {
      cwd,
      encoding: "utf8",
      maxBuffer: SOURCE_FINGERPRINT_MAX_BUFFER_BYTES,
    });
    return stdout;
  } catch (error) {
    throw new Error(
      `Git failed while creating the repository source fingerprint: git ${args.join(" ")}`,
      { cause: error },
    );
  }
}

/**
 * Decodes a complete NUL-terminated Git record stream without filename loss.
 */
function splitFingerprintNul(output: string): string[] {
  if (output.length === 0) return [];
  if (!output.endsWith("\u0000")) {
    throw new Error("Git returned non-NUL-terminated fingerprint output.");
  }
  return output.slice(0, -1).split("\u0000");
}

/**
 * Parses no-rename porcelain records into validated status/path pairs.
 */
function parseFingerprintStatus(output: string): SourceStatusEntry[] {
  return splitFingerprintNul(output).map((record) => {
    if (record.length < 4 || record[2] !== " ") {
      throw new Error("Git returned malformed porcelain status output.");
    }
    return {
      code: record.slice(0, 2),
      path: assertFingerprintGitPath(record.slice(3)),
    };
  });
}

/**
 * Validates and normalizes one repository-relative path emitted by Git.
 */
function assertFingerprintGitPath(value: string): string {
  if (!value || path.posix.isAbsolute(value)) {
    throw new Error(`Git returned an invalid repository path: ${value}`);
  }
  const normalized = path.posix.normalize(value);
  if (normalized === ".." || normalized.startsWith("../")) {
    throw new Error(`Git returned an escaping repository path: ${value}`);
  }
  return normalized;
}

/**
 * Selects model-visible source paths while always retaining `.openwikiignore`.
 */
function isFingerprintSourcePath(
  candidate: string,
  openWikiIgnore: OpenWikiIgnore,
  wikiPaths: RepositoryWikiPaths,
): boolean {
  if (candidate === OPENWIKI_IGNORE_FILE) return true;
  if (candidate === ".git" || candidate.startsWith(".git/")) return false;
  return (
    !isOpenWikiPath(candidate, wikiPaths) && !openWikiIgnore.ignores(candidate)
  );
}

/**
 * Tests whether a fingerprint candidate exists without following symlinks.
 */
async function fingerprintEntryExists(filePath: string): Promise<boolean> {
  try {
    await lstat(filePath);
    return true;
  } catch (error) {
    if (isFileNotFoundError(error)) return false;
    throw error;
  }
}

/**
 * Adds one source entry's path, kind, mode, and raw content to the hash.
 */
async function updateFingerprintSourceEntry(
  addField: (label: string, value: string | Buffer) => void,
  cwd: string,
  sourcePath: string,
  tracked: boolean,
): Promise<void> {
  const absoluteRoot = path.resolve(cwd);
  const absolutePath = path.resolve(absoluteRoot, sourcePath);
  if (!absolutePath.startsWith(`${absoluteRoot}${path.sep}`)) {
    throw new Error(
      `Source fingerprint path escaped the repository: ${sourcePath}`,
    );
  }

  addField("path", sourcePath);

  let stats: BigIntStats;
  try {
    stats = await lstat(absolutePath, { bigint: true });
  } catch (error) {
    if (tracked && isFileNotFoundError(error)) {
      addField("kind", "tracked-missing");
      return;
    }
    throw new Error(`Unable to inspect source path ${sourcePath}.`, {
      cause: error,
    });
  }

  if (stats.isFile()) {
    const file = await readFingerprintRegularFile(
      absolutePath,
      sourcePath,
      stats,
    );
    addField("executable", file.executable ? "yes" : "no");
    addField("kind", "file");
    addField("bytes", file.bytes);
    return;
  }

  addField("executable", (stats.mode & 0o111n) !== 0n ? "yes" : "no");
  if (stats.isSymbolicLink()) {
    addField("kind", "symlink");
    addField("target", await readlink(absolutePath, { encoding: "buffer" }));
    return;
  }
  if (stats.isDirectory()) {
    // A tracked gitlink is represented by its repository path, HEAD/index
    // status, and directory kind. Normal untracked directories are expanded by
    // git ls-files --others into their contained files.
    addField("kind", "directory");
    return;
  }
  throw new Error(`Unsupported source entry type at ${sourcePath}.`);
}

/**
 * Reads one regular source file through a verified, non-following descriptor.
 *
 * The descriptor identity must match the entry inspected by `lstat`. This
 * closes the check/read window even when the platform does not expose
 * `O_NOFOLLOW`: a replacement symlink may be opened, but its target bytes are
 * never read because its device/inode identity cannot match the inspected file.
 *
 * @param absolutePath - Absolute repository path selected for fingerprinting.
 * @param sourcePath - Repository-relative path used in bounded errors.
 * @param inspectedStats - Non-following metadata captured before opening.
 * @returns Raw bytes and executable state from the verified descriptor.
 */
async function readFingerprintRegularFile(
  absolutePath: string,
  sourcePath: string,
  inspectedStats: BigIntStats,
): Promise<{ bytes: Buffer; executable: boolean }> {
  let fileHandle;
  try {
    fileHandle = await open(absolutePath, getFingerprintFileOpenFlags());
  } catch (error) {
    throw new Error(`Unable to safely open source path ${sourcePath}.`, {
      cause: error,
    });
  }

  try {
    const openedStats = await fileHandle.stat({ bigint: true });
    if (!isSameFingerprintRegularFile(inspectedStats, openedStats)) {
      throw new Error(
        `Source path changed while fingerprinting ${sourcePath}.`,
      );
    }

    return {
      bytes: await fileHandle.readFile(),
      executable: (openedStats.mode & 0o111n) !== 0n,
    };
  } finally {
    await fileHandle.close();
  }
}

function isSameFingerprintRegularFile(
  inspectedStats: BigIntStats,
  openedStats: BigIntStats,
): boolean {
  if (!openedStats.isFile()) {
    return false;
  }

  if (process.platform !== "win32") {
    return (
      openedStats.dev === inspectedStats.dev &&
      openedStats.ino === inspectedStats.ino
    );
  }

  // Windows can report different dev/ino values for the same file depending on
  // which stat API produced them. Keep the same-file guard, but use metadata
  // that is stable across lstat() and FileHandle.stat() on that platform.
  // ctimeNs can change for the same file between those calls on Windows, so it
  // cannot participate in this fallback identity check.
  return (
    openedStats.size === inspectedStats.size &&
    openedStats.mtimeNs === inspectedStats.mtimeNs &&
    openedStats.birthtimeNs === inspectedStats.birthtimeNs
  );
}

/**
 * Builds read-only file flags that reject a final-component symlink when the
 * host platform supports that guarantee.
 *
 * @returns Numeric flags for opening a fingerprint source file.
 */
function getFingerprintFileOpenFlags(): number {
  return (
    fsConstants.O_RDONLY |
    (typeof fsConstants.O_NOFOLLOW === "number" ? fsConstants.O_NOFOLLOW : 0)
  );
}

/**
 * Appends one length-delimited field to the source fingerprint hash.
 */
function updateFingerprintField(
  hash: ReturnType<typeof createHash>,
  label: string,
  value: string | Buffer,
): void {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, "utf8");
  hash.update(label, "utf8");
  hash.update("\u0000");
  hash.update(String(bytes.length), "utf8");
  hash.update("\u0000");
  hash.update(bytes);
  hash.update("\u0000");
}

/**
 * Orders fingerprint strings by deterministic UTF-16 code-unit comparison.
 */
function compareFingerprintStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Reads prior run metadata if it exists and is structurally valid.
 */
async function readLastUpdate(
  cwd: string,
  outputMode: OpenWikiOutputMode,
  wikiPaths: RepositoryWikiPaths,
): Promise<UpdateMetadata | null> {
  const metadataFile = getMetadataFilePath(cwd, outputMode, wikiPaths);

  try {
    const rawMetadata = await readFile(metadataFile, "utf8");
    const parsedMetadata = JSON.parse(rawMetadata) as Partial<UpdateMetadata>;

    if (
      typeof parsedMetadata.updatedAt === "string" &&
      typeof parsedMetadata.command === "string" &&
      typeof parsedMetadata.model === "string"
    ) {
      return {
        updatedAt: parsedMetadata.updatedAt,
        command: parsedMetadata.command === "init" ? "init" : "update",
        gitHead:
          typeof parsedMetadata.gitHead === "string"
            ? parsedMetadata.gitHead
            : undefined,
        model: parsedMetadata.model,
        ...(typeof parsedMetadata.layoutFingerprint === "string"
          ? { layoutFingerprint: parsedMetadata.layoutFingerprint }
          : {}),
        // Metadata written before the status field existed is treated as
        // complete so upgrades do not force a spurious re-run.
        status:
          parsedMetadata.status === "interrupted" ? "interrupted" : "complete",
        language:
          typeof parsedMetadata.language === "string"
            ? parsedMetadata.language
            : undefined,
      };
    }

    return null;
  } catch (error) {
    if (isFileNotFoundError(error) || error instanceof SyntaxError) {
      return null;
    }

    throw error;
  }
}

/**
 * Recursively adds stable file paths and bytes to the OpenWiki content snapshot.
 */
async function addDirectoryToSnapshot(
  hash: ReturnType<typeof createHash>,
  directory: string,
  relativeDirectory: string,
): Promise<void> {
  let entries: Dirent[];

  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isExpectedSnapshotRaceError(error)) {
      hash.update("missing");
      return;
    }

    throw error;
  }

  for (const entry of entries.sort((left, right) =>
    left.name.localeCompare(right.name),
  )) {
    const entryPath = path.join(directory, entry.name);
    const relativePath = path.join(relativeDirectory, entry.name);

    if (isIgnoredSnapshotPath(relativePath)) {
      continue;
    }

    if (entry.isDirectory()) {
      hash.update(`dir:${relativePath}\0`);
      await addDirectoryToSnapshot(hash, entryPath, relativePath);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    const fileContent = await readSnapshotFile(entryPath);

    if (fileContent === null) {
      continue;
    }

    hash.update(`file:${relativePath}\0`);
    hash.update(fileContent);
    hash.update("\0");
  }
}

/**
 * Resolves the content tree included in a documentation snapshot.
 *
 * @param cwd - Absolute repository or local-wiki root.
 * @param outputMode - Current output target.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Absolute content root.
 */
function getWikiContentRoot(
  cwd: string,
  outputMode: OpenWikiOutputMode,
  wikiPaths: RepositoryWikiPaths,
): string {
  return outputMode === "local-wiki"
    ? cwd
    : path.join(cwd, wikiPaths.directory);
}

/**
 * Resolves the run-metadata file for the selected output layout.
 *
 * @param cwd - Absolute repository or local-wiki root.
 * @param outputMode - Current output target.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Absolute `.last-update.json` path.
 */
function getMetadataFilePath(
  cwd: string,
  outputMode: OpenWikiOutputMode,
  wikiPaths: RepositoryWikiPaths,
): string {
  return outputMode === "local-wiki"
    ? path.join(cwd, LOCAL_WIKI_METADATA_PATH)
    : path.join(cwd, wikiPaths.directory, LOCAL_WIKI_METADATA_PATH);
}

/**
 * Excludes OpenWiki-owned metadata from content snapshots.
 */
function isIgnoredSnapshotPath(relativePath: string): boolean {
  return (
    relativePath === LOCAL_WIKI_METADATA_PATH ||
    relativePath === REPOSITORY_RUN_STATE_BASENAME
  );
}

/**
 * Reads snapshot bytes while tolerating files that move mid-scan.
 */
async function readSnapshotFile(filePath: string): Promise<Buffer | null> {
  try {
    return await readFile(filePath);
  } catch (error) {
    if (isExpectedSnapshotRaceError(error)) {
      return null;
    }

    throw error;
  }
}

/**
 * Matches a full SHA-1 (40) or SHA-256 (64) Git object id.
 */
const GIT_OBJECT_ID_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

/**
 * Returns the current commit id, or undefined when HEAD does not name a commit
 * (for example a repository with no commits yet) or Git cannot be read.
 */
async function getGitHead(cwd: string): Promise<string | undefined> {
  // `runGit` merges stderr into its result, so a failed lookup would surface
  // git's error text as the "commit id". `--verify --quiet` prints nothing and
  // exits non-zero when HEAD is unborn; the id check rejects anything else.
  const [head] = await runGitLines(cwd, [
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD",
  ]);

  return head !== undefined && GIT_OBJECT_ID_PATTERN.test(head)
    ? head
    : undefined;
}

/**
 * Runs git commands without failing the whole run for normal git command errors.
 */
async function runGit(cwd: string, args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync(
      "git",
      ["--no-pager", ...args],
      {
        cwd,
        maxBuffer: 1024 * 1024,
      },
    );

    return [stdout.trim(), stderr.trim()].filter(Boolean).join("\n").trim();
  } catch (error) {
    if (isExecError(error)) {
      return [error.stdout?.trim(), error.stderr?.trim()]
        .filter(Boolean)
        .join("\n")
        .trim();
    }

    throw error;
  }
}

/**
 * Matches the two-character status field `git status --short` puts in front of
 * each path. The field is only one character wide on the first line of a
 * trimmed run, because `runGit` strips the leading space of an unstaged-only
 * status such as " M openwiki/.last-update.json".
 */
const GIT_STATUS_LINE_PATTERN = /^[ !?ACDMRTU]{1,2} (.+)$/u;

/**
 * Determines whether one Git status line names generated lifecycle metadata.
 *
 * @param line - One short-status output line.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Whether the line can be ignored for update no-op detection.
 */
function isUpdateMetadataStatusLine(
  line: string,
  wikiPaths: RepositoryWikiPaths,
): boolean {
  const statusPath = (GIT_STATUS_LINE_PATTERN.exec(line)?.[1] ?? line).trim();
  const normalizedPath = statusPath.replace(/\\/gu, "/");

  return [
    `${wikiPaths.directory}/${REPOSITORY_PAGE_MANIFEST_BASENAME}`,
    `${wikiPaths.directory}/${LOCAL_WIKI_METADATA_PATH}`,
  ].some(
    (metadataPath) =>
      normalizedPath === metadataPath ||
      normalizedPath.endsWith(` -> ${metadataPath}`),
  );
}

/**
 * Returns whether recorded baselines name commits this clone can read.
 *
 * Checks all candidates in one `git cat-file --batch-check` process.
 *
 * @param cwd - Repository root.
 * @param gitHeads - Candidate baseline commit ids.
 * @returns Set containing the readable full commit ids.
 */
export async function getReadableGitCommits(
  cwd: string,
  gitHeads: readonly string[],
): Promise<Set<string>> {
  const validHeads = [
    ...new Set(
      gitHeads.filter((head) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(head)),
    ),
  ];
  if (validHeads.length === 0) return new Set();

  return new Promise<Set<string>>((resolve) => {
    try {
      const child = spawn("git", ["--no-pager", "cat-file", "--batch-check"], {
        cwd,
        stdio: ["pipe", "pipe", "ignore"],
      });
      const chunks: Buffer[] = [];
      child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
      child.on("error", () => resolve(new Set()));
      child.on("close", (code) => {
        if (code !== 0) {
          resolve(new Set());
          return;
        }
        const readable = new Set<string>();
        const lines = Buffer.concat(chunks).toString("utf8").split("\n");
        for (let i = 0; i < validHeads.length && i < lines.length; i++) {
          const line = lines[i]?.trim();
          const head = validHeads[i];
          if (line && head && /\scommit\s+\d+$/u.test(line)) {
            readable.add(head);
          }
        }
        resolve(readable);
      });
      child.stdin.end(validHeads.map((head) => `${head}^{commit}\n`).join(""));
    } catch {
      resolve(new Set());
    }
  });
}

/**
 * Returns whether a recorded baseline names a commit this clone can read.
 *
 * A shallow clone or rewritten history can leave a page's recorded baseline
 * missing, and a missing baseline makes its changed paths unknowable. Callers
 * that make lifecycle decisions from changed paths must check this first,
 * because `getRepositoryChangedPaths` treats unreadable history as "no paths".
 *
 * @param cwd - Repository root.
 * @param gitHead - Recorded baseline commit id.
 * @returns True only for a full commit id whose commit object is present.
 */
export async function isReadableGitCommit(
  cwd: string,
  gitHead: string,
): Promise<boolean> {
  const readable = await getReadableGitCommits(cwd, [gitHead]);
  return readable.has(gitHead);
}

/**
 * Returns uncommitted (staged, unstaged, and untracked) repository paths.
 *
 * @param cwd - Repository root.
 * @returns List of normalized uncommitted paths.
 */
export async function getRepositoryUncommittedPaths(
  cwd: string,
): Promise<string[]> {
  const paths = new Set<string>();

  // Staged + unstaged tracked changes relative to HEAD.
  for (const candidate of await runGitLines(cwd, [
    "diff",
    "--name-only",
    "HEAD",
  ])) {
    paths.add(normalizeGitPath(candidate));
  }

  // Untracked files.
  for (const candidate of await runGitLines(cwd, [
    "ls-files",
    "--others",
    "--exclude-standard",
  ])) {
    paths.add(normalizeGitPath(candidate));
  }

  return [...paths].filter(Boolean);
}

/**
 * Returns best-effort repository-relative paths for planner context.
 *
 * Unlike the source fingerprint, history lookup failures intentionally produce
 * an empty list and do not weaken lifecycle correctness.
 *
 * @param cwd - Absolute Git repository root.
 * @param openWikiIgnore - Ignore rules loaded for this run.
 * @param baseGitHead - Optional historical baseline for committed changes.
 * @param wikiPaths - Actual repository wiki path policy.
 * @param uncommittedPaths - Uncommitted paths already read for this run.
 * @returns Visible repository paths that changed after the baseline.
 */
export async function getRepositoryChangedPaths(
  cwd: string,
  openWikiIgnore: OpenWikiIgnore,
  baseGitHead?: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
  uncommittedPaths?: readonly string[],
): Promise<string[]> {
  const paths = new Set<string>();

  if (baseGitHead) {
    for (const candidate of await runGitLines(cwd, [
      "diff",
      "--name-only",
      `${baseGitHead}..HEAD`,
    ])) {
      paths.add(normalizeGitPath(candidate));
    }
  }

  const uncommitted =
    uncommittedPaths ?? (await getRepositoryUncommittedPaths(cwd));
  for (const candidate of uncommitted) {
    paths.add(candidate);
  }

  return [...paths]
    .filter(Boolean)
    .filter((candidate) => !isOpenWikiPath(candidate, wikiPaths))
    .filter((candidate) => !openWikiIgnore.ignores(candidate))
    .sort(compareFingerprintStrings);
}

/**
 * One commit message offered to the update planner as a hint.
 */
export interface RepositoryCommitContext {
  /**
   * Full commit object name.
   */
  sha: string;

  /**
   * Single-line subject, truncated.
   */
  subject: string;

  /**
   * Message body, truncated; empty when the commit has none.
   */
  body: string;
}

const COMMIT_CONTEXT_MAX_COMMITS = 20;
const COMMIT_CONTEXT_MAX_SUBJECT_CHARS = 200;
const COMMIT_CONTEXT_MAX_BODY_CHARS = 400;
const COMMIT_CONTEXT_MAX_TOTAL_CHARS = 6000;

/**
 * Returns the newest commit messages after a baseline for planner context.
 *
 * The list is empty without a baseline, while `.openwikiignore` is active
 * (messages can describe ignored paths), or when the history lookup fails.
 *
 * @param cwd - Absolute repository root.
 * @param openWikiIgnore - Active repository read boundary.
 * @param baseGitHead - Readable baseline commit, if any.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns At most 20 commits, newest first, within a fixed character budget.
 */
export async function getRepositoryCommitContext(
  cwd: string,
  openWikiIgnore: OpenWikiIgnore,
  baseGitHead?: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_AGENT_WIKI_PATHS,
): Promise<RepositoryCommitContext[]> {
  if (!baseGitHead || openWikiIgnore.isActive) return [];

  let stdout: string;
  try {
    // -z ends each commit with NUL, which a commit message cannot contain, and
    // %s is always one line, so the sha/subject/body split cannot be forged.
    ({ stdout } = await execFileAsync(
      "git",
      [
        "--no-pager",
        "log",
        "-z",
        "--no-merges",
        "--no-show-signature",
        `--max-count=${COMMIT_CONTEXT_MAX_COMMITS}`,
        "--format=%H%n%s%n%b",
        `${baseGitHead}..HEAD`,
        // Generated wiki commits are not source intent and would use up the cap.
        "--",
        ".",
        `:(exclude)${wikiPaths.directory}`,
      ],
      { cwd, maxBuffer: 4 * 1024 * 1024 },
    ));
  } catch {
    // Commit text is planner assistance, like changed paths.
    return [];
  }

  const commits: RepositoryCommitContext[] = [];
  let remaining = COMMIT_CONTEXT_MAX_TOTAL_CHARS;
  for (const record of stdout.split("\0")) {
    if (remaining <= 0) break;
    const [sha = "", subject = "", ...bodyLines] = record.trim().split("\n");
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(sha.trim())) continue;
    const cleanSubject = truncateCodePoints(
      stripControlCharacters(subject).trim(),
      Math.min(COMMIT_CONTEXT_MAX_SUBJECT_CHARS, remaining),
    );
    remaining -= cleanSubject.length;
    const body = truncateCodePoints(
      stripControlCharacters(bodyLines.join("\n"))
        .replace(/\n{3,}/gu, "\n\n")
        .trim(),
      Math.min(COMMIT_CONTEXT_MAX_BODY_CHARS, Math.max(remaining, 0)),
    );
    remaining -= body.length;
    commits.push({ sha: sha.trim(), subject: cleanSubject, body });
  }
  return commits;
}

/**
 * Removes control characters from commit text, keeping tab and newline.
 *
 * @param value - Raw commit subject or body.
 * @returns Text without the rest of C0, DEL and C1.
 */
function stripControlCharacters(value: string): string {
  return (
    value
      .replace(/\r/gu, "")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, "")
  );
}

/**
 * Truncates text without splitting a surrogate pair.
 *
 * @param value - Text to shorten.
 * @param limit - Most code points to keep.
 * @returns The text, with an ellipsis when it was shortened.
 */
function truncateCodePoints(value: string, limit: number): string {
  const points = Array.from(value);
  return points.length <= limit ? value : `${points.slice(0, limit).join("")}…`;
}

/**
 * Runs a best-effort Git query and returns its non-empty output lines.
 */
async function runGitLines(cwd: string, args: string[]): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync("git", ["--no-pager", ...args], {
      cwd,
      maxBuffer: 1024 * 1024,
    });
    return stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    // Changed-path context is planner assistance, not a correctness boundary.
    // Claims preflight and the planner still run when history cannot be read.
    return [];
  }
}

async function getChangedPathsSinceLastUpdate(
  cwd: string,
  gitHead: string,
): Promise<string[]> {
  const diff = await runGit(cwd, ["diff", "--name-only", `${gitHead}..HEAD`]);

  return diff
    .split("\n")
    .map((line) => normalizeGitPath(line))
    .filter(Boolean);
}

/**
 * Determines whether a repository-relative path belongs to the generated wiki.
 *
 * @param changedPath - Repository-relative changed path.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Whether the path is the wiki root or one of its descendants.
 */
function isOpenWikiPath(
  changedPath: string,
  wikiPaths: RepositoryWikiPaths,
): boolean {
  return (
    changedPath === wikiPaths.directory ||
    changedPath.startsWith(`${wikiPaths.directory}/`)
  );
}

function normalizeGitPath(value: string): string {
  return value.trim().replace(/\\/gu, "/");
}

/**
 * Whether a single line of git output names at least one ignored path.
 */
function lineReferencesIgnoredPath(
  line: string,
  openWikiIgnore: OpenWikiIgnore,
): boolean {
  return extractGitPaths(line).some((changedPath) =>
    openWikiIgnore.ignores(changedPath),
  );
}

/**
 * Pulls the file path(s) out of one line of `git status --short` or
 * `--name-status` output.
 *
 * Handles both the two-column short-status format and the letter-prefixed
 * name-status format, and returns an empty array for lines that carry no path
 * (such as `--oneline` commit headers). Rename lines yield both the old and new
 * paths so that either side matching a rule excludes the line.
 */
function extractGitPaths(line: string): string[] {
  const shortStatusMatch = /^(?:[ MARCUD?!]{2})\s+(.+)$/u.exec(line);
  const nameStatusMatch = /^(?:[ACDMRTUXB]\d*)\s+(.+)$/u.exec(line.trim());
  const pathsText = shortStatusMatch?.[1] ?? nameStatusMatch?.[1];

  if (!pathsText) {
    return [];
  }

  return splitGitPaths(pathsText).map(normalizeGitPath).filter(Boolean);
}

/**
 * Splits the path portion of a git line into individual paths.
 *
 * `--name-status` separates a rename's source and target with a tab, while
 * `git status --short` uses ` -> `; a plain single path is returned as-is.
 */
function splitGitPaths(pathsText: string): string[] {
  if (pathsText.includes("\t")) {
    return pathsText.split("\t");
  }

  if (pathsText.includes(" -> ")) {
    return pathsText.split(" -> ");
  }

  return [pathsText];
}

function isExecError(
  error: unknown,
): error is Error & { stdout?: string; stderr?: string } {
  return error instanceof Error && ("stdout" in error || "stderr" in error);
}
