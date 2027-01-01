import { OpenWikiIgnore } from "../../src/agent/openwiki-ignore.ts";
import { createRepositorySourceSnapshot } from "../../src/agent/utils.ts";
import { ClaimsStore } from "../../src/claims/brains/code/store.ts";
import type { PageCoverage } from "../../src/claims/brains/code/types.ts";
import { RepositoryWikiPaths } from "../../src/repository-wiki/paths.ts";

/** Seeds verified coverage for fixture pages without running a model. */
export async function seedCurrentCoverage(
  root: string,
  language = "en",
  wikiPaths = new RepositoryWikiPaths("openwiki"),
): Promise<void> {
  const source = await createRepositorySourceSnapshot(
    root,
    await OpenWikiIgnore.load(root),
    wikiPaths,
  );
  const store = new ClaimsStore(root, wikiPaths);
  for (const page of await store.discoverPages()) {
    const claims = await store.loadPage(page);
    const pageVersion = await store.hashPage(page);
    const coverage: PageCoverage = {
      schemaVersion: 1,
      pageVersion,
      gitHead: source.gitHead,
      sourceFingerprint: source.fingerprint,
      contentFingerprint: source.contentFingerprint,
      run: {
        command: "update",
        model: "test-model",
        updatedAt: "2026-08-23T12:00:00.000Z",
        language,
      },
    };
    await store.writePage(page, {
      schemaVersion: 1,
      claims: [],
      verification: { by: "openwiki/test", at: "2026-08-23T12:00:00.000Z" },
      ...claims,
      pageVersion,
      coverage,
    });
  }
}
