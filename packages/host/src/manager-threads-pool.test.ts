import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_POLL_URL, LIVE_SIGNED_OUT, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { MANAGER_THREADS_PAGE } from "@repo/features/manager-threads-live";
import { MANAGER_THREAD_ROWS_READ, type MessageRow } from "@repo/features/messages-live";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type CollectionsStore, entityPool, rowOf } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection } from "@tanstack/db";
import { Duration, Effect, Exit, Fiber, Option, Queue, Schema, Scope } from "effect";
import { TestClock } from "effect/testing";
import {
  type DrawnManagerThread,
  MANAGER_THREAD,
  type ManagerThreadsAnswer,
  type ManagerThreadsSeal,
  managerThreadsPool,
  type PooledManagerThread,
} from "./manager-threads-pool.js";
import { MESSAGE, messagesPool, type PooledMessage } from "./messages-pool.js";
import { OLDER_PAGE } from "./pool-rows.js";

const AGENT = "manager-a";

const GONE = { failure: LIVE_SIGNED_OUT.failure, gone: true } as const;

const folder = Effect.provide(
  temporaryDirectoryScoped("manager-threads-pool-"),
  NodeFileSystem.layer,
);

type ThreadRow = typeof MANAGER_THREAD_ROWS_READ.parts.threads.row.Type;

function thread(root: string, latestSeq: number): ThreadRow {
  return {
    agentId: AGENT,
    rootId: `chat-${root}`,
    rootMessageId: root,
    rootSeq: latestSeq,
    latestSeq,
    replyCount: 1,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: latestSeq,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
  };
}

function message(id: string, seq: number): MessageRow {
  return {
    id,
    itemId: null,
    agentId: AGENT,
    chatId: `chat-${id}`,
    seq,
    clientKey: null,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    userId: null,
    name: "Release manager",
    text: `message ${id}`,
    ask: null,
    answers: null,
    addresseeId: null,
    addresseeName: null,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    growing: false,
    createdAt: seq,
    editedAt: null,
    reactionKinds: [],
    reactionCounts: [],
    reactionsReacted: [],
    reactionEmoji: [],
    reactorKinds: [],
    reactorNames: [],
    reactorUserIds: [],
    pinnedAt: null,
    pinnedByName: null,
    thread: null,
    slackMirrored: false,
  };
}

const encodeThreads = Schema.encodeSync(Schema.Array(MANAGER_THREAD_ROWS_READ.parts.threads.row));

const encodeMessages = Schema.encodeSync(Schema.Array(MANAGER_THREAD_ROWS_READ.parts.messages.row));

interface ThreadsDrawnAs {
  readonly rows: readonly DrawnManagerThread[];
  readonly painted: boolean;
}

interface Said {
  readonly threads: readonly ThreadRow[];
  readonly messages?: readonly MessageRow[];
  readonly next: string;
  readonly past?: string;
  readonly threadsGone?: readonly string[];
  readonly messagesGone?: readonly string[];
}

function answerOf(said: Said): ManagerThreadsAnswer {
  const query = (
    rows: readonly unknown[],
    gone: readonly string[] | undefined,
  ): SealedLiveQueryWire => ({
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    digest: said.next,
    rows,
    sync: { ...(said.past === undefined ? undefined : { past: said.past }), next: said.next },
    ...(said.past === undefined ? undefined : { gone: gone ?? [] }),
  });

  return {
    url: LIVE_POLL_URL,
    queries: {
      threads: query(encodeThreads(said.threads), said.threadsGone),
      messages: query(
        encodeMessages(
          said.messages ?? said.threads.map((row) => message(row.rootMessageId, row.rootSeq)),
        ),
        said.messagesGone,
      ),
      files: query([], undefined),
    },
  };
}

function opened(file: string) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file);
    const scope = yield* Scope.make();

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );

    const collections: CollectionsStore = { keep: database.keep, scope, heldRows: undefined };

    const pool = yield* Scope.provide(scope)(
      entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
        store: { collections: () => collections },
      }),
    );

    const asked = yield* Queue.unbounded<ManagerThreadsSeal>();
    const waiting = yield* Queue.unbounded<ManagerThreadsAnswer | typeof GONE>();
    const pageAsked = yield* Queue.unbounded<ManagerThreadsSeal>();
    const pages = yield* Queue.unbounded<ManagerThreadsAnswer>();

    const messages = yield* Scope.provide(scope)(
      messagesPool({
        pool,
        on: () => true,
        seal: () => Effect.never,
      }),
    );

    const threads = yield* Scope.provide(scope)(
      managerThreadsPool({
        pool,
        on: () => true,
        lay: messages.lay,
        messagesStood: messages.stood,
        seal: (seal) =>
          seal.before === undefined
            ? Effect.andThen(Queue.offer(asked, seal), Queue.take(waiting))
            : Effect.andThen(Queue.offer(pageAsked, seal), Queue.take(pages)),
      }),
    );

    const drawnRows = yield* Queue.unbounded<ThreadsDrawnAs>();

    yield* Effect.forkIn(
      threads.drawn((rows, painted) => Queue.offerUnsafe(drawnRows, { rows, painted })),
      scope,
    );

    const sealed: Effect.Effect<ManagerThreadsSeal> = Effect.flatMap(Queue.poll(asked), (taken) =>
      Option.match(taken, {
        onSome: Effect.succeed,
        onNone: () => Effect.andThen(TestClock.adjust(Duration.seconds(1)), sealed),
      }),
    );

    const answered = (said: Said) =>
      Effect.flatMap(sealed, (seal) => Effect.as(Queue.offer(waiting, answerOf(said)), seal));

    const gone = Effect.flatMap(sealed, () => Queue.offer(waiting, GONE));

    const paged = (said: Said) =>
      Effect.flatMap(Queue.take(pageAsked), (seal) =>
        Effect.as(Queue.offer(pages, answerOf(said)), seal),
      );

    const drawnWhere = (
      matches: (rows: readonly DrawnManagerThread[]) => boolean,
    ): Effect.Effect<void> =>
      Effect.flatMap(Queue.take(drawnRows), (drawn) =>
        !drawn.painted && matches(drawn.rows) ? Effect.void : drawnWhere(matches),
      );

    const drawnNext: Effect.Effect<ThreadsDrawnAs> = Effect.flatMap(
      Queue.take(drawnRows),
      (drawn) => (drawn.rows.length === 0 ? drawnNext : Effect.succeed(drawn)),
    );

    const drawnAs = (roots: readonly string[]) =>
      drawnWhere((rows) => rows.map((row) => row.id).join() === roots.join());

    const threadIds = Effect.gen(function* () {
      const collection = yield* pool.collection(MANAGER_THREAD);

      const query = createLiveQueryCollection({
        query: (q) => q.from({ thread: collection }),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => query.preload());

      const ids = query.toArray.map((row) => rowOf<PooledManagerThread, object>(row).id).toSorted();

      yield* Effect.promise(() => query.cleanup());

      return ids;
    });

    const messageRows = Effect.gen(function* () {
      const collection = yield* pool.collection(MESSAGE);

      const query = createLiveQueryCollection({
        query: (q) => q.from({ message: collection }),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => query.preload());
      const rows = query.toArray.map((row) => rowOf<PooledMessage, object>(row));
      yield* Effect.promise(() => query.cleanup());

      return rows;
    });

    const messageIds = Effect.gen(function* () {
      const collection = yield* pool.collection(MESSAGE);

      const query = createLiveQueryCollection({
        query: (q) => q.from({ message: collection }),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => query.preload());

      const ids = query.toArray.map((row) => rowOf<PooledMessage, object>(row).id).toSorted();

      yield* Effect.promise(() => query.cleanup());

      return ids;
    });

    return {
      threads,
      messages,
      threadIds,
      messageRows,
      answered,
      gone,
      paged,
      drawnAs,
      drawnWhere,
      drawnNext,
      messageIds,
      close: Scope.close(scope, Exit.void),
    };
  });
}

it.effect(
  "threads land newest first with their messages, and a thread a delta names gone leaves while its root message stays",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      assert.equal(
        (yield* held.answered({
          threads: [thread("one", 1), thread("two", 2)],
          messages: [message("one", 1), message("two", 2)],
          next: "10",
        })).sync,
        "",
      );
      yield* held.drawnAs(["two", "one"]);

      assert.equal(
        (yield* held.answered({
          threads: [],
          next: "11",
          past: "10",
          threadsGone: ["one"],
        })).sync,
        "10",
      );
      yield* held.drawnAs(["two"]);
      assert.deepEqual(yield* held.messageIds, ["one", "two"]);

      yield* held.close;
    }),
);

function reply(id: string, seq: number, root: string): MessageRow {
  return { ...message(id, seq), chatId: `chat-${id}`, threadRoot: `chat-${root}` };
}

it.effect(
  "a thread draws the replies its row names, a reply landing later joins it once its row names it and redraws as it changes, and one whose row names a reply the device does not hold draws every reply it holds",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      const threadsSaid = (rows: readonly DrawnManagerThread[]) =>
        rows.map((row) => [row.root.id, ...row.replies.map((laid) => laid.id)].join()).join("|");

      yield* held.answered({
        threads: [
          { ...thread("one", 3), shownIds: ["r2"] },
          { ...thread("two", 6), shownIds: ["s2", "s-unheld"] },
        ],
        messages: [
          message("one", 1),
          reply("r1", 2, "one"),
          reply("r2", 3, "one"),
          message("two", 4),
          reply("s1", 5, "two"),
          reply("s2", 6, "two"),
        ],
        next: "10",
      });
      yield* held.drawnWhere((rows) => threadsSaid(rows) === "two,s1,s2|one,r2");

      yield* held.answered({
        threads: [{ ...thread("one", 7), shownIds: ["r2", "r3"] }],
        messages: [reply("r3", 7, "one")],
        next: "11",
        past: "10",
      });
      yield* held.drawnWhere((rows) => threadsSaid(rows) === "one,r2,r3|two,s1,s2");

      yield* held.answered({
        threads: [],
        messages: [{ ...reply("r3", 7, "one"), text: "edited" }],
        next: "12",
        past: "11",
      });
      yield* held.drawnWhere((rows) => rows[0]?.replies.at(-1)?.text === "edited");

      yield* held.close;
    }),
);

it.effect(
  "a reopened thread whose row names a reply the device does not hold first draws settled with every reply it holds",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const first = yield* opened(file);

      const threadsSaid = (rows: readonly DrawnManagerThread[]) =>
        rows.map((row) => [row.root.id, ...row.replies.map((laid) => laid.id)].join()).join("|");

      yield* first.answered({
        threads: [{ ...thread("two", 3), shownIds: ["s2", "s-unheld"] }],
        messages: [message("two", 1), reply("s1", 2, "two"), reply("s2", 3, "two")],
        next: "10",
      });
      yield* first.drawnWhere((rows) => threadsSaid(rows) === "two,s1,s2");
      yield* first.close;

      const reopened = yield* opened(file);

      const settled: Effect.Effect<readonly DrawnManagerThread[]> = Effect.flatMap(
        reopened.drawnNext,
        (drawn) => (drawn.painted ? settled : Effect.succeed(drawn.rows)),
      );

      assert.equal(threadsSaid(yield* settled), "two,s1,s2");

      yield* reopened.close;
    }),
);

it.effect("two Managers' threads under one chat id each draw their own replies once", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const held = yield* opened(file);
    const other = "manager-b";

    const threadsSaid = (rows: readonly DrawnManagerThread[]) =>
      rows.map((row) => [row.root.id, ...row.replies.map((laid) => laid.id)].join()).join("|");

    yield* held.answered({
      threads: [
        { ...thread("a", 2), rootId: "chat-shared" },
        { ...thread("b", 4), agentId: other, rootId: "chat-shared", shownIds: ["b1"] },
      ],
      messages: [
        { ...message("a", 1), chatId: "chat-shared" },
        { ...message("a1", 2), threadRoot: "chat-shared" },
        { ...message("b", 3), agentId: other, chatId: "chat-shared" },
        { ...message("b1", 4), agentId: other, threadRoot: "chat-shared" },
      ],
      next: "10",
    });
    yield* held.drawnWhere((rows) => threadsSaid(rows) === "b,b1|a,a1");

    yield* held.close;
  }),
);

it.effect("a list reopened longer than one load's part draws every thread's reply", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const first = yield* opened(file);
    const named = Array.from({ length: 150 }, (_, at) => `named-${at}`);
    const whole = Array.from({ length: 25 }, (_, at) => `whole-${at}`);
    const roots = [...named, ...whole];

    yield* first.answered({
      threads: [
        ...named.map((root, at) => ({
          ...thread(root, 2 * (roots.length - at)),
          shownIds: [`${root}-reply`],
        })),
        ...whole.map((root, at) => thread(root, 2 * (whole.length - at))),
      ],
      messages: roots.flatMap((root, at) => [
        message(root, 2 * at + 1),
        reply(`${root}-reply`, 2 * at + 2, root),
      ]),
      next: "10",
    });

    const everyReply = (rows: readonly DrawnManagerThread[]) =>
      rows.length === roots.length &&
      rows.every((row) => row.replies.map((laid) => laid.id).join() === `${row.root.id}-reply`);

    yield* first.drawnWhere(everyReply);
    yield* first.close;

    const reopened = yield* opened(file);

    yield* reopened.drawnWhere(everyReply);
    yield* reopened.close;
  }),
);

it.effect(
  "a drawn thread carries its root and replies oldest first, a reply landing later joins it, and a thread whose root is not kept draws nothing",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      const threadsSaid = (rows: readonly DrawnManagerThread[]) =>
        rows.map((row) => [row.root.id, ...row.replies.map((laid) => laid.id)].join()).join("|");

      yield* held.answered({
        threads: [thread("one", 3), thread("lost", 2)],
        messages: [reply("r2", 3, "one"), message("one", 1), reply("r1", 2, "one")],
        next: "10",
      });
      yield* held.drawnWhere((rows) => threadsSaid(rows) === "one,r1,r2");

      yield* held.answered({
        threads: [],
        messages: [reply("r3", 4, "one")],
        next: "11",
        past: "10",
      });
      yield* held.drawnWhere((rows) => threadsSaid(rows) === "one,r1,r2,r3");

      yield* held.close;
    }),
);

it.effect(
  "an older page appends below what is drawn, never reorders it, and is the last once the server has no more, and a thread claiming the reader below the page draws from the first answer until a whole answer leaves it out",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      const firstPage = Array.from({ length: MANAGER_THREADS_PAGE + 1 }, (_, at) => ({
        ...thread(`new-${at}`, 1000 - at),
        mentionsUnread: true,
      }));

      const claiming = { ...thread("mentioned", 7), mentionsUnread: true };

      yield* held.answered({ threads: [...firstPage, claiming], next: "10" });

      const drawnFirst = [...firstPage.map((row) => row.rootMessageId), "mentioned"];
      yield* held.drawnAs(drawnFirst);

      const older = yield* Effect.forkChild(held.threads.older);
      const asked = yield* held.paged({ threads: [claiming, thread("old", 5)], next: "11" });

      assert.equal(asked.before, String(1000 - MANAGER_THREADS_PAGE));
      yield* held.drawnAs([...drawnFirst, "old"]);
      assert.equal(yield* Fiber.join(older), OLDER_PAGE.DONE);

      yield* held.answered({ threads: firstPage, next: "12" });
      yield* held.drawnAs(firstPage.map((row) => row.rootMessageId));

      yield* held.close;
    }),
);

it.effect(
  "a store opened cold first paints only the newest threads a screen holds, with their replies, and then draws every thread whole",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const first = yield* opened(file);
      const kept = Array.from({ length: 20 }, (_, at) => thread(`t${at}`, 2 * at + 2));
      const newest = kept.map((row) => row.rootMessageId).toReversed();

      const laidOf = (rows: readonly DrawnManagerThread[]) =>
        rows.map((row) => [row.root.id, ...row.replies.map((laid) => laid.id)].join());

      yield* first.answered({
        threads: kept,
        messages: kept.flatMap((row) => [
          message(row.rootMessageId, row.latestSeq - 1),
          reply(`${row.rootMessageId}-reply`, row.latestSeq, row.rootMessageId),
        ]),
        next: "10",
      });
      yield* first.drawnAs(newest);
      yield* first.close;

      const next = yield* opened(file);
      const painted = yield* next.drawnNext;
      const whole = newest.map((root) => `${root},${root}-reply`);

      assert.deepEqual(
        { painted: painted.painted, laid: laidOf(painted.rows) },
        { painted: true, laid: whole.slice(0, 12) },
      );
      yield* next.drawnWhere((rows) => laidOf(rows).join() === whole.join());

      yield* next.close;
    }),
);

it.effect(
  "a forgotten account's threads and cursor are gone, and the next open draws none and asks whole",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const first = yield* opened(file);

      yield* first.answered({ threads: [thread("one", 1)], next: "10" });
      yield* first.drawnAs(["one"]);
      yield* first.threads.forget;
      yield* first.close;

      const next = yield* opened(file);

      yield* next.drawnAs([]);
      assert.equal((yield* next.answered({ threads: [], next: "12" })).sync, "");

      yield* next.close;
    }),
);

it.effect(
  "an older page asked before the first whole answer waits for it, then pages from that answer's floor",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);
      const older = yield* Effect.forkChild(held.threads.older);
      const firstPage = Array.from({ length: 51 }, (_, at) => thread(`new-${at}`, 1000 - at));

      yield* held.answered({ threads: firstPage, next: "10" });
      const asked = yield* held.paged({ threads: [thread("old", 5)], next: "11" });

      assert.equal(asked.before, String(1000 - MANAGER_THREADS_PAGE));
      assert.equal(yield* Fiber.join(older), OLDER_PAGE.DONE);

      yield* held.close;
    }),
);

it.effect(
  "an older page waiting on the first whole answer fails when the account is forgotten",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);
      const older = yield* Effect.forkChild(held.threads.older);

      yield* Effect.yieldNow;
      yield* held.threads.forget;

      assert.equal(yield* Fiber.join(older), OLDER_PAGE.FAILED);

      yield* held.close;
    }),
);

it.effect(
  "a thread of another Manager whose root shares a chat id with a drawn one still draws once it lands",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);
      const other = { ...thread("b", 5), agentId: "manager-b", rootId: "chat-a" };

      yield* held.answered({ threads: [thread("a", 3)], next: "10" });
      yield* held.drawnAs(["a"]);
      yield* held.drawnAs(["a"]);

      yield* held.answered({
        threads: [other],
        messages: [{ ...message("b", 5), agentId: "manager-b", chatId: "chat-a" }],
        next: "11",
        past: "10",
      });
      yield* held.drawnAs(["b", "a"]);

      yield* held.close;
    }),
);

it.effect("an older page asked after the follow stopped for a gone account fails", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const held = yield* opened(file);

    yield* held.gone;
    yield* TestClock.adjust(Duration.seconds(5));

    assert.equal(yield* held.threads.older, OLDER_PAGE.FAILED);

    yield* held.close;
  }),
);

it.effect(
  "threads kept past 200 while the list stayed open are trimmed to the newest 200 when it next opens",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const first = yield* opened(file);
      const page = Array.from({ length: 250 }, (_, at) => thread(`new-${at}`, 10_000 - at));

      yield* first.answered({ threads: page, next: "10" });
      yield* first.drawnWhere((rows) => rows.length === 250);
      yield* first.close;

      const reopened = yield* opened(file);

      yield* reopened.drawnWhere((rows) => rows.length === 200);
      assert.equal((yield* reopened.threadIds).length, 200);

      yield* reopened.close;
    }),
);

it.effect("a whole answer that no longer carries a kept thread drops it", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const held = yield* opened(file);

    yield* held.answered({ threads: [thread("one", 1), thread("two", 2)], next: "10" });
    yield* held.drawnAs(["two", "one"]);

    yield* held.answered({ threads: [thread("two", 2)], next: "20" });
    yield* held.drawnAs(["two"]);

    yield* held.close;
  }),
);

const FIRST_PAGE = Array.from({ length: 51 }, (_, at) => thread(`new-${at}`, 1000 - at));

const FIRST_DRAWN = FIRST_PAGE.map((row) => row.rootMessageId);

it.effect(
  "an older page asked before a whole answer landed is refused, so a thread the whole answer withdrew never comes back",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      yield* held.answered({ threads: FIRST_PAGE, next: "10" });
      yield* held.drawnAs(FIRST_DRAWN);

      const older = yield* Effect.forkChild(held.threads.older);
      const refreshed = FIRST_PAGE.map((row) => ({ ...row, replyCount: 9 }));

      yield* held.answered({ threads: refreshed, next: "20" });
      yield* held.drawnWhere((rows) => rows[0]?.replyCount === 9);
      yield* held.paged({ threads: [thread("revoked", 5)], next: "11" });

      assert.equal(yield* Fiber.join(older), OLDER_PAGE.MORE);
      assert.ok(!(yield* held.threadIds).includes("revoked"));

      yield* held.close;
    }),
);

it.effect(
  "a thread a delta lands below the confirmed page waits for the page, and the next page is asked from the page's floor",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      yield* held.answered({ threads: FIRST_PAGE, next: "10" });
      yield* held.drawnAs(FIRST_DRAWN);
      yield* held.answered({ threads: [thread("marked", 5)], next: "11", past: "10" });

      const older = yield* Effect.forkChild(held.threads.older);

      const asked = yield* held.paged({
        threads: [thread("between", 500), thread("marked", 5)],
        next: "12",
      });

      assert.equal(asked.before, String(1000 - MANAGER_THREADS_PAGE));
      yield* held.drawnAs([...FIRST_DRAWN, "between", "marked"]);
      yield* Fiber.join(older);

      yield* held.close;
    }),
);

it.effect(
  "a full whole answer after the end was reached asks the server for older threads again",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      yield* held.answered({ threads: FIRST_PAGE, next: "10" });
      yield* held.drawnAs(FIRST_DRAWN);

      const ended = yield* Effect.forkChild(held.threads.older);
      yield* held.paged({ threads: [], next: "11" });
      assert.equal(yield* Fiber.join(ended), OLDER_PAGE.DONE);

      const refreshed = FIRST_PAGE.map((row) => ({ ...row, replyCount: 9 }));
      yield* held.answered({ threads: refreshed, next: "20" });
      yield* held.drawnWhere((rows) => rows[0]?.replyCount === 9);

      const older = yield* Effect.forkChild(held.threads.older);
      const asked = yield* held.paged({ threads: [thread("gained", 1)], next: "21" });

      assert.equal(asked.before, String(1000 - MANAGER_THREADS_PAGE));
      assert.equal(yield* Fiber.join(older), OLDER_PAGE.DONE);

      yield* held.close;
    }),
);

it.effect(
  "a message laid from the threads read never rolls back a newer one, and its attachments move as the chat's own do",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);

      const attached = (attachmentId: string) => ({
        attachmentId,
        name: `${attachmentId}.png`,
        mediaType: "image/png",
        messageId: "one",
        position: 0,
      });

      yield* held.messages.lay({
        messages: [{ ...message("one", 1), text: "newer" }],
        files: [attached("first")],
        goneMessages: [],
        goneFiles: [],
        at: 20n,
      });
      yield* held.messages.lay({
        messages: [{ ...message("one", 1), text: "older" }],
        files: [attached("first")],
        goneMessages: [],
        goneFiles: [],
        at: 10n,
      });
      yield* held.messages.lay({
        messages: [],
        files: [attached("second")],
        goneMessages: [],
        goneFiles: ["first"],
        at: 30n,
      });

      assert.deepEqual(
        (yield* held.messageRows).map((row) => [
          row.text,
          row.files.map((file) => file.attachmentId),
        ]),
        [["newer", ["second"]]],
      );

      yield* held.close;
    }),
);
