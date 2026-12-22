import { resolveRepositoryWikiLocation } from "../repository-wiki/config.js";
import { RepositoryWikiPaths } from "../repository-wiki/paths.js";
import { shouldCheckUpdateNoop, getUpdateNoopStatus } from "../agent/utils.js";
import { readCodexTokensFromEnv } from "../agent/openai-chatgpt-oauth.js";
import type { CliCommand } from "./commands.js";
import {
  OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY,
  OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY,
  OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY,
  getMissingProviderEnvKey,
  getProviderApiKeyEnvKey,
  getProviderCredentialHint,
  providerUsesExternalCliAuth,
  providerUsesOAuth,
  resolveConfiguredProvider,
  type OpenWikiProvider,
} from "../config/constants.js";
import { resolveExternalCliCredential } from "../auth/external-cli-auth.js";
import { OpenWikiIgnore } from "../agent/openwiki-ignore.js";

type ResolveStartupCommandOptions = {
  cwd?: string;
  isStdinTTY?: boolean;
};

export async function resolveStartupCommand(
  command: CliCommand,
  options: ResolveStartupCommandOptions = {},
): Promise<CliCommand> {
  const isStdinTTY = options.isStdinTTY ?? Boolean(process.stdin.isTTY);

  if (
    command.kind === "run" &&
    !command.dryRun &&
    !command.shouldStart &&
    !isStdinTTY
  ) {
    return {
      kind: "error",
      exitCode: 1,
      message:
        "Interactive chat requires a terminal. Pass a message or use --init or --update for non-interactive runs.",
    };
  }

  if (
    command.kind === "run" &&
    !command.dryRun &&
    command.shouldStart &&
    (command.print || !isStdinTTY)
  ) {
    const provider = resolveConfiguredProvider();
    const missingEnvKey = await getMissingNonInteractiveProviderEnvKey(
      provider,
      process.env,
    );

    if (missingEnvKey) {
      if (
        command.print &&
        (await canSkipCleanUpdateBeforeCredentials(
          command,
          options.cwd ?? process.cwd(),
        ))
      ) {
        return command;
      }

      const hint = getProviderCredentialHint(provider);

      return {
        kind: "error",
        exitCode: 1,
        message: `${formatCredentialRequirement(provider, missingEnvKey)} is required for non-interactive runs. Run openwiki in an interactive terminal to save credentials.${
          hint ? ` ${hint}` : ""
        }`,
      };
    }
  }

  if (
    command.kind === "run" &&
    !command.dryRun &&
    command.userMessage !== null &&
    command.userMessage.trim().length === 0
  ) {
    return {
      kind: "error",
      exitCode: 1,
      message: "User message cannot be empty.",
    };
  }

  return command;
}

async function getMissingNonInteractiveProviderEnvKey(
  provider: OpenWikiProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  if (providerUsesExternalCliAuth(provider)) {
    await resolveExternalCliCredential(provider, env);
  }

  if (!providerUsesOAuth(provider)) {
    return getMissingProviderEnvKey(provider, env);
  }

  return readCodexTokensFromEnv(env) === null
    ? (getProviderApiKeyEnvKey(provider) ?? "ChatGPT OAuth token set")
    : null;
}

function formatCredentialRequirement(
  provider: OpenWikiProvider,
  apiKeyEnvKey: string,
): string {
  if (!providerUsesOAuth(provider)) {
    return apiKeyEnvKey;
  }

  return `A complete ChatGPT OAuth token set (${apiKeyEnvKey}, ${OPENAI_CHATGPT_REFRESH_TOKEN_ENV_KEY}, ${OPENAI_CHATGPT_EXPIRES_AT_ENV_KEY}, ${OPENAI_CHATGPT_ACCOUNT_ID_ENV_KEY})`;
}

async function canSkipCleanUpdateBeforeCredentials(
  command: Extract<CliCommand, { kind: "run" }>,
  cwd: string,
): Promise<boolean> {
  if (
    command.mode !== "code" ||
    command.command !== "update" ||
    command.userMessage !== null ||
    !shouldCheckUpdateNoop({ userMessage: command.userMessage })
  ) {
    return false;
  }

  try {
    const openWikiIgnore = await OpenWikiIgnore.load(cwd);
    const location = await resolveRepositoryWikiLocation(
      cwd,
      command.wikiDirectory,
    );
    const noopStatus = await getUpdateNoopStatus(
      cwd,
      openWikiIgnore,
      command.language,
      new RepositoryWikiPaths(location.directory),
    );

    return noopStatus.shouldSkip;
  } catch {
    return false;
  }
}
