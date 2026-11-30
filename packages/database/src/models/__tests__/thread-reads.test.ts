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
import {
  clearThreadReminder,
  markThreadRead,
  markThreadUnread,
  readThreadMarks,
  remindThread,
} from "../thread-reads.js";

/**
 * A Manager chat thread's read marks, over a real dialect: Mark unread from
 * a reply moves that thread's mark alone, a thread never marked reads
 * through the member's mark of the whole chat, a member reads only their
 * own marks, and a member's one reminder on a thread stands on the message
 * they last set it on. Synthetic accounts.
 */

const CHAT_READ = new Date("2026-11-19T12:00:00Z");
const REPLY = new Date("2026-11-19T12:30:00Z");
const THREAD_READ = new Date("2026-11-19T13:00:00Z");
const REMIND_AT = new Date("2026-11-20T09:00:00Z");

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
  it.effect("marking one thread unread from a reply leaves the Manager's other threads read", () =>
    Effect.gen(function* () {
      const reader = yield* openAccount;
      const agentId = yield* openAgent(reader);

      yield* markThreadRead(reader, thread(agentId, "a1"), THREAD_READ);
      yield* markThreadRead(reader, thread(agentId, "b2"), THREAD_READ);
      yield* markThreadUnread(reader, thread(agentId, "a1"), REPLY);

      assert.deepEqual(
        yield* readingOf(reader, [
          { agentId, threadId: "a1" },
          { agentId, threadId: "b2" },
        ]),
        [
          ["a1", REPLY.toISOString(), true],
          ["b2", THREAD_READ.toISOString(), false],
        ],
      );
    }),
  );

  it.effect(
    "a thread with no mark of its own reads through the member's mark of the whole chat",
    () =>
      Effect.gen(function* () {
        const reader = yield* openAccount;
        const agentId = yield* openAgent(reader);
        const unseen = yield* openAgent(reader);

        yield* markAgentRead(reader, agentId, CHAT_READ);

        assert.deepEqual(
          yield* readingOf(reader, [
            { agentId, threadId: "c3" },
            { agentId: unseen, threadId: "c3" },
          ]),
          [
            ["c3", CHAT_READ.toISOString(), false],
            ["c3", undefined, false],
          ],
        );
      }),
  );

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

  it.effect(
    "a reminder set on another message of the thread moves there, and off any message where set on the thread",
    () =>
      Effect.gen(function* () {
        const reader = yield* openAccount;
        const agentId = yield* openAgent(reader);
        const reminded = thread(agentId, "e5");

        const reminderOf = Effect.map(
          readThreadMarks(reader, THREAD_KIND.MANAGER_CHAT, [{ agentId, threadId: "e5" }]),
          ([mark]) => [mark?.remindAt?.toISOString(), mark?.remindMessageId],
        );

        yield* remindThread(reader, reminded, REMIND_AT, REPLY, "e5");
        yield* remindThread(reader, reminded, REMIND_AT, REPLY, "reply-f6");
        const moved = yield* reminderOf;

        yield* remindThread(reader, reminded, REMIND_AT, REPLY, null);
        const whole = yield* reminderOf;

        yield* remindThread(reader, reminded, REMIND_AT, REPLY, "reply-f6");
        yield* clearThreadReminder(reader, reminded);

        assert.deepEqual(
          [moved, whole, yield* reminderOf],
          [
            [REMIND_AT.toISOString(), "reply-f6"],
            [REMIND_AT.toISOString(), null],
            [undefined, null],
          ],
        );
      }),
  );
});
