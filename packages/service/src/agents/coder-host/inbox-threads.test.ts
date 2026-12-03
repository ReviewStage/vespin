import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openWorkspace, startTask } from "@repo/database/testing";
import { INBOX_ASK, INBOX_REPLY, INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { Effect, Layer, Option, Result } from "effect";
import {
  answerInboxAsk,
  INBOX_ASK_ANSWER,
  type InboxPostRefusal,
  postInboxThread,
  readInboxItem,
  taskInboxItems,
} from "../../inbox/inbox-store.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";

/**
 * An inbox item as a thread of messages, through the store's public
 * functions against a real dialect: every post is the agent's message on
 * the thread, the ask it ends with held open and the one before replaced;
 * a post that asks nothing is a notice, open until the developer's nod
 * and holding no ask, or, on a thread whose ask stands open, a message on
 * it; the revision moves only with what the agent asks; an answer is the
 * member's message that answers the open ask, checked against it; a nod
 * settles a notice at the revision the member was shown, once under its
 * key; a read's `thread` carries its first message and its open ask
 * however long it runs; and an account outside the workspace reads and
 * answers none of it.
 *
 * Synthetic accounts, tasks, and words throughout.
 */

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

/** An account with one task and one agent started on it, and the workspace the task is in. */
const openAgentIn = Effect.gen(function* () {
  const userId = yield* openUser;
  const task = yield* startTask(userId, { name: "Preview deploys" });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    repository: "acme/relay",
    descriptionSnapshot: "# Preview deploys\n",
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  assert.ok(Option.isSome(started));
  const agent = { userId, taskId: task.id, agentId: started.value.agent.id };

  return { agent, workspaceId: task.workspaceId };
});

/** A choice between two regions, one recommended. */
const REGION = {
  key: "deploy-region",
  title: "Where should the preview deploy?",
  body: "Two regions are free.",
  ask: {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "iad1" }, { label: "sfo1", detail: "Closer to the team." }],
    recommended: "iad1",
  },
} as const;

/** The item a post wrote, where it was written. */
function posted(result: Result.Result<InboxItem, InboxPostRefusal>): InboxItem {
  assert.ok(Result.isSuccess(result));

  return result.success;
}

/** The Blob store every attachment the suite keeps stands in. */
const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("an inbox item's thread", (it) => {
  it.effect(
    "an account outside the item's workspace reads none of its thread and answers none of its asks, and a member of it reads both",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const item = posted(yield* postInboxThread(agent, REGION));
        const ask = item.thread?.[0]?.id ?? "";

        assert.ok(Option.isNone(yield* readInboxItem(outsider, item.id)));
        assert.deepEqual(yield* taskInboxItems(outsider, agent.taskId), []);

        const sent = {
          answers: { ask, reply: INBOX_REPLY.CHOSE, choices: ["iad1"] },
          text: "",
          clientKey: randomUUID(),
        };

        assert.ok(Option.isNone(yield* answerInboxAsk(outsider, item.id, sent)));
        assert.equal(
          Option.getOrThrow(yield* readInboxItem(agent.userId, item.id)).item.status,
          INBOX_STATUS.OPEN,
        );

        const [theirs] = yield* taskInboxItems(teammate, agent.taskId);
        assert.deepEqual(theirs?.thread, item.thread);
        const taken = Option.getOrThrow(yield* answerInboxAsk(teammate, item.id, sent));
        assert.equal(taken.outcome, INBOX_ASK_ANSWER.TAKEN);
      }),
  );
});
