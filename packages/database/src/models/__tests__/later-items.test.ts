import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { and, eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { LATER_SUBJECT } from "../../later-vocabulary.js";
import { inboxItemRead } from "../../schemas/inbox-item-read.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { laterItem } from "../../schemas/later-item.js";
import { threadRead } from "../../schemas/thread-read.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { THREAD_KIND } from "../../thread-read-vocabulary.js";
import {
  completeLaterItem,
  listLaterItems,
  nextLaterReminder,
  putLaterItem,
  readNotifiedLaterItem,
  remindLaterItem,
  removeLaterItem,
  takeDueLaterItems,
  uncompleteLaterItem,
} from "../later-items.js";
import { MANAGER_CHAT_OUTCOME, writeManagerChatMessage } from "../manager-chat-messages.js";
import { clearThreadReminder, markThreadRead, remindThread } from "../thread-reads.js";

const MIGRATION = "20261208010202_later_item";

const BACKFILL = 'INSERT INTO "later_item"';

const SAID_AT = new Date("2026-12-07T12:00:00Z");
const REPLIED_AT = new Date("2026-12-07T13:00:00Z");
const SAVED_AT = new Date("2026-12-07T14:00:00Z");
const RESAVED_AT = new Date("2026-12-07T15:00:00Z");
const IN_AN_HOUR = new Date("2026-12-07T15:00:00Z");
const TOMORROW = new Date("2026-12-08T14:00:00Z");
const NEXT_WEEK = new Date("2026-12-14T14:00:00Z");

const LONG_PAST = new Date("2020-01-01T09:00:00Z");
const READ_PAST_IT = new Date("2021-01-01T09:00:00Z");
const FAR_AHEAD = new Date("2099-01-01T09:00:00Z");

const messageSubject = (messageId: string) => ({ kind: LATER_SUBJECT.MESSAGE, messageId });

const itemMessages = (itemId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ id: inboxMessage.id })
        .from(inboxMessage)
        .where(eq(inboxMessage.itemId, itemId))
        .orderBy(inboxMessage.seq),
    ),
    (rows) => rows.map((row) => row.id),
  );

const addItemMessage = (itemId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [written] = yield* db
      .insert(inboxMessage)
      .values({
        itemId,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Rebased.",
        createdAt: REPLIED_AT,
      })
      .returning({ id: inboxMessage.id });

    return written?.id ?? assert.fail("the message was not written");
  });

const openItem = (owner: string, workspaceId: string, agentId: string) =>
  Effect.gen(function* () {
    const itemId = yield* openInboxItem(owner, workspaceId, null, agentId, true);
    const [ask] = yield* itemMessages(itemId);
    const reply = yield* addItemMessage(itemId);

    return { itemId, ask: ask ?? assert.fail("the ask was not written"), reply };
  });

const say = (owner: string, agentId: string, id: string, inReplyTo: string | null, now: Date) =>
  Effect.gen(function* () {
    const written = yield* writeManagerChatMessage(owner, {
      agentId,
      id,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: `Message ${id}`,
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now,
    });

    assert.equal(written.status, MANAGER_CHAT_OUTCOME.DONE);

    const [stored] = yield* Database.use((db) =>
      db
        .select({ id: inboxMessage.id })
        .from(inboxMessage)
        .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, id))),
    );

    return stored?.id ?? assert.fail("the chat message was not stored");
  });

const openReaderOfMessages = Effect.gen(function* () {
  yield* TestClock.setTime(SAID_AT.getTime());
  const owner = yield* openAccount;
  const other = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  const manager = yield* openManagerAgent(owner, workspaceId);
  const item = yield* openItem(owner, workspaceId, manager.id);

  return { owner, other, workspaceId, agentId: manager.id, ...item };
});

const remindersOf = (userId: string) =>
  Effect.map(listLaterItems(userId), (items) =>
    items.map((item) => [item.messageId, item.remindAt?.toISOString() ?? null]),
  );

const ownLaterRows = (userId: string) =>
  Database.use((db) =>
    db
      .select({
        messageId: laterItem.messageId,
        remindAt: laterItem.remindAt,
        notified: laterItem.notifiedAt,
      })
      .from(laterItem)
      .where(eq(laterItem.userId, userId)),
  );

const backfill = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);
  const filling = statements.filter((statement) => statement.startsWith(BACKFILL));

  assert.equal(filling.length, 1);
  yield* Effect.forEach(filling, (statement) => sql.unsafe(statement));
});

const managerThread = (agentId: string, threadId: string) => ({
  agentId,
  kind: THREAD_KIND.MANAGER_CHAT,
  threadId,
});

const threadReminder = (
  userId: string,
  agentId: string,
  threadId: string,
  reminder: Pick<
    typeof threadRead.$inferInsert,
    "remindAt" | "remindThrough" | "remindMessageId" | "readThrough"
  >,
) => ({ userId, agentId, threadKind: THREAD_KIND.MANAGER_CHAT, threadId, ...reminder });

it.layer(getTestDB())("a reader's Later items", (it) => {
  it.effect(
    "hold one row per message: a second put keeps its row and saved time, sets or clears its reminder, and brings a completed row back",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openReaderOfMessages;
        yield* TestClock.setTime(SAVED_AT.getTime());
        const saved = yield* putLaterItem(owner, messageSubject(ask), TOMORROW);
        assert.ok((yield* completeLaterItem(owner, saved.id)) !== undefined);

        yield* TestClock.setTime(RESAVED_AT.getTime());
        const resaved = yield* putLaterItem(owner, messageSubject(ask), null);

        assert.equal(resaved.id, saved.id);
        assert.deepEqual(yield* listLaterItems(owner), [
          {
            id: saved.id,
            subjectKind: LATER_SUBJECT.MESSAGE,
            messageId: ask,
            savedAt: SAVED_AT,
            remindAt: null,
            completedAt: null,
            notifiedAt: null,
          },
        ]);
      }),
  );

  it.effect(
    "are taken once each as they come due, and a changed or completed reminder answers for the next one",
    () =>
      Effect.gen(function* () {
        const { owner, ask, reply } = yield* openReaderOfMessages;
        yield* TestClock.setTime(SAVED_AT.getTime());
        const soon = yield* putLaterItem(owner, messageSubject(ask), IN_AN_HOUR);
        const later = yield* putLaterItem(owner, messageSubject(reply), TOMORROW);

        assert.deepEqual(yield* nextLaterReminder(owner), IN_AN_HOUR);
        assert.deepEqual((yield* takeDueLaterItems(owner)).items, []);

        yield* TestClock.setTime(IN_AN_HOUR.getTime());
        const taken = yield* takeDueLaterItems(owner);

        assert.deepEqual(
          taken.items.map((item) => [item.id, item.notifiedAt]),
          [[soon.id, IN_AN_HOUR]],
        );
        assert.ok(taken.txid !== undefined);
        assert.deepEqual((yield* takeDueLaterItems(owner)).items, []);
        assert.deepEqual(yield* nextLaterReminder(owner), TOMORROW);

        yield* remindLaterItem(owner, soon.id, NEXT_WEEK);
        yield* completeLaterItem(owner, later.id);

        assert.deepEqual(yield* nextLaterReminder(owner), NEXT_WEEK);

        yield* uncompleteLaterItem(owner, later.id);
        yield* removeLaterItem(owner, soon.id);

        assert.deepEqual(yield* remindersOf(owner), [[reply, TOMORROW.toISOString()]]);
      }),
  );

  it.effect("are neither read nor changed by another account", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openReaderOfMessages;
      const own = yield* putLaterItem(owner, messageSubject(ask), LONG_PAST);
      yield* takeDueLaterItems(owner);
      const before = yield* listLaterItems(owner);

      assert.deepEqual(yield* listLaterItems(other), []);
      assert.equal(yield* remindLaterItem(other, own.id, null), undefined);
      assert.equal(yield* completeLaterItem(other, own.id), undefined);
      assert.equal(yield* uncompleteLaterItem(other, own.id), undefined);
      assert.equal(yield* removeLaterItem(other, own.id), undefined);
      assert.deepEqual(yield* takeDueLaterItems(other), { items: [], txid: undefined });
      assert.equal(yield* nextLaterReminder(other), null);
      assert.ok(Option.isSome(yield* readNotifiedLaterItem(owner, own.id)));
      assert.ok(Option.isNone(yield* readNotifiedLaterItem(other, own.id)));

      const theirs = yield* putLaterItem(other, messageSubject(ask), null);

      assert.notEqual(theirs.id, own.id);
      assert.deepEqual(yield* listLaterItems(owner), before);
    }),
  );

  it.effect(
    "are backfilled from every standing Inbox and Manager thread reminder, on the message each names or its thread's ask or root",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, agentId, itemId, reply } = yield* openReaderOfMessages;
        const db = yield* Database;
        const unnamed = yield* openItem(owner, workspaceId, agentId);
        const ended = yield* openItem(owner, workspaceId, agentId);
        yield* say(owner, agentId, "r1", null, SAID_AT);
        const namedReply = yield* say(owner, agentId, "r1a", "r1", REPLIED_AT);
        const unnamedRoot = yield* say(owner, agentId, "r2", null, SAID_AT);
        yield* say(owner, agentId, "r3", null, SAID_AT);

        yield* db.insert(inboxItemRead).values([
          {
            itemId,
            userId: owner,
            remindAt: FAR_AHEAD,
            remindThrough: SAID_AT,
            remindMessageId: reply,
          },
          { itemId: unnamed.itemId, userId: owner, remindAt: FAR_AHEAD, remindThrough: SAID_AT },
          {
            itemId: ended.itemId,
            userId: owner,
            remindAt: FAR_AHEAD,
            remindThrough: new Date(SAID_AT.getTime() - 1),
          },
        ]);

        yield* db.insert(threadRead).values([
          threadReminder(owner, agentId, "r1", {
            remindAt: LONG_PAST,
            remindThrough: REPLIED_AT,
            remindMessageId: "r1a",
          }),
          threadReminder(owner, agentId, "r2", { remindAt: FAR_AHEAD, remindThrough: SAID_AT }),
          threadReminder(owner, agentId, "r3", {
            remindAt: LONG_PAST,
            remindThrough: SAID_AT,
            readThrough: READ_PAST_IT,
          }),
        ]);

        yield* db.delete(laterItem).where(eq(laterItem.userId, owner));
        yield* backfill;

        assert.deepEqual(
          new Map(
            (yield* ownLaterRows(owner)).map((row) => [
              row.messageId,
              [row.remindAt?.toISOString(), row.notified !== null],
            ]),
          ),
          new Map([
            [reply, [FAR_AHEAD.toISOString(), false]],
            [unnamed.ask, [FAR_AHEAD.toISOString(), false]],
            [namedReply, [LONG_PAST.toISOString(), true]],
            [unnamedRoot, [FAR_AHEAD.toISOString(), false]],
          ]),
        );
      }),
  );

  it.effect(
    "follow a Manager thread reminder an older release sets, sets again, moves, and clears, and keep one this release changed since",
    () =>
      Effect.gen(function* () {
        const { owner, agentId } = yield* openReaderOfMessages;
        const root = yield* say(owner, agentId, "t1", null, SAID_AT);
        const threadReply = yield* say(owner, agentId, "t1a", "t1", REPLIED_AT);
        const thread = managerThread(agentId, "t1");

        yield* remindThread(owner, thread, IN_AN_HOUR, SAID_AT, "t1a");
        const [mirrored] = yield* listLaterItems(owner);
        yield* removeLaterItem(owner, mirrored?.id ?? assert.fail("no row"));

        yield* remindThread(owner, thread, IN_AN_HOUR, REPLIED_AT, "t1a");
        assert.deepEqual(yield* remindersOf(owner), [[threadReply, IN_AN_HOUR.toISOString()]]);

        yield* remindThread(owner, thread, TOMORROW, REPLIED_AT, null);
        assert.deepEqual(yield* remindersOf(owner), [[root, TOMORROW.toISOString()]]);

        const [rootItem] = yield* listLaterItems(owner);
        yield* remindLaterItem(owner, rootItem?.id ?? assert.fail("no row"), NEXT_WEEK);
        yield* clearThreadReminder(owner, thread);
        assert.deepEqual(yield* remindersOf(owner), [[root, NEXT_WEEK.toISOString()]]);
      }),
  );

  it.effect("a thread's read mark is deleted with the thread's first message", () =>
    Effect.gen(function* () {
      const { owner, agentId } = yield* openReaderOfMessages;
      const db = yield* Database;
      const root = yield* say(owner, agentId, "m1", null, SAID_AT);
      yield* say(owner, agentId, "m2", null, SAID_AT);
      yield* markThreadRead(owner, managerThread(agentId, "m1"), REPLIED_AT);
      yield* markThreadRead(owner, managerThread(agentId, "m2"), REPLIED_AT);

      yield* db.delete(inboxMessage).where(eq(inboxMessage.id, root));

      const kept = yield* db
        .select({ threadId: threadRead.threadId })
        .from(threadRead)
        .where(eq(threadRead.agentId, agentId));

      assert.deepEqual(kept, [{ threadId: "m2" }]);
    }),
  );

  it.effect(
    "follow an Inbox reminder an older release sets, moves, and clears, leaving another message's row at the same time",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, agentId } = yield* openReaderOfMessages;
        const db = yield* Database;
        const { itemId, ask, reply } = yield* openItem(owner, workspaceId, agentId);
        const readOf = and(eq(inboxItemRead.itemId, itemId), eq(inboxItemRead.userId, owner));

        yield* db.insert(inboxItemRead).values({
          itemId,
          userId: owner,
          remindAt: IN_AN_HOUR,
          remindThrough: SAID_AT,
          remindMessageId: reply,
        });
        assert.deepEqual(yield* remindersOf(owner), [[reply, IN_AN_HOUR.toISOString()]]);

        yield* db.update(inboxItemRead).set({ remindMessageId: null }).where(readOf);
        assert.deepEqual(yield* remindersOf(owner), [[ask, IN_AN_HOUR.toISOString()]]);

        yield* putLaterItem(owner, messageSubject(reply), IN_AN_HOUR);
        yield* db
          .update(inboxItemRead)
          .set({ remindAt: null, remindThrough: null, remindMessageId: null })
          .where(readOf);
        assert.deepEqual(yield* remindersOf(owner), [[reply, IN_AN_HOUR.toISOString()]]);
      }),
  );

  it.effect("keep a message's other older-release reminder when one of its two is cleared", () =>
    Effect.gen(function* () {
      const { owner, agentId, itemId } = yield* openReaderOfMessages;
      const db = yield* Database;
      const shared = yield* say(owner, agentId, "s1", null, SAID_AT);
      const thread = managerThread(agentId, "s1");
      const readOf = and(eq(inboxItemRead.itemId, itemId), eq(inboxItemRead.userId, owner));
      yield* db.update(inboxMessage).set({ itemId }).where(eq(inboxMessage.id, shared));

      yield* remindThread(owner, thread, TOMORROW, SAID_AT, null);
      yield* db.insert(inboxItemRead).values({
        itemId,
        userId: owner,
        remindAt: IN_AN_HOUR,
        remindThrough: SAID_AT,
        remindMessageId: shared,
      });
      assert.deepEqual(yield* remindersOf(owner), [[shared, IN_AN_HOUR.toISOString()]]);

      yield* db
        .update(inboxItemRead)
        .set({ remindAt: null, remindThrough: null, remindMessageId: null })
        .where(readOf);
      assert.deepEqual(yield* remindersOf(owner), [[shared, TOMORROW.toISOString()]]);

      yield* clearThreadReminder(owner, thread);
      assert.deepEqual(yield* remindersOf(owner), []);
    }),
  );
});
