import type { BackendProtocolV2, FileInfo } from "deepagents";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { stringify } from "yaml";
import type { OpenWikiOutputMode } from "../agent/types.js";
import {
  ENGLISH_CONCEPT_TYPE,
  ENGLISH_INDEX_LABELS,
  type IndexLabels,
} from "./index-labels.js";
import {
  normalizeConceptContent,
  parseFrontmatterFields,
  OPENWIKI_GENERATED_FIELD,
  setFrontmatterField,
  splitFrontmatter,
} from "./frontmatter.js";
import { OKF_VERSION } from "./version.js";

const INDEX_FILE = "index.md";
const LOG_FILE = "log.md";
const EXCLUDED_FILES = new Set([INDEX_FILE, LOG_FILE, "INSTRUCTIONS.md"]);

/**
 * A wiki directory paired with the entries it directly contains.
 */
interface Directory {
  /**
   * All immediate entries (files and subdirectories) listed for the directory.
   */
  entries: FileInfo[];

  /**
   * Absolute virtual path of the directory within the wiki.
   */
  path: string;
}

/**
 * A rendered index entry pointing at a file or subdirectory.
 */
interface Link {
  /**
   * Optional one-line description rendered beside file links.
   */
  description?: string;

  /**
   * URL-encoded href relative to the containing index.
   */
  href: string;

  /**
   * Human-readable link label.
   */
  label: string;
}

/**
 * Report-only signals surfaced after synchronizing indexes, so an operator can
 * see which pages carry code-derived metadata instead of failing the run.
 *
 * Neither signal affects {@link validateOkfFrontmatter} or the OKF repair it
 * feeds; both fields describe metadata quality the deterministic pass leaves
 * as-is by design (see {@link normalizeConceptContent}).
 */
export interface WikiFrontmatterReport {
  /**
   * Wiki-root-relative paths of pages still carrying `openwiki_generated:
   * true` after this pass, meaning their `type`/`title` were code-derived
   * rather than authored.
   */
  generatedPages: string[];

  /**
   * Wiki-root-relative paths of pages indexed without a usable `description`,
   * matching what {@link synchronizeDirectory} actually renders in the index.
   */
  missingDescriptionPages: string[];
}

/**
 * Synchronizes the index for every directory in the configured wiki.
 *
 * @param backend - Active generated-wiki filesystem.
 * @param outputMode - Current wiki target.
 * @param labels - Localized index labels.
 * @param conceptType - Fallback type for repaired concept metadata.
 * @param repositoryWikiRoot - Canonical root used in repository mode.
 * @returns Frontmatter quality report from the synchronized concepts.
 */
export async function synchronizeWikiIndexes(
  backend: BackendProtocolV2,
  outputMode: OpenWikiOutputMode,
  labels: IndexLabels = ENGLISH_INDEX_LABELS,
  conceptType: string = ENGLISH_CONCEPT_TYPE,
  repositoryWikiRoot = "/openwiki",
): Promise<WikiFrontmatterReport> {
  const root = outputMode === "local-wiki" ? "/" : repositoryWikiRoot;
  const report: WikiFrontmatterReport = {
    generatedPages: [],
    missingDescriptionPages: [],
  };
  for (const directory of await collectDirectories(backend, root, true)) {
    await synchronizeDirectory(
      backend,
      directory,
      root,
      labels,
      conceptType,
      report,
    );
  }
  return report;
}

/**
 * Normalizes every concept page's OKF front matter across the wiki, without
 * touching indexes.
 *
 * Runs before the agent so an update operates over an already-conformant wiki:
 * legacy or externally edited pages are migrated to a minimal OKF block (tagged
 * `openwiki_generated`) up front, letting the agent read clean metadata and
 * enrich flagged pages in the same run.
 *
 * @param backend - Active generated-wiki filesystem.
 * @param outputMode - Current wiki target.
 * @param conceptType - Fallback type for repaired concept metadata.
 * @param repositoryWikiRoot - Canonical root used in repository mode.
 */
export async function migrateWikiToOkf(
  backend: BackendProtocolV2,
  outputMode: OpenWikiOutputMode,
  conceptType: string = ENGLISH_CONCEPT_TYPE,
  repositoryWikiRoot = "/openwiki",
): Promise<void> {
  for (const filePath of await listWikiConceptPaths(
    backend,
    outputMode,
    repositoryWikiRoot,
  )) {
    await normalizeConceptFile(backend, filePath, conceptType);
  }
}

/**
 * Lists the non-structural Markdown concepts currently present in the wiki.
 *
 * @param backend - Filesystem abstraction rooted at the active wiki target.
 * @param outputMode - Whether the wiki uses local or repository layout.
 * @param repositoryWikiRoot - Canonical root used in repository mode.
 * @returns Stable, sorted virtual paths for every concept page.
 */
export async function listWikiConceptPaths(
  backend: BackendProtocolV2,
  outputMode: OpenWikiOutputMode,
  repositoryWikiRoot = "/openwiki",
): Promise<string[]> {
  const root = outputMode === "local-wiki" ? "/" : repositoryWikiRoot;
  const directories = await collectDirectories(backend, root, true);
  return directories
    .flatMap((directory) =>
      directory.entries.flatMap((entry) => {
        const name = entryName(entry);
        return !entry.is_dir &&
          name &&
          !name.startsWith(".") &&
          path.posix.extname(name).toLowerCase() === ".md" &&
          !EXCLUDED_FILES.has(name)
          ? [path.posix.join(directory.path, name)]
          : [];
      }),
    )
    .sort((left, right) => left.localeCompare(right));
}

/**
 * Normalizes one concept file's OKF front matter in place.
 *
 * Reads the file, applies `normalizeConceptContent` and writes the result
 * back only when it changed. Returns the normalized content so a caller can read
 * its index metadata without a second read.
 */
async function normalizeConceptFile(
  backend: BackendProtocolV2,
  filePath: string,
  conceptType: string = ENGLISH_CONCEPT_TYPE,
): Promise<string> {
  const original = await readText(backend, filePath);
  const normalized = normalizeConceptContent(original, filePath, conceptType);
  if (normalized.changed) {
    const result = await backend.edit(filePath, original, normalized.content);
    if (result.error) {
      throw new Error(`Unable to normalize ${filePath}: ${result.error}`);
    }
  }
  return normalized.content;
}

/**
 * Recursively collects visible wiki directories and their entries.
 */
async function collectDirectories(
  backend: BackendProtocolV2,
  directoryPath: string,
  allowMissing = false,
): Promise<Directory[]> {
  const result = await backend.ls(directoryPath);
  if (result.error) {
    if (allowMissing) return [];
    throw new Error(`Unable to list ${directoryPath}: ${result.error}`);
  }

  const entries = result.files ?? [];
  const children = entries.filter(
    (entry) => entry.is_dir && !entryName(entry).startsWith("."),
  );
  const descendants = await Promise.all(
    children.map((entry) =>
      collectDirectories(
        backend,
        path.posix.join(directoryPath, entryName(entry)),
      ),
    ),
  );
  return [...descendants.flat(), { entries, path: directoryPath }];
}

/**
 * Builds and writes one directory's index when its content has changed.
 */
async function synchronizeDirectory(
  backend: BackendProtocolV2,
  directory: Directory,
  root: string,
  labels: IndexLabels,
  conceptType: string,
  report: WikiFrontmatterReport,
): Promise<void> {
  const files: Link[] = [];
  const directories: Link[] = [];

  for (const entry of directory.entries) {
    const name = entryName(entry);
    if (!name || name.startsWith(".")) continue;

    if (entry.is_dir) {
      directories.push({ href: `${encodeURIComponent(name)}/`, label: name });
      continue;
    }
    if (
      path.posix.extname(name).toLowerCase() !== ".md" ||
      EXCLUDED_FILES.has(name)
    ) {
      continue;
    }

    const filePath = path.posix.join(directory.path, name);
    const content = await normalizeConceptFile(backend, filePath, conceptType);
    const metadata = readIndexMetadata(content);
    files.push({
      description: metadata.description,
      href: encodeURIComponent(name),
      label: metadata.title ?? path.posix.basename(name, ".md"),
    });

    const relativePath = path.posix.relative(root, filePath);
    if (parseFrontmatterFields(content)?.[OPENWIKI_GENERATED_FIELD] === true) {
      report.generatedPages.push(relativePath);
    }
    if (metadata.description === undefined) {
      report.missingDescriptionPages.push(relativePath);
    }
  }

  const indexPath = path.posix.join(directory.path, INDEX_FILE);
  const existing = directory.entries.some(
    (entry) => !entry.is_dir && entryName(entry) === INDEX_FILE,
  )
    ? await readText(backend, indexPath)
    : null;
  const content = renderIndex(
    files,
    directories,
    directory.path === root ? renderRootFrontmatter(existing) : "",
    labels,
  );
  if (existing === content) return;

  const result = existing
    ? await backend.edit(indexPath, existing, content)
    : await backend.write(indexPath, content);
  if (result.error) {
    throw new Error(`Unable to write ${indexPath}: ${result.error}`);
  }
}

/**
 * Renders a complete deterministic index document. Only the bundle-root index
 * receives a front-matter block; subdirectory indexes have none (SPEC §8).
 */
function renderIndex(
  files: Link[],
  directories: Link[],
  frontmatter: string,
  labels: IndexLabels,
): string {
  const sections = [
    renderLinks(labels.files, files, true),
    renderLinks(labels.directories, directories, false),
  ]
    .filter(Boolean)
    .join("\n\n");
  return `${frontmatter}${sections || `# ${labels.files}`}\n`;
}

/**
 * Renders the bundle-root index front matter, declaring {@link OKF_VERSION}.
 *
 * SPEC §8.1 requires a regenerating producer to keep the existing root front
 * matter, so bundle metadata such as `title`, `description`, `license`, and
 * extension keys always survives. The first choice is a line edit that
 * replaces or appends only the `okf_version` line, keeping every other key,
 * value, and line as written (it normalizes that one line, including any
 * trailing comment or blank lines after it). When a layout defeats the line
 * edit, such as a quoted key, an alias, or a flow-style or indented root, the
 * parsed mapping is re-serialized with every key and value preserved; its
 * layout, anchors, and YAML comments are not. A missing or unparseable block is
 * replaced with a fresh one.
 *
 * @param existing - Current root `index.md` text, or null when absent.
 * @returns Complete front-matter block followed by a blank line.
 */
function renderRootFrontmatter(existing: string | null): string {
  const fresh = `---\nokf_version: ${JSON.stringify(OKF_VERSION)}\n---\n\n`;
  if (existing === null) return fresh;
  const { block } = splitFrontmatter(existing);
  const fields = parseFrontmatterFields(existing);
  if (block === undefined || fields === undefined) return fresh;

  const expected = { ...fields, okf_version: OKF_VERSION };
  const declares = (candidate: string): boolean =>
    isDeepStrictEqual(parseFrontmatterFields(candidate), expected);

  const kept = `---\n${block}\n---\n`;
  const edited = setFrontmatterField(kept, "okf_version", OKF_VERSION);
  if (declares(edited)) return `${edited}\n`;

  const reserialized = `---\n${stringify(expected, { lineWidth: 0 }).trimEnd()}\n---\n`;
  // Unreachable in practice; never trade the user's block for a broken one.
  return `${declares(reserialized) ? reserialized : kept}\n`;
}

/**
 * Renders a sorted Markdown section for files or subdirectories.
 */
function renderLinks(
  heading: string,
  links: Link[],
  includeDescription: boolean,
): string {
  if (links.length === 0) return "";
  links.sort((left, right) => left.href.localeCompare(right.href));
  const items = links.map(({ description, href, label }) => {
    const link = `- [${escapeLabel(label)}](${href})`;
    return includeDescription && description
      ? `${link} - ${description}`
      : link;
  });
  return `# ${heading}\n\n${items.join("\n")}`;
}

/**
 * Reads usable optional display metadata; returns empty on any parse issue.
 */
function readIndexMetadata(content: string): {
  description?: string;
  title?: string;
} {
  const fields = parseFrontmatterFields(content);
  if (!fields) return {};
  const usableDescription = usableString(fields.description);
  const usableTitle = usableString(fields.title);
  return {
    ...(usableDescription ? { description: usableDescription } : {}),
    ...(usableTitle ? { title: usableTitle } : {}),
  };
}

/**
 * Returns optional front matter text only when it can be rendered in an index.
 *
 * Each index entry is a single Markdown list line, so runs of whitespace,
 * including the newlines a YAML block scalar (`description: |` or `>`) carries,
 * are collapsed to one space. Otherwise a multi-line value would split the
 * entry and leak its extra lines into the list as separate content.
 */
function usableString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const singleLine = value.replace(/\s+/gu, " ").trim();
  return singleLine || undefined;
}

/**
 * Reads a text file from the backend or throws an actionable error.
 */
async function readText(
  backend: BackendProtocolV2,
  filePath: string,
): Promise<string> {
  const result = await backend.readRaw(filePath);
  if (result.error)
    throw new Error(`Unable to read ${filePath}: ${result.error}`);
  return fileDataToText(result.data?.content, filePath);
}

/**
 * Converts supported backend file content into text.
 */
function fileDataToText(
  content: string | string[] | Uint8Array | undefined,
  filePath: string,
): string {
  if (Array.isArray(content)) return content.join("\n");
  if (typeof content === "string") return content;
  throw new Error(`${filePath} is not a text file.`);
}

/**
 * Extracts an entry's basename from its virtual path.
 */
function entryName(entry: FileInfo): string {
  return path.posix.basename(entry.path.replace(/\/$/u, ""));
}

/**
 * Escapes a value for use as a Markdown link label.
 */
function escapeLabel(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("[", "\\[")
    .replaceAll("]", "\\]");
}
