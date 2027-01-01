import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { RepositoryRunError } from "../../src/generation/errors.ts";
import {
  createEmptyRepositoryPageManifest,
  readRepositoryPageManifest,
  repositoryPageManifestPath,
} from "../../src/generation/page-manifest.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "openwiki-page-manifest-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/**
 * Persists raw manifest JSON for strict reader-validation tests.
 *
 * @param value - JSON-compatible persisted value.
 */
async function writeRawManifest(value: unknown): Promise<void> {
  const file = repositoryPageManifestPath(root);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

describe("repository page-manifest persistence", () => {
  test("returns an empty manifest when no committed state exists", async () => {
    await expect(readRepositoryPageManifest(root)).resolves.toEqual(
      createEmptyRepositoryPageManifest(),
    );
  });

  test("fails closed for malformed JSON and schema extensions", async () => {
    const file = repositoryPageManifestPath(root);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, "{not-json\n", "utf8");

    await expect(readRepositoryPageManifest(root)).rejects.toMatchObject({
      code: "invalid_state",
    } satisfies Partial<RepositoryRunError>);

    await writeRawManifest({
      schemaVersion: 1,
      pages: {},
      unexpected: true,
    });
    await expect(readRepositoryPageManifest(root)).rejects.toMatchObject({
      code: "invalid_state",
    } satisfies Partial<RepositoryRunError>);

    await writeRawManifest({
      schemaVersion: 1,
      pages: {
        "/openwiki/page.md": {
          pageVersion: `sha256:${"c".repeat(64)}`,
          unexpected: true,
        },
      },
    });
    await expect(readRepositoryPageManifest(root)).rejects.toMatchObject({
      code: "invalid_state",
    } satisfies Partial<RepositoryRunError>);
  });

  test.each([
    ["invalid hash", "/openwiki/page.md", "sha256:not-a-hash"],
    ["non-canonical path", "openwiki/page.md", `sha256:${"c".repeat(64)}`],
    ["structural page", "/openwiki/index.md", `sha256:${"c".repeat(64)}`],
  ])("rejects an %s", async (_label, page, pageVersion) => {
    await writeRawManifest({
      schemaVersion: 1,
      pages: { [page]: { pageVersion } },
    });

    await expect(readRepositoryPageManifest(root)).rejects.toMatchObject({
      code: "invalid_state",
    } satisfies Partial<RepositoryRunError>);
  });
});
