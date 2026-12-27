import { expect, it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxItemRead } from "../../schemas/inbox-item-read.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { syncLog } from "../../schemas/sync-log.js";
import { threadRead } from "../../schemas/thread-read.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { THREAD_KIND } from "../../thread-read-vocabulary.js";

const MIGRATION = "20261227210353_thread_read_ask_marks_backfill";

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 20, 12, minutes));

const ASKED_AT = at(10);

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

interface Mark {
  readonly readThrough: Date | null;
  readonly markedUnread?: boolean;
}

const askedThread = (
  scope: { readonly owner: string; readonly organizationId: string; readonly agentId: string },
  root: string,
  marks: {
    readonly ask: Mark;
    readonly laterAsk?: Mark;
    readonly thread?: Mark;
    readonly itemsOwn?: boolean;
  },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const said = {
      agentId: scope.agentId,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      authorName: "Dinner Manager",
      text: "Merge it?",
    };

    yield* db.insert(inboxMessage).values({ ...said, chatId: root, createdAt: at(0) });

    const asks = [
      { chatId: `${root}-ask`, askedAt: ASKED_AT, mark: marks.ask },
      ...(marks.laterAsk === undefined
        ? []
        : [{ chatId: `${root}-later`, askedAt: at(15), mark: marks.laterAsk }]),
    ];

    for (const { chatId, askedAt, mark } of asks) {
      const [item] = yield* db
        .insert(inboxItem)
        .values({
          userId: scope.owner,
          taskId: null,
          organizationId: scope.organizationId,
          agentId: scope.agentId,
          key: chatId,
          revision: 1,
          version: 5,
          title: "Merge it?",
          needsReply: false,
          status: INBOX_STATUS.ANSWERED,
          postedAt: askedAt,
          updatedAt: at(20),
        })
        .returning({ id: inboxItem.id });

      if (item === undefined) return yield* Effect.die("the ask was not written");

      yield* db.insert(inboxMessage).values({
        ...said,
        itemId: marks.itemsOwn === false ? null : item.id,
        chatId,
        threadRoot: root,
        createdAt: askedAt,
      });

      yield* db.insert(inboxItemRead).values({ itemId: item.id, userId: scope.owner, ...mark });
    }

    if (marks.thread !== undefined) {
      yield* db.insert(threadRead).values({
        userId: scope.owner,
        agentId: scope.agentId,
        threadKind: THREAD_KIND.MANAGER_CHAT,
        threadId: root,
        ...marks.thread,
      });
    }
  });

const threadMarks = Effect.gen(function* () {
  const db = yield* Database;

  const rows = yield* db
    .select({
      userId: threadRead.userId,
      threadId: threadRead.threadId,
      readThrough: threadRead.readThrough,
      markedUnread: threadRead.markedUnread,
    })
    .from(threadRead)
    .orderBy(threadRead.threadId);

  return rows.map((row) => [row.userId, row.threadId, row.readThrough, row.markedUnread]);
});

const marksLogged = Effect.gen(function* () {
  const db = yield* Database;

  const logged = yield* db
    .select({ txid: syncLog.txid })
    .from(syncLog)
    .where(eq(syncLog.tableName, "thread_read"));

  return logged.length;
});

it.layer(getTestDB())("the ask marks backfill of thread_read", (it) => {
  it.effect(
    "reads a thread through the ask its member read and no further, moves no mark back nor one set unread by hand, and writes nothing on a second run",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const organizationId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, organizationId);
        const scope = { owner, organizationId, agentId: manager.id };
        const read = { readThrough: at(20) };

        yield* askedThread(scope, "ahead", { ask: read, thread: { readThrough: at(30) } });
        yield* askedThread(scope, "behind", { ask: read, thread: { readThrough: at(5) } });
        yield* askedThread(scope, "hand-unread", {
          ask: read,
          thread: { readThrough: at(5), markedUnread: true },
        });
        yield* askedThread(scope, "keyed-by-a-plain-reply", { ask: read, itemsOwn: false });
        yield* askedThread(scope, "item-unread", {
          ask: { readThrough: at(20), markedUnread: true },
        });
        yield* askedThread(scope, "item-unread-then-read", {
          ask: { readThrough: null, markedUnread: true },
          laterAsk: read,
        });
        yield* askedThread(scope, "two-asks", { ask: read, laterAsk: { readThrough: null } });
        yield* askedThread(scope, "unmarked", { ask: read });

        const before = yield* marksLogged;
        yield* runBackfill;
        const moved = yield* marksLogged;
        yield* runBackfill;

        expect(yield* threadMarks).toEqual([
          [owner, "ahead", at(30), false],
          [owner, "behind", ASKED_AT, false],
          [owner, "hand-unread", at(5), true],
          [owner, "two-asks", ASKED_AT, false],
          [owner, "unmarked", ASKED_AT, false],
        ]);
        expect(moved - before).toBe(3);
        expect(yield* marksLogged).toBe(moved);
      }),
  );
});
