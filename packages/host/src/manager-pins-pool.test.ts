import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { HOSTED_API_ERROR } from "@repo/features";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { MANAGER_CHAT_PINS_SHOWN } from "@repo/features/manager-threads-live";
import { MANAGER_CHAT_PIN_ROWS_READ, type MessageRow } from "@repo/features/messages-live";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type CollectionsStore, entityPool, rowOf } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection } from "@tanstack/db";
import { Duration, Effect, Exit, Fiber, Option, Queue, Schema, Scope } from "effect";
import { TestClock } from "effect/testing";
import { LIVE_RESTART } from "./live-follow.js";
import {
  type DrawnPinnedThread,
  MANAGER_PIN,
  type ManagerPinsAnswer,
  type ManagerPinsSeal,
  managerPinsPool,
  type PooledPinnedThread,
} from "./manager-pins-pool.js";
import { MESSAGE, messagesPool, type PooledMessage } from "./messages-pool.js";

const FIRST = "manager-a";

const SECOND = "manager-b";

const GONE = { failure: HOSTED_API_ERROR.NOT_FOUND, gone: true } as const;

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

type Sealed = ManagerPinsAnswer | typeof GONE | typeof UNANSWERED;

const folder = Effect.provide(temporaryDirectoryScoped("manager-pins-pool-"), NodeFileSystem.layer);

type PinRow = typeof MANAGER_CHAT_PIN_ROWS_READ.parts.threads.row.Type;

function pinned(agentId: string, root: string, pinnedAt: number): PinRow {
  return {
    agentId,
    rootId: `chat-${root}`,
    rootMessageId: root,
    rootSeq: pinnedAt,
    latestSeq: pinnedAt,
    replyCount: 0,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: pinnedAt,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    pinnedAt,
  };
}

function rootOf(row: PinRow): MessageRow {
  return {
    id: row.rootMessageId,
    itemId: null,
    agentId: row.agentId,
    chatId: row.rootId,
    seq: row.rootSeq,
    clientKey: null,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    userId: null,
    name: "Release manager",
    text: `message ${row.rootMessageId}`,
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
    createdAt: row.rootSeq,
    editedAt: null,
    reactionKinds: [],
    reactionCounts: [],
    reactionsReacted: [],
    reactionEmoji: [],
    reactorKinds: [],
    reactorNames: [],
    reactorUserIds: [],
    pinnedAt: row.pinnedAt,
    pinnedByName: "Dana",
    thread: null,
    slackMirrored: false,
  };
}

const encodeThreads = Schema.encodeSync(Schema.Array(MANAGER_CHAT_PIN_ROWS_READ.parts.threads.row));

const encodeMessages = Schema.encodeSync(
  Schema.Array(MANAGER_CHAT_PIN_ROWS_READ.parts.messages.row),
);

interface Said {
  readonly threads: readonly PinRow[];
  readonly messages?: readonly MessageRow[];
  readonly next: string;
  readonly past?: string;
  readonly threadsGone?: readonly string[];
}

function answerOf(said: Said): ManagerPinsAnswer {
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
      messages: query(encodeMessages(said.messages ?? said.threads.map(rootOf)), undefined),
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

    const asked = yield* Queue.unbounded<ManagerPinsSeal>();
    const waiting = new Map<string, Queue.Queue<Sealed>>();

    const waitingOf = (agentId: string) =>
      Effect.gen(function* () {
        const made = waiting.get(agentId) ?? (yield* Queue.unbounded<Sealed>());

        waiting.set(agentId, made);

        return made;
      });

    const messages = yield* Scope.provide(scope)(
      messagesPool({ pool, on: () => true, seal: () => Effect.never }),
    );

    const pins = yield* Scope.provide(scope)(
      managerPinsPool({
        pool,
        on: () => true,
        lay: messages.lay,
        unpinned: messages.unpinned,
        kept: messages.kept,
        messagesStood: messages.stood,
        seal: (seal) =>
          Effect.andThen(
            Queue.offer(asked, seal),
            Effect.flatMap(waitingOf(seal.agentId), Queue.take),
          ),
      }),
    );

    const drawnRows = new Map<string, Queue.Queue<readonly DrawnPinnedThread[]>>();

    const drawing = (agentId: string) =>
      Effect.gen(function* () {
        const rows = yield* Queue.unbounded<readonly DrawnPinnedThread[]>();

        drawnRows.set(agentId, rows);

        return yield* Effect.forkIn(
          pins.drawn(agentId, (drawn) => Queue.offerUnsafe(rows, drawn)),
          scope,
        );
      });

    const drawnYet = (agentId: string) => {
      const rows = drawnRows.get(agentId);

      assert.ok(rows !== undefined);

      return Effect.map(Queue.size(rows), (size) => size > 0);
    };

    const askedYet = (agentId: string) =>
      Effect.gen(function* () {
        const waiting = yield* Queue.clear(asked);

        yield* Queue.offerAll(asked, waiting);

        return waiting.some((seal) => seal.agentId === agentId);
      });

    const sealed = (agentId: string): Effect.Effect<ManagerPinsSeal> =>
      Effect.flatMap(Queue.poll(asked), (taken) =>
        Option.match(taken, {
          onSome: (seal) =>
            seal.agentId === agentId
              ? Effect.succeed(seal)
              : Effect.andThen(Queue.offer(asked, seal), sealed(agentId)),
          onNone: () => Effect.andThen(TestClock.adjust(Duration.seconds(1)), sealed(agentId)),
        }),
      );

    const answered = (agentId: string, said: Said) =>
      Effect.flatMap(sealed(agentId), (seal) =>
        Effect.as(
          Effect.flatMap(waitingOf(agentId), (queue) => Queue.offer(queue, answerOf(said))),
          seal,
        ),
      );

    const refused = (agentId: string, failure: typeof GONE | typeof UNANSWERED) =>
      Effect.flatMap(sealed(agentId), () =>
        Effect.flatMap(waitingOf(agentId), (queue) => Queue.offer(queue, failure)),
      );

    const gone = (agentId: string) => refused(agentId, GONE);

    const unanswered = (agentId: string) => refused(agentId, UNANSWERED);

    const drawnAs = (agentId: string, roots: readonly string[]): Effect.Effect<void> => {
      const rows = drawnRows.get(agentId);

      assert.ok(rows !== undefined);

      return Effect.flatMap(Queue.take(rows), (drawn) =>
        drawn.map((row) => row.id).join() === roots.join() ? Effect.void : drawnAs(agentId, roots),
      );
    };

    const keptIds = Effect.gen(function* () {
      const collection = yield* pool.collection(MANAGER_PIN);

      const query = createLiveQueryCollection({
        query: (q) => q.from({ thread: collection }),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => query.preload());

      const ids = query.toArray.map((row) => rowOf<PooledPinnedThread, object>(row).id).toSorted();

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

    return {
      pins,
      messages,
      messageRows,
      drawing,
      answered,
      gone,
      unanswered,
      drawnAs,
      drawnYet,
      askedYet,
      keptIds,
      close: Scope.close(scope, Exit.void),
    };
  });
}

it.effect(
  "each Manager's pinned threads draw newest pinned first, and a whole answer for one Manager drops only that Manager's threads it no longer carries",
  () =>
    Effect.gen(function* () {
      const held = yield* opened(join(yield* folder, "pool.sqlite"));

      yield* held.drawing(FIRST);
      yield* held.drawing(SECOND);
      yield* held.answered(FIRST, {
        threads: [pinned(FIRST, "older", 1), pinned(FIRST, "newer", 2)],
        next: "10",
      });
      yield* held.answered(SECOND, { threads: [pinned(SECOND, "theirs", 3)], next: "10" });
      yield* held.drawnAs(FIRST, ["newer", "older"]);
      yield* held.drawnAs(SECOND, ["theirs"]);

      yield* held.answered(FIRST, { threads: [pinned(FIRST, "newer", 2)], next: "11" });
      yield* held.drawnAs(FIRST, ["newer"]);
      assert.deepEqual(yield* held.keptIds, ["newer", "theirs"]);

      yield* held.close;
    }),
);

it.effect(
  "a pin landing past the 200 shown keeps the newest pinned, dropping the oldest as the service orders a tie, as the delta names nothing gone",
  () =>
    Effect.gen(function* () {
      const held = yield* opened(join(yield* folder, "pool.sqlite"));

      const page = Array.from({ length: MANAGER_CHAT_PINS_SHOWN }, (_, at) =>
        pinned(FIRST, `pin-${at}`, MANAGER_CHAT_PINS_SHOWN - at + 1),
      );

      const tiedLater = { ...pinned(FIRST, "pin-199", 3), rootSeq: 4 };
      const tied = [...page.slice(0, -1), tiedLater];

      yield* held.drawing(FIRST);
      yield* held.answered(FIRST, { threads: tied, next: "10" });
      yield* held.answered(FIRST, {
        threads: [pinned(FIRST, "newest", 1000)],
        next: "11",
        past: "10",
      });

      const kept = ["newest", ...page.slice(0, -2).map((row) => row.rootMessageId), "pin-199"];
      const asked = yield* held.answered(FIRST, { threads: [], next: "12", past: "11" });

      assert.equal(asked.sync, "11");
      yield* held.drawnAs(FIRST, kept);

      yield* held.close;
    }),
);

it.effect(
  "each Manager resumes from its own cursor, and a Manager the reader can no longer read leaves with its cursor",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const first = yield* opened(file);

      yield* first.drawing(FIRST);
      yield* first.drawing(SECOND);
      yield* first.answered(FIRST, { threads: [pinned(FIRST, "mine", 1)], next: "10" });
      yield* first.answered(SECOND, { threads: [pinned(SECOND, "theirs", 2)], next: "20" });
      yield* first.drawnAs(SECOND, ["theirs"]);
      yield* first.gone(SECOND);
      yield* first.drawnAs(SECOND, []);
      yield* first.drawnAs(FIRST, ["mine"]);
      yield* first.close;

      const next = yield* opened(file);

      yield* next.drawing(FIRST);
      yield* next.drawing(SECOND);
      yield* next.drawnAs(FIRST, ["mine"]);
      assert.equal(
        (yield* next.answered(FIRST, { threads: [], next: "11", past: "10" })).sync,
        "10",
      );
      assert.equal((yield* next.answered(SECOND, { threads: [], next: "21" })).sync, "");

      yield* next.close;
    }),
);

it.effect("a forgotten account's pinned threads and cursors are gone", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const first = yield* opened(file);

    yield* first.drawing(FIRST);
    yield* first.answered(FIRST, { threads: [pinned(FIRST, "mine", 1)], next: "10" });
    yield* first.drawnAs(FIRST, ["mine"]);
    yield* first.pins.forget;
    yield* first.close;

    const next = yield* opened(file);

    yield* next.drawing(FIRST);
    assert.equal((yield* next.answered(FIRST, { threads: [], next: "12" })).sync, "");
    yield* next.drawnAs(FIRST, []);

    yield* next.close;
  }),
);

it.effect(
  "a whole answer clears the pin on a reply it no longer carries and on a thread that left the pinned, leaves one pinned after it was read, and spares the kept roots from the chat's trim",
  () =>
    Effect.gen(function* () {
      const held = yield* opened(join(yield* folder, "pool.sqlite"));
      const thread = pinned(FIRST, "root", 5);

      const reply = {
        ...rootOf(thread),
        id: "reply",
        chatId: "chat-reply",
        seq: 6,
        threadRoot: thread.rootId,
        pinnedAt: 7,
      };

      const left = pinned(FIRST, "left", 4);

      const later = {
        ...rootOf(thread),
        id: "later",
        chatId: "chat-later",
        seq: 8,
        threadRoot: thread.rootId,
        pinnedAt: 9,
      };

      yield* held.drawing(FIRST);
      yield* held.answered(FIRST, {
        threads: [thread, left],
        messages: [rootOf(thread), reply, rootOf(left)],
        next: "10",
      });
      yield* held.answered(FIRST, { threads: [], next: "11", past: "10" });
      yield* held.messages.lay({
        messages: [later],
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: 30n,
      });
      yield* held.answered(FIRST, { threads: [thread], next: "20" });
      yield* held.answered(FIRST, { threads: [], next: "21", past: "20" });

      const pinnedAt = (yield* held.messageRows).map((message) => [message.id, message.pinnedAt]);

      assert.deepEqual(pinnedAt.toSorted(), [
        ["later", 9],
        ["left", null],
        ["reply", null],
        ["root", 5],
      ]);
      assert.deepEqual([...(yield* held.pins.spared(FIRST))], [thread.rootId]);

      yield* held.close;
    }),
);

it.effect("a Manager whose kept roots left the device asks whole rather than from its cursor", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const first = yield* opened(file);

    yield* first.drawing(FIRST);
    yield* first.answered(FIRST, { threads: [pinned(FIRST, "mine", 1)], next: "10" });
    yield* first.drawnAs(FIRST, ["mine"]);
    yield* first.messages.forget;
    yield* first.close;

    const next = yield* opened(file);

    yield* next.drawing(FIRST);
    assert.equal(
      (yield* next.answered(FIRST, { threads: [pinned(FIRST, "mine", 1)], next: "11" })).sync,
      "",
    );

    yield* next.close;
  }),
);

it.effect("a draw left open across a forget goes on drawing what lands after it", () =>
  Effect.gen(function* () {
    const held = yield* opened(join(yield* folder, "pool.sqlite"));

    yield* held.drawing(FIRST);
    yield* held.answered(FIRST, { threads: [pinned(FIRST, "mine", 1)], next: "10" });
    yield* held.drawnAs(FIRST, ["mine"]);
    yield* held.pins.forget;
    yield* held.drawnAs(FIRST, []);
    yield* held.answered(FIRST, { threads: [pinned(FIRST, "again", 2)], next: "11" });
    yield* held.drawnAs(FIRST, ["again"]);

    yield* held.close;
  }),
);

it.effect(
  "a Manager this device never synced draws nothing until its first answer lands, a failed first answer fails its draw rather than drawing it empty, and one that drops the Manager draws it empty and is not asked again",
  () =>
    Effect.gen(function* () {
      const held = yield* opened(join(yield* folder, "pool.sqlite"));

      yield* held.drawing(FIRST);
      const failing = yield* held.drawing(SECOND);

      yield* held.unanswered(SECOND);
      assert.ok(Exit.isFailure(yield* Fiber.await(failing)));

      yield* TestClock.adjust(Duration.seconds(1));
      assert.equal(yield* held.drawnYet(FIRST), false);

      yield* held.answered(FIRST, { threads: [], next: "10" });
      yield* held.drawnAs(FIRST, []);

      yield* held.drawing(SECOND);
      yield* held.gone(SECOND);
      yield* held.drawnAs(SECOND, []);
      yield* TestClock.adjust(Duration.times(LIVE_RESTART, 2));
      assert.equal(yield* held.askedYet(SECOND), false);

      yield* held.close;
    }),
);
