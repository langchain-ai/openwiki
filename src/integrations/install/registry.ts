import type {
  HostMcpServerCommand,
  HostTarget,
  HostTargetId,
} from "./types.js";

/**
 * Complete immutable registry of supported host installation targets.
 */
export const HOST_TARGETS = {
  bob: {
    id: "bob",
    displayName: "IBM Bob",
    producerActor: "bob",
    user: {
      skillDirectory: ".agents/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".bob/settings/mcp.json" },
    },
    project: {
      skillDirectory: ".agents/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".bob/mcp.json" },
    },
    documentationUrl:
      "https://bob.ibm.com/docs/ide/configuration/mcp/understanding-mcp",
  },
  codex: {
    id: "codex",
    displayName: "Codex",
    producerActor: "codex",
    user: {
      skillDirectory: ".agents/skills/openwiki",
      mcpConfig: {
        kind: "codex-toml",
        relativePath: ".codex/config.toml",
      },
    },
    project: {
      skillDirectory: ".agents/skills/openwiki",
      mcpConfig: {
        kind: "codex-toml",
        relativePath: ".codex/config.toml",
      },
    },
    documentationUrl: "https://learn.chatgpt.com/docs/extend/mcp",
  },
  claude: {
    id: "claude",
    displayName: "Claude Code",
    producerActor: "claude-code",
    user: {
      skillDirectory: ".claude/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".claude.json" },
    },
    project: {
      skillDirectory: ".claude/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".mcp.json" },
    },
    documentationUrl: "https://docs.anthropic.com/en/docs/claude-code/mcp",
  },
  opencode: {
    id: "opencode",
    displayName: "OpenCode",
    producerActor: "opencode",
    user: {
      skillDirectory: ".config/opencode/skills/openwiki",
      mcpConfig: {
        kind: "opencode-json",
        relativePath: ".config/opencode/opencode.jsonc",
      },
    },
    project: {
      skillDirectory: ".opencode/skills/openwiki",
      mcpConfig: {
        kind: "opencode-json",
        relativePath: "opencode.jsonc",
      },
    },
    documentationUrl: "https://opencode.ai/docs/mcp-servers/",
  },
  cursor: {
    id: "cursor",
    displayName: "Cursor",
    producerActor: "cursor",
    user: {
      skillDirectory: ".cursor/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".cursor/mcp.json" },
    },
    project: {
      skillDirectory: ".cursor/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".cursor/mcp.json" },
    },
    documentationUrl: "https://cursor.com/docs/mcp",
  },
  kiro: {
    id: "kiro",
    displayName: "Kiro",
    producerActor: "kiro",
    user: {
      skillDirectory: ".kiro/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".kiro/settings/mcp.json" },
    },
    project: {
      skillDirectory: ".kiro/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".kiro/settings/mcp.json" },
    },
    documentationUrl: "https://kiro.dev/docs/mcp/configuration/",
  },
  omp: {
    id: "omp",
    displayName: "Oh My Pi",
    producerActor: "omp",
    // User scope targets omp's default agent dir (~/.omp/agent). Named profiles
    // and PI_CODING_AGENT_DIR overrides use another directory; use --project
    // for those setups.
    user: {
      skillDirectory: ".omp/agent/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".omp/agent/mcp.json" },
    },
    project: {
      skillDirectory: ".omp/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".omp/mcp.json" },
    },
    documentationUrl: "https://omp.sh",
  },
  antigravity: {
    id: "antigravity",
    displayName: "Antigravity CLI",
    producerActor: "antigravity",
    user: {
      skillDirectory: ".gemini/antigravity-cli/skills/openwiki",
      mcpConfig: {
        kind: "json",
        relativePath: ".gemini/config/mcp_config.json",
      },
    },
    project: {
      skillDirectory: ".agents/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".agents/mcp_config.json" },
    },
    documentationUrl: "https://antigravity.google/docs/mcp?tab=cli",
  },
  copilot: {
    id: "copilot",
    displayName: "GitHub Copilot CLI",
    producerActor: "copilot",
    user: {
      skillDirectory: ".copilot/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".copilot/mcp-config.json" },
    },
    project: {
      skillDirectory: ".github/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".github/mcp.json" },
    },
    documentationUrl:
      "https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers",
  },
  atomcode: {
    id: "atomcode",
    displayName: "AtomCode",
    producerActor: "atomcode",
    // User scope targets AtomCode's default home (~/.atomcode). An
    // ATOMCODE_HOME override uses another directory; use --project there.
    user: {
      skillDirectory: ".atomcode/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".atomcode/mcp.json" },
    },
    // AtomCode's only project MCP config is .mcp.json, which Claude Code also
    // reads. The --host argument tells the two managed entries apart, so
    // neither host replaces or removes the other's.
    project: {
      skillDirectory: ".atomcode/skills/openwiki",
      mcpConfig: { kind: "json", relativePath: ".mcp.json" },
    },
    documentationUrl: "https://atomcode.atomgit.com/docs/en/mcp.html",
  },
} as const satisfies Record<HostTargetId, HostTarget>;

/**
 * Resolves a host registry entry from untrusted CLI text.
 *
 * @param id - Candidate host identifier.
 * @returns Matching host target, or `undefined` when unsupported.
 */
export function getHostTarget(id: string): HostTarget | undefined {
  return HOST_TARGETS[id as HostTargetId];
}

/**
 * Lists supported host targets in registry order.
 *
 * @returns Independent array of host registry entries.
 */
export function listHostTargets(): HostTarget[] {
  return Object.values(HOST_TARGETS);
}

/**
 * Creates the default managed MCP command for one host.
 *
 * @param target - Stable host identifier passed to the MCP process.
 * @returns Portable executable invocation used by published installations.
 */
export function defaultMcpServerCommand(
  target: HostTargetId,
): HostMcpServerCommand {
  return {
    command: "openwiki",
    args: ["mcp", "--host", target],
  };
}
