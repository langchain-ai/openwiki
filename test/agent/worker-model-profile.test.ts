import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ChatAnthropic } from "@langchain/anthropic";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { afterEach, expect, test } from "vitest";
import { runNativeRepositoryGeneration } from "../../src/agent/repository-runner.ts";

const execFileAsync = promisify(execFile);
const page = "/openwiki/quickstart.md";
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

/** Replays responses while reporting the limits ChatAnthropic knows for a model. */
class ScriptedClaude extends BaseChatModel {
  readonly requests: BaseMessage[][] = [];

  constructor(
    private readonly modelId: string,
    private readonly responses: AIMessage[],
  ) {
    super({});
  }

  override get profile() {
    return new ChatAnthropic({ model: this.modelId, apiKey: "test" }).profile;
  }

  _llmType(): string {
    return "scripted-claude";
  }

  bindTools() {
    return this;
  }

  _generate(messages: BaseMessage[]): Promise<ChatResult> {
    this.requests.push([...messages]);
    const message = this.responses[this.requests.length - 1];
    return message
      ? Promise.resolve({ generations: [{ text: message.text, message }] })
      : Promise.reject(new Error("Unexpected model call."));
  }
}

function call(name: string, args: Record<string, unknown>, id = name) {
  return new AIMessage({ content: "", tool_calls: [{ id, name, args }] });
}

async function createRepository(files: string[]): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "openwiki-model-profile-"));
  tempDirs.push(root);
  await Promise.all(
    files.map((file) => writeFile(path.join(root, file), `# ${file}\n`)),
  );
  const git = (...args: string[]) => execFileAsync("git", args, { cwd: root });
  await git("init", "-q");
  await git("config", "user.name", "OpenWiki Test");
  await git("config", "user.email", "test@example.com");
  await git("add", ".");
  await git("commit", "-q", "-m", "init");
  return root;
}

test("a claude-opus-5-6 page worker resends the page it wrote unchanged past 20 messages", async () => {
  const files = Array.from({ length: 12 }, (_, i) => `source-${i}.md`);
  const root = await createRepository(files);
  const content = `---\ntitle: Quickstart\ndescription: Entry guide\ntype: guide\n---\n\n# Quickstart\n\n${"Start with source-0.md. ".repeat(150)}\n`;
  const model = new ScriptedClaude("claude-opus-5-6", [
    call("submit_plan", {
      pages: [
        {
          path: page,
          title: "Quickstart",
          purpose: "Get started.",
          seedPaths: [],
        },
      ],
    }),
    new AIMessage("Plan accepted."),
    call("write_file", { file_path: page, content }),
    ...files.map((file) => call("read_file", { file_path: `/${file}` }, file)),
    call("submit_page", {
      claims: [
        {
          statement: "Start with source-0.md.",
          evidence: [{ resource: "repo://source-0.md#L1-L1" }],
        },
      ],
    }),
    new AIMessage("Page submitted."),
  ]);

  await runNativeRepositoryGeneration({
    root,
    mode: "init",
    modelId: "claude-opus-5-6",
    model,
  });

  const lastRequest = model.requests.at(-1) ?? [];
  expect(lastRequest.length).toBeGreaterThan(20);
  const written = lastRequest
    .filter((message) => AIMessage.isInstance(message))
    .flatMap((message) => message.tool_calls ?? [])
    .find(({ name }) => name === "write_file");
  expect(written?.args.content).toBe(content);
});
