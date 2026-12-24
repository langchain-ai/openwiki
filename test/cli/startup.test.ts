import { seedCurrentCoverage } from "../support/repository-coverage.ts";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { resolveStartupCommand } from "../../src/cli/startup.ts";
import type { CliCommand } from "../../src/cli/commands.ts";
import {
  AWS_ACCESS_KEY_ID_ENV_KEY,
  AWS_DEFAULT_REGION_ENV_KEY,
  AWS_REGION_ENV_KEY,
  AWS_ROLE_ARN_ENV_KEY,
  AWS_SECRET_ACCESS_KEY_ENV_KEY,
  AWS_SESSION_TOKEN_ENV_KEY,
  AWS_WEB_IDENTITY_TOKEN_FILE_ENV_KEY,
  BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY,
  BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY,
  OPENAI_CHATGPT_ACCESS_TOKEN_ENV_KEY,
  OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY,
  OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY,
  OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY,
  OPENAI_COMPATIBLE_API_KEY_ENV_KEY,
  OPENAI_COMPATIBLE_AUTH_ENV_KEY,
  OPENAI_COMPATIBLE_BASE_URL_ENV_KEY,
  OPENROUTER_API_KEY_ENV_KEY,
  OPENWIKI_PROVIDER_ENV_KEY,
} from "../../src/config/constants.ts";
import { ClaimsStore } from "../../src/claims/brains/code/store.ts";

const execFileAsync = promisify(execFile);
const MANAGED_ENV_KEYS = [
  AWS_ACCESS_KEY_ID_ENV_KEY,
  AWS_DEFAULT_REGION_ENV_KEY,
  AWS_REGION_ENV_KEY,
  AWS_ROLE_ARN_ENV_KEY,
  AWS_SECRET_ACCESS_KEY_ENV_KEY,
  AWS_SESSION_TOKEN_ENV_KEY,
  AWS_WEB_IDENTITY_TOKEN_FILE_ENV_KEY,
  BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY,
  BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY,
  OPENWIKI_PROVIDER_ENV_KEY,
  OPENROUTER_API_KEY_ENV_KEY,
  OPENAI_CHATGPT_ACCESS_TOKEN_ENV_KEY,
  OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY,
  OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY,
  OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY,
  OPENAI_COMPATIBLE_API_KEY_ENV_KEY,
  OPENAI_COMPATIBLE_AUTH_ENV_KEY,
  OPENAI_COMPATIBLE_BASE_URL_ENV_KEY,
] as const;
const originalEnv = new Map(
  MANAGED_ENV_KEYS.map((key) => [key, process.env[key]]),
);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });

  return stdout.trim();
}

async function createRepoWithOpenWiki(): Promise<string> {
  const repo = await mkdtemp(path.join(tmpdir(), "openwiki-startup-"));
  await git(repo, ["init"]);
  await git(repo, ["config", "user.email", "test@example.com"]);
  await git(repo, ["config", "user.name", "OpenWiki Test"]);
  await writeFile(path.join(repo, "README.md"), "# Test Repo\n", "utf8");
  await mkdir(path.join(repo, "openwiki"));
  await writeFile(
    path.join(repo, "openwiki", "quickstart.md"),
    "# Quickstart\n",
    "utf8",
  );
  const store = new ClaimsStore(repo);
  await store.writePage("/openwiki/quickstart.md", {
    schemaVersion: 1,
    pageVersion: await store.hashPage("/openwiki/quickstart.md"),
    claims: [],
  });
  await git(repo, ["add", "."]);
  await git(repo, ["commit", "-m", "initial"]);
  await seedCurrentCoverage(repo);
  return repo;
}

async function writeLastUpdate(repo: string, gitHead: string): Promise<void> {
  await writeFile(
    path.join(repo, "openwiki", ".last-update.json"),
    `${JSON.stringify({
      updatedAt: new Date().toISOString(),
      command: "update",
      gitHead,
      model: "test-model",
    })}\n`,
    "utf8",
  );
}

function updatePrintCommand(
  overrides: Partial<Extract<CliCommand, { kind: "run" }>> = {},
): Extract<CliCommand, { kind: "run" }> {
  return {
    kind: "run",
    exitCode: 0,
    command: "update",
    mode: "code",
    modeSource: "default",
    wikiDirectory: null,
    language: null,
    telemetryFile: null,
    dryRun: false,
    modelId: null,
    print: true,
    shouldStart: true,
    userMessage: null,
    ...overrides,
  };
}

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

function storeChatGptTokens(expiresAtMs = Date.now() + 60 * 60 * 1000): void {
  setEnv(OPENAI_CHATGPT_ACCESS_TOKEN_ENV_KEY, "access-token");
  setEnv(OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY, "refresh-token");
  setEnv(OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY, String(expiresAtMs));
  setEnv(OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY, "acct_1");
}

beforeEach(() => {
  process.env[OPENWIKI_PROVIDER_ENV_KEY] = "openrouter";
  delete process.env[OPENROUTER_API_KEY_ENV_KEY];
  delete process.env[OPENAI_CHATGPT_ACCESS_TOKEN_ENV_KEY];
  delete process.env[OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY];
  delete process.env[OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY];
  delete process.env[OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY];
  delete process.env[OPENAI_COMPATIBLE_API_KEY_ENV_KEY];
  delete process.env[OPENAI_COMPATIBLE_AUTH_ENV_KEY];
  delete process.env[OPENAI_COMPATIBLE_BASE_URL_ENV_KEY];
  delete process.env[AWS_DEFAULT_REGION_ENV_KEY];
  delete process.env[AWS_ACCESS_KEY_ID_ENV_KEY];
  delete process.env[AWS_REGION_ENV_KEY];
  delete process.env[AWS_ROLE_ARN_ENV_KEY];
  delete process.env[AWS_SECRET_ACCESS_KEY_ENV_KEY];
  delete process.env[AWS_SESSION_TOKEN_ENV_KEY];
  delete process.env[AWS_WEB_IDENTITY_TOKEN_FILE_ENV_KEY];
  delete process.env[BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY];
  delete process.env[BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY];
});

afterEach(() => {
  for (const key of MANAGED_ENV_KEYS) {
    setEnv(key, originalEnv.get(key));
  }
});

describe("resolveStartupCommand", () => {
  test("allows a non-interactive Entra run without an API key", async () => {
    process.env[OPENWIKI_PROVIDER_ENV_KEY] = "openai-compatible";
    process.env[OPENAI_COMPATIBLE_AUTH_ENV_KEY] = "entra-id";
    process.env[OPENAI_COMPATIBLE_BASE_URL_ENV_KEY] =
      "https://gateway.example.com/openai/v1";
    const command = updatePrintCommand({ userMessage: "refresh API docs" });

    expect(await resolveStartupCommand(command, { isStdinTTY: false })).toBe(
      command,
    );
  });

  test("still requires an API key in the default OpenAI-compatible mode", async () => {
    process.env[OPENWIKI_PROVIDER_ENV_KEY] = "openai-compatible";
    const result = await resolveStartupCommand(
      updatePrintCommand({ userMessage: "refresh API docs" }),
      { isStdinTTY: false },
    );

    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toContain(
        `${OPENAI_COMPATIBLE_API_KEY_ENV_KEY} is required`,
      );
    }
  });

  test("fails fast for non-TTY interactive chat without a message", async () => {
    const result = await resolveStartupCommand(
      {
        kind: "run",
        exitCode: 0,
        command: "chat",
        dryRun: false,
        modelId: null,
        print: false,
        shouldStart: false,
        userMessage: null,
      },
      { isStdinTTY: false },
    );

    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toContain("Interactive chat requires a terminal");
    }
  });

  test("allows clean update --print no-ops without provider credentials", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);

    const command = updatePrintCommand();
    const result = await resolveStartupCommand(command, {
      cwd: repo,
      isStdinTTY: false,
    });

    expect(result).toBe(command);
  });

  test("requires credentials when a clean update requests a language change", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);

    const result = await resolveStartupCommand(
      updatePrintCommand({ language: "fr" }),
      {
        cwd: repo,
        isStdinTTY: false,
      },
    );

    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toContain("OPENROUTER_API_KEY is required");
    }
  });

  test("still requires credentials when update --print has source changes", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);
    await writeFile(
      path.join(repo, "README.md"),
      "# Test Repo\nChanged\n",
      "utf8",
    );

    const result = await resolveStartupCommand(updatePrintCommand(), {
      cwd: repo,
      isStdinTTY: false,
    });

    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toContain("OPENROUTER_API_KEY is required");
    }
  });

  test("requires credentials when the stored page hash has drifted", async () => {
    const repo = await createRepoWithOpenWiki();
    await writeFile(
      path.join(repo, "openwiki", "quickstart.md"),
      "# Quickstart\nChanged outside Claims\n",
      "utf8",
    );
    await git(repo, ["add", "openwiki/quickstart.md"]);
    await git(repo, ["commit", "-m", "desynchronize wiki page"]);
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);

    const command = updatePrintCommand();
    const result = await resolveStartupCommand(command, {
      cwd: repo,
      isStdinTTY: false,
    });

    expect(result.kind).toBe("error");
  });

  test("still requires credentials when an update message is supplied", async () => {
    const repo = await createRepoWithOpenWiki();
    const head = await git(repo, ["rev-parse", "HEAD"]);
    await writeLastUpdate(repo, head);

    const result = await resolveStartupCommand(
      updatePrintCommand({ userMessage: "refresh API docs" }),
      {
        cwd: repo,
        isStdinTTY: false,
      },
    );

    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toContain("OPENROUTER_API_KEY is required");
    }
  });

  test("rejects non-interactive ChatGPT OAuth startup with incomplete tokens", async () => {
    process.env[OPENWIKI_PROVIDER_ENV_KEY] = "openai-chatgpt";
    process.env[OPENAI_CHATGPT_ACCESS_TOKEN_ENV_KEY] = "access-token";
    process.env[OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY] = String(
      Date.now() + 60 * 60 * 1000,
    );

    const result = await resolveStartupCommand(
      updatePrintCommand({ userMessage: "refresh API docs" }),
      { isStdinTTY: false },
    );

    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toContain("ChatGPT OAuth token set");
      expect(result.message).toContain(OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY);
      expect(result.message).toContain(OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY);
    }
  });

  test("allows non-interactive ChatGPT OAuth startup with complete tokens", async () => {
    process.env[OPENWIKI_PROVIDER_ENV_KEY] = "openai-chatgpt";
    storeChatGptTokens();

    const command = updatePrintCommand({ userMessage: "refresh API docs" });
    const result = await resolveStartupCommand(command, { isStdinTTY: false });

    expect(result).toBe(command);
  });

  test("allows non-interactive Bedrock startup with OIDC credentials", async () => {
    process.env[OPENWIKI_PROVIDER_ENV_KEY] = "bedrock";
    process.env[AWS_ROLE_ARN_ENV_KEY] =
      "arn:aws:iam::123456789012:role/openwiki";
    process.env[AWS_WEB_IDENTITY_TOKEN_FILE_ENV_KEY] =
      "/var/run/secrets/aws/token";
    process.env[AWS_REGION_ENV_KEY] = "us-east-1";

    const command = updatePrintCommand({ userMessage: "refresh API docs" });
    const result = await resolveStartupCommand(command, { isStdinTTY: false });

    expect(result).toBe(command);
  });

  test.each([
    [
      BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY,
      "access",
      BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY,
    ],
    [
      BEDROCK_AWS_SECRET_ACCESS_KEY_ENV_KEY,
      "secret",
      BEDROCK_AWS_ACCESS_KEY_ID_ENV_KEY,
    ],
  ])(
    "rejects partial legacy Bedrock credentials when only %s is set",
    async (configuredKey, configuredValue, missingKey) => {
      process.env[OPENWIKI_PROVIDER_ENV_KEY] = "bedrock";
      process.env[configuredKey] = configuredValue;

      const result = await resolveStartupCommand(
        updatePrintCommand({ userMessage: "refresh API docs" }),
        { isStdinTTY: false },
      );

      expect(result.kind).toBe("error");
      if (result.kind === "error") {
        expect(result.message).toContain(`${missingKey} is required`);
        expect(result.message).not.toContain(configuredValue);
      }
    },
  );

  test.each([
    [AWS_ACCESS_KEY_ID_ENV_KEY, "access", AWS_SECRET_ACCESS_KEY_ENV_KEY],
    [AWS_SECRET_ACCESS_KEY_ENV_KEY, "secret", AWS_ACCESS_KEY_ID_ENV_KEY],
  ])(
    "rejects incomplete standard AWS credentials when only %s is set",
    async (configuredKey, configuredValue, missingKey) => {
      process.env[OPENWIKI_PROVIDER_ENV_KEY] = "bedrock";
      process.env[AWS_REGION_ENV_KEY] = "us-east-1";
      process.env[configuredKey] = configuredValue;

      const result = await resolveStartupCommand(
        updatePrintCommand({ userMessage: "refresh API docs" }),
        { isStdinTTY: false },
      );

      expect(result.kind).toBe("error");
      if (result.kind === "error") {
        expect(result.message).toContain(`${missingKey} is required`);
        expect(result.message).not.toContain(configuredValue);
      }
    },
  );

  test("leaves expired complete ChatGPT OAuth tokens to the agent refresh path", async () => {
    process.env[OPENWIKI_PROVIDER_ENV_KEY] = "openai-chatgpt";
    storeChatGptTokens(Date.now() - 60 * 1000);

    const command = updatePrintCommand({ userMessage: "refresh API docs" });
    const result = await resolveStartupCommand(command, { isStdinTTY: false });

    expect(result).toBe(command);
  });
});
