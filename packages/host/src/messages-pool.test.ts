import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { HOSTED_API_ERROR } from "@repo/features";
import type {
  AgentChatSendAnswerView,
  AgentInboxMessagedView,
  AgentInboxMessageParams,
  ManagerChatEditAnswerView,
  ManagerChatEditParams,
  ManagerChatPinAnswerView,
  ManagerChatPinParams,
  ManagerChatReactAnswerView,
  ManagerChatReactParams,
  ManagerChatThreadDeleteAnswerView,
  ManagerChatThreadDeleteParams,
} from "@repo/features/agent-view";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { HostedRefused, hostedFailureFacts } from "@repo/features/hosted-link";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxStatus,
} from "@repo/features/inbox-wire";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import {
  MESSAGES_PAGE,
  MESSAGES_READ,
  type MessageRow,
  THREAD_KEY,
} from "@repo/features/messages-live";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  declaredWrite,
  type EntityPool,
  ephemeral,
  NOT_KEPT,
  type QueuedEntry,
  type RowCollection,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq, inArray, isNull } from "@tanstack/db";
import {
  Deferred,
  Duration,
  Effect,
  Equal,
  Exit,
  Fiber,
  Option,
  Queue,
  Schema,
  Scope,
} from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import type { AppPoolRows, AppPoolThreads } from "./app-state.js";
import { INBOX_ITEM, INBOX_THREAD, type PlacedInboxRow, placedRow } from "./inbox-collections.js";
import { inboxStarts } from "./inbox-starts.js";
import type { LiveFailure } from "./live-follow.js";
import type { ThreadKey } from "./message-marks.js";
import { messageWrites } from "./message-writes.js";
import {
  MESSAGE,
  type MessagesAnswer,
  type MessagesSeal,
  messagesPool,
  type PooledMessage,
} from "./messages-pool.js";
import { type InboxAnswers, inboxAnswers, outboxLanded } from "./outbox-landed.js";
import { type MessagesIndex, OLDER_PAGE, POOL_INDEX, POOL_KIND, UNSEQUENCED } from "./pool-rows.js";
import { heldPoolRows, heldPoolThreads } from "./pool-rows-read.js";
import { AGENT as AGENT_SUMMARY, ITEM } from "./testing/agents-subject.js";
import { messageRow } from "./testing/message-row.js";
import { poolOn } from "./testing/pool-on-disk.js";

const AGENT = "manager-a";
const READ = Symbol("inbox read");

const TOP: ThreadKey = { kind: THREAD_KEY.CHAT, agentId: AGENT };

const folder = Effect.provide(temporaryDirectoryScoped("messages-pool-"), NodeFileSystem.layer);

const UNANSWERED = {
  failure: AGENT_CALL_FAILURE.UNANSWERED,
  cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, status: 504 },
} as const;

const encodeMessages = Schema.encodeSync(Schema.Array(MESSAGES_READ.parts.messages.row));

interface Said {
  readonly rows: readonly MessageRow[];
  readonly next: string;
  readonly past?: string;
  readonly gone?: readonly string[];
  readonly asksUnanswered?: true;
  readonly asks?: readonly MessageRow[];
  readonly replies?: readonly MessageRow[];
  readonly files?: readonly unknown[];
}

function answerOf(said: Said): MessagesAnswer {
  const query = (rows: readonly unknown[]): SealedLiveQueryWire => ({
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    digest: said.next,
    rows,
    sync: { ...(said.past === undefined ? undefined : { past: said.past }), next: said.next },
    ...(said.past === undefined ? undefined : { gone: said.gone ?? [] }),
  });

  const messages = query(encodeMessages(said.rows));
  const files = query(said.files ?? []);

  return {
    url: LIVE_POLL_URL,
    queries: {
      messages,
      files,
      ...(said.asksUnanswered === true
        ? undefined
        : {
            asks: query(encodeMessages(said.asks ?? [])),
            replies: query(encodeMessages(said.replies ?? [])),
          }),
    },
  };
}

const OFFLINE: FailureFacts = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: "network" };

function scripted(file: string, key?: ThreadKey, stepMs?: number) {
  return Effect.gen(function* () {
    const opened = yield* poolOn(file, undefined, stepMs);
    const asked = yield* Queue.unbounded<MessagesSeal>();

    const waiting = yield* Queue.unbounded<
      MessagesAnswer | { readonly failure: string; readonly gone: true }
    >();

    const pageAsked = yield* Queue.unbounded<MessagesSeal>();
    const pages = yield* Queue.unbounded<MessagesAnswer | LiveFailure>();
    const scope = yield* Scope.make();

    const messages = yield* Scope.provide(scope)(
      messagesPool({
        pool: opened.pool,
        seal: (seal) =>
          seal.before === undefined
            ? Effect.andThen(Queue.offer(asked, seal), Queue.take(waiting))
            : Effect.andThen(Queue.offer(pageAsked, seal), Queue.take(pages)),
      }),
    );

    if (key !== undefined) yield* Effect.forkIn(messages.follow(key), scope);

    const sealed: Effect.Effect<MessagesSeal> = Effect.flatMap(Queue.poll(asked), (taken) =>
      Option.match(taken, {
        onSome: Effect.succeed,
        onNone: () => Effect.andThen(TestClock.adjust(Duration.seconds(1)), sealed),
      }),
    );

    const close = Effect.andThen(Scope.close(scope, Exit.void), opened.close);

    const said = (answer: Said) => Queue.offer(waiting, answerOf(answer));

    const answered = (answer: Said) =>
      Effect.flatMap(sealed, (seal) => Effect.as(said(answer), seal));

    const refused = Queue.offer(waiting, { failure: "not-found", gone: true });

    const paged = (answer: Said) =>
      Effect.flatMap(Queue.take(pageAsked), (seal) =>
        Effect.as(Queue.offer(pages, answerOf(answer)), seal),
      );

    const pageFailedAfter = <A>(between: Effect.Effect<A>) =>
      Effect.andThen(
        Queue.take(pageAsked),
        Effect.andThen(between, Queue.offer(pages, { failure: "unavailable", cause: OFFLINE })),
      );

    const pageFailed = pageFailedAfter(Effect.void);

    return {
      pool: opened.pool,
      messages,
      answered,
      said,
      sealed,
      refused,
      paged,
      pageFailed,
      pageFailedAfter,
      close,
    };
  });
}

function rowsOf(collection: RowCollection<PooledMessage, string>, key: ThreadKey) {
  return Effect.gen(function* () {
    const query = createLiveQueryCollection({
      query: (q) =>
        q
          .from({ message: collection })
          .where(({ message }) =>
            key.kind === THREAD_KEY.ITEM
              ? eq(message.itemId, key.itemId)
              : eq(message.agentId, key.agentId),
          ),
      startSync: true,
      gcTime: 0,
    });

    yield* Effect.promise(() => query.preload());
    const rows = query.toArray.map((row) => rowOf<PooledMessage, object>(row));
    yield* Effect.promise(() => query.cleanup());

    return rows;
  });
}

function keptOf({ pool }: { readonly pool: EntityPool }, ids: readonly string[]) {
  return Effect.gen(function* () {
    const collection = yield* pool.collection(MESSAGE);

    const query = createLiveQueryCollection({
      query: (q) =>
        q.from({ message: collection }).where(({ message }) => inArray(message.id, [...ids])),
      startSync: true,
      gcTime: 0,
    });

    yield* Effect.promise(() => query.preload());
    const kept = query.toArray.map(({ id }) => id);
    yield* Effect.promise(() => query.cleanup());

    return kept;
  });
}

const OLD = [messageRow("one", 1), messageRow("two", 2), messageRow("three", 3)];

it.effect(
  "a whole answer over rows kept on the device moves no drawn row, and the next open resumes from the kept cursor",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const first = yield* scripted(file, TOP);
      assert.equal((yield* first.answered({ rows: OLD, next: "10" })).sync, "");
      yield* first.sealed;
      yield* first.close;

      const reopened = yield* scripted(file, TOP);

      const collection = yield* reopened.pool.collection(MESSAGE);

      const drawn = createLiveQueryCollection({
        query: (q) =>
          q
            .from({ message: collection })
            .where(({ message }) => isNull(message.threadRoot))
            .orderBy(({ message }) => message.seq, "desc")
            .limit(50),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => drawn.preload());
      assert.deepEqual(
        drawn.toArray.map(({ id }) => id),
        ["three", "two", "one"],
      );
      const heard: string[] = [];

      const subscription = drawn.subscribeChanges(
        (changes) => {
          for (const change of changes) heard.push(`${change.type} ${String(change.key)}`);
        },
        { includeInitialState: false },
      );

      const resumed = yield* reopened.answered({
        rows: [...OLD, messageRow("four", 4)],
        next: "12",
      });

      assert.equal(resumed.sync, "10");
      yield* reopened.sealed;
      subscription.unsubscribe();
      yield* Effect.promise(() => drawn.cleanup());

      assert.deepEqual(heard, ["insert four"]);
      yield* reopened.close;
    }),
);

it.effect(
  "the hold that opens a draw names the rows it shows first, then the draw widens to the whole window, and a later hold's size neither replaces it nor outlives it",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const seeded = yield* scripted(file, TOP);
      yield* seeded.answered({ rows: OLD, next: "10" });
      yield* seeded.sealed;
      yield* seeded.close;

      const reopened = yield* scripted(file);
      const told = yield* Queue.unbounded<readonly string[]>();
      let open = false;

      const reads = yield* heldPoolRows({
        accountId: () => undefined,
        pool: reopened.pool,
        messages: reopened.messages,
        gate: () => open,
        tell: (held) => {
          // SAFETY: what a message index draws is that kind's rows.
          const rows = held[POOL_KIND.MESSAGE]?.[POOL_INDEX.CHAT]?.[AGENT]?.rows as
            | readonly PooledMessage[]
            | undefined;

          if (rows !== undefined && rows.length > 0) {
            Queue.offerUnsafe(
              told,
              rows.map(({ id }) => id),
            );
          }
        },
      });

      const chat = { kind: POOL_KIND.MESSAGE, index: POOL_INDEX.CHAT, value: AGENT } as const;

      const [first, later, unsized] = [
        yield* Scope.make(),
        yield* Scope.make(),
        yield* Scope.make(),
      ];

      yield* Scope.provide(first)(reads.hold({ ...chat, shows: 2 }));
      yield* Scope.provide(later)(reads.hold({ ...chat, shows: 1 }));
      yield* Scope.provide(unsized)(reads.hold(chat));

      open = true;
      yield* reads.open;

      assert.deepEqual(yield* Queue.take(told), ["three", "two"]);
      assert.deepEqual(yield* Queue.take(told), ["three", "two", "one"]);

      yield* Scope.close(first, Exit.void);
      yield* Scope.close(later, Exit.void);
      yield* Scope.close(unsized, Exit.void);
      yield* Queue.clear(told);
      yield* reads.hold(chat);

      assert.deepEqual(yield* Queue.take(told), ["three", "two", "one"]);
      yield* reopened.close;
    }),
);

it.effect(
  "a delta lays a reply of the home beside the key, drops a deleted message, a whole answer drops only what its window no longer holds, and a refusal drops the home",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const root = messageRow("root", 1);
      const other = messageRow("other", 2);
      const reply = messageRow("reply", 3, { threadRoot: "chat-root" });
      const deleted = messageRow("deleted", 4);

      const follow = yield* scripted(file, TOP);
      yield* follow.answered({ rows: [root, other, deleted], next: "10" });
      yield* follow.answered({ rows: [reply], past: "10", next: "11", gone: ["deleted"] });
      yield* follow.sealed;
      const collection = yield* follow.pool.collection(MESSAGE);
      const afterDelta = yield* rowsOf(collection, TOP);

      assert.deepEqual(afterDelta.map(({ id, threadRoot }) => [id, threadRoot]).sort(), [
        ["other", null],
        ["reply", "chat-root"],
        ["root", null],
      ]);

      yield* follow.said({ rows: [root], replies: [reply], next: "12" });
      yield* follow.sealed;
      const afterWhole = yield* rowsOf(collection, TOP);

      assert.deepEqual(afterWhole.map(({ id }) => id).sort(), ["reply", "root"]);

      yield* follow.refused;

      const emptied: Effect.Effect<void> = Effect.flatMap(rowsOf(collection, TOP), (rows) =>
        rows.length === 0
          ? Effect.void
          : Effect.andThen(TestClock.adjust(Duration.seconds(1)), emptied),
      );

      yield* emptied;
      yield* follow.close;
    }),
);

it.effect(
  "a thread's rows draw by its root's id from what the device kept, newest first and apart from another Manager's chat of the same id, its read follows the root's chat, an unheard root draws empty, and forgetting the account empties it",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const root = messageRow("root", 1);
      const reply = messageRow("reply", 2, { threadRoot: "chat-root" });
      const seeded = yield* scripted(file, TOP);
      yield* seeded.answered({ rows: [root], next: "10" });
      yield* seeded.answered({ rows: [reply], past: "10", next: "11" });
      yield* seeded.sealed;
      yield* seeded.close;

      const OTHER = "manager-b";
      const otherRoot = messageRow("other-root", 3, { agentId: OTHER, chatId: "chat-root" });
      const otherReply = messageRow("other-reply", 4, { agentId: OTHER, threadRoot: "chat-root" });
      const other = yield* scripted(file, { kind: THREAD_KEY.CHAT, agentId: OTHER });
      yield* other.answered({ rows: [otherRoot], next: "10" });
      yield* other.answered({ rows: [otherReply], past: "10", next: "11" });
      yield* other.sealed;
      yield* other.close;

      const reopened = yield* scripted(file);
      const told = yield* Queue.unbounded<AppPoolRows>();

      const reads = yield* heldPoolRows({
        accountId: () => undefined,
        pool: reopened.pool,
        messages: reopened.messages,
        gate: () => true,
        tell: (held) => void Queue.offerUnsafe(told, held),
      });

      yield* reads.hold({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.THREAD, value: root.id });

      const drawnAt = (
        value: string,
        settled: (ids: readonly string[]) => boolean,
      ): Effect.Effect<readonly string[]> =>
        Effect.flatMap(Queue.take(told), (held) => {
          // SAFETY: what a message index draws is that kind's rows.
          const rows = held[POOL_KIND.MESSAGE]?.[POOL_INDEX.THREAD]?.[value]?.rows as
            | readonly PooledMessage[]
            | undefined;

          const ids = rows?.map(({ id }) => id);

          return ids !== undefined && settled(ids) ? Effect.succeed(ids) : drawnAt(value, settled);
        });

      const drawn = drawnAt(root.id, (ids) => ids.length > 0);

      assert.deepEqual(yield* drawn, ["reply", "root"]);
      assert.deepEqual((yield* reopened.sealed).key, {
        kind: THREAD_KEY.CHAT,
        agentId: AGENT,
        root: "chat-root",
      });

      yield* reads.hold({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.THREAD, value: "unheard" });
      assert.deepEqual(yield* drawnAt("unheard", () => true), []);

      yield* reopened.messages.forget;
      assert.deepEqual(yield* drawnAt(root.id, (ids) => ids.length === 0), []);
      yield* reopened.close;
    }),
);

it.effect(
  "a thread whose newest replies its chat's reads laid pages back to its first reply, across what those reads left out between them",
  () =>
    Effect.gen(function* () {
      const root = messageRow("root", 1);

      const replies = Array.from({ length: 130 }, (_, at) =>
        messageRow(`reply-${at + 2}`, at + 2, { threadRoot: "chat-root" }),
      );

      const span = (from: number, to: number) => replies.slice(from - 2, to - 1);
      const laidByChat = [span(31, 131), [...span(10, 20), ...span(60, 131)]];

      for (const laid of laidByChat) {
        const follow = yield* scripted(join(yield* folder, "pool.sqlite"));

        yield* follow.messages.lay({
          messages: [root, ...laid],
          files: [],
          goneMessages: [],
          goneFiles: [],
          at: undefined,
        });

        const thread = { agentId: AGENT, root: "chat-root" };
        const drawn = yield* Queue.unbounded<readonly string[]>();

        yield* Effect.forkChild(
          follow.messages.drawnThread(thread, (rows) =>
            Queue.offerUnsafe(
              drawn,
              rows.map(({ id }) => id),
            ),
          ),
        );

        const until = (count: number): Effect.Effect<readonly string[]> =>
          Effect.flatMap(Queue.take(drawn), (ids) =>
            ids.length === count ? Effect.succeed(ids) : until(count),
          );

        yield* follow.answered({ rows: [root, ...span(81, 131)], next: "10" });
        const second = yield* follow.paged({ rows: span(30, 80), next: "10" });
        const third = yield* follow.paged({ rows: [root, ...span(2, 29)], next: "10" });

        assert.deepEqual([second.before, third.before], ["81", "30"]);
        assert.deepEqual(yield* until(131), [root, ...replies].map(({ id }) => id).toReversed());
        yield* follow.close;
      }
    }),
);

it.effect(
  "a whole answer that skips past what an item kept leaves a gap its draw stops at, pages across it are fetched ahead until it closes, and the item keeps its newest 50 once no draw holds it",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const ITEM: ThreadKey = { kind: THREAD_KEY.ITEM, itemId: "item-a" };
      const item = { itemId: "item-a", agentId: null };
      const older = Array.from({ length: 10 }, (_, at) => messageRow(`m-${at + 1}`, at + 1, item));
      const seeded = yield* scripted(file, ITEM);
      yield* seeded.answered({ rows: older, next: "10" });
      yield* seeded.sealed;
      yield* seeded.close;

      const reopened = yield* scripted(file);
      const told = yield* Queue.unbounded<AppPoolRows>();

      const reads = yield* heldPoolRows({
        accountId: () => undefined,
        pool: reopened.pool,
        messages: reopened.messages,
        gate: () => true,
        tell: (held) => void Queue.offerUnsafe(told, held),
      });

      const drawn = (
        settled: (ids: readonly string[]) => boolean,
      ): Effect.Effect<readonly string[]> =>
        Effect.flatMap(Queue.take(told), (held) => {
          // SAFETY: what a message index draws is that kind's rows.
          const rows = held[POOL_KIND.MESSAGE]?.[POOL_INDEX.ITEM]?.["item-a"]?.rows as
            | readonly PooledMessage[]
            | undefined;

          const ids = rows?.map(({ id }) => id);

          return ids !== undefined && settled(ids) ? Effect.succeed(ids) : drawn(settled);
        });

      const holdScope = yield* Scope.make();

      yield* Scope.provide(holdScope)(
        reads.hold({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.ITEM, value: "item-a" }),
      );

      const newest = Array.from({ length: 51 }, (_, at) =>
        messageRow(`m-${at + 100}`, at + 100, item),
      );

      assert.equal(
        (yield* reopened.answered({
          rows: [messageRow("m-1", 1, item), ...newest],
          next: "20",
        })).sync,
        "10",
      );

      const cut = yield* drawn((ids) => ids.includes("m-150") && ids.includes("m-100"));
      assert.equal(cut.length, 52);
      assert.ok(cut.includes("m-1") && !cut.includes("m-10"));

      const paged = (from: number, length: number) =>
        Array.from({ length }, (_, at) => messageRow(`m-${at + from}`, at + from, item));

      const page = yield* reopened.paged({ rows: paged(49, 51), next: "20" });
      assert.deepEqual([page.before, page.sync], ["100", undefined]);
      const next = yield* reopened.paged({ rows: [...older, ...paged(11, 38)], next: "20" });
      assert.equal(next.before, "49");
      assert.equal((yield* drawn((ids) => ids.length === 150)).length, 150);

      yield* Scope.close(holdScope, Exit.void);
      const kept = yield* rowsOf(yield* reopened.pool.collection(MESSAGE), ITEM);

      assert.deepEqual(
        kept.map(({ seq }) => seq).toSorted((one, other) => one - other),
        [1, ...Array.from({ length: 50 }, (_, at) => at + 101)],
      );
      yield* reopened.close;
    }),
);

it.effect(
  "earlier pages keep landing in a Manager's chat drawn past its first 500 rows, stay drawn as newer rows land, and a second draw reveals them before asking the server again",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"), TOP);
      const chat = yield* chatDrawn(follow);

      const span = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, at) => messageRow(`m-${from + at}`, from + at));

      yield* follow.answered({ rows: span(460, 510), next: "510" });
      yield* chat.until((rows) => rows.length === 51);

      for (let top = 459; top > 10; top -= 50) {
        const paging = yield* Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));
        const asked = yield* follow.paged({ rows: span(top - 49, top), next: "510" });
        assert.equal(asked.before, String(top + 1));
        yield* Fiber.join(paging);
      }

      yield* chat.until((rows) => rows.at(-1)?.id === "m-10");
      yield* follow.answered({ rows: [messageRow("m-511", 511)], past: "510", next: "511" });

      const drawn = yield* chat.until((rows) => rows[0]?.id === "m-511");
      assert.deepEqual([drawn.length, drawn.at(-1)?.id], [502, "m-10"]);

      const reopened = yield* chatDrawn(follow);
      yield* reopened.until((rows) => rows.length === 500);
      assert.equal(yield* follow.messages.older(POOL_INDEX.CHAT, AGENT), OLDER_PAGE.MORE);
      const revealed = yield* reopened.until((rows) => rows.at(-1)?.id === "m-10");
      assert.equal(revealed.length, 502);
      yield* follow.close;
    }),
);

it.effect(
  "a service that answers no asks still lands a chat's first rows and its earlier pages",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"), TOP);
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: [messageRow("m-20", 20)], next: "20", asksUnanswered: true });
      yield* chat.until((rows) => rows.length === 1);

      const paging = yield* Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));
      yield* follow.paged({ rows: [messageRow("m-19", 19)], next: "20", asksUnanswered: true });
      assert.equal(yield* Fiber.join(paging), OLDER_PAGE.DONE);

      const drawn = yield* chat.until((rows) => rows.length === 2);
      assert.deepEqual(
        drawn.map(({ id }) => id),
        ["m-20", "m-19"],
      );
      yield* follow.close;
    }),
);

const ICON = "00000000-0000-4000-8000-000000000001";

const ITEM_ONE: ThreadKey = { kind: THREAD_KEY.ITEM, itemId: "item-1" };

function askOf(
  id: string,
  seq: number,
  status: InboxStatus = INBOX_STATUS.OPEN,
  itemId = "item-1",
  key = "chat-m-20",
  agentId = AGENT,
): MessageRow {
  return messageRow(id, seq, {
    itemId,
    agentId: null,
    chatId: null,
    item: {
      id: itemId,
      agentId,
      key,
      title: "App icon: sign off?",
      revision: 1,
      status,
      closedReason: null,
      closedBy: null,
      settledAt: null,
      updatedAt: seq,
    },
  });
}

const standingsOf = (follow: { readonly pool: EntityPool }) =>
  Effect.flatMap(follow.pool.collection(MESSAGE), (collection) =>
    Effect.map(rowsOf(collection, ITEM_ONE), (rows) =>
      rows
        .map((row) => [
          row.id,
          row.item?.status ?? null,
          row.files.map((file) => file.attachmentId),
        ])
        .toSorted(),
    ),
  );

it.effect(
  "a chat's asks land as their item's rows with their files and standing, which the item's own thread keeps, and a whole answer drops an ask it no longer carries",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const chat = yield* scripted(file, TOP);

      const icon = {
        attachmentId: ICON,
        name: "icon.png",
        mediaType: "image/png",
        messageId: "ask-1",
        position: 0,
      };

      yield* chat.answered({
        rows: [messageRow("m-20", 20)],
        asks: [askOf("ask-1", 30), askOf("ask-2", 31)],
        files: [icon],
        next: "20",
      });
      yield* chat.sealed;
      assert.deepEqual(yield* standingsOf(chat), [
        ["ask-1", INBOX_STATUS.OPEN, [ICON]],
        ["ask-2", INBOX_STATUS.OPEN, []],
      ]);
      yield* chat.close;

      const thread = yield* scripted(file, ITEM_ONE);
      yield* thread.answered({
        rows: [{ ...askOf("ask-1", 30), item: null }],
        next: "21",
        files: [icon],
      });
      yield* thread.sealed;
      assert.deepEqual((yield* standingsOf(thread))[0], ["ask-1", INBOX_STATUS.OPEN, [ICON]]);
      yield* thread.close;

      const reopened = yield* scripted(file, TOP);
      yield* reopened.answered({
        rows: [messageRow("m-20", 20)],
        asks: [askOf("ask-2", 31)],
        next: "40",
      });
      yield* reopened.sealed;
      assert.deepEqual(yield* standingsOf(reopened), [["ask-2", INBOX_STATUS.OPEN, []]]);
      yield* reopened.close;
    }),
);

it.effect(
  "a thread drawn from the device carries the rows of the asks raised from its messages, and none of another chat's or another Manager's chat of the same id",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const told = yield* Queue.unbounded<readonly PooledMessage[]>();

      yield* Effect.forkChild(
        follow.messages.drawnThread({ agentId: AGENT, root: "chat-m-20" }, (rows) =>
          Queue.offerUnsafe(told, rows),
        ),
      );

      const answer = messageRow("answer-1", 32, { itemId: "item-1", agentId: null, chatId: null });

      yield* follow.answered({
        rows: [messageRow("m-20", 20), messageRow("m-21", 21, { threadRoot: "chat-m-20" })],
        asks: [
          askOf("ask-1", 30),
          answer,
          askOf("ask-2", 33, INBOX_STATUS.OPEN, "item-2", "chat-m-99"),
          askOf("ask-3", 34, INBOX_STATUS.OPEN, "item-3", "chat-m-20", "manager-b"),
        ],
        next: "21",
      });

      const drawn = (): Effect.Effect<readonly string[]> =>
        Effect.flatMap(Queue.take(told), (rows) =>
          rows.some((row) => row.agentId === null)
            ? Effect.succeed(rows.map((row) => row.id).toSorted())
            : drawn(),
        );

      assert.deepEqual(yield* drawn(), ["answer-1", "ask-1", "m-20", "m-21"]);
      yield* follow.close;
    }),
);

it.effect(
  "a thread drawn from the device carries an ask kept on its own chat row once, beside its answer",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const told = yield* Queue.unbounded<readonly PooledMessage[]>();

      yield* Effect.forkChild(
        follow.messages.drawnThread({ agentId: AGENT, root: "chat-m-20" }, (rows) =>
          Queue.offerUnsafe(told, rows),
        ),
      );

      const asked = {
        ...askOf("m-21", 21, INBOX_STATUS.OPEN, "item-1", "chat-m-21"),
        agentId: AGENT,
        chatId: "chat-m-21",
        threadRoot: "chat-m-20",
      };

      const answer = messageRow("answer-1", 32, { itemId: "item-1", agentId: null, chatId: null });

      yield* follow.answered({
        rows: [
          messageRow("m-20", 20),
          messageRow("m-21", 21, { itemId: "item-1", threadRoot: "chat-m-20" }),
        ],
        asks: [asked, answer],
        next: "21",
      });

      const drawn = (): Effect.Effect<readonly string[]> =>
        Effect.flatMap(Queue.take(told), (rows) =>
          rows.some((row) => row.agentId === null)
            ? Effect.succeed(rows.map((row) => row.id).toSorted())
            : drawn(),
        );

      assert.deepEqual(yield* drawn(), ["answer-1", "m-20", "m-21"]);
      yield* follow.close;
    }),
);

it.effect(
  "an ask answered in a thread keeps its item when the Manager threads read lays the thread's rows over it",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"), {
        kind: THREAD_KEY.CHAT,
        agentId: AGENT,
        root: "chat-m-20",
      });

      const root = messageRow("m-20", 20);
      const row = messageRow("m-21", 21, { itemId: "item-1", threadRoot: "chat-m-20" });
      const { item = null } = askOf("m-21", 21, INBOX_STATUS.ANSWERED, "item-1", "chat-m-21");

      yield* follow.answered({ rows: [root, row], asks: [{ ...row, item }], next: "21" });
      yield* follow.sealed;

      yield* follow.messages.lay({
        messages: [
          root,
          row,
          messageRow("answer-1", 22, { itemId: "item-1", threadRoot: "chat-m-20" }),
        ],
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      });

      assert.deepEqual(yield* standingsOf(follow), [
        ["answer-1", null, []],
        ["m-21", INBOX_STATUS.ANSWERED, []],
      ]);
      yield* follow.close;
    }),
);

it.effect("an earlier page gives an ask the device keeps without its item that item", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"), TOP);
    const row = messageRow("m-19", 19, { itemId: "item-1" });
    const { item = null } = askOf("m-19", 19, INBOX_STATUS.ANSWERED, "item-1", "chat-m-19");

    yield* follow.messages.lay({
      messages: [row],
      files: [],
      goneMessages: [],
      goneFiles: [],
      at: undefined,
    });
    yield* follow.answered({
      rows: Array.from({ length: 51 }, (_, at) => messageRow(`m-${at + 20}`, at + 20)),
      next: "70",
    });
    yield* follow.sealed;

    const paging = yield* Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));
    yield* follow.paged({ rows: [row], asks: [{ ...row, item }], next: "70" });
    yield* Fiber.join(paging);
    assert.deepEqual(yield* standingsOf(follow), [["m-19", INBOX_STATUS.ANSWERED, []]]);
    yield* follow.close;
  }),
);

it.effect("an earlier page never lays an older copy of an ask over a newer one", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"), TOP);
    yield* follow.answered({
      rows: [messageRow("m-20", 20)],
      asks: [askOf("ask-1", 30)],
      next: "20",
    });
    yield* follow.answered({
      rows: [],
      asks: [askOf("ask-1", 30, INBOX_STATUS.CLOSED)],
      past: "20",
      next: "21",
    });
    yield* follow.sealed;

    const paging = yield* Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));
    yield* follow.paged({ rows: [messageRow("m-19", 19)], asks: [askOf("ask-1", 30)], next: "20" });
    yield* Fiber.join(paging);
    assert.deepEqual(yield* standingsOf(follow), [["ask-1", INBOX_STATUS.CLOSED, []]]);
    yield* follow.close;
  }),
);

it.effect(
  "an earlier page the server fails to answer says why rather than reading as the chat's start, and asking again reads it",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"), TOP);
      yield* follow.answered({
        rows: [messageRow("m-20", 20), messageRow("m-21", 21)],
        next: "21",
      });

      const failing = yield* Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));
      yield* follow.pageFailed;
      assert.deepEqual(yield* Fiber.join(failing), { unread: OFFLINE });

      const retried = yield* Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));
      const asked = yield* follow.paged({ rows: [messageRow("m-19", 19)], next: "21" });
      assert.equal(asked.before, "20");
      assert.equal(yield* Fiber.join(retried), OLDER_PAGE.DONE);
      yield* follow.close;
    }),
);

it.effect(
  "an earlier page that fails after newer messages landed is asked again from where the chat now stands",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"), TOP);
      yield* follow.answered({
        rows: [messageRow("m-20", 20), messageRow("m-21", 21)],
        next: "21",
      });

      const asking = yield* Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));

      yield* follow.pageFailedAfter(
        follow.answered({ rows: [messageRow("m-22", 22)], past: "21", next: "22" }),
      );

      const again = yield* follow.paged({ rows: [messageRow("m-19", 19)], next: "22" });
      assert.equal(again.before, "20");
      assert.equal(yield* Fiber.join(asking), OLDER_PAGE.DONE);
      yield* follow.close;
    }),
);

it.effect(
  "a thread the device keeps none of is read from the server by its Manager and root, and draws its root and replies once they land",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const told = yield* Queue.unbounded<AppPoolThreads>();

      const threads = yield* heldPoolThreads({
        messages: follow.messages,
        gate: () => true,
        tell: (held) => void Queue.offerUnsafe(told, held),
      });

      yield* threads.hold({ agentId: AGENT, root: "chat-root" });

      const drawn: Effect.Effect<readonly string[]> = Effect.flatMap(Queue.take(told), (held) => {
        const ids = held[AGENT]?.["chat-root"]?.rows?.map(({ id }) => id);

        return ids !== undefined && ids.length > 1 ? Effect.succeed(ids) : drawn;
      });

      const asked = yield* follow.answered({
        rows: [messageRow("root", 1), messageRow("reply", 2, { threadRoot: "chat-root" })],
        next: "10",
      });

      assert.deepEqual(asked.key, { kind: THREAD_KEY.CHAT, agentId: AGENT, root: "chat-root" });
      assert.deepEqual(yield* drawn, ["reply", "root"]);
      yield* follow.close;
    }),
);

it.effect(
  "a thread first held as its root and its newest replies reads the replies between them once it opens",
  () =>
    Effect.gen(function* () {
      const root = messageRow("root", 1);

      const replies = Array.from({ length: 90 }, (_, at) =>
        messageRow(`reply-${at + 2}`, at + 2, { threadRoot: "chat-root" }),
      );

      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));

      yield* follow.messages.lay({
        messages: [root, ...replies.slice(-3)],
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      });

      const drawn = yield* Queue.unbounded<number>();

      yield* Effect.forkChild(
        follow.messages.drawnThread({ agentId: AGENT, root: "chat-root" }, (rows) =>
          Queue.offerUnsafe(drawn, rows.length),
        ),
      );

      const until = (count: number): Effect.Effect<void> =>
        Effect.flatMap(Queue.take(drawn), (held) => (held === count ? Effect.void : until(count)));

      yield* follow.answered({ rows: [root, ...replies.slice(-51)], next: "10" });
      const page = yield* follow.paged({ rows: [root, ...replies.slice(0, 39)], next: "10" });
      assert.equal(page.before, "41");
      yield* until(91);
      yield* follow.close;
    }),
);

it.effect(
  "an old message laid on its own, by its open thread or a reply it got, is never paged from: a chat reads and draws every message between, across a restart",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const row = (seq: number) => messageRow(`m-${seq}`, seq);

      const from = (first: number, last: number) =>
        Array.from({ length: last - first + 1 }, (_, at) => row(first + at));

      const drawing = (follow: Effect.Success<ReturnType<typeof scripted>>) =>
        Effect.gen(function* () {
          const drawn = yield* Queue.unbounded<readonly number[]>();

          yield* Effect.forkChild(
            follow.messages.drawn(POOL_INDEX.CHAT, AGENT, (rows) =>
              Queue.offerUnsafe(
                drawn,
                rows.map(({ seq }) => seq),
              ),
            ),
          );

          const until = (oldest: number): Effect.Effect<readonly number[]> =>
            Effect.flatMap(Queue.take(drawn), (seqs) =>
              seqs.at(-1) === oldest ? Effect.succeed(seqs) : until(oldest),
            );

          return until;
        });

      const older = (follow: Effect.Success<ReturnType<typeof scripted>>) =>
        Effect.forkChild(follow.messages.older(POOL_INDEX.CHAT, AGENT));

      const first = yield* scripted(file);
      yield* first.messages.lay({
        messages: [row(5)],
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      });
      const until = yield* drawing(first);
      yield* first.answered({ rows: from(150, 200), next: "10" });
      yield* until(150);

      yield* Effect.forkChild(
        first.messages.drawnThread({ agentId: AGENT, root: "chat-m-20" }, () => undefined),
      );
      yield* first.answered({ rows: [row(10)], past: "10", next: "11" });
      yield* first.answered({ rows: [row(20)], next: "11" });
      yield* first.sealed;

      const page = yield* older(first);
      assert.equal((yield* first.paged({ rows: from(99, 149), next: "11" })).before, "150");
      assert.equal(yield* Fiber.join(page), OLDER_PAGE.MORE);
      assert.equal((yield* until(99)).length, 102);
      yield* first.close;

      const reopened = yield* scripted(file);
      const again = yield* drawing(reopened);
      const next = yield* older(reopened);
      assert.equal((yield* reopened.paged({ rows: from(48, 98), next: "11" })).before, "99");
      assert.equal(yield* Fiber.join(next), OLDER_PAGE.MORE);
      const last = yield* older(reopened);
      assert.equal((yield* reopened.paged({ rows: from(1, 47), next: "11" })).before, "48");
      assert.equal(yield* Fiber.join(last), OLDER_PAGE.DONE);
      assert.equal((yield* again(1)).length, 200);
      yield* reopened.close;
    }),
);

it.effect(
  "a chat's whole answer lays its threads' replies with their files, drops one deleted while away, keeps those of a thread past its window, and leaves replies be where the server sends none",
  () =>
    Effect.gen(function* () {
      const root = messageRow("root", 100);
      const reply = messageRow("reply", 101, { threadRoot: "chat-root" });
      const deleted = messageRow("deleted", 102, { threadRoot: "chat-root" });
      const broadcast = messageRow("shared", 103, { threadRoot: "chat-past", broadcast: true });

      const past = [
        messageRow("past", 1),
        messageRow("past-reply", 2, { threadRoot: "chat-past" }),
      ];

      const window = Array.from({ length: 49 }, (_, at) => messageRow(`m-${at}`, at + 10));
      const path = join(yield* folder, "pool.sqlite");

      const file = {
        attachmentId: ICON,
        name: "notes.png",
        mediaType: "image/png",
        messageId: "reply",
        position: 0,
      };

      const landed = (answer: Omit<Said, "rows" | "next">) =>
        Effect.gen(function* () {
          const follow = yield* scripted(path, TOP);
          yield* follow.answered({ rows: [root, broadcast, ...window], next: "10", ...answer });
          yield* follow.sealed;
          const rows = yield* rowsOf(yield* follow.pool.collection(MESSAGE), TOP);
          yield* follow.close;

          return rows;
        });

      const ids = (rows: readonly PooledMessage[]) =>
        rows.flatMap(({ id }) => (id.startsWith("m-") ? [] : [id])).toSorted();

      const seeded = yield* scripted(path);
      yield* seeded.messages.lay({
        messages: past,
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      });
      yield* seeded.close;

      const first = yield* landed({ replies: [reply, deleted], files: [file] });
      const every = ["deleted", "past", "past-reply", "reply", "root", "shared"];
      assert.deepEqual(ids(first), every);
      assert.deepEqual(
        first.find(({ id }) => id === "reply")?.files.map(({ attachmentId }) => attachmentId),
        [ICON],
      );

      assert.deepEqual(ids(yield* landed({ asksUnanswered: true })), every);
      assert.deepEqual(ids(yield* landed({ replies: [reply] })), [
        "past",
        "past-reply",
        "reply",
        "root",
        "shared",
      ]);
    }),
);

it.effect(
  "a followed chat draws its threads as kept before any opens, a thread opened stays kept until its own read answers, one unmoved keeps its rows' identity, and signing out clears them",
  () =>
    Effect.gen(function* () {
      const root = messageRow("root", 1);
      const quiet = messageRow("quiet", 2);
      const alone = messageRow("alone", 3);
      const reply = messageRow("reply", 4, { threadRoot: "chat-root" });
      const quietReply = messageRow("quiet-reply", 5, { threadRoot: "chat-quiet" });
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const told = yield* Queue.unbounded<AppPoolThreads>();

      const threads = yield* heldPoolThreads({
        messages: follow.messages,
        gate: () => true,
        tell: (held) => void Queue.offerUnsafe(told, held),
      });

      const rows = yield* heldPoolRows({
        accountId: () => undefined,
        pool: follow.pool,
        messages: follow.messages,
        repliesHeld: threads.repliesHeld,
        gate: () => true,
        tell: () => undefined,
      });

      const until = (
        drawn: (held: AppPoolThreads) => boolean,
      ): Effect.Effect<AppPoolThreads[string]> =>
        Effect.flatMap(Queue.take(told), (held) =>
          drawn(held) ? Effect.succeed(held[AGENT] ?? {}) : until(drawn),
        );

      const idsIn = (held: AppPoolThreads[string] | undefined, chatId: string) =>
        held?.[chatId]?.rows?.map(({ id }) => id);

      const chat = yield* Scope.make();
      yield* Scope.provide(chat)(
        rows.hold({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.CHAT, value: AGENT }),
      );
      yield* follow.answered({
        rows: [root, quiet, alone],
        replies: [reply, quietReply],
        next: "10",
      });

      const seeded = yield* until((held) => idsIn(held[AGENT], "chat-root")?.length === 2);
      assert.deepEqual(Object.keys(seeded).toSorted(), ["chat-quiet", "chat-root"]);
      assert.deepEqual(idsIn(seeded, "chat-root"), ["reply", "root"]);
      assert.equal(seeded["chat-root"]?.kept, true);

      const later = messageRow("later", 6, { threadRoot: "chat-root" });
      yield* follow.answered({ rows: [later], past: "10", next: "11" });
      const moved = yield* until((held) => idsIn(held[AGENT], "chat-root")?.length === 3);
      assert.equal(moved["chat-quiet"], seeded["chat-quiet"]);

      yield* follow.sealed;
      yield* Scope.close(chat, Exit.void);
      yield* Queue.clear(told);
      yield* threads.hold({ agentId: AGENT, root: "chat-root" });
      const opened = yield* until(() => true);
      assert.deepEqual(idsIn(opened, "chat-root"), ["later", "reply", "root"]);
      assert.equal(opened["chat-root"]?.kept, true);
      assert.deepEqual(idsIn(opened, "chat-quiet"), ["quiet-reply", "quiet"]);

      yield* follow.answered({ rows: [root, reply, later], next: "12" });
      const live = yield* until((held) => held[AGENT]?.["chat-root"]?.kept !== true);
      assert.deepEqual(idsIn(live, "chat-root"), ["later", "reply", "root"]);

      yield* Queue.clear(told);
      yield* threads.end;
      assert.deepEqual(yield* Queue.take(told), {});
      yield* follow.close;
    }),
);

it.effect("a thread opened and left goes on drawing the replies its followed chat reads", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"));

    const laid = (messages: readonly MessageRow[]) =>
      follow.messages.lay({
        messages,
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      });

    yield* laid([messageRow("root", 1), messageRow("reply", 2, { threadRoot: "chat-root" })]);
    const told = yield* Queue.unbounded<AppPoolThreads>();

    const threads = yield* heldPoolThreads({
      messages: follow.messages,
      gate: () => true,
      tell: (held) => void Queue.offerUnsafe(told, held),
    });

    const until = (count: number): Effect.Effect<void> =>
      Effect.flatMap(Queue.take(told), (held) =>
        held[AGENT]?.["chat-root"]?.rows?.length === count ? Effect.void : until(count),
      );

    yield* threads.repliesHeld(AGENT).pipe(Effect.forkChild);
    const opened = yield* Scope.make();
    yield* Scope.provide(opened)(threads.hold({ agentId: AGENT, root: "chat-root" }));
    yield* until(2);
    yield* Scope.close(opened, Exit.void);

    yield* laid([messageRow("later", 3, { threadRoot: "chat-root" })]);
    yield* until(3);
    yield* follow.close;
  }),
);

it.effect(
  "a thread in the chat's window draws its reply though a thread past the window has 100 newer ones",
  () =>
    Effect.gen(function* () {
      const past = messageRow("past", 1);
      const window = Array.from({ length: 50 }, (_, at) => messageRow(`m-${at}`, at + 2));
      const reply = messageRow("reply", 60, { threadRoot: "chat-m-0" });

      const newer = Array.from({ length: 100 }, (_, at) =>
        messageRow(`newer-${at}`, at + 100, { threadRoot: "chat-past" }),
      );

      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));

      yield* follow.messages.lay({
        messages: [past, ...window, reply, ...newer],
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      });

      const told = yield* Queue.unbounded<ReadonlyMap<string, readonly PooledMessage[]>>();

      yield* Effect.forkChild(
        follow.messages.drawnReplies(AGENT, (threads) => Queue.offerUnsafe(told, threads)),
      );

      const threads = yield* Queue.take(told);
      assert.deepEqual([...threads.keys()], ["chat-m-0"]);
      assert.deepEqual(
        threads.get("chat-m-0")?.map(({ id }) => id),
        ["reply", "m-0"],
      );
      yield* follow.close;
    }),
);

const SENT_KEY = "4f1c2b3a-5d6e-4f70-8a91-b2c3d4e5f607";

const SENT = { agentId: AGENT, clientKey: SENT_KEY, text: "Ship it" };

function chatDrawn(
  follow: Effect.Success<ReturnType<typeof scripted>>,
  index: MessagesIndex = POOL_INDEX.CHAT,
  value = AGENT,
) {
  return Effect.gen(function* () {
    const frames: (readonly PooledMessage[])[] = [];
    const told = yield* Queue.unbounded<readonly PooledMessage[]>();

    yield* Effect.forkChild(
      follow.messages.drawn(index, value, (rows) => {
        frames.push(rows);
        Queue.offerUnsafe(told, rows);
      }),
    );

    const until = (
      drawn: (rows: readonly PooledMessage[]) => boolean,
    ): Effect.Effect<readonly PooledMessage[]> =>
      Effect.flatMap(Queue.take(told), (rows) =>
        drawn(rows) ? Effect.succeed(rows) : until(drawn),
      );

    const answers = yield* Queue.unbounded<AgentChatSendAnswerView>();
    const messaged = yield* Queue.unbounded<AgentInboxMessagedView>();
    const asks = yield* Queue.unbounded<AgentInboxMessageParams>();
    const edits = yield* Queue.unbounded<ManagerChatEditAnswerView>();
    const reacts = yield* Queue.unbounded<ManagerChatReactAnswerView>();
    const pins = yield* Queue.unbounded<ManagerChatPinAnswerView>();
    const threadDeletes = yield* Queue.unbounded<ManagerChatThreadDeleteAnswerView>();
    const pressed: string[] = [];

    const press =
      <Params, Answer>(answers: Queue.Queue<Answer>, named: (params: Params) => string) =>
      (params: Params) =>
        Effect.andThen(
          Effect.sync(() => pressed.push(named(params))),
          Queue.take(answers),
        );

    const writes = messageWrites({
      pool: follow.pool,
      sendOnce: () => Queue.take(answers),
      messageOnce: (params) => Effect.andThen(Queue.offer(asks, params), Queue.take(messaged)),
      messageBeside: () => [],
      edit: press(
        edits,
        ({ messageId, text }: ManagerChatEditParams) => `edit:${messageId}:${text}`,
      ),
      react: press(
        reacts,
        ({ messageId, kind, reacted }: ManagerChatReactParams) =>
          `react:${messageId}:${kind}:${reacted}`,
      ),
      pin: press(
        pins,
        ({ messageId, pinned }: ManagerChatPinParams) => `pin:${messageId}:${pinned}`,
      ),
      deleteThread: press(
        threadDeletes,
        ({ messageId }: ManagerChatThreadDeleteParams) => `deleteThread:${messageId}`,
      ),
      sender: () => ({ userId: "member-a", name: "A member" }),
      now: () => 100,
      stood: follow.messages.stood,
    });

    return {
      frames,
      until,
      answers,
      messaged,
      asks,
      edits,
      reacts,
      pins,
      threadDeletes,
      pressed,
      writes,
    };
  });
}

const holdsSent = (rows: readonly PooledMessage[]) => rows.some(({ id }) => id === SENT_KEY);

it.effect.each([
  { name: "the read that lands it", itemId: null },
  { name: "the read that lands it as the answer to an open ask", itemId: "item-a" },
])(
  "a send draws first in the chat before its answer, and stays drawn once through the answer and $name",
  ({ itemId }) =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);

      const sending = yield* Effect.forkChild(chat.writes.sent(SENT));
      const laid = yield* chat.until(holdsSent);
      const from = chat.frames.indexOf(laid);
      assert.deepEqual(
        laid.map(({ id }) => id),
        [SENT_KEY, "three", "two", "one"],
      );

      yield* Queue.offer(chat.answers, { agent: AGENT_SUMMARY, messageId: SENT_KEY });
      yield* Fiber.join(sending);
      yield* follow.answered({ rows: OLD, next: "11" });

      const landedRow = messageRow("landed", 4, {
        itemId,
        chatId: SENT_KEY,
        clientKey: SENT_KEY,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: SENT.text,
      });

      yield* follow.answered({ rows: [landedRow], past: "11", next: "12" });
      const landed = yield* chat.until((rows) => rows.some(({ seq }) => seq === 4));

      assert.deepEqual(
        landed.map(({ id }) => id),
        ["landed", "three", "two", "one"],
      );

      assert.ok(
        chat.frames
          .slice(from)
          .every((rows) => rows.filter(({ clientKey }) => clientKey === SENT_KEY).length === 1),
      );
      yield* follow.close;
    }),
);

it.effect(
  "a reply whose row lands under the key it was sent with stays in its reopened thread",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));

      const root = messageRow("root", 1, {
        thread: { count: 1, lastAt: 2, repliers: [], asked: [] },
      });

      const first = messageRow("first", 2, { threadRoot: "chat-root" });
      const thread = { agentId: AGENT, root: "chat-root" };

      const opened = (frames: Queue.Queue<readonly PooledMessage[]>) =>
        Effect.forkChild(
          follow.messages.drawnThread(thread, (rows) => Queue.offerUnsafe(frames, rows)),
        );

      const until = (
        frames: Queue.Queue<readonly PooledMessage[]>,
        drawn: (rows: readonly PooledMessage[]) => boolean,
      ): Effect.Effect<readonly PooledMessage[]> =>
        Effect.flatMap(Queue.take(frames), (rows) =>
          drawn(rows) ? Effect.succeed(rows) : until(frames, drawn),
        );

      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: [root], next: "1" });
      yield* chat.until((rows) => rows.length === 1);
      const frames = yield* Queue.unbounded<readonly PooledMessage[]>();
      const open = yield* opened(frames);
      yield* follow.answered({ rows: [root, first], next: "1" });
      yield* until(frames, (rows) => rows.length === 2);

      yield* Queue.offer(chat.answers, { agent: AGENT_SUMMARY, messageId: SENT_KEY });
      yield* chat.writes.sent({ ...SENT, threadRoot: "chat-root" });
      yield* until(frames, holdsSent);

      const landed = messageRow(SENT_KEY, 3, {
        chatId: SENT_KEY,
        clientKey: SENT_KEY,
        threadRoot: "chat-root",
      });

      yield* follow.answered({ rows: [], past: "1", next: "2" });
      yield* follow.answered({ rows: [landed], past: "1", next: "2" });
      yield* until(frames, (rows) => rows.some(({ id, seq }) => id === SENT_KEY && seq === 3));
      yield* Fiber.interrupt(open);

      assert.deepEqual(yield* keptOf(follow, [SENT_KEY]), [SENT_KEY]);
      yield* follow.close;
    }),
);

it.effect(
  "a deleted thread leaves the chat with its replies on the press, comes back where refused, and stays gone once taken",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);
      const root = messageRow("root", 1);
      const reply = messageRow("reply", 2, { threadRoot: root.chatId });
      const other = messageRow("other", 3);
      yield* follow.answered({ rows: [root, reply, other], next: "1" });
      yield* chat.until((rows) => rows.length === 2);

      const press = chat.writes.threadDeleted({
        agentId: AGENT,
        messageId: root.chatId ?? "",
        clientKey: "delete-key",
      });

      const standing = () =>
        ["root", "reply", "other"].filter((id) => follow.pool.row(MESSAGE, id) !== undefined);

      const before = standing();
      const deleting = yield* Effect.forkChild(press);
      yield* chat.until((rows) => rows.length === 1);
      const pressed = standing();
      yield* Queue.offer(chat.threadDeletes, { failure: AGENT_CALL_FAILURE.NOT_PERMITTED });
      yield* Fiber.join(deleting);
      yield* chat.until((rows) => rows.length === 2);
      const refused = standing();
      const again = yield* Effect.forkChild(press);
      yield* chat.until((rows) => rows.length === 1);
      yield* Queue.offer(chat.threadDeletes, { deleted: true });
      yield* Fiber.join(again);

      assert.deepEqual(
        { pressed, refused, taken: standing() },
        { pressed: ["other"], refused: before, taken: ["other"] },
      );
      yield* follow.close;
    }),
);

const SLOW_STEP_MS = 5;

const SLOW_DISK_MS = 50;

it.effect("a chat with no messages is live once the service says so", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"), undefined, SLOW_STEP_MS);
    const live = yield* Deferred.make<number>();

    yield* Effect.forkChild(
      follow.messages.drawn(POOL_INDEX.CHAT, AGENT, (rows, painted = false) => {
        if (!painted) Deferred.doneUnsafe(live, Effect.succeed(rows.length));
      }),
    );
    yield* follow.answered({ rows: [], next: "1" });
    assert.equal(yield* Deferred.await(live), 0);
    yield* follow.close;
  }),
);

it.effect.each([
  { drawn: "chat", root: undefined },
  { drawn: "thread", root: "chat-root" },
])(
  "a $drawn this device never held draws its first messages before they are kept, and is live once they are read back",
  ({ root }) =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"), undefined, SLOW_STEP_MS);
      const collection = yield* follow.pool.collection(MESSAGE);

      const frames: { readonly rows: number; readonly painted: boolean; readonly kept: number }[] =
        [];

      const live = yield* Deferred.make<void>();

      const answered = (rows: readonly PooledMessage[], painted = false) => {
        frames.push({ rows: rows.length, painted, kept: collection.size });

        if (!painted && rows.length > 0) Deferred.doneUnsafe(live, Effect.void);
      };

      yield* Effect.forkChild(
        root === undefined
          ? follow.messages.drawn(POOL_INDEX.CHAT, AGENT, answered)
          : follow.messages.drawnThread({ agentId: AGENT, root }, answered),
      );
      yield* follow.answered({
        rows: [messageRow("root", 1), messageRow("reply", 2, { threadRoot: "chat-root" })],
        next: "1",
      });
      yield* Deferred.await(live);
      const first = frames.findIndex(({ rows }) => rows > 0);
      assert.deepEqual([frames[first]?.painted, frames[first]?.kept], [true, 0]);
      assert.ok(frames.slice(first).every(({ rows }) => rows > 0));
      assert.ok(frames.slice(0, first).every(({ painted }) => painted));
      yield* follow.close;
    }),
);

const idsOf = (rows: readonly PooledMessage[]) => rows.map(({ id }) => id).toSorted();

const KEPT_ROOT = messageRow("root", 1);

const KEPT_REPLY = messageRow("reply", 2, { threadRoot: "chat-root" });

const WITHDRAWN = messageRow("withdrawn", 3, { threadRoot: "chat-root" });

const KEPT_THREAD = [KEPT_ROOT, KEPT_REPLY, WITHDRAWN];

const NEW_REPLY = messageRow("new-reply", 4, { threadRoot: "chat-root" });

const OTHER_THREADS = Array.from({ length: 20 }, (_, at) =>
  messageRow(`other-${at}`, at + 10, at % 2 === 0 ? {} : { threadRoot: `chat-other-${at - 1}` }),
);

const widened = (follow: { readonly pool: EntityPool }) =>
  Effect.andThen(
    Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 0))),
    keptOf(follow, ["root"]),
  );

it.effect.each<{ readonly answer: string; readonly said: Said; readonly drawn: readonly string[] }>(
  [
    {
      answer: "whole",
      said: { rows: [...KEPT_THREAD, NEW_REPLY], next: "2" },
      drawn: ["new-reply", "reply", "root", "withdrawn"],
    },
    {
      answer: "delta",
      said: { rows: [NEW_REPLY], past: "1", next: "2" },
      drawn: ["new-reply", "reply", "root", "withdrawn"],
    },
    {
      answer: "shorter whole",
      said: { rows: [KEPT_ROOT, KEPT_REPLY, NEW_REPLY], next: "2" },
      drawn: ["new-reply", "reply", "root"],
    },
    {
      answer: "withdrawing delta",
      said: { rows: [NEW_REPLY], past: "1", next: "2", gone: ["withdrawn"] },
      drawn: ["new-reply", "reply", "root"],
    },
  ],
)(
  "a $answer answer draws over a kept thread before it is in the pool, is live once its thread's rows are, and reads no other thread",
  ({ said, drawn: ids }) =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const seeded = yield* scripted(file, TOP);
      yield* seeded.answered({ rows: [...KEPT_THREAD, ...OTHER_THREADS], next: "1" });
      yield* seeded.sealed;
      yield* seeded.close;

      const disk = new DatabaseSync(file, { readOnly: true });
      const commits = () => disk.prepare("SELECT COUNT(*) AS count FROM applied_tx").get()?.count;
      const committed = commits();

      const follow = yield* scripted(file, undefined, SLOW_STEP_MS);
      const collection = yield* follow.pool.collection(MESSAGE);
      const loaded = new Set<string>();

      collection.subscribeChanges(
        (changes) => {
          for (const { key } of changes) loaded.add(String(key));
        },
        { includeInitialState: false },
      );

      const frames: {
        readonly ids: readonly string[];
        readonly painted: boolean;
        readonly pooled: boolean;
        readonly commits: unknown;
      }[] = [];

      const kept = yield* Deferred.make<void>();
      const live = yield* Deferred.make<void>();

      yield* Effect.forkChild(
        follow.messages.drawn(POOL_INDEX.THREAD, "root", (rows, painted = false) => {
          frames.push({
            ids: idsOf(rows),
            painted,
            pooled: collection.has(NEW_REPLY.id),
            commits: commits(),
          });

          if (rows.length === KEPT_THREAD.length) Deferred.doneUnsafe(kept, Effect.void);

          if (!painted) Deferred.doneUnsafe(live, Effect.void);
        }),
      );
      yield* Deferred.await(kept);
      yield* widened(follow);
      yield* follow.answered(said);
      yield* Deferred.await(live);
      disk.close();

      const first = frames.findIndex((frame) => frame.ids.includes(NEW_REPLY.id));
      assert.deepEqual(frames[first], { ids, painted: true, pooled: false, commits: committed });
      assert.ok(frames.slice(first).every((frame) => Equal.equals(frame.ids, ids)));

      const landed = frames.find(({ painted }) => !painted);
      assert.deepEqual([landed?.ids, landed?.pooled], [ids, true]);

      if (ids.includes(WITHDRAWN.id)) assert.equal(landed?.commits, committed);

      assert.deepEqual(
        [...loaded].filter((id) => id.startsWith("other-")),
        [],
      );
      yield* follow.close;
    }),
);

it.effect(
  "a thread polls again before the disk takes its first answer, and a delta that lands meanwhile draws over it",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const seeded = yield* scripted(file, TOP);
      yield* seeded.answered({ rows: OTHER_THREADS, next: "1" });
      yield* seeded.sealed;
      yield* seeded.close;

      const disk = new DatabaseSync(file, { readOnly: true });
      const commits = () => disk.prepare("SELECT COUNT(*) AS count FROM applied_tx").get()?.count;
      const committed = commits();

      const follow = yield* scripted(file, undefined, SLOW_DISK_MS);
      const frames: { readonly ids: readonly string[]; readonly painted: boolean }[] = [];
      const live = yield* Deferred.make<void>();

      yield* Effect.forkChild(
        follow.messages.drawnThread(
          { agentId: AGENT, root: "chat-root" },
          (rows, painted = false) => {
            frames.push({ ids: idsOf(rows), painted });

            if (!painted) Deferred.doneUnsafe(live, Effect.void);
          },
        ),
      );
      yield* follow.answered({ rows: KEPT_THREAD, next: "1" });
      yield* follow.sealed;
      assert.equal(commits(), committed);

      yield* follow.said({ rows: [NEW_REPLY], past: "1", next: "2", gone: ["withdrawn"] });
      yield* Deferred.await(live);
      disk.close();

      const drawn = frames.filter(({ ids }) => ids.length > 0);
      const both = drawn.findIndex(({ ids }) => ids.includes(NEW_REPLY.id));
      assert.equal(drawn[both]?.painted, true);
      assert.ok(
        drawn.slice(0, both).every(({ ids }) => Equal.equals(ids, ["reply", "root", "withdrawn"])),
      );
      assert.ok(
        drawn.slice(both).every(({ ids }) => Equal.equals(ids, ["new-reply", "reply", "root"])),
      );
      yield* follow.close;
    }),
);

it.effect("a kept thread is live only once the asks its answer carries are drawn with it", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const seeded = yield* scripted(file, TOP);
    yield* seeded.answered({ rows: KEPT_THREAD, next: "1" });
    yield* seeded.sealed;
    yield* seeded.close;

    const follow = yield* scripted(file, undefined, SLOW_STEP_MS);
    const kept = yield* Deferred.make<void>();
    const live = yield* Deferred.make<readonly string[]>();

    yield* Effect.forkChild(
      follow.messages.drawnThread(
        { agentId: AGENT, root: "chat-root" },
        (rows, painted = false) => {
          if (rows.length === KEPT_THREAD.length) Deferred.doneUnsafe(kept, Effect.void);

          if (!painted) Deferred.doneUnsafe(live, Effect.succeed(idsOf(rows)));
        },
      ),
    );
    yield* Deferred.await(kept);
    yield* widened(follow);
    yield* follow.answered({
      rows: [NEW_REPLY],
      asks: [
        askOf("ask-1", 30, INBOX_STATUS.OPEN, "item-1", "chat-root"),
        messageRow("answer-1", 31, { itemId: "item-1", agentId: null, chatId: null }),
      ],
      past: "1",
      next: "2",
    });

    assert.deepEqual(yield* Deferred.await(live), [
      "answer-1",
      "ask-1",
      "new-reply",
      "reply",
      "root",
      "withdrawn",
    ]);
    yield* follow.close;
  }),
);

it.effect(
  "an answer drawn ahead over a kept thread keeps an edit still being sent, and replaces the local row it lands",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const thread = { agentId: AGENT, root: "chat-root" };
      const seeded = yield* scripted(file, TOP);
      yield* seeded.answered({ rows: KEPT_THREAD, next: "1" });
      yield* seeded.sealed;
      yield* seeded.close;

      const follow = yield* scripted(file, undefined, SLOW_STEP_MS);
      const chat = yield* chatDrawn(follow);
      yield* chat.until((rows) => rows.length === 1);
      const frames: (readonly PooledMessage[])[] = [];
      const told = yield* Queue.unbounded<boolean>();

      yield* Effect.forkChild(
        follow.messages.drawnThread(thread, (rows, painted = false) => {
          frames.push(rows);
          Queue.offerUnsafe(told, painted);
        }),
      );

      const until = (drawn: (rows: readonly PooledMessage[], painted: boolean) => boolean) =>
        Effect.gen(function* () {
          let painted = yield* Queue.take(told);

          while (!drawn(frames.at(-1) ?? [], painted)) painted = yield* Queue.take(told);
        });

      yield* Queue.offer(chat.answers, { agent: AGENT_SUMMARY, messageId: SENT_KEY });
      yield* chat.writes.sent({ ...SENT, threadRoot: "chat-root" });
      yield* until(holdsSent);
      yield* widened(follow);

      yield* Effect.forkChild(
        chat.writes.edited({
          agentId: AGENT,
          messageId: "chat-reply",
          clientKey: "edit-key",
          text: "edited",
        }),
      );

      const edited = (rows: readonly PooledMessage[]) =>
        rows.some(({ id, text }) => id === "reply" && text === "edited");

      yield* until(edited);
      const from = frames.length;

      const landed = messageRow("landed", 4, {
        chatId: SENT_KEY,
        clientKey: SENT_KEY,
        threadRoot: "chat-root",
      });

      const answer = { rows: [...KEPT_THREAD, landed], next: "2" };
      yield* follow.answered({ rows: [], past: "1", next: "2" });
      yield* follow.answered(answer);
      yield* until((_rows, painted) => !painted);

      const drawn = frames.slice(from);
      assert.ok(drawn.length > 0);
      assert.ok(drawn.every(edited));
      assert.ok(
        drawn.every((rows) => rows.filter((row) => row.clientKey === SENT_KEY).length === 1),
      );
      assert.deepEqual(idsOf(drawn.at(-1) ?? []), ["landed", "reply", "root", "withdrawn"]);
      yield* follow.close;
    }),
);

const PINNED_ROOT = messageRow("pinned-root", 1, { pinnedAt: 40, pinnedByName: "A member" });

const PINNED_REPLY = messageRow("pinned-reply", 2, { threadRoot: "chat-pinned-root" });

const seededPins = (rows: readonly MessageRow[]) =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const seeded = yield* scripted(file, TOP);
    yield* seeded.answered({ rows, next: "10" });
    yield* seeded.sealed;
    yield* seeded.close;

    return file;
  });

it.effect(
  "pinning a reply draws its whole thread among the pinned at once and unpinning takes it out, before any read answers",
  () =>
    Effect.gen(function* () {
      const file = yield* seededPins([
        messageRow("root", 1),
        messageRow("reply", 2, { threadRoot: "chat-root" }),
        messageRow("later", 3, { threadRoot: "chat-root" }),
        PINNED_ROOT,
      ]);

      const follow = yield* scripted(file);
      const pinned = yield* chatDrawn(follow, POOL_INDEX.PINNED);
      const before = yield* pinned.until(() => true);
      const press = { agentId: AGENT, messageId: "chat-reply" };

      yield* Effect.forkChild(pinned.writes.pinned({ ...press, pinned: true }));
      const laid = yield* pinned.until((rows) => rows.length > 1);
      yield* Queue.offer(pinned.pins, { changed: true });
      yield* Effect.forkChild(pinned.writes.pinned({ ...press, pinned: false }));
      const left = yield* pinned.until((rows) => rows.length === 1);

      assert.deepEqual([before, laid, left].map(idsOf), [
        ["pinned-root"],
        ["later", "pinned-root", "reply", "root"],
        ["pinned-root"],
      ]);
      yield* follow.close;
    }),
);

it.effect("a pin holds who pinned it and unpinning clears them, before any read answers", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
    const chat = yield* chatDrawn(follow);
    yield* follow.answered({ rows: OLD, next: "10" });
    yield* chat.until((rows) => rows.length === 3);

    const press = {
      agentId: AGENT,
      messageId: "chat-two",
      pinnedByName: "A member",
      pinnedById: "member-a",
    };

    const pinnerOf = (rows: readonly PooledMessage[]) => {
      const row = rows.find(({ id }) => id === "two");

      return { name: row?.pinnedByName, id: row?.pinnedById };
    };

    const isPinned = (rows: readonly PooledMessage[]) =>
      rows.some(({ id, pinnedAt }) => id === "two" && pinnedAt !== null);

    yield* Effect.forkChild(chat.writes.pinned({ ...press, pinned: true }));
    const laid = yield* chat.until(isPinned);
    yield* Queue.offer(chat.pins, { changed: true });
    yield* Effect.forkChild(chat.writes.pinned({ ...press, pinned: false }));
    const left = yield* chat.until((rows) => !isPinned(rows));

    assert.deepEqual([laid, left].map(pinnerOf), [
      { name: "A member", id: "member-a" },
      { name: null, id: null },
    ]);
    yield* follow.close;
  }),
);

it.effect(
  "a Manager's and a teammate's replies the chat's read lands draw in their pinned thread while the pinned read has not answered",
  () =>
    Effect.gen(function* () {
      const file = yield* seededPins([PINNED_ROOT, PINNED_REPLY]);
      const follow = yield* scripted(file, TOP);
      assert.deepEqual((yield* follow.sealed).key, TOP);
      const pinned = yield* chatDrawn(follow, POOL_INDEX.PINNED);
      yield* pinned.until((rows) => rows.length === 2);
      const inPinned = { threadRoot: "chat-pinned-root" };

      yield* follow.said({
        rows: [
          messageRow("from-manager", 3, inPinned),
          messageRow("from-teammate", 4, {
            ...inPinned,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: "member-b",
          }),
        ],
        past: "10",
        next: "12",
      });
      const drawn = yield* pinned.until((rows) => rows.length > 2);

      assert.deepEqual(idsOf(drawn), [
        "from-manager",
        "from-teammate",
        "pinned-reply",
        "pinned-root",
      ]);
      yield* follow.close;
    }),
);

it.effect(
  "a pinned read's whole answer unpins a thread it no longer carries and keeps its messages on the device",
  () =>
    Effect.gen(function* () {
      const file = yield* seededPins([PINNED_ROOT, messageRow("stale", 5, { pinnedAt: 50 })]);
      const follow = yield* scripted(file);
      const pinned = yield* chatDrawn(follow, POOL_INDEX.PINNED);
      yield* pinned.until((rows) => rows.length === 2);

      yield* follow.answered({ rows: [PINNED_ROOT], next: "12" });
      const drawn = yield* pinned.until((rows) => rows.length === 1);

      assert.deepEqual(
        { drawn: idsOf(drawn), kept: yield* keptOf(follow, ["stale"]) },
        { drawn: ["pinned-root"], kept: ["stale"] },
      );
      yield* follow.close;
    }),
);

it.effect("a Manager this device never synced draws no pins until its first answer lands", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
    const pinned = yield* chatDrawn(follow, POOL_INDEX.PINNED);
    yield* follow.sealed;
    const before = pinned.frames.length;
    yield* follow.said({ rows: [], next: "10" });

    assert.deepEqual([before, yield* pinned.until(() => true)], [0, []]);
    yield* follow.close;
  }),
);

const WINDOW_ROWS = Array.from({ length: 60 }, (_, at) => messageRow(`w${at + 1}`, at + 1));

const WINDOW_SHOWN = Array.from({ length: 51 }, (_, at) => `w${60 - at}`);

const reactedOn = (rows: readonly PooledMessage[], id: string) =>
  rows.find((row) => row.id === id)?.reactionKinds.includes("thumbsup") === true;

it.effect.each([
  { name: "a send draws at its head", reaction: undefined },
  { name: "a reaction on a row mid-window draws it in its place", reaction: "w30" },
])("into a full chat window, $name, every row drawn once in order", ({ reaction }) =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
    const chat = yield* chatDrawn(follow);
    yield* follow.answered({ rows: WINDOW_ROWS, next: "10" });
    yield* chat.until((rows) => rows.length === WINDOW_SHOWN.length);

    if (reaction !== undefined) {
      yield* Effect.forkChild(
        chat.writes.reacted({
          agentId: AGENT,
          messageId: `chat-${reaction}`,
          kind: "thumbsup",
          reacted: true,
          emoji: "👍",
        }),
      );
    }

    if (reaction === "w30") yield* chat.until((rows) => reactedOn(rows, "w30"));
    yield* Effect.forkChild(chat.writes.sent(SENT));
    const laid = yield* chat.until(holdsSent);

    assert.deepEqual(
      {
        ids: laid.map(({ id }) => id),
        reacted: laid.filter((row) => row.reactionKinds.includes("thumbsup")).length,
      },
      { ids: [SENT_KEY, ...WINDOW_SHOWN], reacted: reaction === "w30" ? 1 : 0 },
    );
    yield* follow.close;
  }),
);

it.effect(
  "a send the service never answered waits in the outbox still drawn sending, and its resend lands it as one row",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);

      yield* Queue.offer(chat.answers, UNANSWERED);

      const sending = yield* Effect.forkChild(chat.writes.sent(SENT));
      const laid = yield* chat.until(holdsSent);
      const from = chat.frames.indexOf(laid);
      yield* Effect.yieldNow;
      assert.equal(follow.pool.queued().length, 1);

      const answer = { agent: AGENT_SUMMARY, messageId: SENT_KEY };
      yield* Queue.offer(chat.answers, answer);
      yield* follow.pool.resend;
      assert.deepEqual(yield* Fiber.join(sending), answer);

      assert.deepEqual(
        chat.frames.at(-1)?.map(({ id }) => id),
        [SENT_KEY, "three", "two", "one"],
      );
      assert.ok(
        chat.frames
          .slice(from)
          .every((rows) =>
            rows.some(({ id, refused }) => id === SENT_KEY && refused === undefined),
          ),
      );
      assert.equal(follow.pool.queued().length, 0);
      yield* follow.close;
    }),
);

it.effect(
  "a send refused over a token the phone could not renew waits in the outbox, and goes out ahead of a later one",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);

      const refused = {
        failure: AGENT_CALL_FAILURE.UNANSWERED,
        cause: hostedFailureFacts(new HostedRefused({ refusal: HOSTED_API_ERROR.INVALID_TOKEN })),
      };

      yield* Queue.offer(chat.answers, refused);
      const first = yield* Effect.forkChild(chat.writes.sent(SENT));
      yield* chat.until(holdsSent);
      yield* Effect.yieldNow;

      const later = yield* Effect.forkChild(
        chat.writes.sent({ ...SENT, clientKey: REPLY_KEY, text: "And tell me" }),
      );

      const drawn = yield* chat.until((rows) => rows.some(({ id }) => id === REPLY_KEY));
      yield* Effect.yieldNow;
      assert.ok(drawn.every((row) => row.refused === undefined));
      assert.equal(follow.pool.queued().length, 2);

      const answerOf = (messageId: string) => ({ agent: AGENT_SUMMARY, messageId });
      yield* Queue.offerAll(chat.answers, [answerOf(SENT_KEY), answerOf(REPLY_KEY)]);
      yield* follow.pool.resend;
      assert.deepEqual(yield* Fiber.join(first), answerOf(SENT_KEY));
      assert.deepEqual(yield* Fiber.join(later), answerOf(REPLY_KEY));
      yield* follow.close;
    }),
);

it.effect(
  "a send with attachments waits in the outbox when UNANSWERED, survives a relaunch with its files, and on a refusal is kept failed with its uploaded video's reference",
  () =>
    Effect.gen(function* () {
      const file = { name: "shot.png", mediaType: "image/png", data: "AAAA" } as const;

      const video = {
        name: "recording.mp4",
        mediaType: "video/mp4",
        upload: "signed-upload",
        byteCount: 52_428_800,
      } as const;

      const before = yield* scripted(join(yield* folder, "before-attach.sqlite"));
      const first = yield* chatDrawn(before);
      yield* before.answered({ rows: OLD, next: "10" });
      yield* first.until((rows) => rows.length === 3);

      const sending = yield* Effect.forkChild(
        first.writes.sent({ ...SENT, attachments: [file, video] }),
      );

      const laid = yield* first.until(holdsSent);

      assert.deepEqual(
        laid[0]?.attachments.map(({ name }) => name),
        ["shot.png", "recording.mp4"],
      );
      assert.deepEqual(laid[0]?.uploads, [video]);

      yield* Queue.offer(first.answers, UNANSWERED);
      yield* Effect.yieldNow;
      const queued = before.pool.queued();
      assert.equal(queued.length, 1);

      const refusal = { failure: AGENT_CALL_FAILURE.NOT_PERMITTED };
      yield* Queue.offer(first.answers, refusal);
      yield* before.pool.resend;
      assert.deepEqual(yield* Fiber.join(sending), refusal);
      const kept = yield* first.until((rows) => rows[0]?.refused !== undefined);
      assert.equal(kept[0]?.id, SENT_KEY);
      assert.deepEqual(kept[0]?.uploads, [video]);
      assert.equal(before.pool.queued().length, 0);

      const after = yield* scripted(join(yield* folder, "after-attach.sqlite"));
      const relaunched = yield* chatDrawn(after);
      yield* after.answered({ rows: OLD, next: "10" });
      yield* relaunched.until((rows) => rows.length === 3);

      yield* after.pool.requeue(queued, relaunched.writes.queueable);
      const restored = yield* relaunched.until(holdsSent);
      assert.deepEqual(
        restored[0]?.attachments.map(({ name }) => name),
        ["shot.png", "recording.mp4"],
      );
      assert.deepEqual(restored[0]?.uploads, [video]);

      yield* Queue.offer(relaunched.answers, { agent: AGENT_SUMMARY, messageId: SENT_KEY });
      yield* after.pool.resend;
      assert.equal(after.pool.queued().length, 0);
      yield* after.close;
      yield* before.close;
    }),
);

it.effect(
  "an Inbox reply with attachments waits in the outbox and replays after a relaunch with its files intact",
  () =>
    Effect.gen(function* () {
      const file = { name: "note.png", mediaType: "image/png", data: "AAAA" } as const;
      const before = yield* scripted(join(yield* folder, "before-inbox-attach.sqlite"));
      const first = yield* chatDrawn(before);

      yield* Queue.offer(first.messaged, UNANSWERED);

      const reply = inboxReply(before, first);

      const sending = yield* Effect.forkChild(
        reply({
          itemId: "item-a",
          text: "See attached",
          clientKey: REPLY_KEY,
          attachments: [file],
        }),
      );

      yield* Queue.take(first.asks);
      yield* Effect.yieldNow;
      const queued = before.pool.queued();
      assert.equal(queued.length, 1);

      const after = yield* scripted(join(yield* folder, "after-inbox-attach.sqlite"));
      const relaunched = yield* chatDrawn(after);
      yield* after.pool.requeue(queued, relaunched.writes.queueable);

      yield* Queue.offer(relaunched.messaged, {
        item: { ...ITEM, touched: 2 },
        txid: "tx-1",
      });
      yield* after.pool.resend;
      const replayed = yield* Queue.take(relaunched.asks);
      assert.equal(replayed.clientKey, REPLY_KEY);
      assert.deepEqual(replayed.attachments, [file]);
      assert.equal(after.pool.queued().length, 0);

      yield* Fiber.interrupt(sending);
      yield* after.close;
      yield* before.close;
    }),
);

it.effect(
  "a queued retry of a refused send, restored where that row is gone, still draws the send as sending",
  () =>
    Effect.gen(function* () {
      const before = yield* scripted(join(yield* folder, "before.sqlite"));
      const first = yield* chatDrawn(before);
      yield* before.answered({ rows: OLD, next: "10" });
      yield* first.until((rows) => rows.length === 3);

      yield* Queue.offer(first.answers, { failure: AGENT_CALL_FAILURE.NOT_PERMITTED });
      yield* first.writes.sent(SENT);
      yield* first.until((rows) => rows[0]?.refused !== undefined);

      yield* Queue.offer(first.answers, UNANSWERED);
      yield* Effect.forkChild(first.writes.sent({ ...SENT, retry: true }));
      yield* first.until((rows) => rows[0]?.id === SENT_KEY && rows[0].refused === undefined);
      yield* Effect.yieldNow;
      const queued = before.pool.queued();
      assert.equal(queued.length, 1);

      const after = yield* scripted(join(yield* folder, "after.sqlite"));
      const relaunched = yield* chatDrawn(after);
      yield* after.answered({ rows: OLD, next: "10" });
      yield* relaunched.until((rows) => rows.length === 3);

      yield* after.pool.requeue(queued, relaunched.writes.queueable);

      const restored = yield* relaunched.until(holdsSent);
      assert.deepEqual(
        restored.map(({ id, refused }) => [id, refused?.failure]),
        [
          [SENT_KEY, undefined],
          ["three", undefined],
          ["two", undefined],
          ["one", undefined],
        ],
      );
      yield* after.close;
      yield* before.close;
    }),
);

it.effect(
  "an edit and a reaction the service never answered wait in the outbox drawn, and after a relaunch each is sent once, in order, still drawn where the service already held the edit",
  () =>
    Effect.gen(function* () {
      const before = yield* scripted(join(yield* folder, "before.sqlite"));
      const first = yield* chatDrawn(before);
      yield* before.answered({ rows: OLD, next: "10" });
      yield* first.until((rows) => rows.length === 3);

      yield* Queue.offer(first.edits, UNANSWERED);
      yield* Effect.forkChild(
        first.writes.edited({
          agentId: AGENT,
          messageId: "chat-two",
          text: "Ship it today",
          clientKey: "edit-1",
        }),
      );
      yield* first.until((rows) => rows.some(({ text }) => text === "Ship it today"));

      yield* Effect.forkChild(
        first.writes.reacted({
          agentId: AGENT,
          messageId: "chat-two",
          kind: "thumbsup",
          reacted: true,
          emoji: "👍",
        }),
      );

      const pressed = yield* first.until((rows) =>
        rows.some(({ id, reactionKinds }) => id === "two" && reactionKinds.includes("thumbsup")),
      );

      assert.equal(pressed.find(({ id }) => id === "two")?.text, "Ship it today");
      yield* Effect.yieldNow;
      const queued = before.pool.queued();
      assert.equal(queued.length, 2);

      const after = yield* scripted(join(yield* folder, "after.sqlite"));
      const relaunched = yield* chatDrawn(after);
      yield* after.answered({ rows: OLD, next: "10" });
      yield* relaunched.until((rows) => rows.length === 3);
      yield* after.pool.requeue(queued, relaunched.writes.queueable);

      const restored = yield* relaunched.until((rows) =>
        rows.some(
          ({ id, text, reactionKinds }) =>
            id === "two" && text === "Ship it today" && reactionKinds.includes("thumbsup"),
        ),
      );

      assert.ok(restored.length === 3);

      yield* Queue.offer(relaunched.edits, { changed: false });
      yield* Queue.offer(relaunched.reacts, { changed: true });
      yield* after.pool.resend;
      yield* Effect.yieldNow;

      assert.deepEqual(relaunched.pressed, [
        "edit:chat-two:Ship it today",
        "react:chat-two:thumbsup:true",
      ]);
      assert.equal(after.pool.queued().length, 0);
      assert.equal(relaunched.frames.at(-1)?.find(({ id }) => id === "two")?.text, "Ship it today");
      yield* after.close;
      yield* before.close;
    }),
);

it.effect(
  "edits queued for one message go out as the last, a reaction taken back while queued goes out once as its last state, and a reaction of another kind goes out on its own",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);

      const edit = (text: string, clientKey: string) =>
        Effect.forkChild(
          chat.writes.edited({ agentId: AGENT, messageId: "chat-two", text, clientKey }),
        );

      const react = (kind: string, reacted: boolean) =>
        Effect.forkChild(
          chat.writes.reacted({ agentId: AGENT, messageId: "chat-two", kind, reacted }),
        );

      yield* Queue.offer(chat.edits, UNANSWERED);
      yield* edit("Ship it today", "edit-1");
      yield* chat.until((rows) => rows.some(({ text }) => text === "Ship it today"));
      yield* edit("Ship it tomorrow", "edit-2");
      yield* chat.until((rows) => rows.some(({ text }) => text === "Ship it tomorrow"));
      yield* react("thumbsup", true);
      yield* chat.until((rows) =>
        rows.some(({ reactionKinds }) => reactionKinds.includes("thumbsup")),
      );
      yield* react("thumbsup", false);

      const drawn = yield* chat.until((rows) =>
        rows.some(({ id, reactionKinds }) => id === "two" && !reactionKinds.includes("thumbsup")),
      );

      assert.equal(drawn.find(({ id }) => id === "two")?.text, "Ship it tomorrow");
      yield* react("heart", true);
      yield* chat.until((rows) =>
        rows.some(({ reactionKinds }) => reactionKinds.includes("heart")),
      );
      assert.equal(follow.pool.queued().length, 3);

      yield* Queue.offer(chat.edits, { changed: true });
      yield* Queue.offer(chat.reacts, { changed: false });
      yield* Queue.offer(chat.reacts, { changed: true });
      yield* follow.pool.resend;

      assert.deepEqual(chat.pressed, [
        "edit:chat-two:Ship it today",
        "edit:chat-two:Ship it tomorrow",
        "react:chat-two:thumbsup:false",
        "react:chat-two:heart:true",
      ]);
      assert.equal(follow.pool.queued().length, 0);
      yield* follow.close;
    }),
);

it.effect("a press on a message the pool does not hold yet still waits in the outbox", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
    const chat = yield* chatDrawn(follow);
    yield* follow.answered({ rows: OLD, next: "10" });
    yield* chat.until((rows) => rows.length === 3);

    yield* Queue.offer(chat.pins, UNANSWERED);

    yield* Effect.forkChild(
      chat.writes.pinned({ agentId: AGENT, messageId: "chat-elsewhere", pinned: true }),
    );

    yield* Effect.repeat(Effect.yieldNow, {
      until: () => follow.pool.queued().length > 0,
      times: 50,
    });

    assert.equal(follow.pool.queued().length, 1);
    yield* follow.close;
  }),
);

it("a send told again with a refusal equal to the one drawn changes no row", () => {
  const drawn: PooledMessage = {
    ...messageRow("sent", UNSEQUENCED),
    files: [],
    topLevel: true,
    refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
  };

  assert.equal(
    MESSAGE.drawn(
      { sent: { ...drawn, refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } } },
      drawn,
    ),
    undefined,
  );
});

it.effect(
  "a reply the service took leaves a thread whose newest page starts after it, and the older page draws it once in its place",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const inThread = { threadRoot: "chat-root" };
      const root = messageRow("root", 1);

      const newer = Array.from({ length: MESSAGES_PAGE + 1 }, (_, at) =>
        messageRow(`newer-${at}`, 10 + at, { ...inThread, createdAt: 1_000 + at }),
      );

      const newerFirst = newer.map(({ id }) => id).toReversed();
      yield* follow.messages.lay({
        messages: [root],
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      });

      const thread = yield* chatDrawn(follow, POOL_INDEX.THREAD, "root");
      const sending = yield* Effect.forkChild(thread.writes.sent({ ...SENT, ...inThread }));
      yield* thread.until(holdsSent);

      yield* follow.answered({ rows: [root, ...newer], next: "60" });
      yield* follow.sealed;
      yield* TestClock.adjust(Duration.seconds(1));
      const waiting = yield* thread.until((rows) => rows.length > newer.length);
      assert.equal(waiting[0]?.id, SENT_KEY);

      yield* Queue.offer(thread.answers, { agent: AGENT_SUMMARY, messageId: "chat-landed" });
      yield* Fiber.join(sending);
      const taken = yield* thread.until((rows) => !holdsSent(rows));
      assert.deepEqual(
        taken.map(({ id }) => id),
        [...newerFirst, "root"],
      );

      const landed = messageRow("landed", 5, {
        ...inThread,
        clientKey: SENT_KEY,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: SENT.text,
        createdAt: 100,
      });

      yield* follow.paged({ rows: [root, landed], next: "60" });
      const paged = yield* thread.until((rows) => rows.some(({ id }) => id === "landed"));
      assert.deepEqual(
        paged.map(({ id }) => id),
        [...newerFirst, "landed", "root"],
      );
      assert.deepEqual(yield* keptOf(follow, [SENT_KEY, "landed"]), ["landed"]);
      yield* follow.close;
    }),
);

it.effect(
  "a thread opened on a send the service has not taken draws it through an empty answer, with a reply, and then once as the row that lands",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const replyKey = "5a2d3c4b-6e7f-4081-9ba2-c3d4e5f60718";
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);
      yield* Effect.forkChild(chat.writes.sent(SENT));
      yield* chat.until(holdsSent);

      const frames = yield* Queue.unbounded<readonly PooledMessage[]>();

      const until = (
        drawn: (rows: readonly PooledMessage[]) => boolean,
      ): Effect.Effect<readonly PooledMessage[]> =>
        Effect.flatMap(Queue.take(frames), (rows) =>
          drawn(rows) ? Effect.succeed(rows) : until(drawn),
        );

      yield* Effect.forkChild(
        follow.messages.drawnThread({ agentId: AGENT, root: SENT_KEY }, (rows) =>
          Queue.offerUnsafe(frames, rows),
        ),
      );
      yield* follow.answered({ rows: [], next: "10" });
      yield* until(holdsSent);

      yield* Effect.forkChild(
        chat.writes.sent({ ...SENT, clientKey: replyKey, threadRoot: SENT_KEY }),
      );
      const replied = yield* until((rows) => rows.length === 2);
      assert.deepEqual(new Set(replied.map(({ id }) => id)), new Set([SENT_KEY, replyKey]));

      yield* Queue.offer(chat.answers, { agent: AGENT_SUMMARY, messageId: SENT_KEY });

      const landedRow = messageRow("landed", 4, {
        chatId: SENT_KEY,
        clientKey: SENT_KEY,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: SENT.text,
      });

      yield* follow.answered({ rows: [landedRow], past: "10", next: "11" });
      const landed = yield* until((rows) => rows.some(({ id }) => id === "landed"));
      assert.deepEqual(new Set(landed.map(({ id }) => id)), new Set(["landed", replyKey]));
      yield* follow.close;
    }),
);

it.effect(
  "a refused send stays drawn as refused through a whole answer, a retry draws it sending as the same row, and deleting it drops it",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);

      const refusal = { failure: AGENT_CALL_FAILURE.UNANSWERED };
      yield* Queue.offer(chat.answers, refusal);
      assert.deepEqual(yield* chat.writes.sent(SENT), refusal);

      yield* follow.answered({ rows: [...OLD, messageRow("four", 4)], next: "11" });
      const kept = yield* chat.until((rows) => rows.some(({ id }) => id === "four"));
      assert.deepEqual(
        kept.map(({ id, refused }) => [id, refused?.failure]),
        [
          [SENT_KEY, AGENT_CALL_FAILURE.UNANSWERED],
          ["four", undefined],
          ["three", undefined],
          ["two", undefined],
          ["one", undefined],
        ],
      );

      const retrying = yield* Effect.forkChild(chat.writes.sent(SENT));

      const retried = yield* chat.until(
        (rows) => rows[0]?.id === SENT_KEY && rows[0].refused === undefined,
      );

      assert.deepEqual(
        retried.map(({ id }) => id),
        [SENT_KEY, "four", "three", "two", "one"],
      );

      yield* Queue.offer(chat.answers, refusal);
      yield* Fiber.join(retrying);
      yield* chat.until((rows) => rows[0]?.refused !== undefined);

      assert.equal(yield* chat.writes.unsent({ agentId: AGENT, clientKey: SENT_KEY }), true);
      const deleted = yield* chat.until((rows) => !holdsSent(rows));
      assert.deepEqual(
        deleted.map(({ id }) => id),
        ["four", "three", "two", "one"],
      );
      yield* follow.close;
    }),
);

it.effect("a refused Inbox reply stays drawn as refused until its own item lets it go", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
    const asked = messageRow("ask", 1, { itemId: "item-a", agentId: null });
    const thread = yield* chatDrawn(follow, POOL_INDEX.ITEM, "item-a");
    yield* follow.answered({ rows: [asked], next: "10" });
    yield* thread.until((rows) => rows.length === 1);

    const answer = inboxReply(follow, thread);

    const refusal = { failure: AGENT_CALL_FAILURE.NOT_FOUND };
    yield* Queue.offer(thread.messaged, refusal);
    yield* answer({ itemId: "item-a", clientKey: SENT_KEY, text: "Ship it" });
    yield* thread.until((rows) =>
      rows.some((row) => row.id === SENT_KEY && row.refused !== undefined),
    );

    const letGo = {
      other: yield* thread.writes.inboxUnsent({ itemId: "item-b", clientKey: SENT_KEY }),
      own: yield* thread.writes.inboxUnsent({ itemId: "item-a", clientKey: SENT_KEY }),
    };

    const left = yield* thread.until((rows) => !holdsSent(rows));
    assert.deepEqual(
      { letGo, left: left.map(({ id }) => id) },
      { letGo: { other: false, own: true }, left: ["ask"] },
    );
    yield* follow.close;
  }),
);

it.effect.each([
  {
    name: "the refusal, then the written row, then its withdrawal",
    order: ["refusal", "row", "gone"],
  },
  { name: "the refusal, then the withdrawal of a row never read", order: ["refusal", "gone"] },
  {
    name: "the written row, then the refusal, then its withdrawal",
    order: ["row", "refusal", "gone"],
  },
  {
    name: "the written row, then its withdrawal, then the refusal",
    order: ["row", "gone", "refusal"],
  },
])(
  "an Inbox reply the service wrote, refused, and took back stays drawn as refused when the device hears $name",
  ({ order }) =>
    Effect.forEach(
      [SENT_KEY, "written-under-its-own-id"],
      (id) =>
        Effect.gen(function* () {
          const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
          const asked = messageRow("ask", 1, { itemId: "item-a", agentId: null });
          const thread = yield* chatDrawn(follow, POOL_INDEX.ITEM, "item-a");
          yield* follow.answered({ rows: [asked], next: "10" });
          yield* thread.until((rows) => rows.length === 1);

          const sending = yield* Effect.forkChild(
            inboxReply(
              follow,
              thread,
            )({
              itemId: "item-a",
              clientKey: SENT_KEY,
              text: "Ship it",
            }),
          );

          yield* thread.until(holdsSent);

          const written = messageRow(id, 2, {
            itemId: "item-a",
            agentId: null,
            chatId: null,
            clientKey: SENT_KEY,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            text: "Ship it",
          });

          let at = 10;

          for (const step of order) {
            if (step === "refusal") {
              yield* Queue.offer(thread.messaged, { failure: AGENT_CALL_FAILURE.NOT_FOUND });
              yield* Fiber.join(sending);
              continue;
            }

            yield* follow.answered({
              rows: step === "row" ? [written] : [],
              ...(step === "gone" ? { gone: [id] } : undefined),
              past: String(at),
              next: String(at + 1),
            });
            yield* follow.sealed;
            yield* follow.said({ rows: [], past: String(at + 1), next: String(at + 2) });
            at += 2;
          }

          yield* follow.sealed;

          assert.deepEqual(
            thread.frames.at(-1)?.map((row) => [row.id, row.seq, row.text, row.refused?.failure]),
            [
              [SENT_KEY, UNSEQUENCED, "Ship it", AGENT_CALL_FAILURE.NOT_FOUND],
              ["ask", 1, asked.text, undefined],
            ],
          );
          yield* follow.close;
        }).pipe(Effect.scoped),
      { discard: true },
    ),
);

it.effect(
  "a refused Inbox reply sent again is replaced by the row the service writes for it before it answers",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const asked = messageRow("ask", 1, { itemId: "item-a", agentId: null });
      const thread = yield* chatDrawn(follow, POOL_INDEX.ITEM, "item-a");
      yield* follow.answered({ rows: [asked], next: "10" });
      yield* thread.until((rows) => rows.length === 1);

      const reply = inboxReply(
        follow,
        thread,
      )({
        itemId: "item-a",
        clientKey: SENT_KEY,
        text: "Ship it",
      });

      yield* Queue.offer(thread.messaged, { failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* reply;
      yield* thread.until((rows) => rows.some((row) => row.refused !== undefined));

      const retrying = yield* Effect.forkChild(reply);
      yield* thread.until((rows) => rows.some(({ id, refused }) => id === SENT_KEY && !refused));

      yield* follow.answered({
        rows: [
          messageRow(SENT_KEY, 2, {
            itemId: "item-a",
            agentId: null,
            chatId: null,
            clientKey: SENT_KEY,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            text: "Ship it",
          }),
        ],
        past: "10",
        next: "11",
      });
      yield* thread.until((rows) => rows.some(({ id, seq }) => id === SENT_KEY && seq === 2));
      yield* Queue.offer(thread.messaged, { item: { ...ITEM, id: "item-a", touched: TAKEN_AT } });
      yield* Fiber.join(retrying);

      assert.deepEqual(
        thread.frames.at(-1)?.map(({ id, seq, refused }) => [id, seq, refused]),
        [
          [SENT_KEY, 2, undefined],
          ["ask", 1, undefined],
        ],
      );
      yield* follow.close;
    }).pipe(Effect.scoped),
);

const REPLY_KEY = "7d2e3f4a-6b7c-4d8e-9fa0-c1d2e3f4a5b6";

const TAKEN_KEY = "8e3f4a5b-7c8d-4e9f-a0b1-d2e3f4a5b6c7";

const TAKEN_AT = 3;

function outboxLandedOf(
  follow: Effect.Success<ReturnType<typeof scripted>>,
  answers: InboxAnswers,
) {
  return outboxLanded({
    pool: follow.pool,
    messages: follow.messages,
    answeredInto: () => answers.answeredInto("member-a"),
    moved: [answers.heard],
  });
}

function outboxOf(
  follow: Effect.Success<ReturnType<typeof scripted>>,
  answers: InboxAnswers = inboxAnswers(),
  landing = outboxLandedOf(follow, answers),
) {
  return Effect.gen(function* () {
    const told = yield* Queue.unbounded<readonly PooledMessage[]>();

    const reads = yield* heldPoolRows({
      accountId: () => "member-a",
      pool: follow.pool,
      messages: follow.messages,
      outbox: landing,
      gate: () => true,
      tell: (held) => {
        // SAFETY: what a message index draws is that kind's rows.
        const rows = held[POOL_KIND.MESSAGE]?.[POOL_INDEX.OUTBOX]?.["member-a"]?.rows as
          | readonly PooledMessage[]
          | undefined;

        if (rows !== undefined) Queue.offerUnsafe(told, rows);
      },
    });

    yield* reads.hold({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.OUTBOX, value: "member-a" });

    const until = (
      drawn: (rows: readonly PooledMessage[]) => boolean,
    ): Effect.Effect<readonly PooledMessage[]> =>
      Effect.flatMap(Queue.take(told), (rows) =>
        drawn(rows) ? Effect.succeed(rows) : until(drawn),
      );

    return until;
  });
}

it.effect(
  "the account's outbox draws every Inbox reply not yet landed, a refused one and one the service took kept on the device included, and no chat sent",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const follow = yield* scripted(file);
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);

      const refusal = { failure: AGENT_CALL_FAILURE.NOT_FOUND };
      yield* Queue.offer(chat.answers, refusal);
      yield* chat.writes.sent(SENT);

      const reply = inboxReply(follow, chat);

      yield* Queue.offer(chat.messaged, refusal);
      yield* reply({ itemId: "item-a", clientKey: REPLY_KEY, text: "Ship it" });
      yield* Queue.offer(chat.messaged, { item: { ...ITEM, touched: TAKEN_AT } });
      yield* reply({ itemId: "item-b", clientKey: TAKEN_KEY, text: "Taken" });
      yield* follow.close;

      const reopened = yield* scripted(file);
      const drawn = yield* (yield* outboxOf(reopened))(() => true);

      assert.deepEqual(
        drawn
          .map(({ id, itemId, text, refused, delivered }) => ({
            id,
            itemId,
            text,
            refused,
            delivered,
          }))
          .toSorted((one, other) => one.id.localeCompare(other.id)),
        [
          {
            id: REPLY_KEY,
            itemId: "item-a",
            text: "Ship it",
            refused: refusal,
            delivered: undefined,
          },
          { id: TAKEN_KEY, itemId: "item-b", text: "Taken", refused: undefined, delivered: true },
        ],
      );
      yield* reopened.close;
    }),
);

const LANDED_ITEM = "9f4a5b6c-8d9e-4fa0-b1c2-e3f4a5b6c7d8";

const ITEM_HOME: ThreadKey = { kind: THREAD_KEY.ITEM, itemId: LANDED_ITEM };

const OTHER_ITEM = "0b5c6d7e-9fa0-4b1c-8d2e-f3a4b5c6d7e8";

const TAKEN_ANSWER: AgentInboxMessagedView = {
  item: { ...ITEM, id: LANDED_ITEM, touched: TAKEN_AT },
};

const itemRead = {
  redraw: () => Effect.void,
  confirmation: () => undefined,
  kept: ephemeral(NOT_KEPT.HOLDER),
};

function answeredWith(
  follow: Effect.Success<ReturnType<typeof scripted>>,
  answers: InboxAnswers,
  rows: readonly PlacedInboxRow[],
) {
  return Effect.gen(function* () {
    const held = yield* follow.pool.stand(INBOX_THREAD, itemRead);
    yield* held.answer(rows);
    const collection = yield* follow.pool.collection(INBOX_THREAD);
    answers.told("member-a", collection, READ);

    return collection;
  });
}

function otherRow(touched: number): PlacedInboxRow {
  return placedRow({ ...ITEM, id: OTHER_ITEM, touched }, null);
}

interface ItemStanding {
  readonly keys: readonly string[];
  readonly touched: number;
  readonly status?: InboxStatus;
}

function itemHolding(pool: EntityPool, { keys, touched, status }: ItemStanding) {
  return Effect.flatMap(pool.stand(INBOX_THREAD, itemRead), (held) =>
    held.answer([
      placedRow(
        {
          ...ITEM,
          id: LANDED_ITEM,
          touched,
          status: status ?? INBOX_STATUS.OPEN,
          thread: keys.map((clientKey, at) => ({
            id: `0a1b2c3d-4e5f-4a6b-8c7d-${String(at).padStart(12, "0")}`,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            text: "Taken",
            clientKey,
            createdAt: at + 1,
          })),
        },
        null,
      ),
    ]),
  );
}

function itemAnswered(follow: Effect.Success<ReturnType<typeof scripted>>, said: Said) {
  return Effect.flatMap(Effect.all([follow.sealed, follow.sealed]), (seals) =>
    Effect.forEach(
      seals,
      (seal) => follow.said(seal.key.kind === THREAD_KEY.ITEM ? said : { rows: [], next: "10" }),
      { discard: true },
    ),
  );
}

const LANDED_ROW = messageRow("landed", 4, {
  itemId: LANDED_ITEM,
  agentId: null,
  chatId: null,
  clientKey: TAKEN_KEY,
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  text: "Taken",
});

const LATER_KEYS = Array.from({ length: 8 }, (_, at) => `later-${at}`);

function inboxReply(
  follow: Effect.Success<ReturnType<typeof scripted>>,
  chat: Effect.Success<ReturnType<typeof chatDrawn>>,
) {
  return chat.writes.messaged(
    declaredWrite(follow.pool, {
      kind: MESSAGE,
      keys: () => [],
      change: () => () => ({}),
      send: () => Effect.die("an Inbox message without files is sent on the queued path"),
    }),
  );
}

interface Landing {
  readonly follow: Effect.Success<ReturnType<typeof scripted>>;
  readonly answers: InboxAnswers;
}

it.effect.each([
  {
    name: "its item's row reaches the count it was taken at, the reply scrolled out of the digest's tail",
    stands: true,
    landed: ({ follow }: Landing) =>
      itemHolding(follow.pool, { keys: [TAKEN_KEY, ...LATER_KEYS], touched: TAKEN_AT + 8 }),
  },
  {
    name: "its item settles past the count it was taken at",
    stands: true,
    landed: ({ follow }: Landing) =>
      itemHolding(follow.pool, {
        keys: [],
        touched: TAKEN_AT + 1,
        status: INBOX_STATUS.CLOSED,
      }),
  },
  {
    name: "the Inbox read answers without its item",
    stands: false,
    landed: ({ follow, answers }: Landing) => answeredWith(follow, answers, []),
  },
  {
    name: "a sequenced row with its key lands in its item's home",
    stands: true,
    landed: ({ follow }: Landing) => itemAnswered(follow, { rows: [LANDED_ROW], next: "10" }),
  },
])(
  "an Inbox reply the service took stays in the outbox as delivered until $name, then leaves it",
  ({ stands, landed }) =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"), ITEM_HOME);
      const answers = inboxAnswers();
      const outbox = yield* outboxOf(follow, answers);
      const chat = yield* chatDrawn(follow);

      if (stands) yield* itemHolding(follow.pool, { keys: ["another-key"], touched: 1 });

      yield* Queue.offer(chat.messaged, TAKEN_ANSWER);
      yield* inboxReply(follow, chat)({ itemId: LANDED_ITEM, clientKey: TAKEN_KEY, text: "Taken" });
      const [delivered] = yield* outbox((rows) => rows.some((row) => row.delivered === true));
      const frames: (readonly PooledMessage[])[] = [];

      yield* landed({ follow, answers });

      yield* outbox((rows) => {
        frames.push(rows);

        return rows.length === 0;
      });

      assert.deepEqual(
        {
          delivered: delivered && {
            id: delivered.id,
            itemId: delivered.itemId,
            takenAt: delivered.takenAt,
          },
          held: frames.slice(0, -1).every((rows) => rows.some(({ id }) => id === TAKEN_KEY)),
        },
        { delivered: { id: TAKEN_KEY, itemId: LANDED_ITEM, takenAt: TAKEN_AT }, held: true },
      );
      yield* follow.close;
    }).pipe(Effect.scoped),
);

it.effect(
  "a reply whose item reaches its count while the item's home is drawn leaves the outbox but stays in the home until its sequenced row replaces it",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const outbox = yield* outboxOf(follow);
      const pane = yield* chatDrawn(follow, POOL_INDEX.ITEM, LANDED_ITEM);
      yield* follow.answered({ rows: [], next: "10" });
      yield* itemHolding(follow.pool, { keys: ["another-key"], touched: 1 });

      yield* Queue.offer(pane.messaged, TAKEN_ANSWER);
      yield* inboxReply(follow, pane)({ itemId: LANDED_ITEM, clientKey: TAKEN_KEY, text: "Taken" });
      yield* outbox((rows) => rows.some((row) => row.delivered === true));
      const from = pane.frames.length;

      yield* itemHolding(follow.pool, { keys: ["another-key", TAKEN_KEY], touched: TAKEN_AT });
      yield* outbox((rows) => rows.length === 0);
      const kept = yield* keptOf(follow, [TAKEN_KEY]);

      yield* follow.answered({ rows: [LANDED_ROW], next: "11" });
      const landed = yield* pane.until((rows) => rows.some(({ seq }) => seq === 4));

      assert.deepEqual(
        {
          kept: [...kept],
          landed: landed.map(({ id }) => id),
          shown: pane.frames
            .slice(from)
            .every((rows) => rows.filter(({ clientKey }) => clientKey === TAKEN_KEY).length === 1),
        },
        { kept: [TAKEN_KEY], landed: ["landed"], shown: true },
      );
      yield* follow.close;
    }).pipe(Effect.scoped),
);

const relievedRows = Effect.flatMap(
  Effect.acquireRelease(
    Effect.flatMap(folder, (directory) => poolOn(join(directory, "relieved.sqlite"))),
    (opened) => opened.close,
  ),
  ({ pool }) => Effect.all([pool.collection(INBOX_THREAD), pool.collection(INBOX_ITEM)]),
);

it.effect("an Inbox read's answer for one account leaves another account's answer standing", () =>
  Effect.gen(function* () {
    const answers = inboxAnswers();
    const [threads, items] = yield* relievedRows;

    answers.told("member-b", items, Symbol("other account"));
    answers.told("member-a", threads, READ);
    answers.cleared("member-a", READ);

    assert.equal(answers.answeredInto("member-b"), items);
  }).pipe(Effect.scoped),
);

it.effect("an Inbox read's ended attempt leaves the answer a newer attempt recorded", () =>
  Effect.gen(function* () {
    const answers = inboxAnswers();
    const [threads] = yield* relievedRows;
    const ended = Symbol("ended attempt");

    answers.told("member-a", threads, ended);
    answers.told("member-a", threads, Symbol("newer attempt"));
    answers.cleared("member-a", ended);

    assert.equal(answers.answeredInto("member-a"), threads);
  }).pipe(Effect.scoped),
);

it.effect(
  "a reply that left because the Inbox read answered without its item stays left once that read's attempt ends",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const answers = inboxAnswers();
      const outbox = yield* outboxOf(follow, answers);
      const pane = yield* chatDrawn(follow, POOL_INDEX.ITEM, LANDED_ITEM);
      yield* follow.answered({ rows: [], next: "10" });

      yield* Queue.offer(pane.messaged, TAKEN_ANSWER);
      yield* inboxReply(follow, pane)({ itemId: LANDED_ITEM, clientKey: TAKEN_KEY, text: "Taken" });
      yield* Queue.offer(pane.messaged, { item: { ...ITEM, id: OTHER_ITEM, touched: TAKEN_AT } });
      yield* inboxReply(follow, pane)({ itemId: OTHER_ITEM, clientKey: REPLY_KEY, text: "Kept" });
      yield* outbox((rows) => rows.length === 2);

      yield* answeredWith(follow, answers, [otherRow(1)]);
      yield* outbox((rows) => rows.length === 1);
      answers.cleared("member-a", READ);
      yield* answeredWith(follow, inboxAnswers(), [otherRow(TAKEN_AT)]);
      const drawn = yield* outbox((rows) => !rows.some(({ id }) => id === REPLY_KEY));

      assert.deepEqual(
        drawn.map(({ id }) => id),
        [],
      );
      yield* follow.close;
    }).pipe(Effect.scoped),
);

it.effect(
  "a reply the service took stays while the Inbox read last answered into rows that no longer stand",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const answers = inboxAnswers();
      const outbox = yield* outboxOf(follow, answers);
      const chat = yield* chatDrawn(follow);

      yield* Queue.offer(chat.messaged, {
        item: { ...ITEM, id: OTHER_ITEM, touched: TAKEN_AT },
      });
      yield* inboxReply(follow, chat)({ itemId: OTHER_ITEM, clientKey: REPLY_KEY, text: "Kept" });
      yield* Queue.offer(chat.messaged, TAKEN_ANSWER);
      yield* inboxReply(follow, chat)({ itemId: LANDED_ITEM, clientKey: TAKEN_KEY, text: "Taken" });
      yield* outbox((rows) => rows.length === 2);

      const [relieved] = yield* relievedRows;
      answers.told("member-a", relieved, READ);
      yield* itemHolding(follow.pool, { keys: [], touched: TAKEN_AT });
      const drawn = yield* outbox((rows) => !rows.some(({ id }) => id === TAKEN_KEY));

      assert.deepEqual(
        {
          drawn: drawn.map(({ id }) => id),
          kept: [...(yield* keptOf(follow, [REPLY_KEY]))],
        },
        { drawn: [REPLY_KEY], kept: [REPLY_KEY] },
      );
      yield* follow.close;
    }).pipe(Effect.scoped),
);

it.effect(
  "an outbox followed again does not draw a reply that already left it while its item's home is drawn",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const answers = inboxAnswers();
      const landing = outboxLandedOf(follow, answers);
      const outbox = yield* outboxOf(follow, answers, landing);
      const pane = yield* chatDrawn(follow, POOL_INDEX.ITEM, LANDED_ITEM);
      yield* follow.answered({ rows: [], next: "10" });

      yield* Queue.offer(pane.messaged, TAKEN_ANSWER);
      yield* inboxReply(follow, pane)({ itemId: LANDED_ITEM, clientKey: TAKEN_KEY, text: "Taken" });
      yield* outbox((rows) => rows.some((row) => row.delivered === true));
      yield* itemHolding(follow.pool, { keys: [], touched: TAKEN_AT });
      yield* outbox((rows) => rows.length === 0);

      const first = yield* (yield* outboxOf(follow, answers, landing))(() => true);

      assert.deepEqual(
        {
          first: first.map(({ id }) => id),
          kept: [...(yield* keptOf(follow, [TAKEN_KEY]))],
        },
        { first: [], kept: [TAKEN_KEY] },
      );
      yield* follow.close;
    }).pipe(Effect.scoped),
);

it.effect(
  "a reply the service took without its item's count leaves the device once its item's home is not drawn",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);

      yield* Queue.offer(chat.messaged, { item: { ...ITEM, id: LANDED_ITEM } });
      yield* inboxReply(follow, chat)({ itemId: LANDED_ITEM, clientKey: TAKEN_KEY, text: "Taken" });
      yield* (yield* outboxOf(follow))((rows) => rows.length === 0);

      assert.deepEqual([...(yield* keptOf(follow, [TAKEN_KEY]))], []);
      yield* follow.close;
    }).pipe(Effect.scoped),
);

it.effect.each([
  {
    name: "its synced row lands under its own id",
    seq: 4,
    meanwhile: (follow: Landing["follow"]) =>
      follow.messages.lay({
        messages: [{ ...LANDED_ROW, id: TAKEN_KEY }],
        files: [],
        goneMessages: [],
        goneFiles: [],
        at: undefined,
      }),
  },
  {
    name: "a pane opens its item",
    seq: UNSEQUENCED,
    meanwhile: (follow: Landing["follow"]) =>
      Effect.andThen(
        chatDrawn(follow, POOL_INDEX.ITEM, LANDED_ITEM),
        Effect.repeat(follow.sealed, { until: ({ key }) => key.kind === THREAD_KEY.ITEM }),
      ),
  },
])(
  "a reply the service took stays on the device when $name while the outbox waits to drop it",
  ({ seq, meanwhile }) =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const dropped = yield* Deferred.make<void>();

      const landing = outboxLanded({
        pool: follow.pool,
        messages: {
          ...follow.messages,
          dropLocals: (ids) =>
            meanwhile(follow).pipe(
              Effect.andThen(follow.messages.dropLocals(ids)),
              Effect.andThen(Deferred.succeed(dropped, undefined)),
            ),
        },
        answeredInto: () => undefined,
        moved: [],
      });

      const chat = yield* chatDrawn(follow);
      yield* outboxOf(follow, inboxAnswers(), landing);

      yield* Queue.offer(chat.messaged, { item: { ...ITEM, id: LANDED_ITEM } });
      yield* inboxReply(follow, chat)({ itemId: LANDED_ITEM, clientKey: TAKEN_KEY, text: "Taken" });
      yield* Deferred.await(dropped);

      const kept = yield* rowsOf(yield* follow.pool.collection(MESSAGE), ITEM_HOME);
      assert.deepEqual(
        kept.map((row) => [row.id, row.seq]),
        [[TAKEN_KEY, seq]],
      );
      yield* follow.close;
    }).pipe(Effect.scoped),
);

function startsOn(
  follow: Effect.Success<ReturnType<typeof scripted>>,
  answers: Queue.Queue<AgentInboxMessagedView>,
  chosen: (string | undefined)[],
) {
  return inboxStarts({
    pool: follow.pool,
    send: (request) =>
      Effect.andThen(
        Effect.sync(() => chosen.push(request.id)),
        Queue.take(answers),
      ),
    confirm: () => Effect.void,
    held: () => Effect.void,
    tell: () => undefined,
    now: () => 100,
    sender: () => ({ userId: "member-a", name: "A member" }),
    stood: follow.messages.stood,
  });
}

const START = {
  agentId: AGENT,
  text: "Split this out",
  clientKey: REPLY_KEY,
  from: { itemId: "item-a", workspaceId: "workspace-a" },
};

it.effect(
  "a thread start stands in the outbox under the item it will become, stays refused beside the item it was pressed from, and goes once the service takes it",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const outbox = yield* outboxOf(follow);
      const chosen: (string | undefined)[] = [];
      const answers = yield* Queue.unbounded<AgentInboxMessagedView>();

      const starts = startsOn(follow, answers, chosen);

      const start = {
        agentId: AGENT,
        text: "Split this out",
        clientKey: REPLY_KEY,
        from: { itemId: "item-a", workspaceId: "workspace-a", taskId: "task-a" },
      };

      const refusal = { failure: AGENT_CALL_FAILURE.NOT_PERMITTED };
      yield* Queue.offer(answers, refusal);
      yield* starts.start(start);
      const [refused] = yield* outbox((rows) => rows.some((row) => row.refused !== undefined));

      yield* Queue.offer(answers, { item: ITEM });
      yield* starts.start(start);
      yield* outbox((rows) => rows.length === 0);

      assert.deepEqual(
        {
          chosen,
          refused: refused && {
            itemId: refused.itemId,
            text: refused.text,
            startedFrom: refused.startedFrom,
            refused: refused.refused,
          },
        },
        {
          chosen: [REPLY_KEY, REPLY_KEY],
          refused: {
            itemId: REPLY_KEY,
            text: "Split this out",
            startedFrom: { itemId: "item-a", taskId: "task-a" },
            refused: refusal,
          },
        },
      );
      yield* follow.close;
    }),
);

it.effect("a thread start under a key a reply already holds leaves the reply as it stood", () =>
  Effect.gen(function* () {
    const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
    const chat = yield* chatDrawn(follow);
    const refusal = { failure: AGENT_CALL_FAILURE.NOT_FOUND };
    yield* Queue.offer(chat.messaged, refusal);

    yield* inboxReply(follow, chat)({ itemId: "item-b", clientKey: REPLY_KEY, text: "Ship it" });

    const answers = yield* Queue.unbounded<AgentInboxMessagedView>();
    yield* Queue.offer(answers, { failure: AGENT_CALL_FAILURE.NOT_PERMITTED });
    yield* startsOn(follow, answers, []).start(START);
    const held = follow.pool.row(MESSAGE, REPLY_KEY);

    assert.deepEqual(held && { itemId: held.itemId, text: held.text, refused: held.refused }, {
      itemId: "item-b",
      text: "Ship it",
      refused: refusal,
    });
    yield* follow.close;
  }),
);

it.effect(
  "an Inbox reply replayed from the queue at launch keeps its refusal with no read open",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const before = yield* scripted(file);
      const chat = yield* chatDrawn(before);

      yield* Queue.offer(chat.messaged, UNANSWERED);

      yield* Effect.forkChild(
        inboxReply(before, chat)({ itemId: "item-a", clientKey: REPLY_KEY, text: "Ship it" }),
      );

      const waiting: Effect.Effect<readonly QueuedEntry[]> = Effect.suspend(() => {
        const queued = before.pool.queued();

        return queued.length > 0
          ? Effect.succeed(queued)
          : Effect.andThen(Effect.yieldNow, waiting);
      });

      const queued = yield* waiting;
      yield* before.close;

      const after = yield* scripted(file);
      const refusal = { failure: AGENT_CALL_FAILURE.NOT_FOUND };
      const unused = () => Effect.die("only an Inbox reply is replayed here");

      const writes = messageWrites({
        pool: after.pool,
        sendOnce: unused,
        messageOnce: () => Effect.succeed(refusal),
        messageBeside: () => [],
        edit: unused,
        react: unused,
        pin: unused,
        deleteThread: unused,
        sender: () => ({ userId: "member-a", name: "A member" }),
        now: () => 100,
        stood: after.messages.stood,
      });

      yield* after.pool.requeue(queued, writes.queueable);
      yield* after.pool.resend;
      const held = after.pool.row(MESSAGE, REPLY_KEY);

      assert.deepEqual(held && { itemId: held.itemId, text: held.text, refused: held.refused }, {
        itemId: "item-a",
        text: "Ship it",
        refused: refusal,
      });
      yield* after.close;
    }),
);

it.effect(
  "a reaction draws on its message in the press's frame, and is taken back when the service refuses it",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const chat = yield* chatDrawn(follow);
      yield* follow.answered({ rows: OLD, next: "10" });
      yield* chat.until((rows) => rows.length === 3);

      const react = chat.writes.reacted;

      const press = {
        agentId: AGENT,
        messageId: "chat-two",
        kind: "thumbsup",
        reacted: true,
        emoji: "👍",
      };

      const pressing = yield* Effect.forkChild(react(press));

      const reactionsOf = (rows: readonly PooledMessage[]) => {
        const two = rows.find(({ id }) => id === "two");

        return [two?.reactionKinds, two?.reactionCounts, two?.reactionsReacted];
      };

      const laid = yield* chat.until((rows) => reactionsOf(rows)[0]?.length === 1);
      assert.deepEqual(reactionsOf(laid), [["thumbsup"], [1], [true]]);

      yield* Queue.offer(chat.reacts, { failure: AGENT_CALL_FAILURE.UNANSWERED });
      assert.deepEqual(yield* Fiber.join(pressing), { failure: AGENT_CALL_FAILURE.UNANSWERED });
      const takenBack = yield* chat.until((rows) => reactionsOf(rows)[0]?.length === 0);
      assert.deepEqual(reactionsOf(takenBack), [[], [], []]);
      yield* follow.close;
    }),
);

it.effect(
  "an answer in an Inbox item's thread draws first in that thread, under its client id, before the service answers",
  () =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const item = { itemId: "item-a", agentId: null };
      const asked = messageRow("ask", 1, item);
      const thread = yield* chatDrawn(follow, POOL_INDEX.ITEM, "item-a");
      yield* follow.answered({ rows: [asked], next: "10" });
      yield* thread.until((rows) => rows.length === 1);

      const answer = inboxReply(follow, thread);

      const answers = { ask: "ask", reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] };

      yield* Effect.forkChild(
        answer({ itemId: "item-a", clientKey: SENT_KEY, text: "Merge now", answers }),
      );

      const laid = yield* thread.until(holdsSent);

      assert.deepEqual(
        laid.map(({ id, itemId, answers }) => [id, itemId, answers?.choices]),
        [
          [SENT_KEY, "item-a", ["Merge now"]],
          ["ask", "item-a", undefined],
        ],
      );
      assert.equal("id" in (yield* Queue.take(thread.asks)), false);
      yield* follow.close;
    }),
);

const ASK_ID = "00000000-0000-4000-8000-0000000000a5";

const TAKEN_BACK_ITEM = { itemId: "item-a", agentId: null, chatId: null };

const TAKEN_BACK_ASK = messageRow(ASK_ID, 1, TAKEN_BACK_ITEM);

it.effect.each([
  { name: "a delta", dropping: { rows: [], past: "11", gone: ["landed"] } },
  { name: "a whole answer", dropping: { rows: [TAKEN_BACK_ASK] } },
])(
  "an answer the service takes back leaves its refused reply in the thread once $name drops the landed row",
  ({ dropping }) =>
    Effect.gen(function* () {
      const follow = yield* scripted(join(yield* folder, "pool.sqlite"));
      const thread = yield* chatDrawn(follow, POOL_INDEX.ITEM, "item-a");
      yield* follow.answered({ rows: [TAKEN_BACK_ASK], next: "10" });
      yield* thread.until((rows) => rows.length === 1);

      const answer = inboxReply(follow, thread);

      const answers = { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] };

      const answering = yield* Effect.forkChild(
        answer({ itemId: "item-a", clientKey: SENT_KEY, text: "Merge now", answers }),
      );

      yield* thread.until(holdsSent);
      const landed = messageRow("landed", 2, { ...TAKEN_BACK_ITEM, clientKey: SENT_KEY, answers });
      yield* follow.answered({ rows: [landed], past: "10", next: "11" });
      yield* thread.until((rows) => rows.some(({ id }) => id === "landed"));

      const refusal = {
        failure: AGENT_CALL_FAILURE.UNANSWERED,
        cause: { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: HOSTED_API_ERROR.UNAVAILABLE },
      } as const;

      yield* Queue.offer(thread.messaged, refusal);
      yield* Fiber.join(answering);
      yield* follow.answered({ ...dropping, next: "12" });
      yield* follow.sealed;

      expect(thread.frames.at(-1)?.map(({ id, refused }) => [id, refused?.failure])).toEqual([
        [SENT_KEY, AGENT_CALL_FAILURE.UNANSWERED],
        [ASK_ID, undefined],
      ]);
      yield* follow.close;
    }),
);
