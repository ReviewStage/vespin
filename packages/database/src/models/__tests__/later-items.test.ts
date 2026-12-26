import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { LATER_SUBJECT } from "../../later-vocabulary.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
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

const SAID_AT = new Date("2026-12-07T12:00:00Z");
const REPLIED_AT = new Date("2026-12-07T13:00:00Z");
const SAVED_AT = new Date("2026-12-07T14:00:00Z");
const RESAVED_AT = new Date("2026-12-07T15:00:00Z");
const IN_AN_HOUR = new Date("2026-12-07T15:00:00Z");
const TOMORROW = new Date("2026-12-08T14:00:00Z");
const NEXT_WEEK = new Date("2026-12-14T14:00:00Z");

const LONG_PAST = new Date("2020-01-01T09:00:00Z");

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

it.layer(getTestDB())("a reader's Later items", (it) => {
  it.effect(
    "hold one row per message: a second put keeps its row and saved time, sets or clears its reminder, and brings a completed row back",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openReaderOfMessages;
        yield* TestClock.setTime(SAVED_AT.getTime());
        const saved = yield* putLaterItem(yield* memberDb(owner), messageSubject(ask), TOMORROW);
        assert.ok((yield* completeLaterItem(yield* memberDb(owner), saved.id)) !== undefined);

        yield* TestClock.setTime(RESAVED_AT.getTime());
        const resaved = yield* putLaterItem(yield* memberDb(owner), messageSubject(ask), null);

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
        const soon = yield* putLaterItem(yield* memberDb(owner), messageSubject(ask), IN_AN_HOUR);
        const later = yield* putLaterItem(yield* memberDb(owner), messageSubject(reply), TOMORROW);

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

        yield* remindLaterItem(yield* memberDb(owner), soon.id, NEXT_WEEK);
        yield* completeLaterItem(yield* memberDb(owner), later.id);

        assert.deepEqual(yield* nextLaterReminder(owner), NEXT_WEEK);

        yield* uncompleteLaterItem(yield* memberDb(owner), later.id);
        yield* removeLaterItem(yield* memberDb(owner), soon.id);

        assert.deepEqual(yield* remindersOf(owner), [[reply, TOMORROW.toISOString()]]);
      }),
  );

  it.effect("are neither read nor changed by another account", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openReaderOfMessages;
      const own = yield* putLaterItem(yield* memberDb(owner), messageSubject(ask), LONG_PAST);
      yield* takeDueLaterItems(owner);
      const before = yield* listLaterItems(owner);

      assert.deepEqual(yield* listLaterItems(other), []);
      assert.equal(yield* remindLaterItem(yield* memberDb(other), own.id, null), undefined);
      assert.equal(yield* completeLaterItem(yield* memberDb(other), own.id), undefined);
      assert.equal(yield* uncompleteLaterItem(yield* memberDb(other), own.id), undefined);
      assert.equal(yield* removeLaterItem(yield* memberDb(other), own.id), undefined);
      assert.deepEqual(yield* takeDueLaterItems(other), { items: [], txid: undefined });
      assert.equal(yield* nextLaterReminder(other), null);
      assert.ok(Option.isSome(yield* readNotifiedLaterItem(owner, own.id)));
      assert.ok(Option.isNone(yield* readNotifiedLaterItem(other, own.id)));

      const theirs = yield* putLaterItem(yield* memberDb(other), messageSubject(ask), null);

      assert.notEqual(theirs.id, own.id);
      assert.deepEqual(yield* listLaterItems(owner), before);
    }),
  );
});
