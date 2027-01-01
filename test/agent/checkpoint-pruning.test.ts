import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { createDeepAgent } from "deepagents";
import { describe, expect, test } from "vitest";
import { pruneCheckpointHistory } from "../../src/agent/index.ts";

describe("pruneCheckpointHistory", () => {
  test("keeps only the latest checkpoint per thread/namespace and leaves other threads untouched", async () => {
    const checkpointer = SqliteSaver.fromConnString(":memory:");

    // Trigger the checkpointer's lazy table creation.
    await checkpointer.getTuple({
      configurable: { thread_id: "thread-a", checkpoint_ns: "" },
    });

    const insertCheckpoint = checkpointer.db.prepare(
      `INSERT INTO checkpoints
         (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata)
       VALUES (?, ?, ?, ?, 'json', '{}', '{}')`,
    );
    const insertWrite = checkpointer.db.prepare(
      `INSERT INTO writes
         (thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, type, value)
       VALUES (?, ?, ?, 'task', 0, 'messages', 'json', '{}')`,
    );

    insertCheckpoint.run("thread-a", "", "c1", null);
    insertCheckpoint.run("thread-a", "", "c2", "c1");
    insertCheckpoint.run("thread-a", "", "c3", "c2");
    insertCheckpoint.run("thread-a", "sub:1", "s1", null);
    insertCheckpoint.run("thread-a", "sub:1", "s2", "s1");
    insertCheckpoint.run("thread-b", "", "b1", null);
    insertCheckpoint.run("thread-b", "", "b2", "b1");

    for (const [threadId, ns, checkpointId] of [
      ["thread-a", "", "c1"],
      ["thread-a", "", "c2"],
      ["thread-a", "", "c3"],
      ["thread-a", "sub:1", "s1"],
      ["thread-a", "sub:1", "s2"],
      ["thread-b", "", "b1"],
      ["thread-b", "", "b2"],
    ]) {
      insertWrite.run(threadId, ns, checkpointId);
    }

    pruneCheckpointHistory(checkpointer, "thread-a");

    const remainingCheckpoints = checkpointer.db
      .prepare(
        "SELECT thread_id, checkpoint_ns, checkpoint_id FROM checkpoints ORDER BY thread_id, checkpoint_ns, checkpoint_id",
      )
      .all();

    expect(remainingCheckpoints).toEqual([
      { thread_id: "thread-a", checkpoint_ns: "", checkpoint_id: "c3" },
      { thread_id: "thread-a", checkpoint_ns: "sub:1", checkpoint_id: "s2" },
      { thread_id: "thread-b", checkpoint_ns: "", checkpoint_id: "b1" },
      { thread_id: "thread-b", checkpoint_ns: "", checkpoint_id: "b2" },
    ]);

    const remainingWrites = checkpointer.db
      .prepare(
        "SELECT thread_id, checkpoint_ns, checkpoint_id FROM writes ORDER BY thread_id, checkpoint_ns, checkpoint_id",
      )
      .all();

    expect(remainingWrites).toEqual([
      // c2's and s1's write rows survive because the retained checkpoints
      // (c3 and s2) each point back to them as their parent_checkpoint_id.
      { thread_id: "thread-a", checkpoint_ns: "", checkpoint_id: "c2" },
      { thread_id: "thread-a", checkpoint_ns: "", checkpoint_id: "c3" },
      { thread_id: "thread-a", checkpoint_ns: "sub:1", checkpoint_id: "s1" },
      { thread_id: "thread-a", checkpoint_ns: "sub:1", checkpoint_id: "s2" },
      { thread_id: "thread-b", checkpoint_ns: "", checkpoint_id: "b1" },
      { thread_id: "thread-b", checkpoint_ns: "", checkpoint_id: "b2" },
    ]);
  });

  test("preserves multi-turn deepagents DeltaValue chat history across prunes (#1306)", async () => {
    const checkpointer = SqliteSaver.fromConnString(":memory:");
    const model = new FakeListChatModel({
      responses: ["Got it — Heron.", "Your project is called Heron."],
    });
    const agent = createDeepAgent({ model, checkpointer });
    const config = { configurable: { thread_id: "chat-1306" } };

    const turn1 = await agent.invoke(
      { messages: [{ role: "user", content: "My project is called Heron." }] },
      config,
    );
    expect(turn1.messages.map((m) => m.content)).toEqual([
      "My project is called Heron.",
      "Got it — Heron.",
    ]);

    pruneCheckpointHistory(checkpointer, "chat-1306");

    const turn2 = await agent.invoke(
      { messages: [{ role: "user", content: "What is my project called?" }] },
      config,
    );
    expect(turn2.messages.slice(0, 3).map((m) => m.content)).toEqual([
      "My project is called Heron.",
      "Got it — Heron.",
      "What is my project called?",
    ]);
    expect(turn2.messages).toHaveLength(4);
  });

  test("stops retaining ancestors at the latest DeltaSnapshot boundary per namespace", async () => {
    const checkpointer = SqliteSaver.fromConnString(":memory:");
    await checkpointer.getTuple({
      configurable: { thread_id: "snap-thread", checkpoint_ns: "" },
    });

    const insertCheckpoint = checkpointer.db.prepare(
      `INSERT INTO checkpoints
         (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata)
       VALUES (?, ?, ?, ?, 'json', ?, ?)`,
    );
    const insertWrite = checkpointer.db.prepare(
      `INSERT INTO writes
         (thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, type, value)
       VALUES (?, ?, ?, 'task', 0, 'messages', 'json', '{}')`,
    );

    const deltaMeta = JSON.stringify({
      counters_since_delta_snapshot: { messages: [1, 2] },
    });
    const noMsgSnapshot = JSON.stringify({ channel_values: {} });
    const withMsgSnapshot = JSON.stringify({
      channel_values: { messages: { __delta_snapshot: true, value: ["m1"] } },
    });

    // Root namespace: c1 -> c2 (snapshot) -> c3 (delta) -> c4 (delta)
    // Expect c1 pruned; c2, c3, c4 retained.
    insertCheckpoint.run(
      "snap-thread",
      "",
      "c1",
      null,
      noMsgSnapshot,
      deltaMeta,
    );
    insertCheckpoint.run(
      "snap-thread",
      "",
      "c2",
      "c1",
      withMsgSnapshot,
      deltaMeta,
    );
    insertCheckpoint.run(
      "snap-thread",
      "",
      "c3",
      "c2",
      noMsgSnapshot,
      deltaMeta,
    );
    insertCheckpoint.run(
      "snap-thread",
      "",
      "c4",
      "c3",
      noMsgSnapshot,
      deltaMeta,
    );

    // Subagent namespace: s1 -> s2 (snapshot on latest)
    // Expect s1 pruned; only s2 retained.
    insertCheckpoint.run(
      "snap-thread",
      "sub:1",
      "s1",
      null,
      noMsgSnapshot,
      deltaMeta,
    );
    insertCheckpoint.run(
      "snap-thread",
      "sub:1",
      "s2",
      "s1",
      withMsgSnapshot,
      deltaMeta,
    );

    for (const [ns, cid] of [
      ["", "c1"],
      ["", "c2"],
      ["", "c3"],
      ["", "c4"],
      ["sub:1", "s1"],
      ["sub:1", "s2"],
    ]) {
      insertWrite.run("snap-thread", ns, cid);
    }

    pruneCheckpointHistory(checkpointer, "snap-thread");

    const kept = checkpointer.db
      .prepare(
        "SELECT checkpoint_ns, checkpoint_id FROM checkpoints WHERE thread_id = ? ORDER BY checkpoint_ns, checkpoint_id",
      )
      .all("snap-thread");

    expect(kept).toEqual([
      { checkpoint_ns: "", checkpoint_id: "c2" },
      { checkpoint_ns: "", checkpoint_id: "c3" },
      { checkpoint_ns: "", checkpoint_id: "c4" },
      { checkpoint_ns: "sub:1", checkpoint_id: "s2" },
    ]);
  });

  test("recovers full deepagents chat history across file-backed SQLite restarts", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "openwiki-cp1306-"));
    const dbPath = path.join(dir, "checkpoints.sqlite");
    try {
      const saver1 = SqliteSaver.fromConnString(dbPath);
      const agent1 = createDeepAgent({
        model: new FakeListChatModel({ responses: ["Saved Heron."] }),
        checkpointer: saver1,
      });
      await agent1.invoke(
        {
          messages: [{ role: "user", content: "My project is called Heron." }],
        },
        { configurable: { thread_id: "persist-1306" } },
      );
      pruneCheckpointHistory(saver1, "persist-1306");
      saver1.db.close();

      const saver2 = SqliteSaver.fromConnString(dbPath);
      const agent2 = createDeepAgent({
        model: new FakeListChatModel({ responses: ["It is Heron."] }),
        checkpointer: saver2,
      });
      const resumed = await agent2.invoke(
        { messages: [{ role: "user", content: "What is my project called?" }] },
        { configurable: { thread_id: "persist-1306" } },
      );
      expect(resumed.messages.map((m) => m.content)).toEqual([
        "My project is called Heron.",
        "Saved Heron.",
        "What is my project called?",
        "It is Heron.",
      ]);
      saver2.db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
