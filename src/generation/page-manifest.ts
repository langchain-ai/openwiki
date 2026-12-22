import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { normalizeWikiPagePath } from "../claims/brains/code/paths.js";
import { isFileNotFoundError } from "../platform/fs-errors.js";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  RepositoryWikiPaths,
  resolveRepositoryWikiRoot,
} from "../repository-wiki/paths.js";
import { RepositoryRunError } from "./errors.js";

/**
 * Basename of the legacy repository page manifest.
 */
export const REPOSITORY_PAGE_MANIFEST_BASENAME = ".page-manifest.json";

/**
 * Backward-compatible path policy for unconfigured repository wikis.
 */
const DEFAULT_PAGE_MANIFEST_WIKI_PATHS = new RepositoryWikiPaths(
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
);

/**
 * On-disk version accepted for legacy migration.
 */
export const REPOSITORY_PAGE_MANIFEST_SCHEMA_VERSION = 1 as const;

/**
 * Runtime validator for a source-input fingerprint.
 */
const SourceFingerprintSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/u);

/**
 * Runtime validator for an exact generated-page content hash.
 */
const PageVersionSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/u);

/**
 * Runtime validator for one durable page-coverage entry.
 */
const ManifestEntrySchema = z
  .object({
    gitHead: z.string().min(1).optional(),
    sourceFingerprint: SourceFingerprintSchema.optional(),
    pageVersion: PageVersionSchema,
    completedBy: z.string().trim().min(1).optional(),
    completedRunId: z.string().uuid().optional(),
  })
  .strict();

/**
 * Runtime validator for the complete committed page manifest.
 */
const ManifestSchema = z
  .object({
    schemaVersion: z.literal(REPOSITORY_PAGE_MANIFEST_SCHEMA_VERSION),
    pages: z.record(z.string().min(1), ManifestEntrySchema),
  })
  .strict();

type RepositoryPageManifest = z.infer<typeof ManifestSchema>;

/**
 * Creates an empty V1 manifest.
 *
 * @returns New mutable manifest state with no page coverage.
 */
export function createEmptyRepositoryPageManifest(): RepositoryPageManifest {
  return { schemaVersion: 1, pages: {} };
}

/**
 * Resolves the committed page-manifest path below a repository root.
 *
 * @param root - Absolute repository root.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 * @returns Absolute manifest path.
 */
export function repositoryPageManifestPath(
  root: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_PAGE_MANIFEST_WIKI_PATHS,
): string {
  return path.join(
    resolveRepositoryWikiRoot(root, wikiPaths.directory),
    REPOSITORY_PAGE_MANIFEST_BASENAME,
  );
}

/**
 * Loads and validates the committed page manifest.
 *
 * @param root - Absolute repository root.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 * @returns Valid manifest, or an empty manifest when no file exists.
 * @throws RepositoryRunError when persisted state is malformed.
 */
export async function readRepositoryPageManifest(
  root: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_PAGE_MANIFEST_WIKI_PATHS,
): Promise<RepositoryPageManifest> {
  const file = repositoryPageManifestPath(root, wikiPaths);
  try {
    const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
    const manifest = ManifestSchema.parse(parsed);
    assertCanonicalManifestPages(manifest, wikiPaths);
    return manifest;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return createEmptyRepositoryPageManifest();
    }
    if (error instanceof RepositoryRunError) throw error;
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      throw new RepositoryRunError(
        "invalid_state",
        `OpenWiki page manifest is malformed at ${file}; refusing to discard committed page coverage.`,
      );
    }
    throw error;
  }
}

/**
 * Rejects manifest keys that are not canonical factual page paths.
 *
 * @param manifest - Parsed or caller-provided manifest to inspect.
 * @param wikiPaths - Canonical physical repository wiki path policy.
 * @throws RepositoryRunError when any page key is invalid or non-canonical.
 */
function assertCanonicalManifestPages(
  manifest: RepositoryPageManifest,
  wikiPaths: RepositoryWikiPaths,
): void {
  for (const page of Object.keys(manifest.pages)) {
    let canonicalPage: string;
    try {
      canonicalPage = normalizeWikiPagePath(page, wikiPaths);
    } catch (error) {
      throw new RepositoryRunError(
        "invalid_state",
        `OpenWiki page manifest contains an invalid page path ${page}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (canonicalPage !== page) {
      throw new RepositoryRunError(
        "invalid_state",
        `OpenWiki page manifest contains a non-canonical page path: ${page}`,
      );
    }
  }
}
