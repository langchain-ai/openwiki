import { existsSync } from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { unit } from "skillunit/vitest";
import { parseCommand } from "../../src/cli/commands.ts";
import {
  assertSafeConnectorId,
  getConnectorConfigPath,
  getConnectorRawDir,
  getConnectorStatePath,
  openWikiEnvDisplayPath,
  resolveConnectorRawPath,
} from "../../src/config/openwiki-home.ts";
import { isMcpConnectorId } from "../../src/connectors/mcp-runtime.ts";
import {
  CONNECTOR_IDS,
  createConnectorRegistry,
} from "../../src/connectors/registry.ts";
import { createOpenWikiConnectorTools } from "../../src/connectors/tools.ts";
import type {
  ConnectorId,
  ConnectorRuntime,
  McpConnectorConfig,
} from "../../src/connectors/types.ts";

const WRITE_CONNECTOR = "skills/write-connector/SKILL.md";

interface JsonSchemaWithConnectorEnum {
  properties?: {
    connectorId?: {
      enum?: string[];
    };
  };
}

function getConnectorToolEnum(toolName: string): string[] {
  const tools = createOpenWikiConnectorTools("local-wiki");
  const found = tools.find((tool) => tool.name === toolName);
  expect(found, `Missing connector tool ${toolName}`).toBeDefined();
  const schema = found?.schema as JsonSchemaWithConnectorEnum | undefined;
  return schema?.properties?.connectorId?.enum ?? [];
}

function hasWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(text);
}

unit(
  "custom-mcp-config",
  { target: `${WRITE_CONNECTOR}#prefer-custom-mcp-for-arbitrary-servers` },
  (u) => {
    const codes = new Set(u.section.codes());
    const configKeys: ReadonlyArray<keyof McpConnectorConfig> = [
      "enabled",
      "transport",
      "allowedTools",
      "readOnlyOperations",
    ];
    for (const k of configKeys) {
      expect(codes.has(k), `missing McpConnectorConfig key "${k}"`).toBe(true);
    }
    expect(isMcpConnectorId("custom-mcp")).toBe(true);
    expect(codes.has("custom-mcp")).toBe(true);
    u.syncMatch(/`~\/\.openwiki\/\.env`/, `\`${openWikiEnvDisplayPath}\``);
    expect(
      getConnectorConfigPath("custom-mcp").endsWith(
        path.join("connectors", "custom-mcp", "config.json"),
      ),
    ).toBe(true);

    const tools = [
      ...new Set(u.section.text.match(/\bopenwiki_[a-z_]+\b/g) ?? []),
    ];
    expect(tools.length).toBeGreaterThanOrEqual(2);
    for (const toolName of tools) {
      expect(getConnectorToolEnum(toolName)).toContain("custom-mcp");
    }
  },
);

unit(
  "connector-required-shape",
  { target: `${WRITE_CONNECTOR}#required-shape` },
  (u) => {
    const registry = createConnectorRegistry();
    expect(Object.keys(registry).sort()).toEqual([...CONNECTOR_IDS].sort());

    // Exhaustively verify every ConnectorRuntime key is documented in #required-shape.
    const sampleRuntime: ConnectorRuntime = registry["git-repo"];
    for (const runtimeKey of Object.keys(sampleRuntime)) {
      expect(
        hasWord(u.section.text, runtimeKey),
        `ConnectorRuntime key "${runtimeKey}" is missing from ${WRITE_CONNECTOR}#required-shape`,
      ).toBe(true);
    }

    const modes = [
      ...new Set(CONNECTOR_IDS.map((id) => registry[id].mode)),
    ].sort();
    u.syncMatch(
      /mode \([^)]+\)/,
      `mode (${modes.map((mode) => `"${mode}"`).join(" | ")})`,
    );

    // Verify every cited src/*.ts file exists on disk.
    const srcPaths = u.section.text.match(/\bsrc\/[a-z0-9/_-]+\.ts\b/g) ?? [];
    expect(srcPaths.length).toBeGreaterThanOrEqual(4);
    for (const relPath of srcPaths) {
      expect(
        existsSync(path.join(process.cwd(), relPath)),
        `documented path ${relPath} does not exist`,
      ).toBe(true);
    }

    expect(getConnectorToolEnum("openwiki_list_raw_items").sort()).toEqual(
      [...CONNECTOR_IDS].sort(),
    );
    expect(getConnectorToolEnum("openwiki_read_raw_item").sort()).toEqual(
      [...CONNECTOR_IDS].sort(),
    );
    const personalIds: ConnectorId[] = CONNECTOR_IDS.filter(
      (id) => registry[id].mode === "personal",
    );
    expect(getConnectorToolEnum("openwiki_ingest_connector").sort()).toEqual(
      [...personalIds].sort(),
    );

    u.syncMatch(
      /Secrets live in [^\s]+/,
      `Secrets live in ${openWikiEnvDisplayPath}`,
    );
    expect(
      getConnectorRawDir("slack").endsWith(
        path.join("connectors", "slack", "raw"),
      ),
    ).toBe(true);
    expect(
      getConnectorStatePath("slack").endsWith(
        path.join("connectors", "slack", "state.json"),
      ),
    ).toBe(true);
    expect(
      getConnectorConfigPath("slack").endsWith(
        path.join("connectors", "slack", "config.json"),
      ),
    ).toBe(true);
  },
);

unit(
  "connector-security-rules",
  { target: `${WRITE_CONNECTOR}#security-rules` },
  (u) => {
    expect(u.section.text).toContain("~/.openwiki/connectors/<id>/");
    expect(hasWord(u.section.text, "allowedTools")).toBe(true);
    expect(hasWord(u.section.text, "readOnlyHint")).toBe(true);

    expect(() => assertSafeConnectorId("custom-mcp")).not.toThrow();
    expect(() => assertSafeConnectorId("../escape")).toThrow();
    const safePath = resolveConnectorRawPath("slack", "run-1/messages.json");
    expect(safePath.startsWith(getConnectorRawDir("slack"))).toBe(true);
    expect(() => resolveConnectorRawPath("slack", "../../.env")).toThrow();
  },
);

unit(
  "connector-user-facing-finish",
  { target: `${WRITE_CONNECTOR}#user-facing-finish` },
  (u) => {
    u.syncMatch(/set in [^\s,]+/, `set in ${openWikiEnvDisplayPath}`);
    expect(u.section.text).toContain("openwiki personal --update");
    expect(parseCommand(["personal", "--update"])).toMatchObject({
      kind: "run",
      mode: "personal",
      command: "update",
    });
  },
);
