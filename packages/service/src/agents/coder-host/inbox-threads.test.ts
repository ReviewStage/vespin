import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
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

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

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

function posted(result: Result.Result<InboxItem, InboxPostRefusal>): InboxItem {
  assert.ok(Result.isSuccess(result));

  return result.success;
}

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

        assert.ok(Option.isNone(yield* readInboxItem(yield* memberDb(outsider), item.id)));
        assert.deepEqual(yield* taskInboxItems(yield* memberDb(outsider), agent.taskId), []);

        const sent = {
          answers: { ask, reply: INBOX_REPLY.CHOSE, choices: ["iad1"] },
          text: "",
          clientKey: randomUUID(),
        };

        assert.ok(Option.isNone(yield* answerInboxAsk(yield* memberDb(outsider), item.id, sent)));
        assert.equal(
          Option.getOrThrow(yield* readInboxItem(yield* memberDb(agent.userId), item.id)).item
            .status,
          INBOX_STATUS.OPEN,
        );

        const [theirs] = yield* taskInboxItems(yield* memberDb(teammate), agent.taskId);
        assert.deepEqual(theirs?.thread, item.thread);

        const taken = Option.getOrThrow(
          yield* answerInboxAsk(yield* memberDb(teammate), item.id, sent),
        );

        assert.equal(taken.outcome, INBOX_ASK_ANSWER.TAKEN);
      }),
  );
});
