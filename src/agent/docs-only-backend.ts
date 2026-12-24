import { lstat, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import {
  LocalShellBackend,
  type DeleteResult,
  type EditResult,
  type ExecuteResponse,
  type FileDownloadResponse,
  type FileInfo,
  type FileUploadResponse,
  type GlobResult,
  type GrepResult,
  type LocalShellBackendOptions,
  type LsResult,
  type ReadRawResult,
  type ReadResult,
  type WriteResult,
} from "deepagents";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  RepositoryWikiPaths,
} from "../repository-wiki/paths.js";
import { OPENWIKI_IGNORE_FILE, OpenWikiIgnore } from "./openwiki-ignore.js";
import type { OpenWikiOutputMode } from "./types.js";

/**
 * ToolMessage metadata key under which a successful mutation records the path it wrote.
 */
export const MUTATION_PATH_METADATA_KEY = "openwikiMutationPath";

/**
 * Options for {@link OpenWikiLocalShellBackend}, extending the deepagents shell backend options.
 */
type OpenWikiBackendOptions = LocalShellBackendOptions & {
  /**
   * Confine writes to the configured repository wiki tree; always enforced in
   * repository mode.
   *
   * @default true in repository mode
   */
  docsOnly?: boolean;

  /**
   * Rules that exclude paths from all agent filesystem/shell access.
   *
   * @default an inactive ruleset (no exclusions)
   */
  openWikiIgnore?: OpenWikiIgnore;

  /**
   * The doc-generation output target, which relaxes the docs-only write check
   * for `local-wiki` runs.
   *
   * @default "repository"
   */
  outputMode?: OpenWikiOutputMode;

  /**
   * Actual repository wiki path policy used for confinement and Claims hiding.
   *
   * @default the implicit `openwiki/` policy
   */
  wikiPaths?: RepositoryWikiPaths;

  /**
   * Exact generated pages this backend may mutate in repository docs-only mode.
   *
   * `undefined` preserves the existing repository writer behavior. An empty
   * array creates a read-only generated-docs backend.
   */
  writableWikiPages?: readonly string[];
};

/**
 * Shell commands the agent may run.
 *
 * This is a deliberate allowlist, not a denylist. `LocalShellBackend` runs
 * commands directly on the host, so its `rootDir` and `virtualMode` options do
 * not confine shell execution. We cannot statically prove an arbitrary shell
 * command is workspace-safe (variable expansion, command substitution,
 * `find -exec`, `cd` + relative paths, and so on all defeat naive command
 * scanning). Permit only the few commands that the agent workflow needs and
 * that cannot read outside the workspace. Each entry is fully anchored
 * (`^...$`) so it cannot be prefixed or chained with a second command.
 * Discovery and reads must instead go through the gated filesystem tools. See
 * {@link isAllowedShellCommand}.
 */
const allowedShellCommands = [
  /^pwd$/u,
  /^git[ \t]+(?:--no-pager[ \t]+)?rev-parse[ \t]+HEAD$/u,
];

/**
 * Determine whether a glob attempts unbounded discovery from the repository
 * root. OpenWiki prompts already prohibit this shape because it is expensive;
 * rejecting it in the backend also avoids upstream traversal of a worktree's
 * file-backed `.git` pointer as though it were a directory.
 *
 * @param pattern - Glob pattern supplied by the agent.
 * @param searchPath - Optional virtual search root.
 *
 * @returns Whether the request is an unbounded repository-root glob.
 */
function isBroadRootGlob(pattern: string, searchPath?: string): boolean {
  const searchesRoot =
    searchPath === undefined || searchPath === "" || searchPath === "/";
  const normalizedPattern = pattern.replace(/^\/+|\/+$/gu, "");

  return searchesRoot && ["**", "**/*", "**/**"].includes(normalizedPattern);
}

/**
 * Determine whether a glob explicitly targets Git's private metadata.
 *
 * @param pattern - Glob pattern supplied by the agent.
 * @param searchPath - Optional virtual search root.
 *
 * @returns Whether either input names a `.git` path component.
 */
function targetsGitMetadata(pattern: string, searchPath?: string): boolean {
  return [pattern, searchPath ?? ""].some((value) =>
    /(?:^|[\\/])\.git(?:[\\/]|$)/u.test(value),
  );
}

/**
 * Recognize the upstream worktree failure raised when a glob tries to scan the
 * file-backed `.git` pointer as a directory.
 *
 * @param error - Unknown failure raised by the underlying shell backend.
 *
 * @returns Whether the error is the specific recoverable worktree mismatch.
 */
function isWorktreeGitScandirError(error: unknown): boolean {
  const candidate = error as NodeJS.ErrnoException;

  return (
    candidate?.code === "ENOTDIR" &&
    typeof candidate.path === "string" &&
    /(?:^|[\\/])\.git$/u.test(candidate.path)
  );
}

const MAX_GLOB_RETRIES = 64;

/** Split one comma group without expanding the rest of the glob. */
function* globAlternatives(pattern: string): Generator<string> {
  let depth = 0;
  let start = 0;
  let inClass = false;
  const commas: number[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === "\\") {
      i++;
      continue;
    }
    if (char === "[") inClass = true;
    if (char === "]") inClass = false;
    if (inClass) continue;

    if (char === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (char === "," && depth === 1) {
      commas.push(i);
    } else if (char === "}" && depth > 0) {
      depth--;
      if (depth === 0 && commas.length) {
        const prefix = pattern.slice(0, start);
        const suffix = pattern.slice(i + 1);
        commas.push(i);
        for (const end of commas) {
          yield prefix + pattern.slice(start + 1, end) + suffix;
          start = end;
        }
        return;
      }
    }
  }
}

/**
 * Determines whether a shell command explicitly references repository Claims state.
 *
 * This is defense in depth for state already hidden from filesystem discovery,
 * not a general-purpose shell parser.
 *
 * @param command - Shell command requested by the model.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Whether the command names the OpenWiki Claims directory.
 */
function referencesClaimsState(
  command: string,
  wikiPaths: RepositoryWikiPaths,
): boolean {
  const normalized = command.replaceAll("\\", "/").toLowerCase();
  return normalized.includes(`${wikiPaths.directory.toLowerCase()}/.claims`);
}

/**
 * Process-local serialization of file operations, keyed by host path.
 *
 * LangChain runs every tool call of one model turn concurrently, and the
 * upstream filesystem backend neither locks nor writes atomically: `write`
 * truncates before writing and `edit` is a read-modify-write. Overlapping
 * operations on one page can leave a stale tail, drop an edit, or let a read
 * see the page empty between truncate and write. The queue is module-level
 * because page workers and the code-owned lifecycle each build their own
 * backend over the same files.
 */
const pathOperations = new Map<string, Promise<void>>();

/**
 * Runs one file operation after every earlier operation on the same file.
 *
 * Callers must call this before their first `await` so operations issued
 * together run in the order they were issued.
 *
 * @param rootDir - Absolute backend root the virtual path resolves under.
 * @param filePath - Virtual path the operation reads or writes.
 * @param operation - File operation to run once it holds the file.
 * @returns The operation's result.
 */
async function withPathOperation<T>(
  rootDir: string,
  filePath: string,
  operation: () => Promise<T>,
): Promise<T> {
  const hostPath = path.join(rootDir, normalizeVirtualPath(filePath));
  const previous = pathOperations.get(hostPath) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  pathOperations.set(hostPath, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (pathOperations.get(hostPath) === current) {
      pathOperations.delete(hostPath);
    }
  }
}

/**
 * Filesystem/shell backend that enforces OpenWiki's access boundaries for the
 * doc-generation agent.
 *
 * It wraps the deepagents `LocalShellBackend` and layers on five independent
 * constraints:
 *
 * 1. Shell confinement: shell `execute` is restricted to a small allowlist because
 *    the upstream local shell backend otherwise runs commands directly on the host.
 * 2. `.openwikiignore` exclusion: reads/writes/edits of an ignored path are hard
 *    denied with an error; discovery tools (`ls`/`glob`/`grep`) silently drop
 *    ignored entries; and uploads/downloads reject ignored paths.
 * 3. Docs-only confinement (`docsOnly`): in repository mode, writes are limited
 *    to the configured wiki tree via {@link isOpenWikiDocsPath}.
 * 4. Claims ownership: repository `.claims` sidecars are hidden from generic
 *    tools and may only be accessed by OpenWiki's direct persistence layer.
 * 5. Personal mode: shell execution is always denied, including delegated calls.
 *
 * These boundaries constrain an agent that may be prompt-injected via
 * untrusted repository content, so path checks canonicalize before matching.
 *
 * Reads and mutations of one file are also serialized across every instance,
 * so concurrent tool calls on a page apply in order (see
 * {@link withPathOperation}).
 */
export class OpenWikiLocalShellBackend extends LocalShellBackend {
  /**
   * Whether writes are confined to the configured wiki tree (repository mode).
   */
  private readonly docsOnly: boolean;

  /**
   * The active `.openwikiignore` ruleset gating every path this backend touches.
   */
  private readonly openWikiIgnore: OpenWikiIgnore;

  /**
   * The doc-generation output target; `local-wiki` relaxes the docs-only write check.
   */
  private readonly outputMode: OpenWikiOutputMode;

  /**
   * Actual repository wiki path policy for confinement and reserved state.
   */
  private readonly wikiPaths: RepositoryWikiPaths;

  /**
   * Canonical generated pages this worker may mutate, when explicitly scoped.
   */
  private readonly writableWikiPages?: ReadonlySet<string>;

  /**
   * Creates a local backend with repository wiki confinement when requested.
   */
  constructor(options: OpenWikiBackendOptions) {
    super(options);
    this.openWikiIgnore = options.openWikiIgnore ?? new OpenWikiIgnore([]);
    this.outputMode = options.outputMode ?? "repository";
    this.docsOnly =
      this.outputMode === "repository" || options.docsOnly === true;
    this.wikiPaths =
      options.wikiPaths ??
      new RepositoryWikiPaths(DEFAULT_REPOSITORY_WIKI_DIRECTORY);
    this.writableWikiPages = options.writableWikiPages
      ? new Set(options.writableWikiPages.map(normalizeVirtualPath))
      : undefined;
  }

  /**
   * Read a file, hard-denying the read if the path is excluded by `.openwikiignore`.
   */
  override async read(
    filePath: string,
    offset?: number,
    limit?: number,
  ): Promise<ReadResult> {
    const error =
      this.getIgnoredPathError(filePath) ??
      this.getClaimsOwnershipError(filePath);

    if (error) {
      return { error };
    }

    return withPathOperation(this.cwd, filePath, () =>
      super.read(filePath, offset, limit),
    );
  }

  /**
   * Read raw bytes, hard-denying the read if the path is excluded by `.openwikiignore`.
   */
  override async readRaw(filePath: string): Promise<ReadRawResult> {
    const error =
      this.getIgnoredPathError(filePath) ??
      this.getClaimsOwnershipError(filePath);

    if (error) {
      return { error };
    }

    return withPathOperation(this.cwd, filePath, () => super.readRaw(filePath));
  }

  /**
   * Write a file, denying if the path is excluded by `.openwikiignore` or falls
   * outside the docs tree in docs-only mode. On success, records the mutated
   * path in the result metadata for the validator.
   */
  override async write(
    filePath: string,
    content: string,
  ): Promise<WriteResult> {
    const normalizedPath = normalizeVirtualPath(filePath);
    const error =
      this.getIgnoredPathError(filePath) ??
      this.getClaimsOwnershipError(filePath) ??
      this.getDocsOnlyWriteError(filePath);

    if (error) {
      return { error };
    }

    return withPathOperation(this.cwd, normalizedPath, async () => {
      const realPathError = await this.getRealPathWriteError(filePath, true);
      if (realPathError) {
        return { error: realPathError };
      }
      return markMutation(
        await super.write(normalizedPath, content),
        normalizedPath,
      );
    });
  }

  /**
   * Edit a file in place, applying the same `.openwikiignore` and docs-only
   * checks as {@link write} and recording the mutated path on success.
   */
  override async edit(
    filePath: string,
    oldString: string,
    newString: string,
    replaceAll?: boolean,
  ): Promise<EditResult> {
    const normalizedPath = normalizeVirtualPath(filePath);
    const error =
      this.getIgnoredPathError(filePath) ??
      this.getClaimsOwnershipError(filePath) ??
      this.getDocsOnlyWriteError(filePath);

    if (error) {
      return { error };
    }

    return withPathOperation(this.cwd, normalizedPath, async () => {
      const realPathError = await this.getRealPathWriteError(filePath, true);
      if (realPathError) {
        return { error: realPathError };
      }
      return markMutation(
        await super.edit(normalizedPath, oldString, newString, replaceAll),
        normalizedPath,
      );
    });
  }

  /**
   * Deletes a generated file while enforcing ignore, ownership, and docs-only rules.
   *
   * @param filePath - Virtual file path to delete.
   * @returns Backend deletion result with mutation metadata on success.
   */
  override async delete(filePath: string): Promise<DeleteResult> {
    const normalizedPath = normalizeVirtualPath(filePath);
    const error =
      this.getIgnoredPathError(filePath) ??
      this.getClaimsOwnershipError(filePath) ??
      this.getDocsOnlyWriteError(filePath);
    if (error) {
      return { error };
    }
    return withPathOperation(this.cwd, normalizedPath, async () => {
      // Delete removes a symlink leaf without following it, so only the
      // directory holding the entry must really be inside the docs tree.
      const realPathError = await this.getRealPathWriteError(filePath, false);
      if (realPathError) {
        return { error: realPathError };
      }
      return markMutation(await super.delete(normalizedPath), normalizedPath);
    });
  }

  /**
   * List a directory, denying if the directory itself is excluded and otherwise
   * filtering out any ignored entries so they never surface to the agent.
   */
  override async ls(dirPath: string): Promise<LsResult> {
    const error =
      this.getIgnoredPathError(dirPath, true) ??
      this.getClaimsOwnershipError(dirPath);

    if (error) {
      return { error };
    }

    const result = await super.ls(dirPath);

    return {
      ...result,
      files: result.files?.filter(
        (file) =>
          !this.openWikiIgnore.ignores(file.path, file.is_dir === true) &&
          !this.isClaimsPath(file.path),
      ),
    };
  }

  /**
   * Search file contents, short-circuiting to no matches if the search root is
   * an ignored directory and filtering out matches under any ignored path.
   */
  override async grep(
    pattern: string,
    dirPath?: string | null,
    glob?: string | null,
  ): Promise<GrepResult> {
    if (
      dirPath &&
      (this.openWikiIgnore.ignores(dirPath, true) || this.isClaimsPath(dirPath))
    ) {
      return { matches: [] };
    }

    const result = await super.grep(pattern, dirPath ?? undefined, glob);

    return {
      ...result,
      matches: result.matches?.filter(
        (match) =>
          !this.openWikiIgnore.ignores(match.path) &&
          !this.isClaimsPath(match.path),
      ),
    };
  }

  /**
   * Expand a glob, short-circuiting to no results if the search root is an
   * ignored directory and filtering out any ignored files from the results.
   */
  override async glob(
    pattern: string,
    searchPath?: string,
  ): Promise<GlobResult> {
    const patterns = new Set([pattern]);
    const files = new Map<string, FileInfo>();
    let truncated = false;
    for (const candidate of patterns) {
      const match = await this.globOnce(candidate, searchPath);
      if (!match) {
        for (const alternative of globAlternatives(candidate)) {
          patterns.add(alternative);
          if (
            patterns.size > MAX_GLOB_RETRIES + 1 ||
            !alternative ||
            /^\/?!/u.test(alternative)
          ) {
            return {
              error:
                "Could not isolate glob alternatives. Retry with separate searches.",
            };
          }
        }
        continue;
      }
      if (candidate === pattern || match.error) return match;
      for (const file of match.files ?? []) files.set(file.path, file);
      truncated ||= match.truncated === true;
    }
    return {
      files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)),
      ...(truncated && { truncated }),
    };
  }

  /** Only a non-directory prefix needs another attempt with separate alternatives. */
  private async globOnce(
    pattern: string,
    searchPath?: string,
  ): Promise<GlobResult | undefined> {
    if (isBroadRootGlob(pattern, searchPath)) {
      return {
        error:
          "Unbounded root globbing is disabled. Use ls at the repository root, then targeted glob or grep calls by directory and extension.",
      };
    }

    if (targetsGitMetadata(pattern, searchPath)) {
      return {
        error:
          "Git metadata is private repository state and is unavailable to glob. Use `git rev-parse HEAD` when the current commit is needed.",
      };
    }

    if (searchPath && this.isClaimsPath(searchPath)) {
      return { files: [] };
    }

    if (searchPath && this.openWikiIgnore.ignores(searchPath, true)) {
      return { files: [] };
    }

    let result: GlobResult;

    try {
      result = await super.glob(pattern, searchPath);
    } catch (error) {
      if (isWorktreeGitScandirError(error)) {
        return {
          error:
            "Glob could not traverse this Git worktree safely. Use ls at the repository root, then search a specific source directory.",
        };
      }

      if ((error as NodeJS.ErrnoException)?.code === "ENOTDIR") {
        return undefined;
      }

      throw error;
    }

    return {
      ...result,
      files: result.files?.filter(
        (file) =>
          !this.openWikiIgnore.ignores(file.path, file.is_dir === true) &&
          !this.isClaimsDiscoveryPath(file.path, searchPath),
      ),
    };
  }

  /**
   * Upload files, returning `permission_denied` for any path that is excluded by
   * `.openwikiignore` or (in docs-only mode) falls outside the configured wiki tree,
   * while still uploading the allowed ones. As a write path, this enforces the
   * same docs-only confinement as {@link write}/{@link edit}. Results are
   * returned in the original input order.
   */
  override async uploadFiles(
    files: Array<[string, Uint8Array]>,
  ): Promise<FileUploadResponse[]> {
    const blocked = await Promise.all(
      files.map(([filePath]) => this.isWriteBlocked(filePath)),
    );
    const allowedFiles = files.filter((_, index) => !blocked[index]);

    if (allowedFiles.length === files.length) {
      return super.uploadFiles(files);
    }

    const allowedResults = await super.uploadFiles(allowedFiles);
    const resultsByPath = new Map(
      allowedResults.map((result) => [result.path, result]),
    );

    return files.map(([filePath], index) => {
      if (blocked[index]) {
        return { error: "permission_denied", path: filePath };
      }

      return (
        resultsByPath.get(filePath) ?? { error: "invalid_path", path: filePath }
      );
    });
  }

  /**
   * Download files, returning `permission_denied` for any ignored path while
   * still downloading the allowed ones. Results preserve the input order.
   */
  override async downloadFiles(
    paths: string[],
  ): Promise<FileDownloadResponse[]> {
    const allowedPaths = paths.filter(
      (filePath) =>
        !this.openWikiIgnore.ignores(filePath) && !this.isClaimsPath(filePath),
    );

    if (allowedPaths.length === paths.length) {
      return super.downloadFiles(paths);
    }

    const allowedResults = await super.downloadFiles(allowedPaths);
    const resultsByPath = new Map(
      allowedResults.map((result) => [result.path, result]),
    );

    return paths.map((filePath) => {
      if (
        this.openWikiIgnore.ignores(filePath) ||
        this.isClaimsPath(filePath)
      ) {
        return { content: null, error: "permission_denied", path: filePath };
      }

      return (
        resultsByPath.get(filePath) ?? {
          content: null,
          error: "invalid_path",
          path: filePath,
        }
      );
    });
  }

  /**
   * Refuse shell execution in personal mode. Repository runs allow only narrow
   * maintenance commands because the underlying backend executes on the host.
   */
  override async execute(command: string): Promise<ExecuteResponse> {
    // Personal agents consume untrusted connector content, including during
    // unattended ingestion. Enforce this at the backend as well as the tool
    // surface so delegated or stale tool calls cannot reach the host shell.
    if (this.outputMode === "local-wiki") {
      return {
        exitCode: 1,
        output:
          "Shell execution is disabled in personal mode. Use wiki filesystem tools and openwiki_read_raw_item for connector evidence.",
        truncated: false,
      };
    }

    if (
      this.outputMode === "repository" &&
      referencesClaimsState(command, this.wikiPaths)
    ) {
      return {
        exitCode: 1,
        output:
          "OpenWiki Claims state is implementation-owned and unavailable to shell execute.",
        truncated: false,
      };
    }

    if (!isAllowedShellCommand(command)) {
      return {
        exitCode: 1,
        output: `Shell execute is restricted because it cannot be confined to the OpenWiki workspace. Use the file tools instead (read_file, ls, glob, grep).${this.openWikiIgnore.isActive ? ` ${OPENWIKI_IGNORE_FILE} rules also remain enforced there.` : ""}`,
        truncated: false,
      };
    }

    return super.execute(command);
  }

  /**
   * Return a refusal message when a write escapes the docs tree in docs-only
   * mode, or `null` if the write is allowed. Always allows in `local-wiki` mode
   * or when the path is under the configured repository wiki root.
   */
  private getDocsOnlyWriteError(filePath: string): string | null {
    if (!this.docsOnly || this.outputMode === "local-wiki") {
      return null;
    }

    if (!isOpenWikiDocsPath(filePath, this.wikiPaths)) {
      return `OpenWiki repository runs may only write under ${this.wikiPaths.canonicalRoot}/. Refused path: ${filePath}`;
    }

    if (
      this.writableWikiPages !== undefined &&
      !this.writableWikiPages.has(normalizeVirtualPath(filePath))
    ) {
      return `This OpenWiki worker may not modify ${filePath}.`;
    }

    return null;
  }

  /**
   * Re-applies the docs-only write boundary to the path an operation would
   * really touch. {@link getDocsOnlyWriteError} is lexical, and the upstream
   * backend only confines real paths to the repository root, so a committed
   * symlink below `openwiki/` (or `openwiki/` itself being one) could otherwise
   * redirect a mutation to `.git/config`, Git objects, or workflow files.
   * Hard-linked files are refused too, because writing one changes every name
   * that shares its contents.
   *
   * @param filePath - Virtual path requested by the agent.
   * @param followLeaf - Whether the operation follows a symlink leaf; delete
   *   removes the link itself, so only its parent directory is resolved.
   * @returns Refusal message, or `null` when the real path is allowed.
   */
  private async getRealPathWriteError(
    filePath: string,
    followLeaf: boolean,
  ): Promise<string | null> {
    if (!this.docsOnly || this.outputMode === "local-wiki") {
      return null;
    }

    const refusal = `OpenWiki repository runs may only write under ${this.wikiPaths.canonicalRoot}/. Refused path: ${filePath}`;
    const virtualPath = normalizeVirtualPath(filePath);
    let realRoot: string;
    let realHostPath: string;
    try {
      realRoot = await realpath(this.cwd);
      realHostPath = followLeaf
        ? await resolveHostRealPath(path.join(this.cwd, virtualPath))
        : path.join(
            await resolveHostRealPath(
              path.join(this.cwd, path.posix.dirname(virtualPath)),
            ),
            path.posix.basename(virtualPath),
          );
    } catch {
      return refusal;
    }

    const relative = path.relative(realRoot, realHostPath);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      return refusal;
    }
    const realVirtualPath = `/${relative.split(path.sep).join("/")}`;
    if (
      !isOpenWikiDocsPath(realVirtualPath, this.wikiPaths) ||
      hasGitMetadataComponent(realVirtualPath) ||
      hasGitMetadataComponent(virtualPath)
    ) {
      return refusal;
    }
    if (this.isClaimsPath(realVirtualPath)) {
      return `OpenWiki Claims state is implementation-owned: ${filePath}`;
    }

    if (followLeaf) {
      const stat = await lstat(realHostPath).catch(() => null);
      if (stat?.isFile() && stat.nlink > 1) {
        return `OpenWiki repository runs may not modify hard-linked files. Refused path: ${filePath}`;
      }
    }

    return null;
  }

  /**
   * Return a refusal message when a path is excluded by `.openwikiignore`, or
   * `null` if it is allowed.
   */
  private getIgnoredPathError(
    filePath: string,
    isDirectory = false,
  ): string | null {
    if (!this.openWikiIgnore.ignores(filePath, isDirectory)) {
      return null;
    }

    return `Path is excluded by ${OPENWIKI_IGNORE_FILE}: ${filePath}`;
  }

  /**
   * Returns a refusal when a repository path resolves inside Claims state.
   *
   * @param filePath - Candidate virtual repository path.
   * @returns Ownership error, or `null` when generic access is allowed.
   */
  private getClaimsOwnershipError(filePath: string): string | null {
    if (!this.isClaimsPath(filePath)) {
      return null;
    }

    return `OpenWiki Claims state is implementation-owned: ${filePath}`;
  }

  /**
   * Determines whether a path is reserved Claims state for this output mode.
   *
   * @param filePath - Candidate virtual path.
   * @returns Whether the repository Claims boundary applies.
   */
  private isClaimsPath(filePath: string): boolean {
    return (
      this.outputMode === "repository" &&
      isClaimsStatePath(filePath, this.wikiPaths)
    );
  }

  /**
   * Resolves search-relative glob results before checking Claims ownership.
   *
   * @param filePath - Path returned by the underlying discovery operation.
   * @param searchPath - Virtual discovery root.
   * @returns Whether the discovered entry belongs to Claims state.
   */
  private isClaimsDiscoveryPath(
    filePath: string,
    searchPath?: string,
  ): boolean {
    if (this.isClaimsPath(filePath)) {
      return true;
    }
    if (!searchPath || searchPath === "/") {
      return false;
    }

    return this.isClaimsPath(
      path.posix.join(searchPath.replaceAll("\\", "/"), filePath),
    );
  }

  /**
   * Whether writing to a path is disallowed, combining the `.openwikiignore`
   * exclusion and the docs-only confinement checks that {@link write} and
   * {@link edit} apply, including the real-path check. Used by batch write
   * paths that cannot short-circuit on a single error message.
   */
  private async isWriteBlocked(filePath: string): Promise<boolean> {
    return (
      this.openWikiIgnore.ignores(filePath) ||
      this.isClaimsPath(filePath) ||
      this.getDocsOnlyWriteError(filePath) !== null ||
      (await this.getRealPathWriteError(filePath, true)) !== null
    );
  }
}

/**
 * Carries a successful mutation's file path into the ToolMessage metadata used by the validator.
 */
function markMutation<Result extends WriteResult | EditResult | DeleteResult>(
  result: Result,
  filePath: string,
): Result {
  const mutableResult = result as Result & {
    metadata?: Record<string, unknown>;
  };
  if (!result.error) {
    mutableResult.metadata = {
      ...mutableResult.metadata,
      [MUTATION_PATH_METADATA_KEY]: result.path ?? filePath,
    };
  }
  return mutableResult;
}

/**
 * Determines whether a virtual path resolves inside OpenWiki-owned Claims state.
 *
 * @param filePath - Candidate virtual repository path.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Whether the normalized path is the Claims directory or its descendant.
 */
export function isClaimsStatePath(
  filePath: string,
  wikiPaths: RepositoryWikiPaths = new RepositoryWikiPaths(
    DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  ),
): boolean {
  const normalized = foldPathCase(
    path.posix.normalize(filePath.replaceAll("\\", "/")),
  );
  const absolute = normalized.startsWith("/") ? normalized : `/${normalized}`;

  const claimsRoot = `${foldPathCase(wikiPaths.canonicalRoot)}/.claims`;
  return absolute === claimsRoot || absolute.startsWith(`${claimsRoot}/`);
}

/**
 * Folds letter case the way case-insensitive filesystems such as APFS match
 * names, so spellings like `.claimſ` (U+017F) or `.GIT` compare equal to the
 * name they open.
 *
 * @param value - Path or name to fold.
 * @returns Case-folded value.
 */
function foldPathCase(value: string): string {
  return value.normalize("NFC").toUpperCase().toLowerCase();
}

/**
 * Whether any segment of a virtual path names Git metadata (`.git`).
 *
 * @param virtualPath - Canonical virtual path.
 * @returns Whether a segment folds to `.git`.
 */
function hasGitMetadataComponent(virtualPath: string): boolean {
  return virtualPath
    .split("/")
    .some((segment) => foldPathCase(segment) === ".git");
}

/**
 * Upper bound on symlinks followed while resolving one path, matching the
 * upstream backend.
 */
const MAX_SYMLINK_HOPS = 40;

/**
 * Resolves a host path to the location an operation would actually touch,
 * following symlinks in every existing segment, including dangling ones.
 * Missing trailing segments are kept as given.
 *
 * @param hostPath - Absolute host path.
 * @returns Absolute real host path.
 */
async function resolveHostRealPath(hostPath: string): Promise<string> {
  const missing: string[] = [];
  let anchor = hostPath;
  let hops = 0;

  while (true) {
    try {
      return path.join(await realpath(anchor), ...missing);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") {
        throw error;
      }
      const target = await readlink(anchor).catch(() => null);
      if (target !== null) {
        hops += 1;
        if (hops > MAX_SYMLINK_HOPS) {
          throw error;
        }
        anchor = path.resolve(path.dirname(anchor), target);
        continue;
      }
      const parent = path.dirname(anchor);
      if (parent === anchor) {
        throw error;
      }
      missing.unshift(path.basename(anchor));
      anchor = parent;
    }
  }
}

/**
 * Whether a path resolves inside one configured repository wiki tree.
 *
 * The path is canonicalized (backslashes, leading slashes, and `.`/`..`
 * segments collapsed) before the prefix check so a path such as
 * traversal cannot escape the configured repository wiki confinement.
 *
 * @param filePath - Candidate model-facing virtual path.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Whether the original path stays below the configured wiki root.
 */
export function isOpenWikiDocsPath(
  filePath: string,
  wikiPaths: RepositoryWikiPaths = new RepositoryWikiPaths(
    DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  ),
): boolean {
  return wikiPaths.contains(filePath);
}

/**
 * Converts a model-facing path into one canonical absolute virtual path.
 *
 * @param filePath - Relative, absolute, or backslash-separated virtual path.
 * @returns Canonical absolute POSIX virtual path.
 */
export function normalizeVirtualPath(filePath: string): string {
  const slashed = filePath.trim().replaceAll("\\", "/");
  return path.posix.normalize(`/${slashed.replace(/^\/+/, "")}`);
}

/**
 * Whether a shell command is on the {@link allowedShellCommands} allowlist.
 */
function isAllowedShellCommand(command: string): boolean {
  const trimmedCommand = command.trim();

  return allowedShellCommands.some((allowedCommand) =>
    allowedCommand.test(trimmedCommand),
  );
}
