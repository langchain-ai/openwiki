import { scheduler } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  AIMessage,
  AIMessageChunk,
  BaseMessage,
  ChatMessage,
  ChatMessageChunk,
  HumanMessage,
  ToolMessage,
  collapseToolCallChunks,
  defaultToolCallParser,
  type InvalidToolCall,
  type ToolCall,
  type ToolCallChunk,
} from "@langchain/core/messages";
import { DynamicStructuredTool } from "@langchain/core/tools";
import {
  createDeepAgent,
  createFilesystemMiddleware,
  type DeepAgent,
} from "deepagents";
import { createMiddleware, toolCallLimitMiddleware } from "langchain";
import { z } from "zod";
import {
  OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY,
  OPENWIKI_MAX_PAGE_MODEL_CALLS_ENV_KEY,
  resolveMaxInputTokens,
  resolveMaxPageModelCalls,
  resolveTraceThreadId,
} from "../config/constants.js";
import { RepositoryRunError } from "../generation/errors.js";
import {
  beginRepositoryRun,
  captureRepositoryPageSnapshot,
  finishRepositoryRun,
  inspectRepositoryPageClaims,
  nextRepositoryPage,
  restoreRepositoryPage,
  skipRepositoryPage,
  submitRepositoryPage,
  submitRepositoryPlan,
  type ActiveBeginView,
  type ActiveRepositoryRun,
  type BeginRepositoryRunResult,
  type NextRepositoryPageResult,
  type RepositoryPageSnapshot,
} from "../generation/repository-run.js";
import type { RepositoryRunMode } from "../generation/run-state.js";
import type { RepositoryWikiLocation } from "../repository-wiki/config.js";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  RepositoryWikiPaths,
} from "../repository-wiki/paths.js";
import { OPENWIKI_PRODUCER_ACTOR } from "../version.js";
import {
  AGENT_FILESYSTEM_PERMISSIONS,
  createAgentBackend,
} from "./agent-backend.js";
import {
  MUTATION_PATH_METADATA_KEY,
  normalizeVirtualPath,
  OpenWikiLocalShellBackend,
} from "./docs-only-backend.js";
import { OpenWikiIgnore } from "./openwiki-ignore.js";
import {
  createRepositoryPagePrompt,
  createRepositoryPlannerPrompt,
} from "./repository-prompts.js";
import { stoppedAtOutputTokenLimit } from "./translation-middleware.js";
import type { OpenWikiRunEvent } from "./types.js";

const PlanPageSchema = z
  .object({
    path: z.string().trim().min(1),
    title: z.string().trim().min(1),
    purpose: z.string().trim().min(1),
    seedPaths: z.array(z.string().trim().min(1)).optional(),
    relatedPages: z.array(z.string().trim().min(1)).optional(),
    instructions: z.array(z.string().trim().min(1)).optional(),
  })
  .strict();

const PlanSchema = z
  .object({
    pages: z.array(PlanPageSchema),
    deletePages: z.array(z.string().trim().min(1)).optional(),
  })
  .strict();

const ClaimSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    statement: z.string().trim().min(1),
    evidence: z
      .array(z.object({ resource: z.string().trim().min(1) }).strict())
      .min(1),
  })
  .strict();

const ClaimReconciliationSchema = z
  .object({
    confirmedClaimIds: z.array(z.string().trim().min(1)).optional(),
    claims: z.array(ClaimSchema).optional(),
    retractedClaimIds: z.array(z.string().trim().min(1)).optional(),
  })
  .strict();

const RESEARCH_TOOLS = ["read_file", "ls", "glob", "grep"] as const;
const PAGE_FILESYSTEM_TOOLS = [
  ...RESEARCH_TOOLS,
  "write_file",
  "edit_file",
] as const;
const WORKER_TOOL_NAMES = new Set<string>([
  ...PAGE_FILESYSTEM_TOOLS,
  "submit_plan",
  "inspect_claims",
  "submit_page",
]);

/**
 * Unchanged repository wiki policy used by compatibility callers.
 */
const DEFAULT_RUNNER_WIKI_PATHS = new RepositoryWikiPaths(
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
);

// DeepAgents 1.12 adds a general-purpose task tool even when subagents is
// empty. Repository workers are deliberately non-delegating, so remove that
// model-facing capability after all tool-contributing middleware has run.
const NO_DELEGATION_MIDDLEWARE = createMiddleware({
  name: "OpenWikiRepositoryWorkerNoDelegation",
  wrapModelCall: async (request, handler) => {
    const response = await handler({
      ...request,
      tools: request.tools?.filter(({ name }) => name !== "task"),
    });

    return coerceRepositoryWorkerModelResponse(response);
  },
});

// When a model response stops at the output-token limit or emits only
// unparseable tool calls (AIMessage.invalid_tool_calls with empty tool_calls),
// LangGraph's default router treats empty tool_calls as a finished turn and
// exits silently. The planner can also end its turn in plain text before any
// plan was accepted. Retry in-place a bounded number of times with a concise
// correction prompt (never echoing truncated args) and fail clearly if retries
// are exhausted.
const MAX_INCOMPLETE_TOOL_CALL_RETRIES = 2;
const MAX_INVALID_TOOL_CALL_ERROR_LENGTH = 160;

// Some providers (often behind OpenAI-compatible routers) fail to parse a
// model's native tool-call syntax and return it as plain assistant text with
// `finish_reason: "stop"` and no `tool_calls`. Without this check a page worker
// treats that text as a deliberate final reply and exits without submitting.
// Markers: DeepSeek DSML and tool▁calls tokens, Hermes/Qwen `<tool_call>`,
// `<|tool_call|>`-style special tokens, Mistral `[TOOL_CALLS]`, and XML
// `<function_calls>` / `<invoke name=`.
const LEAKED_TOOL_CALL_MARKUP =
  /<｜DSML｜|<｜tool▁calls?▁begin｜>|<tool_call>|<\|tool_calls?(?:_section)?(?:_begin)?\|>|\[TOOL_CALLS\]|<function_calls>|<invoke name=/u;

/**
 * Whether a response wrote a tool call as text instead of a structured call.
 *
 * @param response - The model response to inspect.
 */
function containsLeakedToolCallMarkup(response: AIMessage): boolean {
  return LEAKED_TOOL_CALL_MARKUP.test(response.text);
}

type IncompleteWorkerResponse = {
  /** The turn ended without a required submission. */
  endedWithoutCompletion: boolean;
  /** The reply held tool-call syntax as plain text, so no tool ran. */
  leakedToolCallMarkup: boolean;
  hitOutputLimit: boolean;
  invalidToolCalls: InvalidToolCall[];
  truncatedToolNames: string[];
};

/**
 * Recovers from truncated or malformed tool calls before LangGraph treats an
 * empty `tool_calls` array as a completed worker turn.
 *
 * Placed outside {@link NO_DELEGATION_MIDDLEWARE} so generic assistant
 * responses are already coerced to `AIMessage` before inspection.
 *
 * @param completionTool - The worker's completion tool.
 * @param needsReminder - Whether a turn without tool calls needs a submission reminder.
 */
function createWorkerToolCallRecoveryMiddleware(
  completionTool: "submit_plan" | "submit_page",
  needsReminder: (response: AIMessage) => boolean,
) {
  return createMiddleware({
    name: `OpenWikiWorkerToolCallRecovery[${completionTool}]`,
    wrapModelCall: async (request, handler) => {
      let retryPrompt: HumanMessage | undefined;

      for (
        let attempt = 0;
        attempt <= MAX_INCOMPLETE_TOOL_CALL_RETRIES;
        attempt += 1
      ) {
        const currentRequest =
          retryPrompt === undefined
            ? request
            : {
                ...request,
                messages: [...(request.messages ?? []), retryPrompt],
              };
        const response = await handler(currentRequest);
        if (!AIMessage.isInstance(response)) {
          return response;
        }

        const failure = classifyIncompleteWorkerResponse(
          response,
          needsReminder,
        );
        if (!failure) {
          return response;
        }

        if (attempt >= MAX_INCOMPLETE_TOOL_CALL_RETRIES) {
          throw new Error(
            formatIncompleteWorkerResponseError(completionTool, failure),
          );
        }

        retryPrompt = new HumanMessage(
          buildIncompleteToolCallRetryPrompt(completionTool, failure),
        );
      }

      throw new Error(
        `Repository ${completionTool === "submit_plan" ? "planning" : "page"} worker exhausted tool-call recovery retries.`,
      );
    },
  });
}

function classifyIncompleteWorkerResponse(
  response: AIMessage,
  needsReminder: (response: AIMessage) => boolean,
): IncompleteWorkerResponse | null {
  const hitOutputLimit = stoppedAtOutputTokenLimit(response.response_metadata);
  const invalidToolCalls = response.invalid_tool_calls ?? [];
  const hasValidToolCalls = (response.tool_calls?.length ?? 0) > 0;

  if (!hitOutputLimit && hasValidToolCalls) {
    return null;
  }

  const textOnlyTurn = !hitOutputLimit && invalidToolCalls.length === 0;
  const leakedToolCallMarkup =
    textOnlyTurn && containsLeakedToolCallMarkup(response);
  const endedWithoutCompletion =
    textOnlyTurn && !leakedToolCallMarkup && needsReminder(response);
  if (textOnlyTurn && !leakedToolCallMarkup && !endedWithoutCompletion) {
    return null;
  }

  const truncatedToolNames = hitOutputLimit
    ? Array.from(
        new Set([
          ...(response.tool_calls ?? []).map((call) => call.name),
          ...invalidToolCalls
            .map((call) => call.name)
            .filter((name): name is string => Boolean(name)),
        ]),
      )
    : [];

  return {
    endedWithoutCompletion,
    leakedToolCallMarkup,
    hitOutputLimit,
    invalidToolCalls,
    truncatedToolNames,
  };
}

function summarizeInvalidToolCalls(
  invalidToolCalls: InvalidToolCall[],
): string {
  return invalidToolCalls
    .slice(0, 3)
    .map((call) => {
      const name = call.name?.trim() || "unknown";
      const rawError = call.error?.trim() || "malformed tool arguments";
      const error =
        rawError.length > MAX_INVALID_TOOL_CALL_ERROR_LENGTH
          ? `${rawError.slice(0, MAX_INVALID_TOOL_CALL_ERROR_LENGTH - 3)}...`
          : rawError;
      return `${name}: ${error}`;
    })
    .join("; ");
}

function buildIncompleteToolCallRetryPrompt(
  completionTool: "submit_plan" | "submit_page",
  failure: IncompleteWorkerResponse,
): string {
  if (failure.endedWithoutCompletion) {
    return `You ended your turn without calling ${completionTool}. Your work is only recorded once ${completionTool} succeeds, so call ${completionTool} now.`;
  }

  if (failure.leakedToolCallMarkup) {
    return `Your previous reply wrote a tool call as plain text, so no tool ran. Do not write tool-call markup in your reply; make the call through the tool-calling interface instead. Your work is only recorded once ${completionTool} succeeds.`;
  }

  if (failure.hitOutputLimit) {
    const toolList = failure.truncatedToolNames.join(", ");
    const suffix =
      completionTool === "submit_plan"
        ? "Keep reasoning brief and call submit_plan with a more concise plan (shorter purpose, instructions, and seedPaths, or only the pages that need updates) so the entire tool call fits within the output limit."
        : "Keep reasoning brief and make smaller edits or submit a more concise payload so the tool call fits within the output limit.";
    return `Your previous response hit the output-token limit before completing a valid tool call${toolList ? ` (${toolList})` : ""}. ${suffix}`;
  }

  const summary = summarizeInvalidToolCalls(failure.invalidToolCalls);
  return `Your previous tool call could not be parsed (${summary}). Do not include raw XML or partial text inside tool arguments; retry with a single valid JSON tool call.`;
}

function formatIncompleteWorkerResponseError(
  completionTool: "submit_plan" | "submit_page",
  failure: IncompleteWorkerResponse,
): string {
  const workerKind = completionTool === "submit_plan" ? "planning" : "page";
  if (failure.endedWithoutCompletion) {
    return `Repository ${workerKind} worker ended its turn without calling ${completionTool}, even after ${MAX_INCOMPLETE_TOOL_CALL_RETRIES} reminders.`;
  }

  if (failure.leakedToolCallMarkup) {
    return `Repository ${workerKind} worker kept writing tool calls as plain text instead of structured tool calls, even after ${MAX_INCOMPLETE_TOOL_CALL_RETRIES} reminders. The model or provider is not returning native tool calls; choose a model with working tool calling.`;
  }

  if (failure.hitOutputLimit) {
    const toolList = failure.truncatedToolNames.join(", ");
    return `Repository ${workerKind} worker stopped at the output-token limit without a valid tool call${toolList ? ` (${toolList})` : ""}. If this keeps happening, raise ${OPENWIKI_MAX_OUTPUT_TOKENS_ENV_KEY}.`;
  }

  const summary = summarizeInvalidToolCalls(failure.invalidToolCalls);
  return `Repository ${workerKind} worker produced invalid tool calls without a valid tool call (${summary}).`;
}

// A rejected submission is returned to the model for correction. Weaker models
// can resubmit the same rejected payload hundreds of times, so cap completion
// calls per worker: the planner fails, and a page worker is skipped.
const MAX_SUBMISSIONS_PER_WORKER = 5;

function submissionLimit(toolName: "submit_plan" | "submit_page") {
  return toolCallLimitMiddleware({
    toolName,
    runLimit: MAX_SUBMISSIONS_PER_WORKER,
    exitBehavior: "error",
  });
}

/**
 * Characters an earlier tool result keeps once it is cut to fit
 * `OPENWIKI_MAX_INPUT_TOKENS`. Results at or under this length are never cut.
 */
export const DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT = 2_000;

/** Rough characters per token, used to estimate prompt size without a tokenizer. */
const ESTIMATED_CHARS_PER_TOKEN = 4;

/**
 * Share of the budget a transcript is cut down to once it exceeds the budget.
 * The room this leaves lets several turns pass before the next cut.
 */
const CUT_TARGET_BUDGET_SHARE = 0.5;

export interface TranscriptBoundingOptions {
  /** Estimated prompt budget, in tokens. */
  maxInputTokens: number;
  /** System prompt sent alongside the messages, counted toward the budget. */
  systemPrompt?: string;
}

function createHistoricalToolOmissionNotice(omittedChars: number): string {
  return `\n\n[... Omitted ${omittedChars} characters of this earlier tool result to keep the prompt within OPENWIKI_MAX_INPUT_TOKENS. Read the source again if you need the full result.]`;
}

/**
 * Estimates the characters a message contributes to the prompt, including the
 * arguments of an assistant's tool calls, where `write_file` and `edit_file`
 * carry whole page bodies.
 */
function estimatedMessageChars(message: BaseMessage): number {
  const contentChars =
    typeof message.content === "string"
      ? message.content.length
      : JSON.stringify(message.content ?? "").length;
  const toolCallChars = AIMessage.isInstance(message)
    ? JSON.stringify(message.tool_calls ?? []).length
    : 0;
  return contentChars + toolCallChars;
}

function toolResultText(content: ToolMessage["content"]): string {
  if (typeof content === "string") return content;
  let text = "";
  for (const block of content as readonly unknown[]) {
    if (typeof block === "string") {
      text += block;
    } else if (
      block !== null &&
      typeof block === "object" &&
      "text" in block &&
      typeof block.text === "string"
    ) {
      text += block.text;
    }
  }
  return text;
}

/**
 * Cuts one tool result to its fixed historical form. The result depends only
 * on the message itself, so a message cut on one turn is cut identically on
 * every later turn.
 *
 * @returns The cut message, or `undefined` when the result is already short.
 */
function cutHistoricalToolResult(
  message: ToolMessage,
): ToolMessage | undefined {
  const text = toolResultText(message.content);
  if (text.length <= DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT)
    return undefined;

  return new ToolMessage({
    content:
      text.slice(0, DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT) +
      createHistoricalToolOmissionNotice(
        text.length - DEFAULT_HISTORICAL_TOOL_RESULT_CHAR_LIMIT,
      ),
    name: message.name,
    tool_call_id: message.tool_call_id,
    additional_kwargs: message.additional_kwargs,
    response_metadata: message.response_metadata,
    id: message.id,
    status: message.status,
  });
}

/**
 * Fits a worker transcript within an estimated prompt budget by cutting tool
 * results from earlier turns, oldest first.
 *
 * Nothing changes while the estimate fits. Once it doesn't, earlier tool
 * results are cut from the start of the transcript until it fits half the
 * budget or none are left. Tool results after the latest assistant message
 * belong to the current turn and are never cut.
 *
 * A cut changes the prompt from that message on, so a provider's prompt cache
 * misses there once. Cutting past the budget keeps those turns rare. Which
 * results are cut is decided by replaying the transcript request by request,
 * so it depends only on the messages and a turn without a new cut resends the
 * previous prompt unchanged.
 *
 * @param messages - Transcript about to be sent to the model.
 * @param options - Prompt budget and the system prompt that counts toward it.
 * @returns The transcript to send, cut where needed.
 */
export function boundTranscriptMessages(
  messages: readonly BaseMessage[],
  options: TranscriptBoundingOptions,
): BaseMessage[] {
  const budgetChars = options.maxInputTokens * ESTIMATED_CHARS_PER_TOKEN;
  const targetChars = budgetChars * CUT_TARGET_BUDGET_SHARE;
  const bounded = [...messages];
  let estimatedChars = options.systemPrompt?.length ?? 0;
  let nextCutIndex = 0;
  let latestAiIndex = -1;

  const cutIfOverBudget = () => {
    if (estimatedChars <= budgetChars) return;
    for (
      ;
      nextCutIndex < latestAiIndex && estimatedChars > targetChars;
      nextCutIndex += 1
    ) {
      const message = bounded[nextCutIndex];
      if (!ToolMessage.isInstance(message)) continue;
      const cut = cutHistoricalToolResult(message);
      if (!cut) continue;
      estimatedChars -=
        estimatedMessageChars(message) - estimatedMessageChars(cut);
      bounded[nextCutIndex] = cut;
    }
  };

  for (const [index, message] of messages.entries()) {
    if (AIMessage.isInstance(message)) {
      // The request this message answered held everything before it.
      cutIfOverBudget();
      latestAiIndex = index;
    }
    estimatedChars += estimatedMessageChars(message);
  }
  cutIfOverBudget();
  return bounded;
}

/**
 * Intercepts repository worker model calls to fit the transcript within the
 * prompt budget before it is sent to the provider. Stored agent state keeps
 * every tool result in full.
 */
export function createTranscriptBoundingMiddleware(maxInputTokens: number) {
  return createMiddleware({
    name: "OpenWikiTranscriptBounding",
    wrapModelCall: async (request, handler) =>
      handler({
        ...request,
        messages: boundTranscriptMessages(request.messages ?? [], {
          maxInputTokens,
          systemPrompt: request.systemPrompt,
        }),
      }),
  });
}

/**
 * Mounts transcript bounding only when a prompt budget is configured, so a
 * worker keeps every earlier tool result in full by default.
 */
function transcriptBoundingMiddleware(maxInputTokens?: number) {
  const budget = maxInputTokens ?? resolveMaxInputTokens();

  return budget === undefined
    ? []
    : [createTranscriptBoundingMiddleware(budget)];
}

type PendingPageJob = Extract<
  NextRepositoryPageResult,
  { status: "pending" }
>["job"];

/**
 * Normalizes provider-streaming aggregates that are assistant output but were
 * typed as generic chat messages because the first OpenAI-compatible SSE delta
 * arrived without `role:"assistant"` (for example reasoning-only first deltas).
 *
 * LangChain validates each wrapModelCall response before the agent node can
 * continue. Coerce only this repository-worker boundary so provider transport
 * handling stays owned by the model client.
 */
function coerceRepositoryWorkerModelResponse(response: AIMessage): AIMessage {
  const candidate: unknown = response;

  if (AIMessage.isInstance(candidate)) {
    return candidate;
  }

  if (
    ChatMessageChunk.isInstance(candidate) &&
    isGenericAssistantModelResponse(candidate)
  ) {
    const rawToolCalls = getOpenAiRawToolCalls(candidate.additional_kwargs);
    const toolCallFields =
      rawToolCalls === null
        ? {}
        : collapseToolCallChunks(rawToolCalls.map(toToolCallChunk));

    return new AIMessageChunk({
      content: candidate.content,
      additional_kwargs: candidate.additional_kwargs,
      response_metadata: candidate.response_metadata,
      id: candidate.id,
      name: candidate.name,
      ...toolCallFields,
    });
  }

  if (
    ChatMessage.isInstance(candidate) &&
    isGenericAssistantModelResponse(candidate)
  ) {
    const rawToolCalls = getOpenAiRawToolCalls(candidate.additional_kwargs);
    const toolCallFields =
      rawToolCalls === null ? {} : parseRawOpenAiToolCalls(rawToolCalls);

    return new AIMessage({
      content: candidate.content,
      additional_kwargs: candidate.additional_kwargs,
      response_metadata: candidate.response_metadata,
      id: candidate.id,
      name: candidate.name,
      ...toolCallFields,
    });
  }

  return response;
}

function isGenericAssistantModelResponse(response: { role?: string }): boolean {
  return response.role === undefined || response.role === "assistant";
}

function getOpenAiRawToolCalls(
  additionalKwargs: Record<string, unknown> | undefined,
): Record<string, unknown>[] | null {
  const rawToolCalls = additionalKwargs?.tool_calls;

  if (!Array.isArray(rawToolCalls)) {
    return null;
  }

  return rawToolCalls.filter(isRecord);
}

function parseRawOpenAiToolCalls(rawToolCalls: Record<string, unknown>[]): {
  invalid_tool_calls: InvalidToolCall[];
  tool_calls: ToolCall[];
} {
  const [toolCalls, invalidToolCalls] = defaultToolCallParser(rawToolCalls);

  return {
    invalid_tool_calls: invalidToolCalls,
    tool_calls: toolCalls,
  };
}

function toToolCallChunk(rawToolCall: Record<string, unknown>): ToolCallChunk {
  const rawFunction = rawToolCall.function;
  const functionFields = isRecord(rawFunction) ? rawFunction : {};

  return {
    id: typeof rawToolCall.id === "string" ? rawToolCall.id : undefined,
    index:
      typeof rawToolCall.index === "number" ? rawToolCall.index : undefined,
    name:
      typeof functionFields.name === "string" ? functionFields.name : undefined,
    args:
      typeof functionFields.arguments === "string"
        ? functionFields.arguments
        : undefined,
    type: "tool_call_chunk",
  };
}

/**
 * Converts a bounded submission rejection into a failed tool result.
 *
 * @param toolName - Completion tool that rejected the model payload.
 * @param error - Repository lifecycle error returned to the worker.
 * @param retry - Concrete next-step instruction shown to the worker.
 * @param toolCallId - LangChain identifier for the active tool call.
 * @returns Error-status tool message that keeps the worker loop active.
 */
function createSubmissionRejection(
  toolName: "submit_plan" | "submit_page",
  error: RepositoryRunError,
  retry: string,
  toolCallId: string | undefined,
): ToolMessage {
  if (!toolCallId) {
    throw new Error(`${toolName} rejection requires an active tool call id.`);
  }

  return new ToolMessage({
    name: toolName,
    tool_call_id: toolCallId,
    status: "error",
    content: JSON.stringify({
      status: "rejected",
      code: error.code,
      message: error.message,
      retry,
    }),
  });
}

/**
 * Inputs for one native repository-generation command.
 */
export interface NativeRepositoryGenerationOptions {
  /**
   * Absolute Git repository root owned by the run.
   */
  root: string;

  /**
   * Repository generation command to execute or resume.
   */
  mode: RepositoryRunMode;

  /**
   * Resolved physical wiki location shared by the complete native run.
   */
  wikiLocation: RepositoryWikiLocation;

  /**
   * Requested output language, resolved by the durable lifecycle.
   */
  language?: string | null;

  /**
   * Whether strict update no-op detection must be bypassed.
   */
  force?: boolean;

  /**
   * Actual user and connector context supplied to planning.
   */
  planningContext?: string | null;

  /**
   * Stable model identity written to repository run metadata.
   */
  modelId: string;

  /**
   * Initialized chat model reused by fresh planner and page workers.
   */
  model: BaseChatModel;

  /**
   * Maximum page workers running at once.
   *
   * Each worker still owns exactly one page. With more than one worker the
   * quickstart page is held back until every other page has finished, so its
   * task-routing map links to pages that exist. A worker that fails on a
   * provider rate limit lowers the live limit by one, never below 1.
   *
   * @default 1
   */
  pageConcurrency?: number;

  /**
   * Delay between the first wave of worker starts, per slot, in milliseconds.
   *
   * Spreads the opening model requests of concurrent workers so they do not
   * hit the provider at the same instant. Ignored for a single worker.
   *
   * @default 1000
   */
  workerStartStaggerMs?: number;

  /**
   * Optional lifecycle and bounded worker-tool event consumer.
   */
  onEvent?: (event: OpenWikiRunEvent) => void;

  /**
   * Maximum prompt input tokens budgeted for page and planner workers.
   * When set, historical tool results and message transcripts are bounded
   * to keep the per-turn prompt size within this budget.
   */
  maxInputTokens?: number;
}

/**
 * Observable result of one native repository-generation command.
 */
export interface NativeRepositoryGenerationResult {
  /**
   * Whether strict preflight proved that an update required no generation.
   */
  skipped: boolean;

  /**
   * Whether the repository changed after planning, leaving a later update due.
   */
  sourceChanged?: true;
}

/**
 * Drives the shared lifecycle with one planner and one fresh agent per page.
 *
 * The supplied model is reused, but no repository-generation checkpointer or
 * worker state survives beyond the durable core.
 *
 * @param options - Repository, model, planning context, and event consumer.
 * @returns No-op status and whether a later update remains due to source drift.
 */
export async function runNativeRepositoryGeneration(
  options: NativeRepositoryGenerationOptions,
): Promise<NativeRepositoryGenerationResult> {
  const maxPageModelCalls = resolveMaxPageModelCalls();
  const begun = await beginNativeRepositoryRun(options);
  if (!("run" in begun)) {
    options.onEvent?.({ type: "repository_progress", stage: "noop" });
    return { skipped: true };
  }

  const { run, view } = begun;
  if (run.state.phase === "planning") {
    options.onEvent?.({
      type: "repository_progress",
      stage: "planning",
      resumed: view.resumed,
    });
    await runPlanningAgent(
      run,
      view,
      options.model,
      run.state.planningContext,
      options.onEvent,
      options.maxInputTokens,
    );
  }

  const skippedPageSnapshots = await runPendingPageAgents(
    run,
    options.model,
    options.onEvent,
    view,
    options.pageConcurrency ?? 1,
    options.workerStartStaggerMs ?? DEFAULT_WORKER_START_STAGGER_MS,
    maxPageModelCalls,
    options.maxInputTokens,
  );
  options.onEvent?.({
    type: "repository_progress",
    stage: "finalizing",
    resumed: view.resumed,
    pageCount: run.state.plan?.pages.length,
  });

  const result = await finishRepositoryRun(run, {
    skippedPageSnapshots,
    onEvent: options.onEvent,
  });
  if (result.sourceChanged) {
    options.onEvent?.({
      type: "text",
      source: "main",
      text: "Repository source changed while OpenWiki was running. The wiki was finalized without advancing its source checkpoint; run openwiki --update to reconcile the changes.\n",
    });
  }
  return result.sourceChanged
    ? { skipped: false, sourceChanged: true }
    : { skipped: false };
}

/**
 * Begins or reconstructs the durable lifecycle with a stable producer actor.
 *
 * @param options - Native runner options preserved across source-drift replans.
 * @returns Active or strict no-op begin result.
 */
async function beginNativeRepositoryRun(
  options: NativeRepositoryGenerationOptions,
): Promise<BeginRepositoryRunResult> {
  return beginRepositoryRun({
    root: options.root,
    mode: options.mode,
    language: options.language ?? undefined,
    force: options.force,
    planningContext: options.planningContext ?? undefined,
    wikiLocation: options.wikiLocation,
    actor: {
      producerActor: OPENWIKI_PRODUCER_ACTOR,
      metadataModel: options.modelId,
    },
  });
}

/**
 * Runs one bounded planner that must submit a durable plan.
 *
 * @param run - Active durable repository run.
 * @param view - Current host-facing planning context.
 * @param model - Initialized model used only for this worker.
 * @param planningContext - Actual user and connector planning context.
 * @param onEvent - Optional bounded worker event consumer.
 */
async function runPlanningAgent(
  run: ActiveRepositoryRun,
  view: ActiveBeginView,
  model: BaseChatModel,
  planningContext?: string,
  onEvent?: (event: OpenWikiRunEvent) => void,
  maxInputTokens?: number,
): Promise<void> {
  const ignore = await OpenWikiIgnore.load(run.root);
  const wikiBackend = new OpenWikiLocalShellBackend({
    docsOnly: true,
    writableWikiPages: [],
    openWikiIgnore: ignore,
    maxOutputBytes: 100_000,
    outputMode: "repository",
    rootDir: run.root,
    timeout: 120,
    virtualMode: true,
    wikiPaths: run.wikiPaths,
  });

  let submitted = false;
  const submitPlanTool = new DynamicStructuredTool({
    name: "submit_plan",
    description:
      "Submit the final canonical OpenWiki page plan. This is the only completion action for planning.",
    schema: PlanSchema,
    func: async (input, _runManager, config) => {
      try {
        const result = await submitRepositoryPlan(run, input);
        submitted = true;
        return JSON.stringify(result);
      } catch (error) {
        if (
          error instanceof RepositoryRunError &&
          error.code === "invalid_input"
        ) {
          return createSubmissionRejection(
            "submit_plan",
            error,
            "Correct the plan and call submit_plan again.",
            (config as { toolCall?: { id?: string } } | undefined)?.toolCall
              ?.id,
          );
        }
        if (
          error instanceof RepositoryRunError &&
          error.code === "invalid_state" &&
          submitted &&
          run.state.plan
        ) {
          return createSubmissionRejection(
            "submit_plan",
            error,
            "A plan is already installed. Stop planning and do not call submit_plan again.",
            (config as { toolCall?: { id?: string } } | undefined)?.toolCall
              ?.id,
          );
        }
        throw error;
      }
    },
  });

  const backend = createAgentBackend(wikiBackend);
  const agent = createDeepAgent({
    name: PLANNER_AGENT_NAME,
    model,
    tools: [submitPlanTool],
    backend,
    middleware: [
      createFilesystemMiddleware({
        backend,
        permissions: AGENT_FILESYSTEM_PERMISSIONS,
        tools: RESEARCH_TOOLS,
      }),
      submissionLimit("submit_plan"),
      createWorkerToolCallRecoveryMiddleware("submit_plan", () => !submitted),
      ...transcriptBoundingMiddleware(maxInputTokens),
      NO_DELEGATION_MIDDLEWARE,
    ],
    skills: ["/skills/"],
    subagents: [],
    permissions: AGENT_FILESYSTEM_PERMISSIONS,
    systemPrompt: createRepositoryPlannerPrompt(
      view,
      planningContext,
      run.wikiPaths,
    ),
  });

  await streamWorkerTools(
    agent,
    [{ role: "user", content: "Plan this repository wiki now." }],
    resolveTraceThreadId(run.state.runId),
    onEvent,
  );

  if (!submitted || !run.state.plan) {
    throw new Error("Repository planning worker exited without submit_plan.");
  }
}

/**
 * The planner's trace name in LangSmith (otherwise the graph default, "LangGraph").
 */
export const PLANNER_AGENT_NAME = "planning agent";

/**
 * A page worker's trace name in LangSmith: the page it owns, so a run's thread
 * reads as one planner and one worker per page.
 *
 * @param page - Canonical page path below the configured repository wiki root.
 * @param wikiPaths - Actual repository wiki path policy for the run.
 * @returns Stable page-specific worker trace name.
 */
export function workerAgentName(
  page: string,
  wikiPaths: RepositoryWikiPaths = DEFAULT_RUNNER_WIKI_PATHS,
): string {
  const relative = wikiPaths.toWikiRelativePage(page).replace(/\.md$/u, "");
  return `worker agent: ${relative}`;
}

const DEFAULT_WORKER_START_STAGGER_MS = 1_000;

/**
 * Result of one bounded page worker.
 */
type PageAgentOutcome =
  | { status: "submitted" }
  | { status: "skipped"; snapshot: RepositoryPageSnapshot; error?: unknown };

/**
 * Process-local bookkeeping shared by the worker loops of one run.
 *
 * Nothing here is durable: the checkpoint only records pending, skipped, and
 * complete jobs, and a resumed run rebuilds ownership from scratch.
 */
interface PageWorkerPool {
  readonly maxPageModelCalls: number;

  /**
   * Whether the run was configured with more than one worker.
   */
  concurrent: boolean;

  /**
   * Job ids handed to a worker in this process; never offered again.
   */
  claimed: Set<string>;

  /**
   * Serializes job acquisition so two loops never select the same job.
   *
   * `nextRepositoryPage` selects before its first await, so concurrent calls
   * in one tick would all see the same unclaimed head of the queue.
   */
  acquiring: Promise<void>;

  /**
   * Canonical pages currently being written, in start order.
   */
  inFlight: string[];

  /**
   * Live worker limit; lowered after rate-limit failures, never below 1.
   */
  size: number;

  /**
   * First fatal error; once set, loops stop taking new jobs.
   */
  fatal: { error: unknown } | null;

  /**
   * Snapshots of pages whose worker exited without submitting.
   */
  skipped: RepositoryPageSnapshot[];
}

/**
 * Runs every remaining page job with fresh bounded workers, up to
 * `pageConcurrency` at a time.
 *
 * Every page except quickstart is documented first. With one worker the
 * queue order already places quickstart last; with several, it is held back
 * explicitly so its task-routing map links to pages that already exist. A
 * fatal submission error stops new work, lets in-flight workers submit or
 * skip, and is rethrown before finish so the run never finalizes with
 * pending jobs.
 *
 * @param run - Active run containing the persisted queue.
 * @param model - Initialized model reused across fresh workers.
 * @param onEvent - Optional lifecycle and tool-event consumer.
 * @param view - Begin view used to retain resume state in progress events.
 * @param pageConcurrency - Maximum workers running at once.
 * @param workerStartStaggerMs - Per-slot delay for the first wave of starts.
 * @returns Snapshots of every page skipped during this pass.
 */
async function runPendingPageAgents(
  run: ActiveRepositoryRun,
  model: BaseChatModel,
  onEvent: ((event: OpenWikiRunEvent) => void) | undefined,
  view: ActiveBeginView,
  pageConcurrency: number,
  workerStartStaggerMs: number,
  maxPageModelCalls: number,
  maxInputTokens?: number,
): Promise<RepositoryPageSnapshot[]> {
  const size = Math.max(1, Math.floor(pageConcurrency));
  const pool: PageWorkerPool = {
    maxPageModelCalls,
    concurrent: size > 1,
    claimed: new Set(),
    acquiring: Promise.resolve(),
    inFlight: [],
    size,
    fatal: null,
    skipped: [],
  };
  const pages = run.state.plan?.pages ?? [];
  const heldBack = new Set(
    pool.concurrent
      ? pages
          .filter(({ path }) => path === run.wikiPaths.quickstartPage)
          .map(({ id }) => id)
      : [],
  );

  await runWorkerLoops(
    run,
    model,
    onEvent,
    view,
    pool,
    heldBack,
    workerStartStaggerMs,
    maxInputTokens,
  );
  if (!pool.fatal && heldBack.size > 0) {
    pool.size = 1;
    await runWorkerLoops(
      run,
      model,
      onEvent,
      view,
      pool,
      new Set(),
      0,
      maxInputTokens,
    );
  }

  if (pool.fatal) throw pool.fatal.error;
  return pool.skipped;
}

/**
 * Runs `pool.size` worker loops to completion over the jobs not held back.
 */
async function runWorkerLoops(
  run: ActiveRepositoryRun,
  model: BaseChatModel,
  onEvent: ((event: OpenWikiRunEvent) => void) | undefined,
  view: ActiveBeginView,
  pool: PageWorkerPool,
  heldBack: ReadonlySet<string>,
  workerStartStaggerMs: number,
  maxInputTokens?: number,
): Promise<void> {
  await Promise.all(
    Array.from({ length: pool.size }, (_, slot) =>
      runWorkerLoop(
        slot,
        run,
        model,
        onEvent,
        view,
        pool,
        heldBack,
        workerStartStaggerMs,
        maxInputTokens,
      ),
    ),
  );
}

/**
 * One worker slot: claims the next unowned pending job, documents it with a
 * fresh agent, and repeats until the queue is drained, a fatal error is
 * recorded, or the live pool size no longer includes this slot.
 */
async function runWorkerLoop(
  slot: number,
  run: ActiveRepositoryRun,
  model: BaseChatModel,
  onEvent: ((event: OpenWikiRunEvent) => void) | undefined,
  view: ActiveBeginView,
  pool: PageWorkerPool,
  heldBack: ReadonlySet<string>,
  workerStartStaggerMs: number,
  maxInputTokens?: number,
): Promise<void> {
  if (slot > 0 && workerStartStaggerMs > 0) {
    await scheduler.wait(slot * workerStartStaggerMs);
  }

  while (!pool.fatal && slot < pool.size) {
    const next = await acquireNextJob(run, pool, heldBack);
    // Another worker can fail fatally while this loop waits for serialized job
    // acquisition. Do not start model work for that newly claimed page.
    if (pool.fatal || slot >= pool.size) return;
    if (next.status === "complete") return;

    pool.inFlight.push(next.job.path);
    emitGeneratingProgress(run, view, pool, next.job.path, onEvent);

    let outcome: PageAgentOutcome;
    try {
      outcome = await runPageAgent(
        run,
        next.job,
        model,
        pool.maxPageModelCalls,
        onEvent,
        maxInputTokens,
      );
    } catch (error) {
      pool.fatal ??= { error };
      removeInFlightPage(pool, next.job.path);
      return;
    }
    removeInFlightPage(pool, next.job.path);

    if (outcome.status === "skipped") {
      pool.skipped.push(outcome.snapshot);
      if (pool.size > 1 && isRateLimitError(outcome.error)) {
        pool.size -= 1;
        onEvent?.({
          type: "text",
          source: "main",
          text: `Reduced page concurrency to ${pool.size} after a provider rate limit while documenting ${next.job.path}.\n`,
        });
      }
    }

    if (pool.concurrent && pool.inFlight.length > 0) {
      emitGeneratingProgress(run, view, pool, pool.inFlight.at(-1), onEvent);
    }
  }
}

/**
 * Selects and claims the next unowned pending job, one loop at a time.
 *
 * @param run - Active run containing the persisted queue.
 * @param pool - Shared worker bookkeeping holding the claim set.
 * @param heldBack - Job ids deferred to a later pass.
 * @returns The claimed job with its worker context, or queue completion.
 */
function acquireNextJob(
  run: ActiveRepositoryRun,
  pool: PageWorkerPool,
  heldBack: ReadonlySet<string>,
): Promise<NextRepositoryPageResult> {
  const acquisition = pool.acquiring.then(async () => {
    const next = await nextRepositoryPage(run, {
      exclude: new Set([...pool.claimed, ...heldBack]),
    });
    if (next.status === "pending") pool.claimed.add(next.job.id);
    return next;
  });
  pool.acquiring = acquisition.then(
    () => undefined,
    () => undefined,
  );
  return acquisition;
}

function removeInFlightPage(pool: PageWorkerPool, page: string): void {
  const index = pool.inFlight.indexOf(page);
  if (index >= 0) pool.inFlight.splice(index, 1);
}

/**
 * Emits generating-stage progress for the focused page.
 *
 * A single worker emits exactly the historical shape. A concurrent pool adds
 * the completed count and the in-flight page list so consumers can render the
 * run without pretending one queue position describes it.
 */
function emitGeneratingProgress(
  run: ActiveRepositoryRun,
  view: ActiveBeginView,
  pool: PageWorkerPool,
  focusPage: string | undefined,
  onEvent: ((event: OpenWikiRunEvent) => void) | undefined,
): void {
  const pages = run.state.plan?.pages ?? [];
  const pageIndex = pages.findIndex(({ path }) => path === focusPage) + 1;
  onEvent?.({
    type: "repository_progress",
    stage: "generating",
    resumed: view.resumed,
    page: focusPage,
    pageIndex,
    pageCount: pages.length,
    ...(pool.concurrent
      ? {
          completedCount: pages.filter(({ status }) => status !== "pending")
            .length,
          inFlightPages: [...pool.inFlight],
        }
      : {}),
  });
}

/**
 * Recognizes provider rate limiting in an error raised by a page worker.
 *
 * Checks HTTP 429 status fields, common provider error codes, and message
 * text, following `cause` chains so wrapped SDK errors are recognized too.
 * AWS SDK errors (Bedrock) carry the status in `$metadata.httpStatusCode`, or
 * only the `ThrottlingException` name when the throttle arrives mid-stream,
 * and their token-quota message ("Too many tokens") matches no rate-limit text.
 *
 * @param error - Unknown error thrown by a worker's agent stream.
 * @returns Whether the failure was a rate limit rather than a page problem.
 */
export function isRateLimitError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let candidate: unknown = error;
  while (isRecord(candidate) && !seen.has(candidate)) {
    seen.add(candidate);
    const status = candidate.status ?? candidate.statusCode;
    if (status === 429 || candidate.code === 429) return true;
    if (candidate.name === "ThrottlingException") return true;
    if (
      isRecord(candidate.$metadata) &&
      candidate.$metadata.httpStatusCode === 429
    ) {
      return true;
    }
    if (
      typeof candidate.code === "string" &&
      /rate.?limit/iu.test(candidate.code)
    ) {
      return true;
    }
    if (
      typeof candidate.message === "string" &&
      /\b429\b|rate.?limit|too many requests/iu.test(candidate.message)
    ) {
      return true;
    }
    candidate = candidate.cause;
  }
  return false;
}

const FINISH_PAGE_TOOLS = new Set([
  "write_file",
  "edit_file",
  "inspect_claims",
  "submit_page",
]);
const DRAFT_PAGE_TOOLS = new Set([...FINISH_PAGE_TOOLS, "read_file"]);

function rejectPageLookup(
  { name, id }: ToolCall,
  content: string,
): ToolMessage {
  if (!id)
    throw new Error(`${name} rejection requires an active tool call id.`);
  return new ToolMessage({ name, tool_call_id: id, status: "error", content });
}

/** Count model starts, including in-turn recovery and DeepAgents' own summarization calls. */
class PageModelCallBudget extends BaseCallbackHandler {
  name = "OpenWikiPageModelCallBudget";
  exhausted = false;

  constructor(private remaining: number) {
    super({ raiseError: true, ignoreChain: true, ignoreAgent: true });
  }

  private checkAvailable(): void {
    if (this.remaining <= 0) {
      this.exhausted = true;
      throw new Error(
        `Page worker exhausted ${OPENWIKI_MAX_PAGE_MODEL_CALLS_ENV_KEY}.`,
      );
    }
  }

  handleChatModelStart(): void {
    this.checkAvailable();
    this.remaining -= 1;
  }

  pageMiddleware(submitted: () => boolean, seedPaths: readonly string[]) {
    const readPaths = new Set<string>();
    let checkedCoverage = false;
    const limit = this.remaining;
    const researchLimit = Math.min(12, Math.ceil(limit / 2));
    let wrotePage = false;
    let allowed: ReadonlySet<string> | undefined;
    let lookups = new Map<string, ToolMessage | undefined>();
    const research: string[] = [];
    let repeating = false;

    function forgetMissingResults(messages: readonly BaseMessage[]) {
      if (!lookups.size) return;
      const visible = new Map<string, ToolMessage["content"]>();
      for (const message of messages) {
        if (ToolMessage.isInstance(message)) {
          visible.set(message.tool_call_id, message.content);
        }
      }
      for (const [key, result] of lookups) {
        if (
          result &&
          !isDeepStrictEqual(visible.get(result.tool_call_id), result.content)
        ) {
          lookups.delete(key);
        }
      }
    }

    function resetResearch() {
      research.length = 0;
      repeating = false;
    }

    return createMiddleware({
      name: "OpenWikiPageCallBudget",
      wrapToolCall: async (request, handler) => {
        const { name, args } = request.toolCall;
        if (allowed && !allowed.has(name)) {
          return rejectPageLookup(
            request.toolCall,
            `${name} is unavailable. Use verified evidence to finish the assigned page and call submit_page.`,
          );
        }
        if (
          name === "submit_page" &&
          !checkedCoverage &&
          !allowed &&
          this.remaining > 10
        ) {
          checkedCoverage = true;
          const reads = [...readPaths];
          const unread = seedPaths.filter((path) => {
            const seed = normalizeVirtualPath(path).replace(/\/$/u, "");
            return !reads.some(
              (read) => read === seed || read.startsWith(`${seed}/`),
            );
          });
          if (unread.length) {
            return createSubmissionRejection(
              "submit_page",
              new RepositoryRunError(
                "invalid_input",
                `Unread seed paths: ${JSON.stringify(unread)}`,
              ),
              "Cover these seed paths or state why they are irrelevant to this page, then call submit_page again.",
              request.toolCall.id,
            );
          }
        }
        if (RESEARCH_TOOLS.some((tool) => tool === name) && isRecord(args)) {
          const key = name + JSON.stringify(args, Object.keys(args).sort());
          if (research.length < researchLimit) {
            research.push(key);
            repeating ||= research.filter((prior) => prior === key).length >= 3;
          }
          const current = lookups;
          if (current.has(key)) {
            return rejectPageLookup(
              request.toolCall,
              `Duplicate ${name} skipped. Reuse the earlier result, or narrow the lookup to a specific missing detail.`,
            );
          }
          current.set(key, undefined);
          try {
            const result = await handler(request);
            if (
              ToolMessage.isInstance(result) &&
              result.status !== "error" &&
              !(name === "ls" && result.text.startsWith("Error listing files:"))
            ) {
              current.set(key, result);
              if (name === "read_file" && typeof args.file_path === "string")
                readPaths.add(normalizeVirtualPath(args.file_path));
            }
            return result;
          } finally {
            if (!current.get(key)) current.delete(key);
          }
        }
        const result = await handler(request);
        if (
          ToolMessage.isInstance(result) &&
          result.metadata?.[MUTATION_PATH_METADATA_KEY]
        ) {
          wrotePage = true;
          lookups = new Map();
          resetResearch();
        }
        return result;
      },
      wrapModelCall: async (request, handler) => {
        this.checkAvailable();
        if (submitted()) return handler(request);
        forgetMissingResults(request.messages ?? []);
        if (!wrotePage && this.remaining <= limit / 2)
          allowed = DRAFT_PAGE_TOOLS;
        if (allowed && this.remaining <= limit / 4) allowed = FINISH_PAGE_TOOLS;
        const availableTools = allowed;
        let reminder = "";
        if (this.remaining <= 5) {
          reminder = `You have ${this.remaining} model call${this.remaining === 1 ? "" : "s"} left, including this one. Stop searching. Use only verified evidence to finish writing the assigned page now, then call submit_page. If the page is ready, call submit_page immediately.`;
        } else if (repeating || research.length >= researchLimit) {
          if (repeating)
            reminder =
              "You are repeating the same search or read. Reuse the results.";
          if (research.length >= researchLimit && !availableTools)
            reminder +=
              " Write what you have verified into the page now, then continue with the next uncovered seed path or gap. Submit only when the seed paths are covered or deliberately excluded.";
          resetResearch();
        }
        if (availableTools === DRAFT_PAGE_TOOLS) {
          reminder +=
            " Broad searches are disabled. Use read_file only to verify a specific gap. Write from verified evidence and call submit_page.";
        } else if (availableTools === FINISH_PAGE_TOOLS) {
          reminder +=
            " Searches and reads are disabled. Finish the page with verified evidence, inspect Claims if needed, and call submit_page. Omit unsupported details.";
        }
        if (!reminder) return handler(request);
        return handler({
          ...request,
          tools: availableTools
            ? request.tools?.filter(
                ({ name }) =>
                  typeof name === "string" && availableTools.has(name),
              )
            : request.tools,
          messages: [
            ...(request.messages ?? []),
            new HumanMessage(reminder.trim()),
          ],
        });
      },
    });
  }
}

/** Worker attempts per pending page before it is given up on. */
const PAGE_WORKER_ATTEMPT_LIMIT = 2;

/**
 * Runs one page job with a fresh bounded worker per attempt, retrying a worker
 * that exits without submitting once before the page is skipped.
 *
 * @param run - Active durable repository run.
 * @param job - Pending page job owned by this worker.
 * @param model - Initialized model reused across attempts.
 * @param onEvent - Optional bounded worker event consumer.
 * @returns Whether the page was submitted, or the snapshot restored on skip.
 */
async function runPageAgent(
  run: ActiveRepositoryRun,
  job: PendingPageJob,
  model: BaseChatModel,
  maxPageModelCalls: number,
  onEvent?: (event: OpenWikiRunEvent) => void,
  maxInputTokens?: number,
): Promise<PageAgentOutcome> {
  const snapshot = await captureRepositoryPageSnapshot(run, job.id);
  let skipped: PageAgentOutcome = { status: "skipped", snapshot };

  for (let attempt = 1; attempt <= PAGE_WORKER_ATTEMPT_LIMIT; attempt += 1) {
    const outcome = await runPageWorkerAttempt(
      run,
      job,
      snapshot,
      model,
      maxPageModelCalls,
      onEvent,
      maxInputTokens,
    );
    if (outcome.status === "submitted") return outcome;
    skipped = outcome;

    // A rate limit means the provider is asking for less traffic, so it is
    // surfaced to the pool immediately instead of being retried at once.
    if (
      attempt >= PAGE_WORKER_ATTEMPT_LIMIT ||
      isRateLimitError(outcome.error)
    ) {
      break;
    }

    // A worker that exits without submitting never banked its page edits, so
    // reset the page and its Claims to the pre-run snapshot before the retry.
    // Both attempts then start from the same state.
    await restoreRepositoryPage(run, snapshot);
  }

  await skipRepositoryPage(run, snapshot);
  emitDeferredPageWarning(job.path, onEvent);
  return skipped;
}

/**
 * Runs one bounded worker attempt for the current page job.
 *
 * @param run - Active durable repository run.
 * @param job - Pending page job owned by this worker.
 * @param snapshot - Page state captured before the first attempt.
 * @param model - Initialized model used only for this attempt.
 * @param onEvent - Optional bounded worker event consumer.
 * @returns Whether this attempt submitted the page, or its skip outcome.
 */
async function runPageWorkerAttempt(
  run: ActiveRepositoryRun,
  job: PendingPageJob,
  snapshot: RepositoryPageSnapshot,
  model: BaseChatModel,
  maxPageModelCalls: number,
  onEvent?: (event: OpenWikiRunEvent) => void,
  maxInputTokens?: number,
): Promise<PageAgentOutcome> {
  const ignore = await OpenWikiIgnore.load(run.root);
  const wikiBackend = new OpenWikiLocalShellBackend({
    docsOnly: true,
    writableWikiPages: [job.path],
    openWikiIgnore: ignore,
    maxOutputBytes: 100_000,
    outputMode: "repository",
    rootDir: run.root,
    timeout: 120,
    virtualMode: true,
    wikiPaths: run.wikiPaths,
  });

  let submitted = false;
  let fatalSubmissionFailure = false;
  const budget = new PageModelCallBudget(maxPageModelCalls);
  const inspectClaimsTool = new DynamicStructuredTool({
    name: "inspect_claims",
    description:
      "Return this page's complete current Claim set without opaque evidence versions. Use only before intentionally revising or removing otherwise-current content; stale or unresolved Claims already appear in the assignment.",
    schema: z.object({}).strict(),
    func: () =>
      Promise.resolve(JSON.stringify(inspectRepositoryPageClaims(run, job.id))),
  });
  const submitPageTool = new DynamicStructuredTool({
    name: "submit_page",
    description:
      "Complete the assigned page after writing it. Submit only sparse Claim decisions: confirmedClaimIds for rechecked issue Claims kept unchanged, claims for revisions/additions, and retractedClaimIds for removals. Other current Claims are retained automatically. Every new or revised Claim must cite supporting lines for each file using repo://<repository-relative-path>#Lx-Ly.",
    schema: ClaimReconciliationSchema,
    func: async (reconciliation, _runManager, config) => {
      if (submitted) {
        throw new Error("submit_page was already called for this page worker.");
      }
      try {
        const result = await submitRepositoryPage(run, {
          jobId: job.id,
          ...reconciliation,
        });
        submitted = true;
        return JSON.stringify(result);
      } catch (error) {
        if (
          error instanceof RepositoryRunError &&
          error.code === "invalid_input"
        ) {
          return createSubmissionRejection(
            "submit_page",
            error,
            "Correct the assigned page or sparse Claim decisions and call submit_page again.",
            (config as { toolCall?: { id?: string } } | undefined)?.toolCall
              ?.id,
          );
        }
        fatalSubmissionFailure = true;
        throw error;
      }
    },
  });

  const backend = createAgentBackend(wikiBackend);
  const agent = createDeepAgent({
    name: workerAgentName(job.path, run.wikiPaths),
    model,
    tools: [inspectClaimsTool, submitPageTool],
    backend,
    middleware: [
      createFilesystemMiddleware({
        backend,
        permissions: AGENT_FILESYSTEM_PERMISSIONS,
        tools: PAGE_FILESYSTEM_TOOLS,
      }),
      submissionLimit("submit_page"),
      createWorkerToolCallRecoveryMiddleware(
        "submit_page",
        (response) => !submitted && !response.text.trim(),
      ),
      ...transcriptBoundingMiddleware(maxInputTokens),
      budget.pageMiddleware(() => submitted, job.seedPaths),
      NO_DELEGATION_MIDDLEWARE,
    ],
    skills: ["/skills/"],
    subagents: [],
    permissions: AGENT_FILESYSTEM_PERMISSIONS,
    systemPrompt: createRepositoryPagePrompt(
      job,
      run.state.plan?.pages ?? [],
      run.state.language,
      run.wikiPaths,
    ),
  });

  try {
    await streamWorkerTools(
      agent,
      [
        {
          role: "user",
          content: "Research and document the assigned page, then submit it.",
        },
      ],
      resolveTraceThreadId(run.state.runId),
      onEvent,
      job.path,
      budget,
    );
  } catch (error) {
    if (submitted) return { status: "submitted" };
    // A fatal submission failure is not retried: the store itself is refusing,
    // so a second attempt would fail the same way and the run should stop.
    if (fatalSubmissionFailure) throw error;
    if (budget.exhausted) {
      onEvent?.({
        type: "text",
        source: "main",
        text: `${job.path} reached its per-attempt model call limit (${OPENWIKI_MAX_PAGE_MODEL_CALLS_ENV_KEY}=${maxPageModelCalls}) without submitting.\n`,
      });
    }
    return { status: "skipped", snapshot, error };
  }

  if (submitted) return { status: "submitted" };

  return { status: "skipped", snapshot };
}

function emitDeferredPageWarning(
  page: string,
  onEvent?: (event: OpenWikiRunEvent) => void,
): void {
  onEvent?.({
    type: "text",
    source: "main",
    text: `${page} was restored after its worker exited without submitting. It was skipped for this update and will be reconsidered on the next update.\n`,
  });
}

/**
 * Streams only bounded worker tool lifecycle events, never worker narration.
 *
 * @param agent - Fresh planner or page agent.
 * @param messages - Single worker instruction message.
 * @param traceThreadId - LangSmith thread shared by every worker of this run.
 * @param onEvent - Optional CLI event consumer.
 * @param page - Canonical page owned by a page worker, tagged onto its events.
 */
async function streamWorkerTools(
  agent: DeepAgent,
  messages: Array<{ role: "user"; content: string }>,
  traceThreadId: string,
  onEvent?: (event: OpenWikiRunEvent) => void,
  page?: string,
  budget?: PageModelCallBudget,
): Promise<void> {
  // LangGraph copies `configurable.thread_id` into every run's metadata, which
  // is what LangSmith groups a thread by. Safe to share across concurrent
  // workers only because they have no checkpointer.
  const stream = await agent.stream(
    { messages },
    {
      streamMode: ["tools"],
      ...(budget ? { callbacks: [budget] } : {}),
      subgraphs: true,
      configurable: { thread_id: traceThreadId },
    },
  );

  for await (const chunk of stream) {
    const event = parseWorkerToolEvent(chunk);
    if (!event) continue;
    onEvent?.(
      page !== undefined &&
        (event.type === "tool_start" || event.type === "tool_end")
        ? { ...event, page }
        : event,
    );
    await scheduler.yield();
  }
}

/**
 * Normalizes a DeepAgents tools-stream chunk from an approved worker tool.
 *
 * @param chunk - Unknown streamed graph chunk.
 * @returns Bounded tool lifecycle event or `null` for narration/unknown tools.
 */
export function parseWorkerToolEvent(chunk: unknown): OpenWikiRunEvent | null {
  if (
    !Array.isArray(chunk) ||
    chunk.length !== 3 ||
    chunk[1] !== "tools" ||
    !isRecord(chunk[2])
  ) {
    return null;
  }

  const payload = chunk[2];
  const name = typeof payload.name === "string" ? payload.name : "";
  if (!WORKER_TOOL_NAMES.has(name)) return null;

  const id = typeof payload.toolCallId === "string" ? payload.toolCallId : name;
  if (payload.event === "on_tool_start") {
    return {
      type: "tool_start",
      call: name,
      id,
      input: payload.input,
      name,
    };
  }

  if (payload.event === "on_tool_end" || payload.event === "on_tool_error") {
    return {
      type: "tool_end",
      id,
      name,
      status: payload.event === "on_tool_error" ? "error" : "finished",
    };
  }

  return null;
}

/**
 * Narrows an unknown value to an object with string keys.
 *
 * @param value - Unknown candidate value.
 * @returns Whether the value is a non-array object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
