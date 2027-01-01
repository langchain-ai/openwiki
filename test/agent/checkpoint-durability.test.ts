import { rm } from "node:fs/promises";
import path from "node:path";
import { AIMessage } from "@langchain/core/messages";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { afterAll, expect, test, vi } from "vitest";

// A chat uses this folder instead of ~/.openwiki, and this model.
const { home, model } = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { default: path } = await import("node:path");
  const { fakeModel } = await import("@langchain/core/testing");
  const home = mkdtempSync(path.join(tmpdir(), "openwiki-checkpoints-"));
  vi.stubEnv("OPENWIKI_CONFIG_DIR", home);
  return { home, model: fakeModel() };
});

vi.mock("@langchain/openrouter", () => ({
  ChatOpenRouter: function () {
    return model;
  },
}));
vi.mock("../../src/agent/skills.js", () => ({
  syncBundledSkills: () => Promise.resolve(),
}));

import { runOpenWikiAgent } from "../../src/agent/index.ts";
import {
  OPENROUTER_API_KEY_ENV_KEY,
  OPENWIKI_PROVIDER_ENV_KEY,
} from "../../src/config/constants.ts";

// Windows can't delete the database, because the agent keeps it open.
afterAll(() => rm(home, { recursive: true, force: true }).catch(() => {}));

function countSavedRows(): unknown {
  const { db } = SqliteSaver.fromConnString(path.join(home, "openwiki.sqlite"));
  const count = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM checkpoints) + (SELECT COUNT(*) FROM writes)`,
    )
    .pluck()
    .get();
  db.close();
  return count;
}

test("saves nothing before an answer ends, so a killed one leaves nothing", async () => {
  vi.stubEnv(OPENWIKI_PROVIDER_ENV_KEY, "openrouter");
  vi.stubEnv(OPENROUTER_API_KEY_ENV_KEY, "test-key");

  const whileRunning: unknown[] = [];
  const answer = () => {
    whileRunning.push(countSavedRows());
    return new AIMessage("an answer");
  };
  const task = { description: "Look", subagent_type: "general-purpose" };
  model
    .respondWithTools([{ name: "task", args: task }])
    .respondWithTools([{ name: "ls", args: { path: "/" } }])
    .respond(answer) // the subagent
    .respond(answer); // the main agent

  await runOpenWikiAgent("chat", home, {
    outputMode: "local-wiki",
    threadId: "chat",
    userMessage: "Hello",
  });

  expect(whileRunning).toEqual([0, 0]);
  expect(countSavedRows()).toBeGreaterThan(0);
});
