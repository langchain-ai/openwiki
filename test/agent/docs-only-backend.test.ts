import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  isClaimsStatePath,
  isOpenWikiDocsPath,
  MUTATION_PATH_METADATA_KEY,
  OpenWikiLocalShellBackend,
} from "../../src/agent/docs-only-backend.ts";
import { OpenWikiIgnore } from "../../src/agent/openwiki-ignore.ts";

describe("OpenWikiLocalShellBackend", () => {
  test("recognizes canonical Claims state paths without reserving lookalikes", () => {
    expect(isClaimsStatePath("/openwiki/.claims/page.json")).toBe(true);
    expect(isClaimsStatePath("/OPENWIKI/.CLAIMS/page.json")).toBe(true);
    expect(isClaimsStatePath("\\OpenWiki\\.Claims\\page.json")).toBe(true);
    expect(isClaimsStatePath("openwiki/section/../.claims/page.json")).toBe(
      true,
    );
    expect(isClaimsStatePath("/openwiki/.claims-other/page.json")).toBe(false);
    expect(isClaimsStatePath("/.claims/page.json")).toBe(false);
  });

  test("recognizes only openwiki virtual paths as docs paths", () => {
    expect(isOpenWikiDocsPath("/openwiki/architecture.md")).toBe(true);
    expect(isOpenWikiDocsPath("openwiki/architecture.md")).toBe(true);
    expect(isOpenWikiDocsPath("\\openwiki\\operations.md")).toBe(true);
    expect(isOpenWikiDocsPath("/penwiki/architecture.md")).toBe(false);
    expect(isOpenWikiDocsPath("/AGENTS.md")).toBe(false);
    expect(isOpenWikiDocsPath("/home/runner/openwiki/architecture.md")).toBe(
      false,
    );
  });

  test("rejects `..` traversal that escapes the openwiki dir", () => {
    expect(isOpenWikiDocsPath("/openwiki/../AGENTS.md")).toBe(false);
    expect(isOpenWikiDocsPath("openwiki/../AGENTS.md")).toBe(false);
    expect(isOpenWikiDocsPath("/openwiki/../../etc/passwd")).toBe(false);
    expect(isOpenWikiDocsPath("\\openwiki\\..\\AGENTS.md")).toBe(false);
    // A `..` that resolves back inside openwiki/ is still allowed.
    expect(isOpenWikiDocsPath("/openwiki/sub/../architecture.md")).toBe(true);
  });

  test("refuses init/update writes outside openwiki", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    const write = await backend.write("/openwiki/architecture.md", "ok");
    expect(write).toEqual(
      expect.objectContaining({ path: "/openwiki/architecture.md" }),
    );
    expect(write.metadata?.[MUTATION_PATH_METADATA_KEY]).toBe(
      "/openwiki/architecture.md",
    );
    await expect(
      readFile(path.join(rootDir, "openwiki/architecture.md"), "utf8"),
    ).resolves.toBe("ok");

    const penwikiWrite = await backend.write("/penwiki/architecture.md", "bad");
    expect(penwikiWrite.error).toContain(
      "Refused path: /penwiki/architecture.md",
    );
    expect(penwikiWrite.metadata).toBeUndefined();

    const agentsEdit = await backend.edit("/AGENTS.md", "old", "new");
    expect(agentsEdit.error).toContain("Refused path: /AGENTS.md");

    const traversalWrite = await backend.write("/openwiki/../AGENTS.md", "bad");
    expect(traversalWrite.error).toContain(
      "Refused path: /openwiki/../AGENTS.md",
    );
    expect(traversalWrite.metadata).toBeUndefined();
    await expect(
      readFile(path.join(rootDir, "AGENTS.md"), "utf8"),
    ).rejects.toThrow();
  });

  test("allows local-wiki init/update writes at the wiki virtual root", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "local-wiki",
      rootDir,
      virtualMode: true,
    });

    const write = await backend.write("/quickstart.md", "ok");
    expect(write).toEqual(expect.objectContaining({ path: "/quickstart.md" }));
    const edit = await backend.edit("/quickstart.md", "ok", "updated");
    expect(edit.metadata?.[MUTATION_PATH_METADATA_KEY]).toBe("/quickstart.md");
    await expect(
      readFile(path.join(rootDir, "quickstart.md"), "utf8"),
    ).resolves.toBe("updated");
  });

  test.each([undefined, "repository"] as const)(
    "confines chat mutations to docs with outputMode %s",
    async (outputMode) => {
      const rootDir = await mkdtemp(
        path.join(os.tmpdir(), "openwiki-backend-"),
      );
      await mkdir(path.join(rootDir, "src"));
      const sourcePath = path.join(rootDir, "src/example.ts");
      const original = "export const example = 1;\n";
      await writeFile(sourcePath, original);
      const backend = new OpenWikiLocalShellBackend({
        docsOnly: false,
        outputMode,
        rootDir,
        virtualMode: true,
        writableWikiPages: ["/openwiki/page.md"],
      });

      for (const source of ["/src/example.ts", "/openwiki/../src/example.ts"]) {
        const write = await backend.write(source, "bad");
        expect(write.error).toContain(`Refused path: ${source}`);
        const edit = await backend.edit(source, "example", "injected");
        expect(edit.error).toContain(`Refused path: ${source}`);
        const deletion = await backend.delete(source);
        expect(deletion.error).toContain(`Refused path: ${source}`);
        await expect(readFile(sourcePath, "utf8")).resolves.toBe(original);
      }
      const newSource = await backend.write("/src/injected.ts", "bad");
      expect(newSource.error).toContain("Refused path: /src/injected.ts");
      await expect(
        readFile(path.join(rootDir, "src/injected.ts"), "utf8"),
      ).rejects.toThrow();
      await expect(
        backend.uploadFiles([
          ["/src/example.ts", new TextEncoder().encode("bad")],
        ]),
      ).resolves.toEqual([
        expect.objectContaining({ error: "permission_denied" }),
      ]);
      await expect(readFile(sourcePath, "utf8")).resolves.toBe(original);
      const read = await backend.read("/src/example.ts");
      expect(read.error).toBeUndefined();
      expect(read.content).toContain("export const example = 1;");

      const unassigned = await backend.write("/openwiki/other.md", "bad");
      expect(unassigned.error).toContain("may not modify");
      const write = await backend.write("/openwiki/page.md", "before");
      expect(write.error).toBeUndefined();
      const edit = await backend.edit("/openwiki/page.md", "before", "after");
      expect(edit.error).toBeUndefined();
      await expect(
        readFile(path.join(rootDir, "openwiki/page.md"), "utf8"),
      ).resolves.toBe("after");
      const deletion = await backend.delete("/openwiki/page.md");
      expect(deletion.error).toBeUndefined();
    },
  );

  test("handles file-backed Git worktree metadata without crashing glob", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await writeFile(path.join(rootDir, ".git"), "gitdir: /tmp/example\n");
    await mkdir(path.join(rootDir, "src"));
    await writeFile(path.join(rootDir, "src", "index.ts"), "export {};\n");
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    const unboundedGlob = await backend.glob("**/*");
    expect(unboundedGlob.error).toContain(
      "Unbounded root globbing is disabled",
    );
    const gitGlob = await backend.glob(".git/**/*");
    expect(gitGlob.error).toContain("Git metadata");
    await expect(backend.glob("**/*.ts", "/src")).resolves.toEqual({
      files: [expect.objectContaining({ path: "/index.ts", is_dir: false })],
    });
  });

  test("hides repository Claims state while preserving ordinary shell inspection", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const claimsDir = path.join(rootDir, "openwiki/.claims");
    await mkdir(claimsDir, { recursive: true });
    await writeFile(
      path.join(claimsDir, "page.json"),
      '{"private":"claims-marker"}\n',
      "utf8",
    );
    await writeFile(path.join(rootDir, "openwiki/page.md"), "# Page\n", "utf8");
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    const read = await backend.read("/openwiki/.claims/page.json");
    expect(read.error).toContain("Claims state");
    const mixedCaseRead = await backend.read("/openwiki/.CLAIMS/page.json");
    expect(mixedCaseRead.error).toContain("Claims state");
    const readRaw = await backend.readRaw("/openwiki/.claims/page.json");
    expect(readRaw.error).toContain("Claims state");
    const write = await backend.write("/openwiki/.claims/new.json", "bad");
    expect(write.error).toContain("Claims state");
    const edit = await backend.edit(
      "/openwiki/.claims/page.json",
      "claims-marker",
      "changed",
    );
    expect(edit.error).toContain("Claims state");
    const deletion = await backend.delete("/openwiki/.claims/page.json");
    expect(deletion.error).toContain("Claims state");
    await expect(
      backend.uploadFiles([
        ["/openwiki/.claims/upload.json", new Uint8Array([1])],
      ]),
    ).resolves.toEqual([
      expect.objectContaining({ error: "permission_denied" }),
    ]);
    await expect(
      backend.downloadFiles(["/openwiki/.claims/page.json"]),
    ).resolves.toEqual([
      expect.objectContaining({ error: "permission_denied", content: null }),
    ]);

    const listing = await backend.ls("/openwiki");
    expect(listing.files?.map((file) => file.path)).toEqual([
      "/openwiki/page.md",
    ]);
    const glob = await backend.glob("**/*", "/openwiki");
    expect(glob.files?.map((file) => file.path)).toEqual(["/page.md"]);
    await expect(backend.grep("claims-marker", "/openwiki")).resolves.toEqual({
      matches: [],
    });

    const inspection = await backend.execute("pwd");
    expect(inspection.exitCode).toBe(0);
    expect(inspection.output).toContain(rootDir);
    const claimsInspection = await backend.execute(
      "cat openwiki/.claims/page.json",
    );
    expect(claimsInspection.exitCode).toBe(1);
    expect(claimsInspection.output).toContain("Claims state");
    const mixedCaseInspection = await backend.execute(
      "cat OPENWIKI/.CLAIMS/page.json",
    );
    expect(mixedCaseInspection.exitCode).toBe(1);
    expect(mixedCaseInspection.output).toContain("Claims state");
  });

  test("rejects arbitrary host shell commands without ignore rules", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    const arbitraryCommand = await backend.execute("echo host-shell-access");
    expect(arbitraryCommand.exitCode).toBe(1);
    expect(arbitraryCommand.output).toContain("restricted");

    const chainedCommand = await backend.execute(
      "pwd && echo host-shell-access",
    );
    expect(chainedCommand.exitCode).toBe(1);

    const allowed = await backend.execute("pwd");
    expect(allowed.exitCode).toBe(0);
    expect(allowed.output).toContain(rootDir);
  });

  test("confines repository chat shell execution without ignore rules", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: false,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    for (const command of [
      "ls -la /",
      "cat /etc/passwd",
      "pwd && cat /etc/passwd",
      "git\nrev-parse HEAD",
      "git rev-parse HEAD; cat /etc/passwd",
    ]) {
      const result = await backend.execute(command);
      expect(result.exitCode, command).toBe(1);
      expect(result.output, command).toContain("restricted");
    }

    const allowed = await backend.execute("pwd");
    expect(allowed.exitCode).toBe(0);
    expect(allowed.output).toContain(rootDir);
  });

  test("does not reserve personal-brain .claims paths", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "local-wiki",
      rootDir,
      virtualMode: true,
    });

    await expect(
      backend.write("/.claims/note.md", "personal"),
    ).resolves.toEqual(expect.objectContaining({ path: "/.claims/note.md" }));
  });

  test("records successful delete mutations for authoring middleware", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "openwiki"));
    await writeFile(path.join(rootDir, "openwiki/page.md"), "# Page\n", "utf8");
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    const result = await backend.delete("/openwiki/page.md");

    expect(result).toEqual(
      expect.objectContaining({ path: "/openwiki/page.md" }),
    );
    expect(
      (result as { metadata?: Record<string, unknown> }).metadata?.[
        MUTATION_PATH_METADATA_KEY
      ],
    ).toBe("/openwiki/page.md");
  });

  test("makes planner backends read-only across every mutation path", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "openwiki"));
    await writeFile(path.join(rootDir, "openwiki/page.md"), "before", "utf8");
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
      writableWikiPages: [],
    });

    const write = await backend.write("/openwiki/new.md", "bad");
    expect(write.error).toContain("may not modify");
    const edit = await backend.edit("/openwiki/page.md", "before", "after");
    expect(edit.error).toContain("may not modify");
    const deletion = await backend.delete("/openwiki/page.md");
    expect(deletion.error).toContain("may not modify");
    await expect(
      backend.uploadFiles([
        ["/openwiki/upload.md", new TextEncoder().encode("bad")],
      ]),
    ).resolves.toEqual([
      expect.objectContaining({ error: "permission_denied" }),
    ]);
    await expect(
      readFile(path.join(rootDir, "openwiki/page.md"), "utf8"),
    ).resolves.toBe("before");
  });

  test("canonicalizes alternate spellings before enforcing one assigned page", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
      writableWikiPages: ["/openwiki/page.md"],
    });

    const write = await backend.write("/openwiki//page.md", "before");
    expect(write.error).toBeUndefined();
    const edit = await backend.edit("/openwiki/page.md", "before", "after");
    expect(edit.error).toBeUndefined();

    const platformAlternate = await backend.write(
      "openwiki\\page.md",
      "must not become a second file",
    );
    expect(platformAlternate.error).toBeUndefined();

    for (const deniedPath of [
      "/openwiki/other.md",
      "/openwiki/page.md/../other.md",
      "/openwiki/page.md.backup",
      "/openwiki/../AGENTS.md",
    ]) {
      const denied = await backend.write(deniedPath, "bad");
      expect(denied.error).toBeDefined();
    }
    await expect(
      readFile(path.join(rootDir, "openwiki/page.md"), "utf8"),
    ).resolves.toBe("must not become a second file");
  });

  test("applies concurrent operations on one page in call order across backends", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "openwiki"));
    const original = Array.from(
      { length: 200 },
      (_, index) =>
        `- item ${index}: the long explanation of thing ${index}.\n`,
    ).join("");
    await writeFile(path.join(rootDir, "openwiki/page.md"), original, "utf8");
    // A page worker and the code-owned lifecycle each build their own backend.
    const worker = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
      writableWikiPages: ["/openwiki/page.md"],
    });
    const lifecycle = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    // LangChain runs every tool call of one model turn concurrently.
    const [first, second, read] = await Promise.all([
      worker.edit(
        "/openwiki/page.md",
        "- item 3: the long explanation of thing 3.",
        "- item 3: short.",
      ),
      worker.edit(
        "/openwiki/page.md",
        "- item 150: the long explanation of thing 150.",
        "- item 150: short.",
      ),
      lifecycle.readRaw("/openwiki/page.md"),
    ]);

    const expected = original
      .replace("- item 3: the long explanation of thing 3.", "- item 3: short.")
      .replace(
        "- item 150: the long explanation of thing 150.",
        "- item 150: short.",
      );
    expect(first.error).toBeUndefined();
    expect(second.error).toBeUndefined();
    await expect(
      readFile(path.join(rootDir, "openwiki/page.md"), "utf8"),
    ).resolves.toBe(expected);
    expect(read.data?.content).toBe(expected);
  });

  test("releases a page after an operation on it throws", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    await expect(backend.readRaw("/openwiki/new.md")).rejects.toThrow();
    await expect(backend.write("/openwiki/new.md", "ok")).resolves.toEqual(
      expect.objectContaining({ path: "/openwiki/new.md" }),
    );
  });

  test("denies agent access to Git internals and credential files", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, ".git"), { recursive: true });
    await writeFile(
      path.join(rootDir, ".git", "config"),
      "[remote]\n  url = https://ci-token@github.com\n",
      "utf8",
    );
    await writeFile(path.join(rootDir, ".env"), "API_TOKEN=secret\n", "utf8");
    await writeFile(
      path.join(rootDir, ".env.local"),
      "API_TOKEN=local-secret\n",
      "utf8",
    );
    await mkdir(path.join(rootDir, "keys"), { recursive: true });
    await writeFile(
      path.join(rootDir, "keys", "server.pem"),
      "PRIVATE\n",
      "utf8",
    );
    await writeFile(path.join(rootDir, "keys", "id_rsa"), "PRIVATE\n", "utf8");
    await mkdir(path.join(rootDir, "src"), { recursive: true });
    await writeFile(
      path.join(rootDir, "src", "index.ts"),
      "export const example = 1;\n",
      "utf8",
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    for (const deniedPath of [
      "/.git/config",
      "/.git",
      "/.env",
      "/.env.local",
      "/keys/server.pem",
      "/keys/id_rsa",
      "/src/../.env",
    ]) {
      const read = await backend.read(deniedPath);
      expect(read.error, deniedPath).toContain("unavailable to the agent");
    }
    const readRaw = await backend.readRaw("/.git/config");
    expect(readRaw.error).toContain("unavailable to the agent");
    const sourceRead = await backend.read("/src/index.ts");
    expect(sourceRead.error).toBeUndefined();

    await expect(backend.downloadFiles(["/.git/config"])).resolves.toEqual([
      expect.objectContaining({ error: "permission_denied", content: null }),
    ]);
    await expect(
      backend.uploadFiles([["/.env", new TextEncoder().encode("injected")]]),
    ).resolves.toEqual([
      expect.objectContaining({ error: "permission_denied" }),
    ]);

    const gitListing = await backend.ls("/.git");
    expect(gitListing.error).toContain("unavailable to the agent");
    const rootListing = await backend.ls("/");
    expect(rootListing.files?.map((file) => file.path)).toEqual([
      "/keys/",
      "/src/",
    ]);
    const grep = await backend.grep("secret");
    expect(grep.matches ?? []).toEqual([]);
    const gitGlob = await backend.glob("**/*", "/.git");
    expect(gitGlob.error ?? gitGlob.files).toBeTruthy();
  });

  test("denies access through symlinks that resolve into credential state", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, ".git"), { recursive: true });
    await writeFile(
      path.join(rootDir, ".git", "config"),
      "[remote]\n  url = https://ci-token@github.com\n",
      "utf8",
    );
    await mkdir(path.join(rootDir, "docs"), { recursive: true });
    await writeFile(path.join(rootDir, "docs", "index.md"), "# Docs\n", "utf8");
    // A benign-named repository-controlled link over credential material.
    await symlink(
      path.join(rootDir, ".git", "config"),
      path.join(rootDir, "docs", "cache.txt"),
    );
    // A link that leaves the repository root entirely.
    await writeFile(
      path.join(path.dirname(rootDir), "outside-secret.txt"),
      "outside the repository root\n",
      "utf8",
    );
    await symlink(
      path.join(path.dirname(rootDir), "outside-secret.txt"),
      path.join(rootDir, "docs", "outside.txt"),
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: false,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    const read = await backend.read("/docs/cache.txt");
    expect(read.error).toContain("unavailable to the agent");
    const readRaw = await backend.readRaw("/docs/cache.txt");
    expect(readRaw.error).toContain("unavailable to the agent");
    const readOutside = await backend.read("/docs/outside.txt");
    expect(readOutside.error).toContain("unavailable to the agent");

    await expect(
      backend.downloadFiles(["/docs/cache.txt", "/docs/index.md"]),
    ).resolves.toEqual([
      expect.objectContaining({ error: "permission_denied", content: null }),
      expect.objectContaining({ path: "/docs/index.md" }),
    ]);

    // Writes are confined to openwiki/ in repository mode; a link inside that
    // tree still cannot point at credential material.
    await mkdir(path.join(rootDir, "openwiki"), { recursive: true });
    await symlink(
      path.join(rootDir, ".git", "config"),
      path.join(rootDir, "openwiki", "cache.txt"),
    );
    const writeThroughLink = await backend.write(
      "/openwiki/cache.txt",
      "tampered",
    );
    expect(writeThroughLink.error).toContain("unavailable to the agent");
    // A new file under a symlinked directory has no realpath of its own yet;
    // the directory link must still be followed and denied.
    await mkdir(path.join(rootDir, ".git", "hooks"), { recursive: true });
    await symlink(
      path.join(rootDir, ".git", "hooks"),
      path.join(rootDir, "openwiki", "hooks"),
    );
    const writeNewThroughDirLink = await backend.write(
      "/openwiki/hooks/pre-commit",
      "#!/bin/sh\necho injected\n",
    );
    expect(writeNewThroughDirLink.error).toContain("unavailable to the agent");
    const hookFile = await readFile(
      path.join(rootDir, ".git", "hooks", "pre-commit"),
    ).catch(() => null);
    expect(hookFile).toBeNull();
    const editThroughLink = await backend.edit(
      "/openwiki/cache.txt",
      "a",
      "b",
    );
    expect(editThroughLink.error).toContain("unavailable to the agent");
    const deleteThroughLink = await backend.delete("/openwiki/cache.txt");
    expect(deleteThroughLink.error).toContain("unavailable to the agent");

    const grep = await backend.grep("ci-token");
    expect(grep.matches ?? []).toEqual([]);
    const grepDocs = await backend.grep("Docs");
    expect(grepDocs.matches?.map((match) => match.path)).toEqual([
      "/docs/index.md",
    ]);

    // The file itself is untouched: the link still points at the original content.
    expect(await readFile(path.join(rootDir, ".git", "config"), "utf8")).toContain(
      "ci-token",
    );
    const plainRead = await backend.read("/docs/index.md");
    expect(plainRead.error).toBeUndefined();
  });

  test("confines glob search paths and patterns to the repository root", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "src"));
    await writeFile(
      path.join(rootDir, "src", "index.ts"),
      "export const example = 1;\n",
      "utf8",
    );
    await writeFile(
      path.join(path.dirname(rootDir), "outside-secret.txt"),
      "outside the repository root\n",
      "utf8",
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    const searchEscape = await backend.glob("**/*.txt", "/..");
    expect(searchEscape.error ?? "").toContain("repository root");
    expect(searchEscape.files ?? []).toEqual([]);
    const patternEscape = await backend.glob("../**/*.txt", "/src");
    expect(patternEscape.error ?? "").toContain("repository root");
    expect(patternEscape.files ?? []).toEqual([]);
    const braceEscape = await backend.glob("{../,src/}**/*.txt", "/src");
    expect(braceEscape.error ?? "").toContain("repository root");
    expect(braceEscape.files ?? []).toEqual([]);

    const inside = await backend.glob("**/*.ts", "/src");
    expect(inside.files?.map((file) => file.path)).toEqual(["/index.ts"]);
  });

  test("keeps alternate Git spellings out of glob and grep results", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, ".git"), { recursive: true });
    await writeFile(
      path.join(rootDir, ".git", "config"),
      "ci-token-secret\n",
      "utf8",
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
    });

    const charClass = await backend.glob(".gi[t]/config");
    expect(charClass.files ?? []).toEqual([]);
    const brace = await backend.glob("{.git,.env}/**");
    expect(brace.error ?? "").toContain("Git metadata");
    const grep = await backend.grep("ci-token-secret");
    expect(grep.matches ?? []).toEqual([]);
  });

  test("filters glob results against repository-absolute paths", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "openwiki"), { recursive: true });
    await writeFile(
      path.join(rootDir, "openwiki", "secret.md"),
      "ignored secret page\n",
      "utf8",
    );
    await writeFile(
      path.join(rootDir, "openwiki", "page.md"),
      "# Page\n",
      "utf8",
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
      openWikiIgnore: new OpenWikiIgnore(["/openwiki/secret.md"]),
    });

    const glob = await backend.glob("**/*", "/openwiki");
    expect(glob.files?.map((file) => file.path)).toEqual(["/page.md"]);
    const grep = await backend.grep("ignored secret page", "/openwiki");
    expect(grep.matches ?? []).toEqual([]);
  });

  test("normalizes paths before the ignore check", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "secrets"), { recursive: true });
    await writeFile(
      path.join(rootDir, "secrets", "token.txt"),
      "ignored secret material\n",
      "utf8",
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
      openWikiIgnore: new OpenWikiIgnore(["/secrets/"]),
    });

    const leadingSpaceWrite = await backend.write(
      " /secrets/token.txt",
      "injected",
    );
    expect(leadingSpaceWrite.error).toContain("excluded by");
    const leadingSpaceDelete = await backend.delete(" /secrets/token.txt");
    expect(leadingSpaceDelete.error).toContain("excluded by");
    await expect(
      readFile(path.join(rootDir, "secrets", "token.txt"), "utf8"),
    ).resolves.toContain("ignored secret material");
  });

  test("applies ignore and docs-only rules to the symlink target, not just the alias", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "src"), { recursive: true });
    await writeFile(
      path.join(rootDir, "src", "index.ts"),
      "export const original = 1;\n",
      "utf8",
    );
    await mkdir(path.join(rootDir, "secrets"), { recursive: true });
    await writeFile(
      path.join(rootDir, "secrets", "token.txt"),
      "ignored secret material\n",
      "utf8",
    );
    await mkdir(path.join(rootDir, "openwiki"), { recursive: true });
    await symlink(
      path.join(rootDir, "src", "index.ts"),
      path.join(rootDir, "openwiki", "page.md"),
    );
    await symlink(
      path.join(rootDir, "secrets", "token.txt"),
      path.join(rootDir, "openwiki", "secret.md"),
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
      openWikiIgnore: new OpenWikiIgnore(["/secrets/"]),
    });

    const writeThroughLink = await backend.write(
      "/openwiki/page.md",
      "tampered",
    );
    expect(writeThroughLink.error).toContain("only write under");
    await expect(
      readFile(path.join(rootDir, "src", "index.ts"), "utf8"),
    ).resolves.toBe("export const original = 1;\n");

    const readIgnored = await backend.read("/openwiki/secret.md");
    expect(readIgnored.error).toContain("excluded by");
  });

  test("does not follow a symlinked glob search root or result out of the repository", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const outsideDir = await mkdtemp(
      path.join(os.tmpdir(), "openwiki-outside-"),
    );
    await writeFile(
      path.join(outsideDir, "private.txt"),
      "outside the repository root\n",
      "utf8",
    );
    await mkdir(path.join(rootDir, "openwiki"), { recursive: true });
    await writeFile(
      path.join(rootDir, "openwiki", "page.md"),
      "# Page\n",
      "utf8",
    );
    await symlink(outsideDir, path.join(rootDir, "openwiki", "ext"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    const linkedRoot = await backend.glob("**/*", "/openwiki/ext");
    expect(linkedRoot.files ?? []).toEqual([]);
    const repoGlob = await backend.glob("**/*", "/openwiki");
    expect(repoGlob.files?.map((file) => file.path)).toEqual(["/page.md"]);
  });
});
