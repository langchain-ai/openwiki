import path from "node:path";

import {
  openWikiEnvDisplayPath,
  openWikiHomeDir,
} from "../config/openwiki-home.js";

/**
 * Publishable PostHog project key. Safe to ship (client/ingestion key).
 */
export const DEFAULT_POSTHOG_KEY =
  "phc_Cki9DqcLbYkGudQaiaTSAfQZxXvjL6EyoaQjEJGJrwPF";
export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";

/**
 * Persistent, anonymous per-machine install id.
 */
export const INSTALL_ID_PATH = path.join(openWikiHomeDir, "install-id");

/**
 * Longest we wait for the event send (and the client shutdown) before letting
 * the short-lived CLI exit, so telemetry can never stall a run.
 */
export const FLUSH_TIMEOUT_MS = 3000;

/**
 * The single usage event OpenWiki emits. Everything (mode, provider, outcome,
 * latency, environment, configured connectors) rides on this one event.
 */
export const TELEMETRY_RUN_EVENT = "openwiki_run";

/**
 * The one-time disclosure copy, single-sourced here. Stored unwrapped so each
 * surface wraps it to its own width: the interactive TUI renders these in an Ink
 * box, and the print/non-TTY path frames and wraps them (see cli/cli.tsx).
 */
export const FIRST_RUN_NOTICE_BODY =
  "Unless you opt out, OpenWiki sends one event per init or update run with the command, outcome, app version, build channel, production and CI flags, and a persistent random install ID (a shared provider ID in CI). Setup can include brain mode, model provider and connector types. Failures can include an error category, stage, owner, detail code and HTTP status. The receiving server can see your connection’s IP address. Events exclude file contents, credentials, prompts and model output.";
export const FIRST_RUN_NOTICE_OPT_OUT = `Opt out anytime: set OPENWIKI_TELEMETRY_DISABLED=1 (or DO_NOT_TRACK=1). Add it to ${openWikiEnvDisplayPath} to make it permanent.`;
export const FIRST_RUN_NOTICE_VERIFY =
  "To see what data we capture, add the --telemetry-file=<path> to any run.";
