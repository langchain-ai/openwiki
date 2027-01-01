import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ClaimsStore } from "../../src/claims/brains/code/store.ts";
import {
  readWikiSections,
  searchWiki,
  type WikiSearchResponse,
  type WikiSearchResults,
} from "../../src/retrieval/wiki.ts";
import {
  saveWikiWorkspaces,
  setActiveWikiWorkspace,
} from "../../src/linking/wiki-workspaces.ts";

/**
 * Temporary repository roots removed after each test.
 */
const temporaryRoots: string[] = [];

/**
 * Original workspace registry override restored after each test.
 */
const originalConfigDirectory = process.env.OPENWIKI_CONFIG_DIR;

/**
 * Inputs used to render one generated wiki-page fixture.
 */
interface WikiPageFixture {
  /**
   * Human-readable page title.
   */
  title: string;

  /**
   * Retrieval-oriented page description.
   */
  description: string;

  /**
   * Repository-relative source path placed in frontmatter.
   */
  source: string;

  /**
   * Authored Markdown below the page title.
   */
  body: string;
}

/**
 * Creates an isolated wiki root with an architecture directory.
 *
 * @returns Absolute temporary repository root.
 */
async function createRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "openwiki-retrieval-"));
  temporaryRoots.push(root);
  await mkdir(path.join(root, "openwiki/architecture"), { recursive: true });
  return root;
}

/**
 * Creates one linkable repository wiki below a temporary workspace.
 *
 * @param workspace - Shared workspace root.
 * @param name - Repository directory and expected wiki ID.
 * @returns Absolute repository root.
 */
async function createLinkedRoot(
  workspace: string,
  name: string,
  wikiDirectory = "openwiki",
): Promise<string> {
  const root = path.join(workspace, name);
  await mkdir(path.join(root, ".git"), { recursive: true });
  await mkdir(path.join(root, wikiDirectory, "architecture"), {
    recursive: true,
  });
  await writeFile(
    path.join(root, wikiDirectory, "quickstart.md"),
    `# ${name} quickstart\n`,
    "utf8",
  );
  await writeFile(
    path.join(root, wikiDirectory, ".last-update.json"),
    "{}\n",
    "utf8",
  );
  if (wikiDirectory !== "openwiki") {
    await writeFile(
      path.join(root, ".openwiki.json"),
      `${JSON.stringify({ wikiDirectory })}\n`,
      "utf8",
    );
  }
  return root;
}

/**
 * Renders one complete OKF wiki-page fixture.
 *
 * @param options - Page metadata, source, and authored body.
 * @returns Complete Markdown page.
 */
function page(options: WikiPageFixture): string {
  return [
    "---",
    "type: guide",
    `title: ${options.title}`,
    `description: ${options.description}`,
    "sources:",
    "  - id: source",
    `    resource: repo://${options.source}`,
    "---",
    "",
    `# ${options.title}`,
    "",
    options.body,
    "",
  ].join("\n");
}

/**
 * Narrows one search response expected to contain ranked results.
 *
 * @param response - Search response under test.
 * @returns Successful ranked search response.
 */
function requireSearchResults(response: WikiSearchResponse): WikiSearchResults {
  if (!("results" in response)) {
    throw new Error("Expected a resolved wiki search scope.");
  }
  return response;
}

beforeEach(async () => {
  const configDirectory = await mkdtemp(
    path.join(os.tmpdir(), "openwiki-retrieval-config-"),
  );
  temporaryRoots.push(configDirectory);
  process.env.OPENWIKI_CONFIG_DIR = configDirectory;
});

afterEach(async () => {
  if (originalConfigDirectory === undefined) {
    delete process.env.OPENWIKI_CONFIG_DIR;
  } else {
    process.env.OPENWIKI_CONFIG_DIR = originalConfigDirectory;
  }
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("repository wiki retrieval", () => {
  test("searches and reads actual paths across a mixed-directory workspace", async () => {
    const workspace = await mkdtemp(
      path.join(os.tmpdir(), "openwiki-retrieval-mixed-"),
    );
    temporaryRoots.push(workspace);
    const current = await createLinkedRoot(workspace, "current");
    const custom = await createLinkedRoot(workspace, "custom", "docs");
    await writeFile(
      path.join(custom, "docs/architecture/runtime.md"),
      page({
        title: "Runtime",
        description: "Custom runtime behavior.",
        source: "src/runtime.ts",
        body: "## Startup\n\nThe CYAN_START token begins custom startup.",
      }),
      "utf8",
    );
    await saveWikiWorkspaces([{ name: "Platform", roots: [current, custom] }], {
      configDirectory: process.env.OPENWIKI_CONFIG_DIR,
    });

    const response = requireSearchResults(
      await searchWiki(current, { query: "CYAN_START" }),
    );
    const result = response.results[0];
    expect(result).toMatchObject({
      ref: ["docs/architecture/runtime.md#startup"],
      wiki: "custom",
    });
    const read = await readWikiSections(current, {
      page: result?.ref[0]?.split("#")[0] ?? "",
      sections: ["startup"],
      wiki: result?.wiki,
    });
    expect(read.page).toBe("docs/architecture/runtime.md");
    expect(read.sections[0]?.content).toContain("CYAN_START");
    expect(read.wiki).toBe("custom");
  });

  test("introduction matches return a reference that reads the matching prose", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/service.md"),
      page({
        title: "Service",
        description: "Service operation guide.",
        source: "src/service.ts",
        body: [
          "The emergency shutdown token is QUARTZ_ABORT.",
          "",
          "## Installation",
          "",
          "Install the service with npm.",
          "",
          "## Logging",
          "",
          "Logs go to stdout.",
        ].join("\n"),
      }),
      "utf8",
    );

    const response = requireSearchResults(
      await searchWiki(root, { query: "QUARTZ_ABORT" }),
    );
    expect(response.results.flatMap((result) => result.ref)).toEqual([
      "openwiki/architecture/service.md#service",
    ]);
    expect(response.results[0]?.content).toContain("emergency shutdown token");
    const read = await readWikiSections(root, {
      page: "openwiki/architecture/service.md",
      sections: ["service"],
    });
    expect(read.sections[0]?.content).toContain("QUARTZ_ABORT");

    const sectionResponse = requireSearchResults(
      await searchWiki(root, { query: "stdout" }),
    );
    expect(sectionResponse.results.flatMap((result) => result.ref)).toEqual([
      "openwiki/architecture/service.md#logging",
    ]);
  });

  test("page metadata matches do not return the full-page introduction reference", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/service.md"),
      page({
        title: "Service",
        description: "Service operation guide.",
        source: "src/service.ts",
        body: [
          "The emergency shutdown token is QUARTZ_ABORT.",
          "",
          "## Installation",
          "",
          "Install with npm.",
          "",
          "## Logging",
          "",
          "Logs go to stdout.",
        ].join("\n"),
      }),
      "utf8",
    );

    for (const query of ["Service", "operation", "src/service.ts"]) {
      const response = requireSearchResults(await searchWiki(root, { query }));
      expect(response.results.length).toBeGreaterThan(0);
      expect(response.results.flatMap((result) => result.ref)).not.toContain(
        "openwiki/architecture/service.md#service",
      );
    }
  });

  test("does not add an introduction result when the title has no prose", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/service.md"),
      page({
        title: "Service",
        description: "Service operation guide.",
        source: "src/service.ts",
        body: "## Logging\n\nLogs go to stdout.",
      }),
      "utf8",
    );
    const response = requireSearchResults(
      await searchWiki(root, { query: "Service" }),
    );
    expect(response.results.flatMap((result) => result.ref)).toEqual([
      "openwiki/architecture/service.md#logging",
    ]);
  });

  test("keeps the page-level fallback readable for pages without subsections", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/service.md"),
      page({
        title: "Service",
        description: "Service operation guide.",
        source: "src/service.ts",
        body: "The emergency shutdown token is QUARTZ_ABORT.",
      }),
      "utf8",
    );
    const response = requireSearchResults(
      await searchWiki(root, { query: "QUARTZ_ABORT" }),
    );
    expect(response.results.flatMap((result) => result.ref)).toEqual([
      "openwiki/architecture/service.md#service",
    ]);
    const read = await readWikiSections(root, {
      page: "openwiki/architecture/service.md",
      sections: ["service"],
    });
    expect(read.sections[0]?.content).toContain("QUARTZ_ABORT");
  });

  test("search returns compact section references for progressive reads", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/payments.md"),
      page({
        title: "Payment Runtime",
        description: "Payment execution, retries, and failure handling.",
        source: "src/payments/service.ts",
        body: [
          "Requests enter through the payment service.",
          "",
          "## Retry control",
          "",
          "The circuit breaker owns the retry budget and exponential backoff.",
          "",
          "This additional paragraph is intentionally absent from the compact search excerpt.",
          "",
          "## Settlement",
          "",
          "Successful authorizations are settled asynchronously.",
        ].join("\n"),
      }),
      "utf8",
    );

    const result = requireSearchResults(
      await searchWiki(root, {
        query: "Where is the retry budget and circuit breaker enforced?",
      }),
    );

    expect(result.results[0]).toMatchObject({
      kind: "section",
      ref: ["openwiki/architecture/payments.md#retry-control"],
    });
    expect(result.results[0]?.content).toContain("exponential backoff");
    expect(result.results[0]?.content).not.toContain("intentionally absent");
  });

  test("creates safe anchors from headings containing nested HTML", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/anchors.md"),
      page({
        title: "Anchor Safety",
        description: "Heading anchor safety behavior.",
        source: "src/anchors.ts",
        body: [
          "## <em>Retry</em> <script<script>>control</script>",
          "",
          "The circuit breaker owns nested sanitization behavior.",
        ].join("\n"),
      }),
      "utf8",
    );

    const result = requireSearchResults(
      await searchWiki(root, { query: "nested sanitization circuit breaker" }),
    );
    const reference = result.results[0]?.ref[0];

    expect(reference).toMatch(
      /^openwiki\/architecture\/anchors\.md#[\p{L}\p{N}_-]+$/u,
    );
    expect(reference).not.toContain("<script");
  });

  test("source paths boost otherwise ambiguous matches", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/api.md"),
      page({
        title: "API Validation",
        description: "Request validation.",
        source: "src/api/validate.ts",
        body: "## Validation\n\nValidation rejects malformed requests.",
      }),
      "utf8",
    );
    await writeFile(
      path.join(root, "openwiki/architecture/jobs.md"),
      page({
        title: "Job Validation",
        description: "Queued job validation.",
        source: "src/jobs/validate.ts",
        body: "## Validation\n\nValidation rejects malformed queued requests.",
      }),
      "utf8",
    );

    const result = requireSearchResults(
      await searchWiki(root, {
        query: "validation rejects malformed requests",
        paths: ["src/jobs/validate.ts"],
        limit: 1,
      }),
    );

    expect(result.results[0]?.ref).toEqual([
      "openwiki/architecture/jobs.md#validation",
    ]);
  });

  test("read returns exact complete sections in request order", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/payments.md"),
      page({
        title: "Payment Runtime",
        description: "Payment behavior.",
        source: "src/payments.ts",
        body: [
          "## Retry control",
          "",
          "The first retry section.",
          "",
          "### Limits",
          "",
          "The child section stays with its parent.",
          "",
          "## Retry control",
          "",
          "The repeated retry section.",
        ].join("\n"),
      }),
      "utf8",
    );

    const result = await readWikiSections(root, {
      page: "openwiki/architecture/payments.md",
      sections: ["retry-control-1", "retry-control"],
    });

    expect(result.page).toBe("openwiki/architecture/payments.md");
    expect(result.sections).toEqual([
      {
        section: "retry-control-1",
        content: "## Retry control\n\nThe repeated retry section.",
      },
      {
        section: "retry-control",
        content: [
          "## Retry control",
          "",
          "The first retry section.",
          "",
          "### Limits",
          "",
          "The child section stays with its parent.",
        ].join("\n"),
      },
    ]);
  });

  test("read returns recorded sources and Claim versions only when requested", async () => {
    const root = await createRoot();
    const pagePath = path.join(root, "openwiki/architecture/service.md");
    await writeFile(
      pagePath,
      [
        "---",
        "type: architecture",
        "title: Service limit",
        "description: Describes the configured request item limit.",
        "tags: [service]",
        "sources:",
        "  - id: service-source",
        "    resource: repo://src/service.ts#L1-L1",
        "  - id: config-source",
        "    resource: repo://src/config.ts",
        "---",
        "",
        "# Service limit",
        "",
        "## Contract",
        "",
        "The service accepts at most ten items.",
        "",
      ].join("\n"),
      "utf8",
    );
    const store = new ClaimsStore(root);
    const evidenceVersion = `sha256:${"b".repeat(64)}`;
    await store.writePage("/openwiki/architecture/service.md", {
      schemaVersion: 1,
      pageVersion: await store.hashPage("/openwiki/architecture/service.md"),
      claims: [
        {
          id: "claim-service-limit",
          statement: "The service accepts at most ten items.",
          evidence: [
            {
              resource: "repo://src/service.ts#L1-L1",
              version: evidenceVersion,
            },
          ],
        },
      ],
    });

    const request = {
      page: "openwiki/architecture/service.md",
      sections: ["contract"],
    } as const;
    await expect(readWikiSections(root, request)).resolves.not.toHaveProperty(
      "provenance",
    );
    await expect(
      readWikiSections(root, { ...request, includeProvenance: true }),
    ).resolves.toEqual({
      page: "openwiki/architecture/service.md",
      sections: [
        {
          section: "contract",
          content: "## Contract\n\nThe service accepts at most ten items.",
        },
      ],
      provenance: {
        sources: [
          {
            id: "service-source",
            resource: "repo://src/service.ts#L1-L1",
          },
          {
            id: "config-source",
            resource: "repo://src/config.ts",
          },
        ],
        claims: [
          {
            id: "claim-service-limit",
            evidence: [
              {
                resource: "repo://src/service.ts#L1-L1",
                version: evidenceVersion,
              },
            ],
          },
        ],
      },
    });
  });

  test("read provenance is empty when a page has no persisted Claims", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/service.md"),
      page({
        title: "Service",
        description: "Service operation guide.",
        source: "src/service.ts",
        body: "## Contract\n\nThe service accepts at most ten items.",
      }),
      "utf8",
    );

    const read = await readWikiSections(root, {
      page: "openwiki/architecture/service.md",
      sections: ["contract"],
      includeProvenance: true,
    });

    expect(read.provenance).toEqual({
      sources: [{ id: "source", resource: "repo://src/service.ts" }],
      claims: [],
    });
  });

  test("read keeps every duplicate heading reachable when one already owns the suffix", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/payments.md"),
      page({
        title: "Payment Runtime",
        description: "Payment behavior.",
        source: "src/payments.ts",
        body: [
          "## Retry control",
          "",
          "The first retry section.",
          "",
          "## Retry control 1",
          "",
          "The section whose own slug already claims the `-1` anchor.",
          "",
          "## Retry control",
          "",
          "The repeated retry section.",
        ].join("\n"),
      }),
      "utf8",
    );

    const result = await readWikiSections(root, {
      page: "openwiki/architecture/payments.md",
      sections: ["retry-control", "retry-control-1", "retry-control-2"],
    });

    expect(result.sections).toEqual([
      {
        section: "retry-control",
        content: "## Retry control\n\nThe first retry section.",
      },
      {
        section: "retry-control-1",
        content:
          "## Retry control 1\n\nThe section whose own slug already claims the `-1` anchor.",
      },
      {
        section: "retry-control-2",
        content: "## Retry control\n\nThe repeated retry section.",
      },
    ]);
  });

  test("symbol-only headings return references that read can open", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/release.md"),
      page({
        title: "Release Process",
        description: "Release behavior.",
        source: "src/release.ts",
        body: [
          "## 🚀",
          "",
          "The launch token is MARIGOLD_LAUNCH.",
          "",
          "## Section",
          "",
          "The real section token is MARIGOLD_REAL.",
          "",
          "## ⚠️",
          "",
          "The warning token is MARIGOLD_WARN.",
        ].join("\n"),
      }),
      "utf8",
    );

    const references = [];
    for (const query of ["MARIGOLD_LAUNCH", "MARIGOLD_REAL", "MARIGOLD_WARN"]) {
      const result = requireSearchResults(await searchWiki(root, { query }));
      references.push(result.results[0]?.ref[0]);
    }

    // Only the empty GitHub anchor is replaced; real and suffixed anchors keep their GitHub form.
    expect(references).toEqual([
      "openwiki/architecture/release.md#section-1",
      "openwiki/architecture/release.md#section",
      "openwiki/architecture/release.md#-1",
    ]);

    const read = await readWikiSections(root, {
      page: "openwiki/architecture/release.md",
      sections: references.map((reference) => String(reference).split("#")[1]),
    });
    expect(read.sections.map(({ content }) => content)).toEqual([
      "## 🚀\n\nThe launch token is MARIGOLD_LAUNCH.",
      "## Section\n\nThe real section token is MARIGOLD_REAL.",
      "## ⚠️\n\nThe warning token is MARIGOLD_WARN.",
    ]);
  });

  test("keeps combining marks in heading anchors like GitHub", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/translation.md"),
      page({
        title: "Translation",
        description: "Translated page behavior.",
        source: "src/translation.ts",
        body: [
          "## हिन्दी अनुवाद",
          "",
          "The Hindi token is SAFFRON_HINDI.",
          "",
          "## Café setup",
          "",
          "The decomposed accent token is SAFFRON_ACCENT.",
        ].join("\n"),
      }),
      "utf8",
    );

    const references = [];
    for (const query of ["SAFFRON_HINDI", "SAFFRON_ACCENT"]) {
      const result = requireSearchResults(await searchWiki(root, { query }));
      references.push(result.results[0]?.ref[0]);
    }

    // GitHub keeps Devanagari vowel signs and a decomposed acute accent in the anchor.
    expect(references).toEqual([
      "openwiki/architecture/translation.md#हिन्दी-अनुवाद",
      "openwiki/architecture/translation.md#café-setup",
    ]);

    const read = await readWikiSections(root, {
      page: "openwiki/architecture/translation.md",
      sections: ["हिन्दी-अनुवाद", "café-setup"],
    });
    expect(read.sections.map(({ content }) => content)).toEqual([
      "## हिन्दी अनुवाद\n\nThe Hindi token is SAFFRON_HINDI.",
      "## Café setup\n\nThe decomposed accent token is SAFFRON_ACCENT.",
    ]);
  });

  test("linked search spans repositories and identifies results for exact reads", async () => {
    const workspace = await mkdtemp(
      path.join(os.tmpdir(), "openwiki-retrieval-"),
    );
    temporaryRoots.push(workspace);
    const controlPlane = await createLinkedRoot(workspace, "control-plane");
    const dataPlane = await createLinkedRoot(workspace, "data-plane");
    await writeFile(
      path.join(controlPlane, "openwiki/architecture/routing.md"),
      page({
        title: "Control Plane Routing",
        description: "Desired route distribution and reconciliation.",
        source: "src/routes/reconciler.ts",
        body: "## Route publication\n\nThe control plane publishes signed route snapshots to every data-plane cell.",
      }),
      "utf8",
    );
    await writeFile(
      path.join(dataPlane, "openwiki/architecture/requests.md"),
      page({
        title: "Data Plane Requests",
        description: "Runtime request execution.",
        source: "src/runtime/request.ts",
        body: "## Request execution\n\nThe data plane applies the active route snapshot to each request.",
      }),
      "utf8",
    );
    await saveWikiWorkspaces([
      { name: "Payments", roots: [controlPlane, dataPlane] },
    ]);

    const search = requireSearchResults(
      await searchWiki(dataPlane, {
        query: "Who publishes signed route snapshots?",
      }),
    );

    expect(search).toMatchObject({
      workspace: { id: "payments", name: "Payments", wikiCount: 2 },
      wikis: [
        { id: "control-plane", name: "control-plane" },
        { id: "data-plane", name: "data-plane" },
      ],
    });
    expect(search.results[0]).toMatchObject({
      wiki: "control-plane",
      ref: ["openwiki/architecture/routing.md#route-publication"],
    });
    await expect(
      readWikiSections(dataPlane, {
        wiki: "control-plane",
        page: "openwiki/architecture/routing.md",
        sections: ["route-publication"],
      }),
    ).resolves.toEqual({
      wiki: "control-plane",
      page: "openwiki/architecture/routing.md",
      sections: [
        {
          section: "route-publication",
          content:
            "## Route publication\n\nThe control plane publishes signed route snapshots to every data-plane cell.",
        },
      ],
    });
    await expect(
      readWikiSections(dataPlane, {
        wiki: "control-plane",
        page: "openwiki/architecture/routing.md",
        sections: ["route-publication"],
        includeProvenance: true,
      }),
    ).resolves.toMatchObject({
      wiki: "control-plane",
      provenance: {
        sources: [
          {
            id: "source",
            resource: "repo://src/routes/reconciler.ts",
          },
        ],
        claims: [],
      },
    });
  });

  test("linked reads default locally and reject undiscovered wiki identities", async () => {
    const workspace = await mkdtemp(
      path.join(os.tmpdir(), "openwiki-retrieval-"),
    );
    temporaryRoots.push(workspace);
    const controlPlane = await createLinkedRoot(workspace, "control-plane");
    const dataPlane = await createLinkedRoot(workspace, "data-plane");
    await writeFile(
      path.join(dataPlane, "openwiki/architecture/runtime.md"),
      page({
        title: "Runtime",
        description: "Data-plane runtime.",
        source: "src/runtime.ts",
        body: "## Startup\n\nThe runtime verifies its route snapshot.",
      }),
      "utf8",
    );
    await saveWikiWorkspaces([
      { name: "Payments", roots: [controlPlane, dataPlane] },
    ]);

    await expect(
      readWikiSections(dataPlane, {
        page: "openwiki/architecture/runtime.md",
        sections: ["startup"],
      }),
    ).resolves.not.toHaveProperty("wiki");
    await expect(
      readWikiSections(dataPlane, {
        wiki: "unknown-service",
        page: "openwiki/architecture/runtime.md",
        sections: ["startup"],
      }),
    ).rejects.toThrow("Unknown wiki ID");
  });

  test("returns workspace choices until an overlap is active or explicit", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "openwiki-retrieval-"),
    );
    temporaryRoots.push(directory);
    const shared = await createLinkedRoot(directory, "shared");
    const payments = await createLinkedRoot(directory, "payments");
    const platform = await createLinkedRoot(directory, "platform");
    await saveWikiWorkspaces([
      { name: "Payments", roots: [shared, payments] },
      { name: "Platform", roots: [shared, platform] },
    ]);

    await expect(
      searchWiki(shared, { query: "request routing" }),
    ).resolves.toEqual({
      status: "workspace_required",
      wiki: { id: "shared", name: "shared" },
      workspaces: [
        { id: "payments", name: "Payments", wikiCount: 2 },
        { id: "platform", name: "Platform", wikiCount: 2 },
      ],
    });

    await setActiveWikiWorkspace(shared, "platform");
    await expect(
      searchWiki(shared, { query: "request routing" }),
    ).resolves.toMatchObject({ workspace: { id: "platform" }, results: [] });
    await expect(
      searchWiki(shared, {
        query: "request routing",
        workspace: "Payments",
      }),
    ).resolves.toMatchObject({ workspace: { id: "payments" }, results: [] });
  });

  test("returns no search results when the repository has no wiki", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "openwiki-retrieval-"));
    temporaryRoots.push(root);
    await expect(searchWiki(root, { query: "architecture" })).resolves.toEqual({
      results: [],
    });
  });

  test("ignores hidden and deprecated pages and treats FTS operators as data", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/.private.md"),
      page({
        title: "Private",
        description: "Hidden internal notes.",
        source: "src/private.ts",
        body: "## Hidden\n\nhiddenonly",
      }),
      "utf8",
    );
    await writeFile(
      path.join(root, "openwiki/architecture/retired.md"),
      page({
        title: "Retired",
        description: "Deprecated notes.",
        source: "src/retired.ts",
        body: "## Retired\n\nretiredonly",
      }).replace("type: guide", "type: guide\nstatus: deprecated"),
      "utf8",
    );

    await expect(searchWiki(root, { query: "hiddenonly" })).resolves.toEqual({
      results: [],
    });
    await expect(searchWiki(root, { query: "retiredonly" })).resolves.toEqual({
      results: [],
    });
    await expect(searchWiki(root, { query: '" OR * NOT (' })).resolves.toEqual({
      results: [],
    });
    await expect(
      readWikiSections(root, {
        page: "openwiki/architecture/.private.md",
        sections: ["hidden"],
      }),
    ).rejects.toThrow("non-structural Markdown path");
  });

  test("excludes pages whose status is not current but keeps drafts", async () => {
    // OKF §5.4: a value outside the vocabulary is not stable, so it is excluded
    // like `deprecated`; `draft` is still current knowledge.
    const root = await createRoot();
    for (const [name, status] of [
      ["reviewed", "reviewed"],
      ["draft", "draft"],
    ]) {
      await writeFile(
        path.join(root, `openwiki/architecture/${name}.md`),
        page({
          title: name,
          description: `${name} notes.`,
          source: `src/${name}.ts`,
          body: `## Notes\n\n${name}only`,
        }).replace("type: guide", `type: guide\nstatus: ${status}`),
        "utf8",
      );
    }

    await expect(searchWiki(root, { query: "reviewedonly" })).resolves.toEqual({
      results: [],
    });
    const drafts = requireSearchResults(
      await searchWiki(root, { query: "draftonly" }),
    );
    expect(drafts.results.flatMap((result) => result.ref)).toEqual([
      "openwiki/architecture/draft.md#notes",
    ]);
  });

  test("searches a scalar tags value as one tag", async () => {
    // OKF §11.2 rule 2: a scalar `tags` value is one tag.
    const root = await createRoot();
    await writeFile(
      path.join(root, "openwiki/architecture/service.md"),
      page({
        title: "Service",
        description: "Service operation guide.",
        source: "src/service.ts",
        body: "## Logging\n\nLogs go to stdout.",
      }).replace("type: guide", "type: guide\ntags: zanzibar"),
      "utf8",
    );

    const response = requireSearchResults(
      await searchWiki(root, { query: "zanzibar" }),
    );
    expect(response.results.flatMap((result) => result.ref)).toEqual([
      "openwiki/architecture/service.md#logging",
    ]);
  });

  test("read rejects structural pages and unknown sections", async () => {
    const root = await createRoot();
    await writeFile(path.join(root, "openwiki/index.md"), "# Index\n", "utf8");
    await writeFile(
      path.join(root, "openwiki/architecture/runtime.md"),
      page({
        title: "Runtime",
        description: "Runtime behavior.",
        source: "src/runtime.ts",
        body: "## Startup\n\nStartup validates configuration.",
      }),
      "utf8",
    );

    await expect(
      readWikiSections(root, {
        page: "openwiki/index.md",
        sections: ["index"],
      }),
    ).rejects.toThrow("non-structural Markdown path");
    await expect(
      readWikiSections(root, {
        page: "openwiki/architecture/runtime.md",
        sections: ["missing"],
      }),
    ).rejects.toThrow("Unknown section: missing");
  });
});

describe("multilingual section search", () => {
  const file = "openwiki/architecture/library.md";

  async function library(...bodies: string[]): Promise<string> {
    const root = await createRoot();
    const sections = bodies.map((body, i) => `## Item ${i}\n\n${body}`);
    await writeFile(
      path.join(root, file),
      ["# Library", ...sections].join("\n\n"),
    );
    return root;
  }

  async function refs(root: string, query: string): Promise<string[]> {
    const { results } = requireSearchResults(await searchWiki(root, { query }));
    return results.map((result) => result.ref[0]);
  }

  const indexQuestion = "搜索索引保留多久，为什么这样设计？";

  test.each([
    [
      "企业微信怎么删除聊天记录？",
      "企业微信聊天记录删除",
      "进入企业微信，选择聊天记录，点击删除。",
      "企业微信怎么删除好友？",
      "在通讯录选择好友。",
    ],
    [
      "钉钉群聊怎么导出历史消息？",
      "历史消息导出",
      "进入钉钉群聊，选择历史消息，点击导出。",
      "怎么导出微信群聊图片？",
      "长按图片后保存。",
    ],
    [
      "企业微信怎么导出聊天记录？",
      "聊天记录导出",
      "选择企业微信中的聊天记录，点击导出。",
      "怎么分享名片？",
      "登录个人微信后，打开名片. 导出二维码。",
    ],
    [
      "订单为什么自动取消？",
      "订单自动取消的原因",
      "订单超时未付款会自动取消。",
      "订单为什么自动续费？",
      "已开通会员。",
    ],
  ])(
    "keeps a more specific guide ahead of a partial FAQ for %s",
    async (query, heading, answer, other, body) => {
      const root = await createRoot();
      await writeFile(
        path.join(root, file),
        [
          "# 使用指南",
          "## " + heading + "\n\n" + answer,
          "## " + other + "\n\n" + body,
          query.includes("为什么")
            ? "## 为什么要实名？\n\n保障安全。"
            : "## 怎么修改头像？\n\n进入个人中心。",
        ].join("\n\n"),
      );
      expect((await refs(root, query))[0]).toBe(file + "#" + heading);
    },
  );

  test("does not transfer support between unrelated questions", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# 使用指南",
        "## 草稿自动保存\n\n避免断电导致草稿丢失。",
        "## 游戏为什么自动保存？\n\n游戏在通关后记录进度。",
        "## 为什么会闪退？\n\n检查草稿格式。",
        "## 网络\n\n连接状态。",
        "## 登录\n\n选择账号。",
        "## 设置\n\n显示选项。",
      ].join("\n\n"),
    );
    expect((await refs(root, "草稿为什么自动保存？"))[0]).toBe(
      file + "#草稿自动保存",
    );
  });

  test("checks an abbreviated heading against its own product page", async () => {
    const root = await createRoot();
    const faq = (title: string, question: string, answer: string) =>
      [
        "---",
        "title: " + title,
        "---",
        "# " + title,
        "",
        "## " + question,
        "",
        answer,
      ].join("\n");
    await writeFile(
      path.join(root, file),
      faq("企业微信", "怎么导出聊天记录？", "管理员在会话存档中点击导出。"),
    );
    await writeFile(
      path.join(root, "openwiki/architecture/personal.md"),
      faq("个人微信", "怎么导出个人微信聊天记录？", "点击导出。"),
    );
    expect((await refs(root, "企业微信怎么导出聊天记录？"))[0]).toBe(
      file + "#怎么导出聊天记录",
    );
  });

  test("does not let a partial product name outrank an exact guide just for asking a question", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# 指南",
        "## 企业微信聊天记录导出\n\n选择企业微信中的聊天记录，点击导出。",
        "## 怎么导出个人微信聊天记录？\n\n请联系管理员。",
        "## 怎么导出邮件记录？\n\n请联系管理员。",
        ...["简介", "设置", "登录", "分享", "使用", "详细", "安全", "网络"].map(
          (h) => "## " + h + "\n\n说明。",
        ),
      ].join("\n\n"),
    );
    const hits = await refs(root, "企业微信怎么导出聊天记录？");
    expect(hits[0]).toBe(file + "#企业微信聊天记录导出");
    expect(hits).toContain(file + "#怎么导出个人微信聊天记录");
  });

  test("uses only the enclosing H1 to clarify a short FAQ without indexing it in each child", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# 系统日志",
        "## 怎么读\n\n逐行查看。",
        "# 能力台账",
        "## 怎么读\n\n逐行查看。",
        "## 使用指南\n\n按列对照。",
      ].join("\n\n"),
    );
    expect((await refs(root, "能力台账怎么读？"))[0]).toBe(file + "#怎么读-1");
    expect(await refs(root, "能力台账")).toEqual([]);
  });

  test("prefers the subject to an unrelated long question without losing fallback hits", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# 使用指南",
        "## 客户端为什么要重启\n\n更新后重新加载动态库。",
        "## 冷启动\n\n缓存预热可以降低首次请求的延迟。",
        "## 页面布局\n\n从左侧打开菜单。",
        "## 格式\n\n表格文件。",
        "## 快捷键\n\n按回车确认。",
        "## 路径\n\n选择输出目录。",
      ].join("\n\n"),
    );
    const query = "缓存为什么要预热？";
    const hits = await refs(root, query);
    expect(hits).toEqual([`${file}#冷启动`, `${file}#客户端为什么要重启`]);
    const first = requireSearchResults(
      await searchWiki(root, { query, limit: 1 }),
    );
    expect(first.results.map((r) => r.ref[0])).toEqual(hits.slice(0, 1));
    const hinted = requireSearchResults(
      await searchWiki(root, { query, paths: ["src/client.ts"] }),
    );
    expect(hinted.results.map((r) => r.ref[0])).toEqual(
      await refs(root, query.slice(0, -1)),
    );
  });

  test.each([1, 5])(
    "finds both index answers among %i generic question headings",
    async (count) => {
      const root = await createRoot();
      await writeFile(
        path.join(root, file),
        [
          "# 开发文档",
          ...Array.from(
            { length: count },
            (_, i) => `## 为什么\n\n背景说明 ${i}`,
          ),
          "## 索引生命周期\n\n每次搜索新建内存中的索引，查询结束就关闭。",
          "## 索引时效\n\n索引只供单次调用使用，避免修改后仍搜到旧内容。",
        ].join("\n\n"),
      );
      const hits = await refs(root, indexQuestion);
      expect(hits[0]).toBe(`${file}#索引生命周期`);
      expect(hits).toContain(`${file}#索引时效`);
      expect(hits).toContain(`${file}#为什么`);
    },
  );

  test("retains a supporting FAQ alongside the subject despite weak body matches", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# Guide",
        "## 索引生命周期\n\n搜索索引在每次查询结束后关闭。",
        "## 为什么\n\n每次请求重新读取磁盘资料，防止页面修改后返回陈旧内容。",
        "## 命令历史\n\n可保留最近执行的命令。",
        "## 自定义模板\n\n可保留模板中的章节顺序。",
        "## 项目切换\n\n最近打开的项目可以通过菜单搜索。",
        "## 术语表\n\n术语索引仅用于导航到对应说明。",
        "## 备份策略\n\n用户可设置快照保留周期。",
      ].join("\n\n"),
    );
    const hits = await refs(root, indexQuestion);
    expect(hits.slice(0, 2)).toEqual([
      `${file}#索引生命周期`,
      `${file}#为什么`,
    ]);
  });

  test("does not discount a bare FAQ twice when its answer omits the subject", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# 使用指南",
        "## 为什么\n\n防止休眠时未写入磁盘的内容丢失。",
        "## 保存位置\n\n更改附件存放的目录。",
        "## 自动播放\n\n进入页面后播放视频。",
        "## 草稿箱\n\n点击铅笔图标打开编辑器。",
        "## 草稿列表\n\n按名称排列。",
        "## 同步设置\n\n选择是否同步阅读进度。",
        "## 打印设置\n\n设置纸张大小。",
        "## 页边距\n\n调整侧边留白。",
        "## 键盘\n\n编辑快捷键。",
        "## 安装\n\n打开软件包。",
        "## 版本\n\n显示版本号。",
        "## 分享\n\n复制链接。",
      ].join("\n\n"),
    );
    const hits = await refs(root, "草稿为什么自动保存？");
    expect(hits.slice(0, 2)).toContain(`${file}#为什么`);
  });

  test("keeps the matching question ahead of other products with the same wording", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# 应用指南",
        "## 什么值得买\n\n可在个人中心绑定银行卡。",
        ...["视频平台", "外卖平台", "打车平台", "票务平台", "音乐平台"].map(
          (name) => "## " + name + "支持哪些支付方式\n\n只支持余额。",
        ),
      ].join("\n\n"),
    );
    const hits = await refs(root, "什么值得买支持哪些支付方式？");
    expect(hits[0]).toBe(file + "#什么值得买");
  });

  test("keeps the reason for cancellation ahead of post-cancellation actions", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# 订单帮助",
        "## 为什么\n\n下单后十五分钟内未付款，系统会自动取消订单。",
        ...["退款", "恢复", "评价", "删除", "查看"].map(
          (action) => "## 被取消的订单如何" + action + "\n\n请前往订单列表。",
        ),
        "## 为什么要注册\n\n方便识别用户。",
        "## 为什么不能修改地址\n\n已经发货。",
      ].join("\n\n"),
    );
    expect((await refs(root, "订单为什么会被取消？"))[0]).toBe(
      file + "#为什么",
    );
  });

  test("keeps a question heading first when the body covers the topic", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      "# Guide\n\n## 为什么\n\n每次搜索索引都会重新加载。\n\n## 历史\n\n保留最近的记录。",
    );
    expect((await refs(root, indexQuestion))[0]).toBe(`${file}#为什么`);
    expect(await refs(root, "为什么")).toEqual([`${file}#为什么`]);
  });

  test.each([
    ["图书借阅管理系统", "借阅管理"],
    ["图书借阅管理系统", "书"],
    ["查𠀀书页", "𠀀书"],
    ["독자는 온라인으로 연장할 수 있습니다.".normalize("NFD"), "온라인"],
    ["データベースの設定を確認します。".normalize("NFD"), "データベース"],
    ["使用Redis缓存", "Redis"],
  ])("finds and reads %s using %s", async (body, query) => {
    const root = await library(body, "Unrelated text");
    expect(await refs(root, query)).toEqual([`${file}#item-0`]);
    const read = await readWikiSections(root, {
      page: file,
      sections: ["item-0"],
    });
    expect(read.sections[0].content).toContain(body);
  });

  test.each([
    ["MySQL", "缓存"],
    ["readWikiSections", "方法"],
    ["GitHub", "연결"],
    ["TypeScript", "設定"],
    ["IT", "支持"],
    ["A", "股"],
  ])("requires the original %s and a CJK match for %s", async (name, term) => {
    const root = await library(
      name.toLowerCase() + term,
      name,
      term,
      `other${term}`,
    );
    for (const spelling of [name, name.toLowerCase(), name.toUpperCase()]) {
      expect(await refs(root, spelling + term)).toEqual([`${file}#item-0`]);
    }
  });

  test("keeps path matches consistent across mixed identifier spellings", async () => {
    // The common openwiki/ directory contributes a match even when only
    // the CJK part appears in a section's body.
    const root = await library(
      "openwiki搜索",
      "OpenWiki",
      "搜索",
      "other 搜索",
    );
    const hits = await refs(root, "openwiki搜索");
    expect(hits).toContain(`${file}#item-0`);
    expect(hits).not.toContain(`${file}#item-1`);
    expect(await refs(root, "OpenWiki搜索")).toEqual(hits);
    expect(await refs(root, "OPENWIKI搜索")).toEqual(hits);
  });

  test.each(["", "\n\n## Setup\n\nInstructions"])(
    "keeps multiple H1 search units inside their readable ranges with optional subsections: %s",
    async (subsection) => {
      const root = await createRoot();
      await writeFile(
        path.join(root, file),
        [
          "# Overview\n\nIntro text." + subsection,
          "# 图书馆\n\n请到窗口办理借阅手续。",
          "# 图书馆\n\n到期前可以续期。\n\n### Additional notes\n\nReserved.",
        ].join("\n\n"),
      );
      for (const [query, anchor] of [
        ["借阅", "图书馆"],
        ["续期", "图书馆-1"],
      ]) {
        expect(await refs(root, query)).toEqual([`${file}#${anchor}`]);
        const read = await readWikiSections(root, {
          page: file,
          sections: [anchor],
        });
        expect(read.sections[0].content).toContain(query);
        expect(read.sections[0].content).not.toContain("Intro text.");
      }
      expect(await refs(root, "Intro")).toEqual([`${file}#overview`]);
    },
  );

  test("keeps introductions under their own H1 when both have H2 children", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# Guide\n\nWelcome.\n\n## Start\n\nSetup.",
        "# Reference\n\n图书借阅说明。\n\n## Return\n\n办理归还。",
      ].join("\n\n"),
    );
    expect(await refs(root, "借阅")).toEqual([`${file}#reference`]);
    expect(await refs(root, "归还")).toEqual([`${file}#return`]);
  });

  test("allows a matching heading for a usage question but keeps feature terms mandatory", async () => {
    const root = await createRoot();
    await writeFile(
      path.join(root, file),
      [
        "# Reference",
        "## `parseData()`\n\nConverts the input.",
        "## Storage\n\nCalls parseData.",
        "## Other\n\n用法说明。",
      ].join("\n\n"),
    );
    for (const suffix of ["用法", "の使い方", "사용법"]) {
      expect(await refs(root, "parseData" + suffix)).toEqual([
        `${file}#parsedata`,
      ]);
    }
    for (const suffix of [
      "计费",
      "退款",
      "报销",
      "の料金",
      "가격",
      "退款用法",
    ]) {
      expect(await refs(root, "parseData" + suffix)).toEqual([]);
    }
  });

  test("matches dotted I without dropping the first letter", async () => {
    const root = await library(
      "İstanbul缓存",
      "stanbul缓存",
      "İstanbul",
      "缓存",
    );
    expect(await refs(root, "İstanbul缓存".toLowerCase())).toEqual([
      `${file}#item-0`,
    ]);
    expect(await refs(root, "İstanbul缓存")).toEqual([`${file}#item-0`]);
  });

  test("keeps mixed and ordinary queries independent across simultaneous calls", async () => {
    const root = await library(
      "使用Redis缓存",
      "Redis",
      "缓存",
      "Redis 缓。存",
    );
    const [strict, loose, plain] = await Promise.all(
      ["Redis缓存", "Redis 缓存", "Redis"].map((q) => refs(root, q)),
    );
    expect(strict).toEqual([`${file}#item-0`]);
    expect(loose).toHaveLength(4);
    expect(plain.sort()).toEqual([0, 1, 3].map((i) => `${file}#item-${i}`));
  });

  test("indexes exact CJK symbols without matching synthetic prefixes or literal escape keys", async () => {
    const root = await library(
      "⽇⽉",
      "㋐",
      "⼀",
      "一",
      "\uE00000121030012105",
    );
    for (const [i, q] of ["⽇⽉", "㋐", "⼀", "一"].entries()) {
      expect(await refs(root, q)).toEqual([`${file}#item-${i}`]);
    }
    expect(await refs(root, "B 缓存")).toEqual([]);
    expect(await refs(root, "U 缓存")).toEqual([]);
  });

  test("keeps existing anchors when a multiline or long heading needs a readable alias", async () => {
    const root = await createRoot();
    const wrapped = "图书借阅流程\n读者须知\n------------\n\n在线办理。";
    const long = "长".repeat(501);
    await writeFile(
      path.join(root, file),
      [
        "# Library",
        wrapped,
        "## 图书借阅流程-读者须知\n\nOriginal",
        "## Section\n\nFirst",
        "## 🚀\n\nSymbol",
        `## ${long}\n\n超长标题`,
        "## Section\n\nSecond",
      ].join("\n\n"),
    );
    expect(await refs(root, "在线办理")).toEqual([`${file}#section-3`]);
    expect(await refs(root, "超长标题")).toEqual([`${file}#section-4`]);
    const read = await readWikiSections(root, {
      page: file,
      sections: [
        "图书借阅流程-读者须知",
        "section",
        "section-1",
        "section-2",
        "section-3",
        "section-4",
      ],
    });
    expect(read.sections.map((s) => s.content.trim())).toEqual([
      "## 图书借阅流程-读者须知\n\nOriginal",
      "## Section\n\nFirst",
      "## Section\n\nSecond",
      "## 🚀\n\nSymbol",
      wrapped,
      `## ${long}\n\n超长标题`,
    ]);
    await expect(
      readWikiSections(root, {
        page: file,
        sections: ["图书借阅流程\n读者须知"],
      }),
    ).rejects.toThrow("heading anchors");
  });

  test("ranks CJK windows by relevance, applies source hints before limiting, and keeps English coverage", async () => {
    const root = await library(
      ...Array<string>(6).fill("定时 更新 scheduled update"),
    );
    const rare = "openwiki/architecture/rare.md";
    await writeFile(
      path.join(root, rare),
      page({
        title: "Cache",
        description: "Storage",
        source: "src/rare.ts",
        body: "## 缓存\n\nreplication",
      }),
    );
    // The rare match beats two common windows, while ordinary words still
    // favor coverage even when their document frequencies are high.
    expect((await refs(root, "定时 更新 缓存"))[0]).toBe(`${rare}#缓存`);
    expect((await refs(root, "scheduled update replication"))[0]).toBe(
      `${file}#item-0`,
    );
    await writeFile(
      path.join(root, "openwiki/architecture/jobs.md"),
      page({
        title: "Jobs",
        description: "Queue",
        source: "src/jobs.ts",
        body: "## Schedule\n\n定时",
      }),
    );
    const selected = requireSearchResults(
      await searchWiki(root, {
        query: "定时 更新 缓存",
        paths: ["src/jobs.ts"],
        limit: 1,
      }),
    );
    expect(selected.results[0].ref).toEqual([
      "openwiki/architecture/jobs.md#schedule",
    ]);
  });

  test("keeps supplementary characters intact at the excerpt boundary", async () => {
    const body = "借阅" + "甲".repeat(597) + "𠀀" + "乙".repeat(4);
    const root = await library(body);
    const { results } = requireSearchResults(
      await searchWiki(root, { query: "借阅" }),
    );
    expect(results[0]?.content.split("\n").at(-1)).toBe(
      body.slice(0, 599) + "…",
    );
    const read = await readWikiSections(root, {
      page: file,
      sections: ["item-0"],
    });
    expect(read.sections[0].content).toContain(body);
  });
});
