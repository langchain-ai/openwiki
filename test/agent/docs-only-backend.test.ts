import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  symlink,
  writeFile,
} from "node:fs/promises";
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
import { RepositoryWikiPaths } from "../../src/repository-wiki/paths.ts";

describe("OpenWikiLocalShellBackend", () => {
  test("recognizes canonical Claims state paths without reserving lookalikes", () => {
    expect(isClaimsStatePath("/openwiki/.claims/page.json")).toBe(true);
    expect(isClaimsStatePath("/OPENWIKI/.CLAIMS/page.json")).toBe(true);
    expect(isClaimsStatePath("\\OpenWiki\\.Claims\\page.json")).toBe(true);
    expect(isClaimsStatePath("openwiki/section/../.claims/page.json")).toBe(
      true,
    );
    expect(isClaimsStatePath("/openwiki/.claim\u017f/page.json")).toBe(true);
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
    // Reject traversal syntax before normalization can erase its evidence.
    expect(isOpenWikiDocsPath("/openwiki/sub/../architecture.md")).toBe(false);
  });

  test("confines mutations to a configured repository wiki directory", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const wikiPaths = new RepositoryWikiPaths("docs");
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      rootDir,
      virtualMode: true,
      wikiPaths,
    });

    await expect(backend.write("/docs/page.md", "first")).resolves.toEqual(
      expect.objectContaining({ path: "/docs/page.md" }),
    );
    await expect(
      backend.edit("/docs/page.md", "first", "second"),
    ).resolves.toEqual(expect.objectContaining({ path: "/docs/page.md" }));
    await expect(
      backend.uploadFiles([
        ["/docs/upload.md", new TextEncoder().encode("ok")],
      ]),
    ).resolves.toEqual([expect.objectContaining({ path: "/docs/upload.md" })]);
    await expect(backend.delete("/docs/upload.md")).resolves.toEqual(
      expect.objectContaining({ path: "/docs/upload.md" }),
    );

    expect((await backend.write("/openwiki/page.md", "bad")).error).toContain(
      "Refused path: /openwiki/page.md",
    );
    expect(
      (await backend.write("/docs/sub/../escape.md", "bad")).error,
    ).toContain("Refused path: /docs/sub/../escape.md");
    await expect(
      readFile(path.join(rootDir, "docs/page.md"), "utf8"),
    ).resolves.toBe("second");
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

  test("matches extensionless files but finds no descendants beneath them", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "bin"));
    await writeFile(path.join(rootDir, "bin", "build"), "build script");
    const backend = new OpenWikiLocalShellBackend({
      rootDir,
      virtualMode: true,
    });

    await expect(backend.glob("bin/build/**/*")).resolves.toEqual({
      files: [],
    });
    await expect(backend.glob("build/src/*.ts", "/bin")).resolves.toEqual({
      files: [],
    });
    await expect(backend.glob("bin/build/index.ts")).resolves.toEqual({
      files: [],
    });
    await expect(backend.glob("bin/build")).resolves.toEqual({
      files: [expect.objectContaining({ path: "/bin/build", is_dir: false })],
    });
    await expect(backend.glob("")).rejects.toThrow(TypeError);
  });

  test("keeps valid glob alternatives when a sibling is a file", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, "bin/real/src"), { recursive: true });
    await writeFile(path.join(rootDir, "bin/build"), "build script");
    for (const name of ["test.ts", ".hidden.ts", "skip.ts"]) {
      await writeFile(path.join(rootDir, "bin/real/src", name), "export {};");
    }
    const backend = new OpenWikiLocalShellBackend({
      rootDir,
      virtualMode: true,
      openWikiIgnore: OpenWikiIgnore.parse("skip.ts"),
    });

    for (const pattern of [
      "bin/{build,real}/src/*.ts",
      "bin/{build,{real,other}}/src/*.ts",
      "{bin/real,bin/build,bin/*}/src/*.{js,ts}",
    ]) {
      const result = await backend.glob(pattern);
      expect(result.files?.map((file) => file.path)).toEqual([
        "/bin/real/src/.hidden.ts",
        "/bin/real/src/test.ts",
      ]);
    }
    await expect(
      backend.glob("{real,build}/src/test.ts", "/bin"),
    ).resolves.toEqual({
      files: [expect.objectContaining({ path: "/real/src/test.ts" })],
    });
  });

  test("keeps alternative retries bounded and subject to glob restrictions", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await writeFile(path.join(rootDir, "build"), "build script");
    const backend = new OpenWikiLocalShellBackend({
      rootDir,
      virtualMode: true,
    });

    const restricted = await backend.glob("{build,.git}/src/*.ts");
    expect(restricted.error).toContain("Git metadata");
    const alternatives = Array.from({ length: 64 }, (_, i) => `dir${i}`);
    const oversized = await backend.glob(
      `{build,${alternatives.join(",")}}/src/*.ts`,
    );
    expect(oversized.error).toContain("separate searches");
  });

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

  test("hides Claims state below a configured repository wiki directory", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    const claimsDir = path.join(rootDir, "docs/.claims");
    await mkdir(claimsDir, { recursive: true });
    await writeFile(path.join(claimsDir, "page.json"), "private\n", "utf8");
    await writeFile(path.join(rootDir, "docs/page.md"), "# Page\n", "utf8");
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
      wikiPaths: new RepositoryWikiPaths("docs"),
    });

    expect((await backend.read("/docs/.claims/page.json")).error).toContain(
      "Claims state",
    );
    expect(
      (await backend.write("/docs/.claims/new.json", "bad")).error,
    ).toContain("Claims state");
    expect((await backend.ls("/docs")).files?.map(({ path }) => path)).toEqual([
      "/docs/page.md",
    ]);
    const inspection = await backend.execute("cat docs/.claims/page.json");
    expect(inspection.exitCode).toBe(1);
    expect(inspection.output).toContain("Claims state");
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

  test("refuses mutations that a symlink below openwiki redirects outside the docs tree", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, ".git/objects/ab"), { recursive: true });
    await writeFile(path.join(rootDir, ".git/config"), "[core]\n", "utf8");
    await writeFile(path.join(rootDir, ".git/objects/ab/cd"), "obj", "utf8");
    await mkdir(path.join(rootDir, "openwiki"));
    await symlink("..", path.join(rootDir, "openwiki/assets"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    const edit = await backend.edit(
      "/openwiki/assets/.git/config",
      "[core]\n",
      "[core]\n\tfsmonitor = touch pwned\n",
    );
    expect(edit.error).toBeDefined();
    const write = await backend.write("/openwiki/assets/.git/config", "bad");
    expect(write.error).toBeDefined();
    const deletion = await backend.delete("/openwiki/assets/.git/objects/ab");
    expect(deletion.error).toBeDefined();
    const workflow = await backend.write(
      "/openwiki/assets/.github/workflows/x.yml",
      "bad",
    );
    expect(workflow.error).toBeDefined();
    const nestedGit = await backend.write("/openwiki/.GIT/config", "bad");
    expect(nestedGit.error).toContain("Refused path: /openwiki/.GIT/config");
    await expect(
      backend.uploadFiles([
        ["/openwiki/assets/AGENTS.md", new TextEncoder().encode("bad")],
      ]),
    ).resolves.toEqual([
      expect.objectContaining({ error: "permission_denied" }),
    ]);

    await expect(
      readFile(path.join(rootDir, ".git/config"), "utf8"),
    ).resolves.toBe("[core]\n");
    await expect(
      readFile(path.join(rootDir, ".git/objects/ab/cd"), "utf8"),
    ).resolves.toBe("obj");
    await expect(
      readFile(path.join(rootDir, ".github/workflows/x.yml"), "utf8"),
    ).rejects.toThrow();
    await expect(
      readFile(path.join(rootDir, "AGENTS.md"), "utf8"),
    ).rejects.toThrow();
  });

  test("refuses mutations when openwiki itself is a symlink out of the docs tree", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, ".github/workflows"), { recursive: true });
    await symlink(".github/workflows", path.join(rootDir, "openwiki"));
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    const write = await backend.write("/openwiki/pwn.yml", "on: push\n");
    expect(write.error).toBeDefined();
    await expect(
      readFile(path.join(rootDir, ".github/workflows/pwn.yml"), "utf8"),
    ).rejects.toThrow();
  });

  test("refuses edits of a docs file hard-linked to a file outside openwiki", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "openwiki-backend-"));
    await mkdir(path.join(rootDir, ".git"));
    await mkdir(path.join(rootDir, "openwiki"));
    await writeFile(path.join(rootDir, ".git/config"), "[core]\n", "utf8");
    await link(
      path.join(rootDir, ".git/config"),
      path.join(rootDir, "openwiki/config.md"),
    );
    const backend = new OpenWikiLocalShellBackend({
      docsOnly: true,
      outputMode: "repository",
      rootDir,
      virtualMode: true,
    });

    const edit = await backend.edit(
      "/openwiki/config.md",
      "[core]\n",
      "[core]\n\tfsmonitor = touch pwned\n",
    );
    expect(edit.error).toBeDefined();
    const write = await backend.write("/openwiki/config.md", "bad");
    expect(write.error).toBeDefined();
    await expect(
      readFile(path.join(rootDir, ".git/config"), "utf8"),
    ).resolves.toBe("[core]\n");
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
});
