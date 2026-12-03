import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openWorkspace, startTask } from "@repo/database/testing";
import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { Duration, Effect, Layer, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import {
  answerInboxAsk,
  INBOX_ASK_ANSWER,
  type InboxPostRefusal,
  postInboxThread,
  readInboxAttachment,
  readInboxItem,
  replyInboxItem,
  taskInboxItems,
  withdrawInboxAnswer,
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

const TRACE = new TextEncoder().encode("TypeError: deploy is undefined\n");

const attached = (name: string, bytes: Uint8Array): AgentAttachment => ({
  name,
  mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
  data: Buffer.from(bytes).toString("base64"),
});

/** The item a post wrote, where it was written. */
function posted(result: Result.Result<InboxItem, InboxPostRefusal>): InboxItem {
  assert.ok(Result.isSuccess(result));

  return result.success;
}

/** The thread as who wrote each message, its ask's type, and where that ask stands. */
function asksOf(item: InboxItem) {
  return (item.thread ?? []).map((message) => [
    message.author,
    message.ask?.type,
    message.ask?.status,
  ]);
}

/** The id of the message whose ask the item holds open. */
function openAskOf(item: InboxItem): string {
  const asking = (item.thread ?? []).find(
    (message) => message.ask?.status === INBOX_ASK_STATUS.OPEN,
  );

  assert.ok(asking, "the item holds an ask open");

  return asking.id;
}

/** One second on, so each write after it is the latest. */
const later = TestClock.adjust(Duration.seconds(1));

/** The Blob store every attachment the suite keeps stands in. */
const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("an inbox item's thread", (it) => {
  it.effect(
    "an answer to the open ask is written as the member's message that carries it, with its words and files, settling the ask; taken back, the message is gone and the ask is open again",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const asked = posted(yield* postInboxThread(agent, REGION));
        const { id } = asked;
        const ask = openAskOf(asked);
        yield* later;
        yield* replyInboxItem(agent, REGION.key, "Both cost the same.");
        yield* later;
        const answerKey = randomUUID();

        const answered = Option.getOrThrow(
          yield* answerInboxAsk(teammate, id, {
            answers: { ask, reply: INBOX_REPLY.CHOSE, choices: ["sfo1"] },
            text: "Closer to the team.",
            clientKey: answerKey,
            files: [attached("trace.txt", TRACE)],
          }),
        ).item;

        const [question, said, answer] = answered.thread ?? [];
        assert.equal(question?.ask?.status, INBOX_ASK_STATUS.ANSWERED);
        assert.equal(said?.text, "Both cost the same.");
        assert.deepEqual(
          [answer?.author, answer?.member?.userId, answer?.text, answer?.answers],
          [
            INBOX_MESSAGE_AUTHOR.MEMBER,
            teammate,
            "Closer to the team.",
            { ask, reply: INBOX_REPLY.CHOSE, choices: ["sfo1"] },
          ],
        );
        assert.deepEqual(
          answer?.files?.map((file) => file.name),
          ["trace.txt"],
        );
        const [file] = answer?.files ?? [];
        assert.ok(file);
        const served = yield* readInboxAttachment(teammate, id, file.attachmentId);
        assert.deepEqual(new Uint8Array(blobs.bytesOf(Option.getOrThrow(served).body)), TRACE);
        assert.deepEqual(
          [answered.status, answered.revision, answered.answeredBy?.userId],
          [INBOX_STATUS.ANSWERED, 1, teammate],
        );

        const withdrawn = Option.getOrThrow(yield* withdrawInboxAnswer(teammate, id, answerKey));
        assert.deepEqual(asksOf(withdrawn), [
          [INBOX_MESSAGE_AUTHOR.AGENT, INBOX_ASK.DECIDE, INBOX_ASK_STATUS.OPEN],
          [INBOX_MESSAGE_AUTHOR.AGENT, undefined, undefined],
        ]);
        assert.deepEqual([withdrawn.status, withdrawn.answeredBy], [INBOX_STATUS.OPEN, undefined]);
        assert.ok(
          Option.isNone(yield* readInboxAttachment(teammate, id, file.attachmentId)),
          "the answer's files go with its message",
        );

        const again = Option.getOrThrow(
          yield* answerInboxAsk(teammate, id, {
            answers: { ask, reply: INBOX_REPLY.CHOSE, choices: ["iad1"] },
            text: "",
            clientKey: randomUUID(),
          }),
        );

        assert.equal(again.outcome, INBOX_ASK_ANSWER.TAKEN, "the ask taken back takes an answer");
      }),
  );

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
