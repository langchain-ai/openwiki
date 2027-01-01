import type { BaseMessage } from "@langchain/core/messages";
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
       VALUES (?, ?, ?, ?, 'json', '{"channel_values":{"messages":[]}}', '{}')`,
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

  test("keeps every namespace back to its own last full copy of the messages", async () => {
    const checkpointer = SqliteSaver.fromConnString(":memory:");

    // Trigger the checkpointer's lazy table creation.
    await checkpointer.getTuple({ configurable: { thread_id: "chat" } });

    const insertCheckpoint = checkpointer.db.prepare(
      `INSERT INTO checkpoints
         (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata)
       VALUES ('chat', ?, ?, ?, 'json', ?, '{}')`,
    );
    const fullCopy = '{"channel_values":{"messages":[]}}';
    const onlyNew = '{"channel_values":{}}';

    // The ids repeat, so a walk that leaves its namespace keeps the wrong rows.
    insertCheckpoint.run("", "1", null, fullCopy);
    insertCheckpoint.run("", "2", "1", fullCopy);
    insertCheckpoint.run("", "3", "2", onlyNew);
    insertCheckpoint.run("", "4", "3", onlyNew);
    insertCheckpoint.run("sub:1", "1", null, fullCopy);
    insertCheckpoint.run("sub:1", "2", "1", onlyNew);
    insertCheckpoint.run("sub:1", "3", "2", fullCopy);
    insertCheckpoint.run("sub:1", "4", "3", onlyNew);

    pruneCheckpointHistory(checkpointer, "chat");

    const remaining = checkpointer.db
      .prepare(
        "SELECT checkpoint_ns, checkpoint_id FROM checkpoints ORDER BY checkpoint_ns, checkpoint_id",
      )
      .raw()
      .all();
    expect(remaining).toEqual([
      ["", "2"],
      ["", "3"],
      ["", "4"],
      ["sub:1", "3"],
      ["sub:1", "4"],
    ]);
  });

  test("keeps the messages of a chat that is pruned after every turn", async () => {
    const checkpointer = SqliteSaver.fromConnString(":memory:");
    const agent = createDeepAgent({
      checkpointer,
      model: new FakeListChatModel({ responses: ["an answer"] }),
    });
    const config = { configurable: { thread_id: "chat" } };
    const said: string[] = [];
    let messages: BaseMessage[] = [];

    // Two messages a turn, so deepagents saves two full copies on the way.
    for (let turn = 1; turn <= 55; turn += 1) {
      const question = `question ${turn}`;
      ({ messages } = await agent.invoke(
        { messages: [{ role: "user", content: question }] },
        config,
      ));
      pruneCheckpointHistory(checkpointer, "chat");
      said.push(question, "an answer");
    }

    expect(messages.map(({ content }) => content)).toEqual(said);

    const fullCopies: unknown[] = [];
    for await (const { checkpoint } of checkpointer.list(config)) {
      if (checkpoint.channel_values.messages !== undefined) {
        fullCopies.push(checkpoint.id);
      }
    }
    expect(fullCopies.length).toBeLessThanOrEqual(1);
  }, 20_000);
});
