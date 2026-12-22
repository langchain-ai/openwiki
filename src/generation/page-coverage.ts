import { lstat, rm } from "node:fs/promises";
import path from "node:path";
import type { UpdateMetadata } from "../agent/types.js";
import { ClaimsStore } from "../claims/brains/code/store.js";
import type { PageClaims, PageCoverage } from "../claims/brains/code/types.js";
import { isFileNotFoundError } from "../platform/fs-errors.js";
import { RepositoryWikiPaths } from "../repository-wiki/paths.js";
import { RepositoryRunError } from "./errors.js";
import {
  readRepositoryPageManifest,
  repositoryPageManifestPath,
} from "./page-manifest.js";

export type RepositorySourceCheckpoint = Pick<
  PageCoverage,
  "gitHead" | "sourceFingerprint" | "contentFingerprint"
>;

/** Proves source equivalence without advancing a stored checkpoint. */
export function repositoryCoverageMatchesSource(
  coverage: RepositorySourceCheckpoint | undefined,
  source: RepositorySourceCheckpoint,
): boolean {
  return (
    (source.sourceFingerprint !== undefined &&
      coverage?.sourceFingerprint === source.sourceFingerprint) ||
    (source.contentFingerprint !== undefined &&
      coverage?.contentFingerprint === source.contentFingerprint)
  );
}

async function readVerifiedPage(
  store: ClaimsStore,
  page: string,
  claims: PageClaims | null,
): Promise<PageClaims | null> {
  return claims?.verification &&
    claims.pageVersion === (await store.hashPage(page))
    ? claims
    : null;
}

/** Reads coverage only when it still describes the checked-out Markdown and Claims. */
export async function readRepositoryPageCoverage(
  store: ClaimsStore,
  pages: readonly string[],
  sidecars?: ReadonlyMap<string, PageClaims>,
): Promise<Map<string, PageCoverage>> {
  const entries = new Map<string, PageCoverage>();
  for (const page of pages) {
    const claims = sidecars
      ? (sidecars.get(page) ?? null)
      : await store.loadPage(page);
    if (
      claims?.coverage &&
      claims.coverage.pageVersion === claims.pageVersion &&
      (await readVerifiedPage(store, page, claims))
    ) {
      entries.set(page, claims.coverage);
    }
  }
  return entries;
}

/** Selects a stable display/defaults record from the verified page inventory. */
export function latestRepositoryPageUpdate(
  coverage: ReadonlyMap<string, PageCoverage>,
): UpdateMetadata | null {
  let latest: UpdateMetadata | null = null;
  for (const entry of coverage.values()) {
    if (!entry.run) continue;
    if (!latest || entry.run.updatedAt > latest.updatedAt) {
      latest = { ...entry.run, gitHead: entry.gitHead, status: "complete" };
    }
  }
  return latest;
}

/** Publishes one page's completion after both Markdown and Claims are durable. */
export async function recordRepositoryPageCompletion(
  store: ClaimsStore,
  page: string,
  source: RepositorySourceCheckpoint,
  completion: Pick<PageCoverage, "completedBy" | "completedRunId" | "run">,
): Promise<PageCoverage> {
  const claims = await readVerifiedPage(
    store,
    page,
    await store.loadPage(page),
  );
  if (!claims) {
    throw new RepositoryRunError(
      "invalid_state",
      `Cannot advance page coverage for ${page}; Markdown and verified Claims are not durable.`,
    );
  }
  const coverage: PageCoverage = {
    schemaVersion: 1,
    ...source,
    pageVersion: claims.pageVersion,
    ...completion,
  };
  await store.writePage(page, { ...claims, coverage });
  return coverage;
}

/** Rebinds coverage after deterministic finalization without changing its source. */
export async function refreshRepositoryPageCoverage(
  store: ClaimsStore,
  previouslyVerified: ReadonlyMap<string, PageCoverage>,
  excluded: ReadonlySet<string>,
  completedPages: ReadonlySet<string>,
  layoutFingerprint?: string,
): Promise<void> {
  for (const [page, priorCoverage] of previouslyVerified) {
    if (excluded.has(page)) continue;

    const claims = await store.loadPage(page);
    const coverage = claims?.coverage;
    if (!claims || coverage?.pageVersion !== priorCoverage.pageVersion)
      continue;

    const run =
      completedPages.has(page) && coverage.run && layoutFingerprint
        ? { ...coverage.run, layoutFingerprint }
        : coverage.run;
    if (
      coverage.pageVersion === claims.pageVersion &&
      run?.layoutFingerprint === coverage.run?.layoutFingerprint
    ) {
      continue;
    }

    const verified = await readVerifiedPage(store, page, claims);
    if (!verified) {
      throw new RepositoryRunError(
        "invalid_state",
        `Cannot refresh coverage for ${page}; Markdown and verified Claims are not durable.`,
      );
    }
    await store.writePage(page, {
      ...verified,
      coverage: {
        ...coverage,
        pageVersion: verified.pageVersion,
        ...(run ? { run } : {}),
      },
    });
  }
}

/** Imports eligible legacy coverage before removing the two shared files. */
export async function migrateRepositoryPageCoverage(
  root: string,
  wikiPaths: RepositoryWikiPaths,
  lastUpdate: UpdateMetadata | null,
  readSource?: () => Promise<RepositorySourceCheckpoint>,
): Promise<{ migrated: number; uncovered: number }> {
  const manifestPath = repositoryPageManifestPath(root, wikiPaths);
  const lastUpdatePath = path.join(
    root,
    wikiPaths.directory,
    ".last-update.json",
  );
  const hasManifest = await isLegacyFile(manifestPath);
  const hasLastUpdate = await isLegacyFile(lastUpdatePath);
  if (!hasManifest && !hasLastUpdate) return { migrated: 0, uncovered: 0 };
  if (hasLastUpdate && !lastUpdate) {
    throw new RepositoryRunError(
      "invalid_state",
      `OpenWiki update metadata is malformed at ${lastUpdatePath}.`,
    );
  }

  const manifest = await readRepositoryPageManifest(root, wikiPaths);
  const source = hasManifest ? await readSource?.() : undefined;
  const store = new ClaimsStore(root, wikiPaths);
  let migrated = 0;
  let uncovered = 0;
  for (const page of await store.discoverPages()) {
    const claims = await store.loadPage(page);
    if (claims?.coverage) continue;

    const entry = manifest.pages[page];
    const legacy = lastUpdate?.status === "complete" ? lastUpdate : null;
    const verified = await readVerifiedPage(store, page, claims);
    if (
      !verified ||
      (entry ? entry.pageVersion !== verified.pageVersion : !legacy?.gitHead)
    ) {
      uncovered += 1;
      continue;
    }

    const gitHead = entry ? entry.gitHead : legacy?.gitHead;
    const run: PageCoverage["run"] = legacy
      ? {
          command: legacy.command === "init" ? "init" : "update",
          model: legacy.model,
          updatedAt: legacy.updatedAt,
          ...(legacy.language ? { language: legacy.language } : {}),
          ...(legacy.layoutFingerprint
            ? { layoutFingerprint: legacy.layoutFingerprint }
            : {}),
        }
      : undefined;
    await store.writePage(page, {
      ...verified,
      coverage: {
        schemaVersion: 1,
        ...(entry ?? (gitHead ? { gitHead } : {})),
        pageVersion: verified.pageVersion,
        ...(source?.contentFingerprint &&
        source.sourceFingerprint &&
        entry?.sourceFingerprint === source.sourceFingerprint
          ? { contentFingerprint: source.contentFingerprint }
          : {}),
        ...(run ? { run } : {}),
      },
    });
    migrated += 1;
  }

  // Leave the more precise manifest until last so retry cannot fill a rejected
  // manifest entry with the less precise repository-wide baseline.
  if (hasLastUpdate) await rm(lastUpdatePath, { force: true });
  if (hasManifest) await rm(manifestPath, { force: true });
  return { migrated, uncovered };
}

async function isLegacyFile(file: string): Promise<boolean> {
  try {
    if ((await lstat(file)).isFile()) return true;
  } catch (error) {
    if (isFileNotFoundError(error)) return false;
    throw error;
  }
  throw new RepositoryRunError(
    "invalid_state",
    `OpenWiki legacy metadata must be a regular file: ${file}.`,
  );
}
