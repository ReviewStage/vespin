import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { MESSAGES_PAGE, type MessageRow } from "@repo/features/messages-live";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type RowCollection, SyncTelemetry } from "@repo/sync";
import { recordingTelemetry } from "@repo/sync/testing";
import { Effect, Queue } from "effect";
import { TestClock } from "effect/testing";
import { expect, vi } from "vitest";
import type { AppState } from "./app-state.js";
import { selectMessageSlice } from "./app-state-reads.js";
import { initialAppState } from "./client/app-state-store.js";
import { HOST_ACTS } from "./contract/index.js";
import { NOT_STORED } from "./held-kept.js";
import type { HostActTable } from "./host-acts.js";
import { keptNowOf } from "./kept-now.js";
import type { KeptReadNow } from "./local-database.js";
import { MESSAGE, messagesPool } from "./messages-pool.js";
import { PAGE, pooledPages } from "./pages-kept.js";
import { POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { heldPoolRows, heldPoolThreads } from "./pool-rows-read.js";
import { TEST_RUN } from "./testing/app-state.js";
import { messageRow } from "./testing/message-row.js";
import { poolOn, type ReadsNow } from "./testing/pool-on-disk.js";

const AGENT = "manager-a";

const ROOT = "chat-root";

const CHAT = { kind: POOL_KIND.MESSAGE, index: POOL_INDEX.CHAT, value: AGENT } as const;

const THREAD = { agentId: AGENT, root: ROOT };

const folder = Effect.provide(temporaryDirectoryScoped("kept-rows-now-"), NodeFileSystem.layer);

const AT_ONCE: ReadsNow = (readNow) => readNow;

const PARKED: ReadsNow = () => () => undefined;

const REFUSED: ReadsNow = () => () => {
  throw new Error("database is locked");
};

const root = messageRow("root", 1, {
  thread: { count: 2, lastAt: 3, repliers: [], asked: [] },
});

const replies = [2, 3].map((seq) => messageRow(`reply-${seq}`, seq, { threadRoot: ROOT }));

const topLevel = Array.from({ length: MESSAGES_PAGE + 10 }, (_, at) =>
  messageRow(`top-${at}`, at + 10),
);

const elsewhere = messageRow("elsewhere", 900, { agentId: "manager-b" });

function openedOn(file: string, readsNow?: ReadsNow) {
  return Effect.gen(function* () {
    const opened = yield* poolOn(file, readsNow);

    const messages = yield* messagesPool({
      pool: opened.pool,
      seal: () => Effect.never,
    });

    yield* messages.stood;

    const laid = (rows: readonly MessageRow[], gone: readonly string[] = []) =>
      messages.lay({
        messages: rows,
        files: [],
        goneMessages: gone,
        goneFiles: [],
        at: undefined,
      });

    return { ...opened, messages, laid };
  });
}

function seeded(file: string) {
  return Effect.gen(function* () {
    const { laid, close } = yield* openedOn(file);
    yield* laid([root, ...replies, ...topLevel, elsewhere]);
    yield* close;
  });
}

function heldIn({ pool, messages }: Effect.Success<ReturnType<typeof openedOn>>) {
  return Effect.gen(function* () {
    let state: AppState = { ...initialAppState(TEST_RUN, true, []), version: 1 };
    const moves = yield* Queue.unbounded<void>();

    const states: AppState[] = [];

    const tell = (slice: Partial<AppState>) => {
      state = { ...state, ...slice };
      states.push(state);
      Queue.offerUnsafe(moves, undefined);
    };

    const gate = () => true;

    const threads = yield* heldPoolThreads({
      messages,
      gate,
      tell: (poolThread) => tell({ poolThread }),
    });

    const rows = yield* heldPoolRows({
      accountId: () => undefined,
      pool,
      messages,
      gate,
      tell: (poolRows) => tell({ poolRows }),
    });

    const until = (which: (state: AppState) => boolean): Effect.Effect<void> =>
      Effect.suspend(() =>
        which(state) ? Effect.void : Effect.andThen(Queue.take(moves), until(which)),
      );

    return { rows, threads, state: () => state, states, until };
  });
}

function sourceReads<Row extends object>(collection: RowCollection<Row, string>) {
  let reads = 0;
  collection.on("subscribers:change", () => {
    reads += 1;
  });

  return () => reads;
}

const idsOf = (rows: readonly { readonly id: string }[]) => rows.map(({ id }) => id);

const newestTop = idsOf(topLevel.toReversed().slice(0, MESSAGES_PAGE));

it.effect(
  "a chat and a thread the device holds are in the app state as their holds return, before any live query is built",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      yield* seeded(file);
      const opened = yield* openedOn(file, AT_ONCE);
      const held = yield* heldIn(opened);
      const reads = sourceReads(yield* opened.pool.collection(MESSAGE));

      yield* held.rows.hold(CHAT);
      yield* held.threads.hold(THREAD);
      const chat = selectMessageSlice({ agentId: AGENT })(held.state());
      const thread = selectMessageSlice(THREAD)(held.state());

      expect(reads()).toBe(0);
      expect({ ids: idsOf(chat.items), backfilling: chat.backfilling }).toEqual({
        ids: newestTop,
        backfilling: true,
      });
      expect({ ids: idsOf(thread.items), hasOlder: thread.hasOlder }).toEqual({
        ids: ["reply-3", "reply-2", "root"],
        hasOlder: false,
      });

      yield* held.until((state) => selectMessageSlice({ agentId: AGENT })(state).hasOlder);
      expect(idsOf(selectMessageSlice({ agentId: AGENT })(held.state()).items)).toEqual(newestTop);
      yield* opened.close;
    }),
);

it.effect.each([
  {
    name: "are drawn",
    readsNow: AT_ONCE,
    chatIds: newestTop,
    threadIds: ["reply-3", "reply-2", "root"],
  },
  { name: "are left out while the store is closed", readsNow: PARKED, chatIds: [], threadIds: [] },
])(
  "before anything is held, a chat's and a thread's kept rows $name in a frame's own copy of the state, and nothing is told",
  ({ readsNow, chatIds, threadIds }) =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      yield* seeded(file);
      const opened = yield* openedOn(file, readsNow);
      const held = yield* heldIn(opened);

      const follows: Pick<HostActTable, "POOL_ROWS_FOLLOW" | "POOL_THREAD_FOLLOW"> = {
        POOL_ROWS_FOLLOW: held.rows,
        POOL_THREAD_FOLLOW: held.threads,
      };

      // SAFETY: the two follows asked below are the only handlers this table is read for.
      const acts = {
        ...Object.fromEntries(Object.keys(HOST_ACTS).map((name) => [name, {}])),
        ...follows,
      } as HostActTable;

      const keptNow = keptNowOf(acts, yield* Effect.context<never>());
      const before = held.state();

      const frame = keptNow({ ...before, window: { fullScreen: false } }, [
        { kind: HOST_ACTS.POOL_ROWS_FOLLOW.kind, key: CHAT },
        { kind: HOST_ACTS.POOL_THREAD_FOLLOW.kind, key: THREAD },
      ]);

      expect(idsOf(selectMessageSlice({ agentId: AGENT })(frame).items)).toEqual(chatIds);
      expect(idsOf(selectMessageSlice(THREAD)(frame).items)).toEqual(threadIds);
      expect(held.state()).toBe(before);
      expect(held.states).toEqual([]);
      yield* opened.close;
    }),
);

it.effect.each([
  { name: "is closed in the background", readsNow: PARKED },
  { name: "refuses the read", readsNow: REFUSED },
])(
  "a chat still draws from the device through the async read while the store $name",
  ({ readsNow }) =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      yield* seeded(file);
      const opened = yield* openedOn(file, readsNow);
      const held = yield* heldIn(opened);

      yield* held.rows.hold(CHAT);
      expect(selectMessageSlice({ agentId: AGENT })(held.state()).items).toEqual([]);

      yield* held.until((state) => selectMessageSlice({ agentId: AGENT })(state).items.length > 0);
      expect(idsOf(selectMessageSlice({ agentId: AGENT })(held.state()).items)).toEqual(newestTop);
      yield* opened.close;
    }),
);

it.effect(
  "a chat whose live read keeps failing stays failed, and is not drawn again from the device",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      yield* seeded(file);
      const opened = yield* openedOn(file, AT_ONCE);
      const attempts = yield* Queue.unbounded<void>();

      vi.spyOn(opened.messages, "drawn").mockImplementation(() =>
        Effect.suspend(() => {
          Queue.offerUnsafe(attempts, undefined);

          return Effect.die(new Error("the live read failed"));
        }),
      );

      const held = yield* heldIn(opened);
      yield* held.rows.hold(CHAT);
      yield* held.until((state) => selectMessageSlice({ agentId: AGENT })(state).failed);
      yield* Queue.take(attempts);
      const before = held.states.length;
      yield* TestClock.adjust("1 minute");
      yield* Queue.take(attempts);

      expect(
        held.states
          .slice(before)
          .filter((state) => selectMessageSlice({ agentId: AGENT })(state).items.length > 0),
      ).toEqual([]);
      yield* opened.close;
    }),
);

it.effect("a chat already in the app state is not drawn again from the device's older rows", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    yield* seeded(file);
    let read = 0;

    const opened = yield* openedOn(file, (readNow) => (sql, parameters) => {
      read += 1;

      return readNow(sql, parameters);
    });

    const held = yield* heldIn(opened);
    yield* Effect.scoped(
      Effect.andThen(
        held.rows.hold(CHAT),
        held.until((state) => selectMessageSlice({ agentId: AGENT })(state).hasOlder),
      ),
    );
    const before = read;
    yield* held.rows.hold(CHAT);

    expect(read).toBe(before);
    yield* opened.close;
  }),
);

it.effect("rows written or deleted but not yet on disk stand over what the read finds there", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    yield* seeded(file);

    const opened = yield* openedOn(file, (readNow) => {
      const stale = new Map<string, ReturnType<KeptReadNow>>();

      return (sql, parameters) => {
        const asked = JSON.stringify([sql, parameters]);

        if (!stale.has(asked)) stale.set(asked, readNow(sql, parameters));

        return stale.get(asked);
      };
    });

    const window = { where: { agentId: AGENT, threadRoot: ROOT } };
    const newest = { ...window, newest: { by: "seq", limit: 2 } } as const;
    const now = (of: typeof window) => idsOf(opened.pool.rowsNow(MESSAGE, of) ?? []);
    expect([now(window).toSorted(), now(newest)]).toEqual([
      ["reply-2", "reply-3"],
      ["reply-3", "reply-2"],
    ]);

    yield* opened.laid(
      [
        messageRow("reply-4", 4, { threadRoot: ROOT }),
        messageRow("reply-0", 0, { threadRoot: ROOT }),
      ],
      ["reply-3"],
    );

    expect([now(window).toSorted(), now(newest)]).toEqual([
      ["reply-0", "reply-2", "reply-4"],
      ["reply-4", "reply-2"],
    ]);
    yield* opened.close;
  }),
);

it.effect(
  "each read is served by an index, in order, and one no index serves is left to the async read",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      yield* seeded(file);
      const plans: string[] = [];

      const opened = yield* openedOn(file, (readNow) => (sql, parameters) => {
        const steps = readNow(`EXPLAIN QUERY PLAN ${sql}`, parameters) ?? [];

        if (sql.startsWith("SELECT value")) plans.push(steps.map((step) => step.detail).join("; "));

        return readNow(sql, parameters);
      });

      yield* opened.messages.now({ agentId: AGENT });
      yield* opened.messages.now(THREAD);

      expect(plans).toEqual([
        expect.stringMatching(/^SEARCH \S+ USING INDEX \S+ \(<expr>=\? AND <expr>=\?\)$/),
        expect.stringMatching(/^SEARCH \S+ USING INDEX \S+ \(<expr>=\? AND <expr>=\?\)$/),
        expect.stringMatching(/^SEARCH \S+ USING INDEX \S+ \(<expr>=\? AND <expr>=\?\)$/),
      ]);
      expect(opened.pool.rowsNow(MESSAGE, { where: { text: "message root" } })).toBeUndefined();
      yield* opened.close;
    }),
);

it.effect("a task's kept pages load with no live query where the store reads at once", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const owner = { kind: PAGE_OWNER.TASK, id: "task-a" } as const;
    const page = { id: "9d3c1b7a-2e4f-4a6b-8c0d-5e7f9a1b3c2d", title: "Notes", version: 1, at: 1 };
    const before = yield* poolOn(file);
    yield* (yield* pooledPages(before.pool, NOT_STORED)).keep(owner, [page]);
    yield* before.close;

    const { pool, close } = yield* poolOn(file, AT_ONCE);
    const pages = yield* pooledPages(pool, NOT_STORED);
    const reads = sourceReads(yield* pool.collection(PAGE));
    const loaded = yield* pages.loaded(owner);

    expect({ loaded, reads: reads() }).toEqual({ loaded: [page], reads: 0 });
    yield* close;
  }),
);

it.effect(
  "a chat over a store written under another version of the rows opens without them and draws the service's answer",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      yield* seeded(file);
      const database = new DatabaseSync(file);
      database.exec("UPDATE collection_registry SET schema_version = schema_version + 1");
      database.close();

      const opened = yield* openedOn(file, AT_ONCE);
      const held = yield* heldIn(opened);
      yield* held.rows.hold(CHAT);
      expect(selectMessageSlice({ agentId: AGENT })(held.state()).items).toEqual([]);

      yield* opened.laid([root, ...topLevel]);
      yield* held.until((state) => selectMessageSlice({ agentId: AGENT })(state).items.length > 0);
      expect(idsOf(selectMessageSlice({ agentId: AGENT })(held.state()).items)).toEqual(newestTop);
      yield* opened.close;
    }),
);

it.effect("a kept read that takes over 50ms at once is reported, and a quicker one is not", () => {
  const telemetry = recordingTelemetry();
  let now = 0;
  let readMs = 0;

  return Effect.gen(function* () {
    const file = join(yield* folder, "collections.sqlite");

    const opened = yield* openedOn(file, (readNow) => (sql, parameters) => {
      now += readMs;

      return readNow(sql, parameters);
    });

    yield* Effect.acquireRelease(
      Effect.sync(() => vi.spyOn(performance, "now").mockImplementation(() => now)),
      (clock) => Effect.sync(() => clock.mockRestore()),
    );

    const read = () => opened.pool.rowsNow(MESSAGE, { where: { text: "a member's words" } });
    readMs = 50;
    read();
    expect(telemetry.of("host.delivery.slow")).toEqual([]);
    readMs = 60;
    read();
    expect(telemetry.of("host.delivery.slow")).toEqual([
      { name: "host.delivery.slow", value: 60, attributes: { phase: "read_now" } },
    ]);
  }).pipe(Effect.scoped, Effect.provideService(SyncTelemetry, telemetry.sink));
});
