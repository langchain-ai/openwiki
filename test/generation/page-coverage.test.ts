import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ClaimsStore } from "../../src/claims/brains/code/store.ts";
import {
  migrateRepositoryPageCoverage,
  readRepositoryPageCoverage,
  recordRepositoryPageCompletion,
} from "../../src/generation/page-coverage.ts";
import { RepositoryWikiPaths } from "../../src/repository-wiki/paths.ts";

const head = "a".repeat(40);
const sourceFingerprint = `sha256:${"b".repeat(64)}`;
const at = "2026-08-25T00:00:00.000Z";
const wikiPaths = new RepositoryWikiPaths("project docs");
const first = "/project docs/first.md";
const second = "/project docs/second.md";

let root: string;
let store: ClaimsStore;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "openwiki-coverage-"));
  store = new ClaimsStore(root, wikiPaths);
  await mkdir(path.join(root, wikiPaths.directory));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function writePage(page: string, verified = true) {
  const file = path.join(root, page.slice(1));
  await writeFile(file, "# Page\n");
  const pageVersion = await store.hashPage(page);
  await store.writePage(page, {
    schemaVersion: 1,
    pageVersion,
    claims: [],
    ...(verified ? { verification: { by: "openwiki/test", at } } : {}),
  });
  return pageVersion;
}

describe("page coverage in Claims sidecars", () => {
  test("imports a manifest in a custom wiki without editing Markdown", async () => {
    const pageVersion = await writePage(first);
    const completedRunId = randomUUID();
    const manifest = path.join(
      root,
      wikiPaths.directory,
      ".page-manifest.json",
    );
    await writeFile(
      manifest,
      JSON.stringify({
        schemaVersion: 1,
        pages: {
          [first]: {
            gitHead: head,
            sourceFingerprint,
            pageVersion,
            completedBy: "openwiki/test",
            completedRunId,
          },
        },
      }),
    );

    const contentFingerprint = "c".repeat(64);
    await expect(
      migrateRepositoryPageCoverage(root, wikiPaths, null, () =>
        Promise.resolve({ sourceFingerprint, contentFingerprint }),
      ),
    ).resolves.toEqual({ migrated: 1, uncovered: 0 });
    expect(
      (await readRepositoryPageCoverage(store, [first])).get(first),
    ).toEqual({
      schemaVersion: 1,
      gitHead: head,
      sourceFingerprint,
      contentFingerprint,
      pageVersion,
      completedBy: "openwiki/test",
      completedRunId,
    });
    expect(await readFile(path.join(root, first.slice(1)), "utf8")).toBe(
      "# Page\n",
    );
    await expect(readFile(manifest)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(
      migrateRepositoryPageCoverage(root, wikiPaths, null),
    ).resolves.toEqual({ migrated: 0, uncovered: 0 });
  });

  test("resumes a partial last-update migration without rewriting the first sidecar", async () => {
    await writePage(first);
    await writePage(second);
    const legacyPath = path.join(
      root,
      wikiPaths.directory,
      ".last-update.json",
    );
    const legacy = {
      command: "update" as const,
      status: "complete" as const,
      model: "legacy-model",
      language: "fr",
      gitHead: head,
      updatedAt: at,
    };
    await writeFile(legacyPath, JSON.stringify(legacy));
    const writeSidecar = store.writePage.bind(store);
    const spy = vi
      .spyOn(ClaimsStore.prototype, "writePage")
      .mockImplementation(async (page, claims) => {
        if (page === second) throw new Error("interrupted migration");
        await writeSidecar(page, claims);
      });
    try {
      await expect(
        migrateRepositoryPageCoverage(root, wikiPaths, legacy),
      ).rejects.toThrow("interrupted migration");
    } finally {
      spy.mockRestore();
    }
    const firstSidecar = path.join(
      root,
      wikiPaths.directory,
      ".claims",
      "first.json",
    );
    const firstBytes = await readFile(firstSidecar);
    await expect(readFile(legacyPath)).resolves.toEqual(
      Buffer.from(JSON.stringify(legacy)),
    );

    await expect(
      migrateRepositoryPageCoverage(root, wikiPaths, legacy),
    ).resolves.toEqual({ migrated: 1, uncovered: 0 });
    expect(await readFile(firstSidecar)).toEqual(firstBytes);
    const imported = (await readRepositoryPageCoverage(store, [second])).get(
      second,
    );
    expect(imported).toMatchObject({
      gitHead: head,
      run: { model: "legacy-model", language: "fr" },
    });
    expect(imported).not.toHaveProperty("sourceFingerprint");
    await expect(readFile(legacyPath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  test("does not replace mismatched manifest coverage with a broad legacy baseline", async () => {
    await writePage(first);
    const manifest = path.join(
      root,
      wikiPaths.directory,
      ".page-manifest.json",
    );
    await writeFile(
      manifest,
      JSON.stringify({
        schemaVersion: 1,
        pages: {
          [first]: { pageVersion: `sha256:${"0".repeat(64)}`, gitHead: head },
        },
      }),
    );
    const lastUpdate = {
      status: "complete" as const,
      command: "update" as const,
      model: "legacy-model",
      gitHead: head,
      updatedAt: at,
    };
    await writeFile(
      path.join(root, wikiPaths.directory, ".last-update.json"),
      JSON.stringify(lastUpdate),
    );

    await expect(
      migrateRepositoryPageCoverage(root, wikiPaths, lastUpdate),
    ).resolves.toEqual({ migrated: 0, uncovered: 1 });
    expect(await readRepositoryPageCoverage(store, [first])).toHaveProperty(
      "size",
      0,
    );
  });

  test("refuses to record unverified or stale page bytes", async () => {
    await writePage(first, false);
    await expect(
      recordRepositoryPageCompletion(store, first, { gitHead: head }, {}),
    ).rejects.toMatchObject({ code: "invalid_state" });

    await writePage(first);
    await recordRepositoryPageCompletion(store, first, { gitHead: head }, {});
    await writeFile(path.join(root, first.slice(1)), "# Changed\n");
    expect(await readRepositoryPageCoverage(store, [first])).toHaveProperty(
      "size",
      0,
    );
    await expect(
      recordRepositoryPageCompletion(store, first, { gitHead: head }, {}),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });
});
