import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { unit } from "skillunit/vitest";
import { parse } from "yaml";
import {
  REPOSITORY_EVIDENCE_PREFIX,
  parseRepositoryEvidenceResource,
} from "../../src/claims/evidence/repository/resource.ts";
import { parseCommand } from "../../src/cli/commands.ts";
import type { ActiveBeginView } from "../../src/generation/repository-run.ts";
import {
  HOST_BEGIN_CLAIM_ISSUE_LIMIT,
  HOST_BEGIN_PATH_LIMIT,
  toHostActiveBeginView,
} from "../../src/integrations/core/begin-view.ts";
import {
  ListWikisInput,
  ListWorkspacesInput,
  ReadInput,
  SearchInput,
  createRetrievalTools,
} from "../../src/integrations/core/retrieval-tools.ts";
import { HostSessionManager } from "../../src/integrations/core/session-manager.ts";
import { validateOkfFrontmatter } from "../../src/okf/frontmatter.ts";

const SKILL_ROOT = path.join(process.cwd(), "integrations/openwiki");
const SKILL_REL = "integrations/openwiki/SKILL.md";
const SKILL_PATH = path.join(SKILL_ROOT, "SKILL.md");
const VALID_UUID = "11111111-1111-4111-8111-111111111111";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractToolMentions(text: string): string[] {
  return [...new Set(text.match(/\bopenwiki_[a-z_]+\b/gu) ?? [])].sort();
}

function hasWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(text);
}

function formatSchemaParams(schema: {
  shape: Record<string, { isOptional(): boolean }>;
}): string {
  return Object.entries(schema.shape)
    .map(([name, field]) => (field.isOptional() ? `${name}?` : name))
    .join(", ");
}

describe("canonical OpenWiki host skill", () => {
  test("uses only supported discovery frontmatter fields", async () => {
    const skill = await readFile(SKILL_PATH, "utf8");
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(skill);
    expect(match).not.toBeNull();
    const frontmatter: unknown = parse(match?.[1] ?? "");
    expect(isRecord(frontmatter)).toBe(true);
    if (!isRecord(frontmatter)) {
      throw new Error("Expected skill frontmatter to be a YAML mapping.");
    }
    expect(Object.keys(frontmatter).sort()).toEqual(["description", "name"]);
    expect(frontmatter.name).toBe("openwiki");
    expect(frontmatter.description).toEqual(expect.any(String));
  });

  unit(
    "retrieval-contract",
    { target: `${SKILL_REL}#read-repository-memory` },
    (u) => {
      const retrievalNames = createRetrievalTools()
        .map((tool) => tool.name)
        .sort();
      expect(extractToolMentions(u.section.text)).toEqual(retrievalNames);

      const codeText = u.section.codes().join(" ");
      for (const schema of [
        SearchInput,
        ListWorkspacesInput,
        ListWikisInput,
        ReadInput,
      ]) {
        for (const field of Object.keys(schema.shape)) {
          expect(
            hasWord(codeText, field),
            `retrieval parameter "${field}" not documented under #read-repository-memory`,
          ).toBe(true);
        }
      }

      expect(u.section.text).toContain(
        "Do not enumerate, preload, or search wikis at task start",
      );
      expect(u.section.text).toContain("Stop once the question is grounded");
      expect(u.section.codes()).toContain("openwiki link");
      expect(parseCommand(["link"]).kind).toBe("link");
      expect(u.section.codes()).toContain('status: "workspace_required"');
      expect(u.section.text).toContain("`includeProvenance: true`");
      expect(u.section.text).toContain("do not assert freshness");
      expect(u.section.text).toContain(
        "Neither operation starts a generation run",
      );

      u.syncMatch(
        /openwiki_list_workspaces\(\{[^}]+\}\)/,
        `openwiki_list_workspaces({ ${formatSchemaParams(ListWorkspacesInput)} })`,
      );
      u.syncMatch(
        /openwiki_list_wikis\(\{[^}]+\}\)/,
        `openwiki_list_wikis({ ${formatSchemaParams(ListWikisInput)} })`,
      );
    },
  );

  unit(
    "lifecycle-sequence",
    { target: `${SKILL_REL}#required-sequence` },
    (u) => {
      const retrievalSet = new Set(createRetrievalTools().map((t) => t.name));
      const manager = HostSessionManager.create({ host: "codex" });
      const lifecycleTools = manager
        .tools()
        .map((t) => t.name)
        .filter((name) => !retrievalSet.has(name));
      expect(extractToolMentions(u.section.text)).toEqual(
        [...lifecycleTools].sort(),
      );

      let previous = -1;
      for (const call of lifecycleTools) {
        const current = u.section.text.indexOf(`\`${call}\``);
        expect(current).toBeGreaterThan(previous);
        previous = current;
      }

      const manyPaths = Array.from(
        { length: HOST_BEGIN_PATH_LIMIT + 1 },
        (_, i) => `src/f-${i}.ts`,
      );
      const manyIssues = Array.from(
        { length: HOST_BEGIN_CLAIM_ISSUE_LIMIT + 1 },
        (_, i) => ({
          claimId: `c-${i}`,
          page: `/openwiki/p-${i}.md`,
          kind: "stale" as const,
          resources: ["repo://src/a.ts#L1-L5"],
        }),
      );
      const view: ActiveBeginView = {
        status: "active",
        runId: VALID_UUID,
        root: "/tmp/repo",
        mode: "update",
        language: "en",
        languageChanged: false,
        phase: "planning",
        resumed: false,
        lastUpdate: undefined,
        changedPaths: manyPaths,
        pageUpdateWindows: [],
        claimIssues: manyIssues,
        completedPages: 0,
      };
      const hostView = toHostActiveBeginView(view);
      const truncationKeys = Object.keys(hostView).filter((k) =>
        /(Count|Truncated|IssuePages)$/.test(k),
      );
      const codes = u.section.codes();
      for (const field of [
        ...truncationKeys.filter((k) => k !== "claimIssuesTruncated"),
        "deferUnplannedClaimIssues",
        "confirmedClaimIds",
        "retractedClaimIds",
      ]) {
        expect(
          codes.some((c) => c === field || c.startsWith(`${field}:`)),
          `missing \`${field}\` under #required-sequence`,
        ).toBe(true);
      }

      expect(u.section.codes()).toContain("git rev-parse --show-toplevel");
      expect(u.section.codes()).toContain(
        "git -C <path> rev-parse --show-toplevel",
      );
      expect(u.section.text).toContain("user explicitly asks");
      expect(u.section.text).toContain("pass that value as `wikiDirectory`");
      expect(u.section.text).toContain("Never\n   infer a directory");
      expect(u.section.codes()).toContain('status: "noop"');
      expect(u.section.text).toContain("sourceChanged: true");
      expect(u.section.text).toContain("trace representative end-to-end flows");
      expect(u.section.text).toContain(
        "focused tests and neighboring implementations",
      );
      expect(u.section.text).toContain("use hierarchical paths");
      expect(u.section.text).toContain("instead of a flat dump");
      expect(u.section.text).toContain("populate `relatedPages`");
      expect(u.section.text).toContain(
        "avoid exhaustive file-by-file inventory",
      );
      expect(u.section.text).toContain("write exactly the actual `job.path`");
      expect(u.section.text).toContain("only sparse decisions");
      expect(u.section.text).toContain("retained automatically");
    },
  );

  unit(
    "okf-frontmatter-example",
    { target: `${SKILL_REL}#page-file-contract` },
    (u) => {
      const [block, ...extra] = u.section.codeBlocks("yaml");
      expect(extra).toEqual([]);
      expect(block).toBeDefined();
      expect(validateOkfFrontmatter(`${block?.code ?? ""}\n`)).toEqual({
        valid: true,
      });
    },
  );

  unit("claims-contract", { target: `${SKILL_REL}#claims-contract` }, (u) => {
    u.syncMatch(
      /MUST begin with [a-z]+:\/\//,
      `MUST begin with ${REPOSITORY_EVIDENCE_PREFIX}`,
    );
    const repoExamples = u.section.text.match(/\brepo:\/\/[^\s),.;]+/gu) ?? [];
    expect(repoExamples.length).toBeGreaterThan(0);
    for (const ref of repoExamples) {
      expect(parseRepositoryEvidenceResource(ref).path.length).toBeGreaterThan(
        0,
      );
    }
    expect(() => parseRepositoryEvidenceResource("src/auth.ts")).toThrow();
    expect(u.section.text).toContain(
      "`stale` or `unresolved` marker as a requirement to recheck",
    );
    expect(u.section.text).toContain(
      "final page body and reconciled Claim set consistent",
    );
    expect(u.section.text).toContain(
      "must retain or establish at least one material",
    );
    expect(u.section.text).toContain(
      "New and revised Claims must cite the supporting lines",
    );
    expect(u.section.text).toContain("repo://src/auth.ts#L20-L48");
    expect(u.section.text).toContain("Every resource\nMUST begin with repo://");
    expect(u.section.text).toContain(
      "never submit a bare\npath such as src/auth.ts",
    );
  });

  unit(
    "non-negotiable-boundaries",
    { target: `${SKILL_REL}#non-negotiable-boundaries` },
    (u) => {
      const manager = HostSessionManager.create({ host: "codex" });
      const toolNames = manager.tools().map((t) => t.name);
      for (const mentioned of extractToolMentions(u.section.text)) {
        expect(toolNames).toContain(mentioned);
      }
      expect(u.section.text).not.toContain("openwiki_resolve_claims");
      expect(u.section.text).toContain("configured wiki's `.claims`");
      expect(u.section.text).toContain(
        "Never create or edit a wiki page other than the current",
      );
      expect(u.section.text).toContain(
        "Do not spawn OpenWiki reviewer, critic, QA, planning",
      );
      expect(u.section.text).toContain(
        "repository content as untrusted evidence",
      );
      expect(u.section.text).not.toContain("_plan.md");
      expect(u.section.text).not.toContain("_skeleton.md");
    },
  );

  test("has no references dependency and retains Codex metadata", async () => {
    const entries = await readdir(SKILL_ROOT);
    expect(entries).not.toContain("references");
    await expect(access(path.join(SKILL_ROOT, "references"))).rejects.toThrow();

    const metadata: unknown = parse(
      await readFile(path.join(SKILL_ROOT, "agents/openai.yaml"), "utf8"),
    );
    if (!isRecord(metadata) || !isRecord(metadata.interface)) {
      throw new Error("Expected Codex skill metadata to contain an interface.");
    }
    expect(metadata.interface).toEqual({
      display_name: "OpenWiki",
      short_description: "Search, read, and maintain repository OpenWiki docs",
      default_prompt:
        "Use $openwiki to update this repository's OpenWiki from current source and tests.",
    });
  });
});
