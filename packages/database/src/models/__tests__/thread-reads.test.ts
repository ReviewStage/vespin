import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, startTask } from "../../testing/index.js";
import { THREAD_KIND } from "../../thread-read-vocabulary.js";
import { markAgentRead } from "../agent-chat-reads.js";
import { createAgent } from "../agent-store.js";
import { markThreadUnread, readThreadMarks } from "../thread-reads.js";

/**
 * A Manager chat thread's read marks, over a real dialect: Mark unread from
 * a reply moves that thread's mark alone, a member reads only their own
 * marks, and a member's one reminder on a thread stands on the message they
 * last set it on. Synthetic accounts.
 */

const CHAT_READ = new Date("2026-11-19T12:00:00Z");
const REPLY = new Date("2026-11-19T12:30:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const openAgent = (userId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Release", repository: "acme/relay" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "openai/gpt-5.5",
      effort: "high",
      descriptionSnapshot: "# Release\n",
      prompt: null,
      repository: "acme/relay",
      runtime: CONVERSATION_RUNTIME.CODEX,
    });

    return Option.getOrThrow(started).agent.id;
  });

const thread = (agentId: string, threadId: string) => ({
  agentId,
  kind: THREAD_KIND.MANAGER_CHAT,
  threadId,
});

/** Each thread's instant and flag as the member reads them, in the order asked. */
const readingOf = (userId: string, threads: ReadonlyArray<{ agentId: string; threadId: string }>) =>
  Effect.map(readThreadMarks(userId, THREAD_KIND.MANAGER_CHAT, threads), (marks) =>
    marks.map((mark) => [mark.threadId, mark.readThrough?.toISOString(), mark.markedUnread]),
  );

it.layer(getTestDB())("a Manager chat thread's read marks", (it) => {
  it.effect("a member reads their own marks alone, never a teammate's", () =>
    Effect.gen(function* () {
      const reader = yield* openAccount;
      const teammate = yield* openAccount;
      const agentId = yield* openAgent(reader);

      yield* markAgentRead(teammate, agentId, CHAT_READ);
      yield* markThreadUnread(teammate, thread(agentId, "d4"), REPLY);

      assert.deepEqual(yield* readingOf(reader, [{ agentId, threadId: "d4" }]), [
        ["d4", undefined, false],
      ]);
    }),
  );
});
