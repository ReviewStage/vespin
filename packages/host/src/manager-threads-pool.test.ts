import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { MANAGER_THREAD_ROWS_READ, type MessageRow } from "@repo/features/messages-live";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type CollectionsStore, entityPool, rowOf } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection } from "@tanstack/db";
import { Duration, Effect, Exit, Fiber, Option, Queue, Schema, Scope } from "effect";
import { TestClock } from "effect/testing";
import {
  type ManagerThreadsAnswer,
  type ManagerThreadsSeal,
  managerThreadsPool,
  type PooledManagerThread,
} from "./manager-threads-pool.js";
import { MESSAGE, messagesPool, type PooledMessage } from "./messages-pool.js";
import { OLDER_PAGE } from "./pool-rows.js";

const AGENT = "manager-a";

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
      messages: query(encodeMessages(said.messages ?? []), said.messagesGone),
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
    const waiting = yield* Queue.unbounded<ManagerThreadsAnswer>();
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
        seal: (seal) =>
          seal.before === undefined
            ? Effect.andThen(Queue.offer(asked, seal), Queue.take(waiting))
            : Effect.andThen(Queue.offer(pageAsked, seal), Queue.take(pages)),
      }),
    );

    const drawnRows = yield* Queue.unbounded<readonly PooledManagerThread[]>();

    yield* Effect.forkIn(
      threads.drawn((rows) => Queue.offerUnsafe(drawnRows, rows)),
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

    const paged = (said: Said) =>
      Effect.flatMap(Queue.take(pageAsked), (seal) =>
        Effect.as(Queue.offer(pages, answerOf(said)), seal),
      );

    const drawnAs = (roots: readonly string[]): Effect.Effect<void> =>
      Effect.flatMap(Queue.take(drawnRows), (rows) =>
        rows.map((row) => row.id).join() === roots.join() ? Effect.void : drawnAs(roots),
      );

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
      answered,
      paged,
      drawnAs,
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

it.effect(
  "an older page appends below what is drawn, never reorders it, and is the last once the server has no more",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const held = yield* opened(file);
      const firstPage = Array.from({ length: 51 }, (_, at) => thread(`new-${at}`, 1000 - at));

      yield* held.answered({ threads: firstPage, next: "10" });

      const drawnFirst = firstPage.map((row) => row.rootMessageId);
      yield* held.drawnAs(drawnFirst);

      const older = yield* Effect.forkChild(held.threads.older);
      const asked = yield* held.paged({ threads: [thread("old", 5)], next: "11" });

      assert.equal(asked.before, "950");
      yield* held.drawnAs([...drawnFirst, "old"]);
      assert.equal(yield* Fiber.join(older), OLDER_PAGE.DONE);

      yield* held.close;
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
