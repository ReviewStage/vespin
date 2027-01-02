import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { inboxMessageAlias } from "@repo/database/schemas/inbox-message-alias";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, leaveWorkspace, startTask } from "@repo/database/testing";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { INBOX_ASK, INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LATER_READ } from "@repo/features/later-live";
import {
  LATER_SUBJECT,
  type LaterRow,
  laterListedSchema,
  laterRemovedSchema,
  laterWrittenSchema,
} from "@repo/features/later-wire";
import { HOSTED_API_ERROR, HTTP_METHOD, type WireRecord } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { postInboxThread, readInboxItem } from "../inbox/inbox-store.js";
import { laterRead } from "../live/reads/later.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { askHeld, idsOf } from "../testing/live-asks.js";
import { laterProcedures } from "./later-procedures.js";

const ORIGIN = "https://app.test";

const ASK = {
  key: "release",
  title: "Cut the release",
  body: "Cut the release once the checks pass.",
  ask: { type: INBOX_ASK.DO, steps: [] },
  needsReply: false,
} as const;

const procedures = laterProcedures({
  resolveUserId: (incoming) =>
    Effect.succeed(
      Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", "")),
    ),
});

const openUser = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* (yield* Database)
    .insert(user)
    .values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const openSubjects = Effect.gen(function* () {
  const [owner, teammate, outsider] = [yield* openUser, yield* openUser, yield* openUser];
  const task = yield* startTask(owner, { name: "Release" });
  yield* joinWorkspace(task.workspaceId, teammate);

  const started = yield* createAgent(owner, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    repository: "acme/relay",
    descriptionSnapshot: "# Release\n",
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  const agentId = Option.getOrThrow(started).agent.id;
  const agent = { userId: owner, taskId: task.id, agentId };
  const posted = Result.getOrThrow(yield* postInboxThread(agent, ASK));
  const read = Option.getOrThrow(yield* readInboxItem(yield* memberDb(owner), posted.id));
  const askMessageId = read.item.thread?.[0]?.id ?? "";
  const chatId = randomUUID();

  yield* (yield* Database).insert(inboxMessage).values({
    agentId,
    chatId,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    authorName: "Manager",
    text: "Tag it v2?",
    clientKey: randomUUID(),
    createdAt: new Date("2026-12-07T20:00:00Z"),
  });

  return {
    owner,
    teammate,
    outsider,
    workspaceId: task.workspaceId,
    item: { kind: LATER_SUBJECT.MESSAGE, itemId: posted.id, messageId: askMessageId },
    chat: { kind: LATER_SUBJECT.MESSAGE, agentId, chatId },
    askMessageId,
  };
});

const asked = (userId: string, method: string, path: string, body?: WireRecord) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
    );

    const request = new Request(new URL(path, ORIGIN), {
      method,
      headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
      ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
    });

    const response = yield* hostedAnswer({ later: procedures }, services, request);
    const answer: unknown = yield* Effect.promise(() => response.json());

    return { status: response.status, answer };
  });

const itemPath = (id: string) => `${HOSTED_SERVICE_PATH.LATER}/${id}`;

const put = (userId: string, subject: WireRecord, remindAt: number | null = null, id?: string) =>
  asked(userId, HTTP_METHOD.PUT, HOSTED_SERVICE_PATH.LATER, {
    ...(id === undefined ? undefined : { id }),
    subject,
    remindAt,
  });

const written = (answered: { readonly status: number; readonly answer: unknown }) => {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(answered.answer));

  return Schema.decodeUnknownSync(laterWrittenSchema)(answered.answer).item;
};

const listedOf = (userId: string) =>
  Effect.gen(function* () {
    const answered = yield* asked(userId, HTTP_METHOD.GET, HOSTED_SERVICE_PATH.LATER);
    assert.equal(answered.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(answered.answer));

    return Schema.decodeUnknownSync(laterListedSchema)(answered.answer).items.map(({ id }) => id);
  });

const statusOf = Effect.map((answered: { readonly status: number }) => answered.status);

const liveLaterOf = (userId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(laterRead.statements({ userId }));
    const sqlClient = yield* SqlClient.SqlClient;
    const rows = yield* sqlClient.unsafe(statements.items.sql, [...statements.items.params]);
    const { items } = yield* Schema.decodeUnknownEffect(LATER_READ.rows)({ items: rows });

    return items.map((row: LaterRow) => row.id);
  });

const past = (userId: string, sync: string) =>
  Effect.map(askHeld(userId, LATER_READ.path, sync), (body) => {
    const { items } = Schema.decodeUnknownSync(LATER_READ.answer)(body).queries;

    return {
      ids: idsOf(items),
      gone: items.gone ?? [],
      whole: items.sync?.past === undefined,
      next: items.sync?.next ?? "",
      rows: Schema.decodeUnknownSync(LATER_READ.rows)({ items: items.rows }).items,
    };
  });

it.layer(getTestDB())("the account's Later items", (it) => {
  it.effect(
    "are put on a message their reader reaches, once per message, drawn by its place, and changed and removed by their owner alone",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, outsider, item, chat, askMessageId } = yield* openSubjects;
        const remindAt = (yield* Clock.currentTimeMillis) + 60 * 60_000;
        const saved = written(yield* put(owner, item));
        const reminded = written(yield* put(owner, item, remindAt));
        const onChat = written(yield* put(owner, chat));
        const NOT_FOUND = HOSTED_HTTP_STATUS.NOT_FOUND;

        const twinId = randomUUID();
        yield* (yield* Database)
          .insert(inboxMessageAlias)
          .values({ twinId, messageId: askMessageId });
        const viaTwin = written(yield* put(owner, { ...item, messageId: twinId }));

        assert.equal(reminded.id, saved.id, "a second put lands on the same row");
        assert.equal(
          viaTwin.id,
          saved.id,
          "a stale view's twin id lands on the message it was folded into",
        );
        assert.deepEqual([saved.remindAt, reminded.remindAt], [null, remindAt]);
        assert.ok(saved.subject.kind === LATER_SUBJECT.MESSAGE);
        assert.deepEqual(
          [saved.subject.messageId, saved.subject.title, saved.subject.preview],
          [askMessageId, ASK.title, ASK.body],
        );
        assert.ok(onChat.subject.kind === LATER_SUBJECT.MESSAGE);
        assert.deepEqual(
          [onChat.subject.chatId, onChat.subject.preview],
          [chat.chatId, "Tag it v2?"],
        );

        yield* (yield* Database)
          .update(inboxMessage)
          .set({
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: owner,
            slackAuthor: { name: "Maya" },
          })
          .where(eq(inboxMessage.chatId, chat.chatId));
        const fromSlack = written(yield* put(owner, chat));
        assert.ok(fromSlack.subject.kind === LATER_SUBJECT.MESSAGE);
        assert.deepEqual(
          [fromSlack.subject.authorUserId, fromSlack.subject.authorName],
          [null, "Maya"],
        );

        assert.equal(yield* statusOf(put(outsider, item)), NOT_FOUND);
        assert.equal(yield* statusOf(put(outsider, chat)), NOT_FOUND);
        assert.equal(yield* statusOf(put(owner, { ...item, messageId: randomUUID() })), NOT_FOUND);
        assert.equal(yield* statusOf(put(owner, { ...chat, agentId: "not-an-id" })), NOT_FOUND);

        const patch = (userId: string, id: string, body: WireRecord) =>
          asked(userId, HTTP_METHOD.PATCH, itemPath(id), body);

        const remove = (userId: string, id: string) =>
          asked(userId, HTTP_METHOD.DELETE, itemPath(id));

        assert.equal(yield* statusOf(patch(teammate, saved.id, { completed: true })), NOT_FOUND);
        assert.equal(yield* statusOf(remove(teammate, saved.id)), NOT_FOUND);

        const completed = written(yield* patch(owner, saved.id, { completed: true }));

        const reopened = written(
          yield* patch(owner, saved.id, { completed: false, remindAt: null }),
        );

        assert.notEqual(completed.completedAt, null);
        assert.deepEqual([reopened.completedAt, reopened.remindAt], [null, null]);
        const removed = yield* remove(owner, saved.id);
        assert.equal(removed.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(Schema.decodeUnknownSync(laterRemovedSchema)(removed.answer).id, saved.id);
        assert.equal(yield* statusOf(remove(owner, saved.id)), NOT_FOUND);
        assert.deepEqual(yield* liveLaterOf(owner), [onChat.id]);
        assert.deepEqual(yield* liveLaterOf(teammate), []);
        assert.deepEqual(yield* listedOf(owner), [onChat.id]);
        assert.deepEqual(yield* listedOf(teammate), []);
      }),
  );

  it.effect(
    "take the id their client chose, keep a message's first id, and refuse an id another message or another member's row holds",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, item, chat } = yield* openSubjects;
        const id = randomUUID();
        const saved = written(yield* put(owner, item, null, id));
        const again = written(yield* put(owner, item, null, id));
        const resaved = written(yield* put(owner, item, null, randomUUID()));
        const elsewhere = yield* put(owner, chat, null, id);
        const theirs = yield* put(teammate, item, null, id);

        assert.deepEqual([saved.id, again.id, resaved.id], [id, id, id]);
        assert.deepEqual(
          [elsewhere, theirs].map(({ status, answer }) => [status, answer]),
          [elsewhere, theirs].map(() => [
            HOSTED_HTTP_STATUS.CONFLICT,
            { error: HOSTED_API_ERROR.ID_TAKEN },
          ]),
        );
        assert.deepEqual(yield* listedOf(owner), [id]);
        assert.deepEqual(yield* listedOf(teammate), []);
      }),
  );

  it.effect("each name the workspace their message is in, for a member of two", () =>
    Effect.gen(function* () {
      const here = yield* openSubjects;
      const there = yield* openSubjects;
      yield* joinWorkspace(there.workspaceId, here.owner);

      const saved = [
        [written(yield* put(here.owner, here.item)), here.workspaceId],
        [written(yield* put(here.owner, here.chat)), here.workspaceId],
        [written(yield* put(here.owner, there.item)), there.workspaceId],
        [written(yield* put(here.owner, there.chat)), there.workspaceId],
      ] as const;

      const { rows } = yield* past(here.owner, "");

      assert.deepEqual(
        new Map(rows.map((row) => [row.id, row.workspaceId])),
        new Map(saved.map(([row, workspaceId]) => [row.id, workspaceId])),
      );
      assert.deepEqual(
        saved.map(([row]) => row.workspaceId),
        saved.map(([, workspaceId]) => workspaceId),
        "a put answers its workspace too",
      );
      assert.deepEqual((yield* past(there.owner, "")).ids, []);
    }),
  );

  it.effect("are read and written only while their owner reaches the message they are on", () =>
    Effect.gen(function* () {
      const { teammate, workspaceId, item } = yield* openSubjects;
      const saved = written(yield* put(teammate, item));
      assert.deepEqual(yield* liveLaterOf(teammate), [saved.id]);

      yield* leaveWorkspace(workspaceId, teammate);

      assert.equal(
        yield* statusOf(
          asked(teammate, HTTP_METHOD.PATCH, itemPath(saved.id), { completed: true }),
        ),
        HOSTED_HTTP_STATUS.NOT_FOUND,
      );
      assert.deepEqual(yield* liveLaterOf(teammate), []);
    }),
  );

  it.effect(
    "past a sync id, answers only the items whose own row or words moved, a removed one gone, and never another account's",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, workspaceId, item, chat } = yield* openSubjects;
        const db = yield* Database;
        const onItem = written(yield* put(owner, item));
        const onChat = written(yield* put(owner, chat));
        const theirs = written(yield* put(teammate, chat));

        const whole = yield* past(owner, "");
        assert.deepEqual(whole.ids, [onItem.id, onChat.id].toSorted());

        yield* put(owner, item, 60_000);
        const reminded = yield* past(owner, whole.next);
        assert.deepEqual([reminded.whole, reminded.ids], [false, [onItem.id]]);

        yield* db
          .update(inboxMessage)
          .set({ text: "Tag it v3?", editedAt: new Date("2026-12-07T21:00:00Z") })
          .where(eq(inboxMessage.chatId, chat.chatId));
        const edited = yield* past(owner, reminded.next);
        assert.deepEqual(
          edited.rows.map(({ id, subject }) => [
            id,
            subject.kind === LATER_SUBJECT.MESSAGE && subject.preview,
          ]),
          [[onChat.id, "Tag it v3?"]],
        );

        yield* db.update(agentTable).set({ title: "Relay" }).where(eq(agentTable.id, chat.agentId));
        const retitled = yield* past(owner, edited.next);
        assert.deepEqual(retitled.ids, [onItem.id, onChat.id].toSorted());

        yield* asked(owner, HTTP_METHOD.DELETE, itemPath(onItem.id));
        const removed = yield* past(owner, retitled.next);
        assert.deepEqual([removed.ids, removed.gone], [[], [onItem.id]]);

        const teammates = yield* past(teammate, "");
        assert.deepEqual(teammates.ids, [theirs.id]);
        yield* leaveWorkspace(workspaceId, teammate);
        const left = yield* past(teammate, teammates.next);
        assert.deepEqual([left.whole, left.ids], [true, []]);
      }),
  );

  it.effect(
    "past a sync id, drops an item whose message left the only chat its owner reached",
    () =>
      Effect.gen(function* () {
        const { teammate, chat } = yield* openSubjects;
        const unreached = yield* openSubjects;
        const db = yield* Database;
        const chatId = randomUUID();

        yield* db.insert(inboxMessage).values({
          agentId: chat.agentId,
          chatId,
          itemId: unreached.item.itemId,
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          authorName: "Manager",
          text: "Ship it?",
          clientKey: randomUUID(),
          createdAt: new Date("2026-12-07T20:00:00Z"),
        });

        const saved = written(yield* put(teammate, { ...chat, chatId }));
        const held = yield* past(teammate, "");
        assert.deepEqual(held.ids, [saved.id]);

        yield* db
          .update(inboxMessage)
          .set({ agentId: null, chatId: null })
          .where(eq(inboxMessage.chatId, chatId));

        const left = yield* past(teammate, held.next);
        assert.deepEqual([left.whole, left.ids], [true, []]);
      }),
  );
});
