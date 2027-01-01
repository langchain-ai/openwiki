import { describe, expect, test } from "vitest";
import { ClaimSession } from "../../src/claims/brains/code/session.ts";
import type {
  GroundingIssue,
  PageClaims,
} from "../../src/claims/brains/code/types.ts";
import type { Claim, EvidenceResolver } from "../../src/claims/core/types.ts";
import { RepositoryRunError } from "../../src/generation/errors.ts";
import {
  createRepositoryPlan,
  reconcilePageClaims,
} from "../../src/generation/page-jobs.ts";
import { RepositoryWikiPaths } from "../../src/repository-wiki/paths.ts";

const PAGE = "/openwiki/page.md";
const PAGE_VERSION = `sha256:${"a".repeat(64)}`;

/**
 * Creates a resolver that versions every non-missing resource deterministically.
 *
 * @param missing - Resource identities that should fail resolution.
 * @returns Evidence resolver suitable for pure Claim reconciliation tests.
 */
function createResolver(
  missing: ReadonlySet<string> = new Set(),
): EvidenceResolver {
  return {
    resolve: (resource) =>
      Promise.resolve(
        missing.has(resource)
          ? null
          : {
              evidence: { resource, version: `version:${resource}` },
              content: `content:${resource}`,
            },
      ),
  };
}

/**
 * Creates one page-local Claims session with deterministic allocated IDs.
 *
 * @param claims - Complete persisted Claims for the test page.
 * @param options - Optional resolver and allocated identifiers.
 * @returns Isolated process-local Claim session.
 */
function createSession(
  claims: Claim[],
  options: {
    resolver?: EvidenceResolver;
    ids?: string[];
    issues?: GroundingIssue[];
  } = {},
): ClaimSession {
  const persisted: PageClaims = {
    schemaVersion: 1,
    pageVersion: PAGE_VERSION,
    claims,
  };
  const ids = [...(options.ids ?? ["claim_new"])];
  return new ClaimSession({
    resolver: options.resolver ?? createResolver(),
    persisted: new Map([[PAGE, persisted]]),
    issues: options.issues ?? [],
    orphanPages: [],
    createClaimId: () => ids.shift() ?? "claim_fallback",
  });
}

/**
 * Creates a minimal valid planned page proposal.
 *
 * @param page - Candidate generated Markdown path.
 * @returns Complete proposal accepted by plan normalization.
 */
function proposedPage(page: string) {
  return {
    path: page,
    title: ` ${page} `,
    purpose: " Document the subsystem. ",
  };
}

describe("createRepositoryPlan", () => {
  test("requires quickstart for init and forbids init deletions", () => {
    expect(() =>
      createRepositoryPlan("init", { pages: [proposedPage("page.md")] }, []),
    ).toThrow("Init plan must include /openwiki/quickstart.md");

    expect(() =>
      createRepositoryPlan(
        "init",
        {
          pages: [proposedPage("quickstart.md")],
          deletePages: ["old.md"],
        },
        [],
      ),
    ).toThrow("Init plans cannot delete generated pages");
  });

  test("forbids quickstart deletion", () => {
    expect(() =>
      createRepositoryPlan(
        "update",
        { pages: [], deletePages: ["quickstart.md"] },
        [],
      ),
    ).toThrow("quickstart.md page cannot be deleted");
  });

  test("rejects duplicate pages and generate/delete overlap", () => {
    expect(() =>
      createRepositoryPlan(
        "update",
        { pages: [proposedPage("page.md"), proposedPage("openwiki/page.md")] },
        [],
      ),
    ).toThrow("Duplicate planned page: /openwiki/page.md");

    expect(() =>
      createRepositoryPlan(
        "update",
        {
          pages: [proposedPage("page.md")],
          deletePages: ["/openwiki/page.md"],
        },
        [],
      ),
    ).toThrow("both generated and deleted");
  });

  test("rejects structural and reserved working pages", () => {
    for (const page of ["index.md", "nested/_draft.md"]) {
      expect(() =>
        createRepositoryPlan("update", { pages: [proposedPage(page)] }, []),
      ).toThrow(RepositoryRunError);
    }
  });

  test("normalizes page inputs and orders quickstart last", () => {
    const plan = createRepositoryPlan(
      "init",
      {
        pages: [
          {
            ...proposedPage("quickstart.md"),
            seedPaths: [" src\\z.ts ", "src/a.ts", "src/a.ts"],
            relatedPages: ["zeta.md", "openwiki/alpha.md", "zeta.md"],
            instructions: [" Be concise. ", "", "Be concise.", "Accurate."],
          },
          proposedPage("Zeta.md"),
          proposedPage("alpha.md"),
        ],
      },
      [],
    );

    expect(plan.deletePages).toEqual([]);
    expect(plan.pages.map(({ path }) => path)).toEqual([
      "/openwiki/Zeta.md",
      "/openwiki/alpha.md",
      "/openwiki/quickstart.md",
    ]);
    expect(plan.pages[2]).toMatchObject({
      title: "quickstart.md",
      purpose: "Document the subsystem.",
      seedPaths: ["src/a.ts", "src/z.ts"],
      relatedPages: ["/openwiki/alpha.md", "/openwiki/zeta.md"],
      instructions: ["Accurate.", "Be concise."],
      status: "pending",
    });
    expect(plan.pages.every(({ id }) => /^[0-9a-f-]{36}$/u.test(id))).toBe(
      true,
    );
  });

  test("normalizes and orders actual paths beneath a custom wiki root", () => {
    const wikiPaths = new RepositoryWikiPaths("docs");
    const plan = createRepositoryPlan(
      "init",
      {
        pages: [proposedPage("quickstart.md"), proposedPage("guide.md")],
      },
      [],
      [],
      undefined,
      wikiPaths,
    );

    expect(plan.pages.map(({ path }) => path)).toEqual([
      "/docs/guide.md",
      "/docs/quickstart.md",
    ]);
    expect(() =>
      createRepositoryPlan(
        "update",
        { pages: [], deletePages: ["quickstart.md"] },
        [],
        [],
        undefined,
        wikiPaths,
      ),
    ).toThrow("/docs/quickstart.md page cannot be deleted");
    expect(() =>
      createRepositoryPlan(
        "update",
        { pages: [proposedPage("/openwiki/outside.md")] },
        [],
        [],
        undefined,
        wikiPaths,
      ),
    ).toThrow(RepositoryRunError);
  });

  test("adds required Claim-issue jobs with normalized evidence seeds", () => {
    const plan = createRepositoryPlan("update", { pages: [] }, [
      {
        page: PAGE,
        kind: "stale",
        claimId: "claim_a",
        resources: ["repo://src/z.ts#L2-L4", "repo://src/a.ts"],
      },
      {
        page: PAGE,
        kind: "unresolved",
        claimId: "claim_b",
        resources: ["repo://src/a.ts"],
      },
    ]);

    expect(plan.pages).toHaveLength(1);
    expect(plan.pages[0]).toMatchObject({
      path: PAGE,
      title: "Page",
      seedPaths: ["src/a.ts", "src/z.ts"],
      status: "pending",
    });
    expect(plan.pages[0]?.purpose).toContain("Reconcile stale or unresolved");
  });

  test("defers unplanned Claim issues only when explicitly requested", () => {
    const issue = {
      page: "/openwiki/unrelated.md",
      kind: "stale" as const,
      claimId: "claim_unrelated",
      resources: ["repo://src/unrelated.ts"],
    };
    const plan = createRepositoryPlan(
      "update",
      { pages: [proposedPage("focused.md")], deferUnplannedClaimIssues: true },
      [issue],
    );
    expect(plan.pages.map(({ path }) => path)).toEqual([
      "/openwiki/focused.md",
    ]);
    expect(plan.deferredClaimPages).toEqual(["/openwiki/unrelated.md"]);
    expect(() =>
      createRepositoryPlan(
        "init",
        {
          pages: [proposedPage("quickstart.md")],
          deferUnplannedClaimIssues: true,
        },
        [],
      ),
    ).toThrow("Init cannot defer Claim issues");
  });

  test("adds required language rewrites without duplicating planned or deleted pages", () => {
    const plan = createRepositoryPlan(
      "update",
      {
        pages: [proposedPage("planned.md")],
        deletePages: ["deleted.md"],
      },
      [
        {
          page: "/openwiki/planned.md",
          kind: "stale",
          claimId: "claim_planned",
          resources: ["repo://planned.ts"],
        },
        {
          page: "/openwiki/deleted.md",
          kind: "stale",
          claimId: "claim_deleted",
          resources: ["repo://deleted.ts"],
        },
      ],
      [
        "/openwiki/planned.md",
        "/openwiki/deleted.md",
        "/openwiki/rewrite-me.md",
      ],
    );

    expect(plan.pages.map(({ path }) => path)).toEqual([
      "/openwiki/planned.md",
      "/openwiki/rewrite-me.md",
    ]);
    expect(plan.pages[1]).toMatchObject({
      title: "Rewrite Me",
      seedPaths: [],
      relatedPages: [],
      instructions: [],
    });
    expect(plan.pages[1]?.purpose).toContain("target language");
  });
});

describe("reconcilePageClaims", () => {
  const existing: Claim[] = [
    {
      id: "claim_keep",
      statement: "The feature exists.",
      evidence: [{ resource: "repo://feature.ts", version: "version:old" }],
    },
    {
      id: "claim_update",
      statement: "The old value is enabled.",
      evidence: [{ resource: "repo://old.ts", version: "version:old" }],
    },
    {
      id: "claim_retract",
      statement: "The removed feature exists.",
      evidence: [{ resource: "repo://removed.ts", version: "version:old" }],
    },
  ];

  test("reports all whole-file proposals once without applying any decisions", async () => {
    const session = createSession(existing);
    const before = session.inspectClaims(PAGE);

    await expect(
      reconcilePageClaims(session, PAGE, {
        confirmedClaimIds: ["claim_keep"],
        claims: [
          {
            statement: "The feature has two entry points.",
            evidence: [
              { resource: " repo://z.ts " },
              { resource: "repo://a.ts" },
              { resource: "repo://index.ts#L1-L2" },
            ],
          },
          {
            id: "claim_update",
            statement: "The default is disabled.",
            evidence: [
              { resource: "repo://z.ts" },
              { resource: "repo://old.ts" },
            ],
          },
        ],
        retractedClaimIds: ["claim_retract"],
      }),
    ).rejects.toMatchObject({
      name: "RepositoryRunError",
      code: "invalid_input",
      message:
        "Evidence must cite the lines that support the Claim, e.g. repo://src/agent/index.ts#L12-L18. Whole-file evidence: repo://a.ts, repo://old.ts, repo://z.ts",
    });
    expect(session.inspectClaims(PAGE)).toEqual(before);
  });

  test.each(["with", "without"])(
    "confirms an unchanged whole-file Claim resubmitted %s its id",
    async (mode) => {
      const session = createSession(existing);
      const before = session.inspectClaims(PAGE);

      await reconcilePageClaims(session, PAGE, {
        claims: [
          {
            ...(mode === "with" ? { id: "claim_keep" } : {}),
            statement: "The feature exists.",
            evidence: [{ resource: "repo://feature.ts" }],
          },
        ],
      });

      expect(session.inspectClaims(PAGE)).toEqual(before);
    },
  );

  test("requires ranges even when a revision only changes the statement", async () => {
    const session = createSession(existing);
    const revision = {
      id: "claim_update",
      statement: "The value is disabled.",
    };

    await expect(
      reconcilePageClaims(session, PAGE, {
        claims: [{ ...revision, evidence: [{ resource: "repo://old.ts" }] }],
      }),
    ).rejects.toThrow("Whole-file evidence: repo://old.ts");

    await reconcilePageClaims(session, PAGE, {
      claims: [
        { ...revision, evidence: [{ resource: "repo://old.ts#L1-L1" }] },
      ],
    });
    expect(session.inspectClaims(PAGE)[1]).toEqual({
      ...revision,
      evidence: ["repo://old.ts#L1-L1"],
    });
  });

  test("retains omitted current Claims and applies sparse updates, additions, and retractions", async () => {
    const session = createSession(existing, { ids: ["claim_added"] });

    await reconcilePageClaims(session, PAGE, {
      claims: [
        {
          id: "claim_update",
          statement: "The new value is enabled.",
          evidence: [{ resource: "repo://new.ts#L1-L1" }],
        },
        {
          statement: "A second feature exists.",
          evidence: [{ resource: "repo://second.ts#L1-L1" }],
        },
      ],
      retractedClaimIds: ["claim_retract"],
    });

    expect(session.inspectClaims(PAGE)).toEqual([
      {
        id: "claim_keep",
        statement: "The feature exists.",
        evidence: ["repo://feature.ts"],
      },
      {
        id: "claim_update",
        statement: "The new value is enabled.",
        evidence: ["repo://new.ts#L1-L1"],
      },
      {
        id: "claim_added",
        statement: "A second feature exists.",
        evidence: ["repo://second.ts#L1-L1"],
      },
    ]);
  });

  test("preserves exact current statements without model round-tripping", async () => {
    const session = createSession(existing);

    await reconcilePageClaims(session, PAGE, {});

    expect(session.inspectClaims(PAGE)).toEqual(
      existing.map(({ id, statement, evidence }) => ({
        id,
        statement,
        evidence: evidence.map(({ resource }) => resource),
      })),
    );
  });

  test("cannot paraphrase an omitted unchanged Claim while adding another", async () => {
    const ownershipClaim: Claim = {
      id: "claim_owner",
      statement: "src/visualize/ owns the local graph viewer.",
      evidence: [
        { resource: "repo://src/visualize/server.ts", version: "old" },
      ],
    };
    const session = createSession([ownershipClaim], { ids: ["claim_added"] });

    await reconcilePageClaims(session, PAGE, {
      claims: [
        {
          statement: "The viewer also supports static export.",
          evidence: [
            { resource: "repo://src/visualize/static-export.ts#L1-L1" },
          ],
        },
      ],
    });

    expect(session.inspectClaims(PAGE)[0]?.statement).toBe(
      "src/visualize/ owns the local graph viewer.",
    );
  });

  test("requires an explicit decision for every stale or unresolved Claim", async () => {
    const issue: GroundingIssue = {
      page: PAGE,
      claimId: "claim_keep",
      kind: "stale",
      resources: ["repo://feature.ts"],
    };
    const session = createSession(existing, { issues: [issue] });

    await expect(reconcilePageClaims(session, PAGE, {})).rejects.toThrow(
      "claim_keep is stale and requires an explicit confirm, update, or retract decision",
    );

    await reconcilePageClaims(session, PAGE, {
      confirmedClaimIds: ["claim_keep"],
    });
    expect(session.inspectClaims(PAGE)).toHaveLength(3);
    expect(session.inspectClaims(PAGE)[0]).toEqual({
      id: "claim_keep",
      statement: "The feature exists.",
      evidence: ["repo://feature.ts"],
    });
  });

  test("rejects duplicate sparse proposals", async () => {
    const session = createSession(existing);
    const proposal = {
      statement: "A newly proposed feature exists.",
      evidence: [{ resource: "repo://new-feature.ts#L1-L1" }],
    };

    await expect(
      reconcilePageClaims(session, PAGE, { claims: [proposal, proposal] }),
    ).rejects.toThrow("Duplicate proposed Claim");
    expect(session.inspectClaims(PAGE).map(({ id }) => id)).toEqual([
      "claim_keep",
      "claim_update",
      "claim_retract",
    ]);
  });

  test("rejects conflicting decisions and a factual page with no final Claims", async () => {
    const session = createSession(existing);
    await expect(
      reconcilePageClaims(session, PAGE, {
        confirmedClaimIds: ["claim_keep"],
        retractedClaimIds: ["claim_keep"],
      }),
    ).rejects.toThrow("more than one reconciliation decision");

    await expect(
      reconcilePageClaims(session, PAGE, {
        retractedClaimIds: existing.map(({ id }) => id),
      }),
    ).rejects.toThrow("must retain or establish at least one material Claim");
  });

  test("treats an already absent retraction as an idempotent retry", async () => {
    const session = createSession(existing);
    const reconciliation = { retractedClaimIds: ["claim_retract"] };

    await reconcilePageClaims(session, PAGE, reconciliation);
    await reconcilePageClaims(session, PAGE, reconciliation);

    expect(session.inspectClaims(PAGE).map(({ id }) => id)).toEqual([
      "claim_keep",
      "claim_update",
    ]);
  });

  test("does not conflate Claim fingerprints containing delimiter characters", async () => {
    const session = createSession([], {
      ids: ["claim_first", "claim_second"],
    });

    await reconcilePageClaims(session, PAGE, {
      claims: [
        {
          statement: "alpha\u0000beta",
          evidence: [{ resource: "repo://gamma.ts#L1-L1" }],
        },
        {
          statement: "alpha",
          evidence: [{ resource: "beta\u0000repo://gamma.ts#L1-L1" }],
        },
      ],
    });

    expect(session.inspectClaims(PAGE)).toHaveLength(2);
  });

  test("rejects unknown and wrong-page Claim identifiers", async () => {
    const session = createSession(existing);
    await session.resolveClaims({
      page: "/openwiki/other.md",
      operations: [
        {
          op: "add",
          statement: "The other page exists.",
          evidence: [{ resource: "repo://other.ts" }],
        },
      ],
    });
    const otherId = session.inspectClaims("/openwiki/other.md")[0]?.id;

    for (const id of ["claim_unknown", otherId]) {
      await expect(
        reconcilePageClaims(session, PAGE, {
          claims: [
            {
              id,
              statement: "A proposal.",
              evidence: [{ resource: "repo://feature.ts#L1-L1" }],
            },
          ],
        }),
      ).rejects.toThrow(`Claim ${id} is not owned by ${PAGE}`);
    }

    await expect(
      reconcilePageClaims(session, PAGE, {
        retractedClaimIds: [otherId ?? ""],
      }),
    ).rejects.toThrow(`Claim ${otherId} is not owned by ${PAGE}`);
  });

  test("keeps session state atomic when evidence resolution fails", async () => {
    const session = createSession(existing, {
      resolver: createResolver(new Set(["repo://missing.ts"])),
    });
    const before = session.inspectClaims(PAGE);

    await expect(
      reconcilePageClaims(session, PAGE, {
        claims: [
          {
            id: "claim_keep",
            statement: "Changed before failure.",
            evidence: [{ resource: "repo://feature.ts#L1-L1" }],
          },
          {
            id: "claim_update",
            statement: "This cannot resolve.",
            evidence: [{ resource: "repo://missing.ts" }],
          },
        ],
      }),
    ).rejects.toThrow("Evidence does not resolve: repo://missing.ts");
    expect(session.inspectClaims(PAGE)).toEqual(before);
  });
});
