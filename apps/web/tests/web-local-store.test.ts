// web-local-store.test.ts -- the tab's IndexedDB store of the account's kept reads, on fake-indexeddb: a sign-out deletes it, another account's sign-in deletes the last one's, a held read's answer loads at its version in its own account alone, and the writer tab's waiting writes are laid back after its reload, by it alone.
import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { LocalQueues } from "@repo/host/effect";
import type { KeptAnswer, KeptLoad, QueuedEntry } from "@repo/sync";
import { Effect, Exit, Scope } from "effect";
import { TestClock } from "effect/testing";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, vi } from "vitest";
import { type TabLocks, webLocalStore } from "../src/app/web-local-store";

const ACCOUNT = "user-dana";

const TASK_LIST = { read: "taskList", kind: "task", workspace: "w1" } as const;

const FIRST = { id: "t1", name: "First" };
const SECOND = { id: "t2", name: "Second" };

/** A rename waiting for the service, as the pool hands it to be kept. */
const RENAME: QueuedEntry = { name: "tasks.rename", key: "key-1", input: { taskId: "t1" } };

afterEach(() => {
  vi.restoreAllMocks();
});

/** An answer of the task list in `w1`, as `change` names it. */
const answer = (change: Partial<KeptAnswer>): KeptAnswer => ({
  ...TASK_LIST,
  upserted: [],
  deleted: [],
  held: { every: [] },
  cursor: undefined,
  ...change,
});

/** The task list answered whole as `rows`, at `syncId`. */
const wholeAnswer = (rows: readonly { readonly id: string }[], syncId: string) =>
  answer({
    upserted: rows.map((row) => ({ key: row.id, row })),
    held: { every: rows.map((row) => row.id) },
    cursor: { syncId },
  });

/** What a load of the task list answers when it kept `rows` at `syncId`. */
const keptLoad = (rows: readonly object[], syncId: string): KeptLoad => ({
  rows,
  cursor: { syncId },
});

/** Web Locks as one browser holds them across its tabs: a name held is granted to no other tab until its holder lets go. */
function browserLocks(): TabLocks {
  const held = new Set<string>();

  return {
    request: async (name, _options, granted) => {
      if (held.has(name)) return granted(null);
      held.add(name);

      try {
        return await granted({ name, mode: "exclusive" });
      } finally {
        held.delete(name);
      }
    },
  };
}

/** One browser's IndexedDB and Web Locks, which every tab opened on it shares. */
const browser = () => ({
  databases: new IDBFactory(),
  keyRange: IDBKeyRange,
  locks: browserLocks(),
});

type Browser = ReturnType<typeof browser>;

/** A tab of `on` with `account`'s store open, Dana's where none is named, until its `close`, as its page closing closes it. */
const tabOpened = (on: Browser, account = ACCOUNT) =>
  Effect.gen(function* () {
    const scope = yield* Scope.make();
    const store = yield* webLocalStore(on).open(account).pipe(Scope.provide(scope));

    if (store.held === undefined) return yield* Effect.die("the tab keeps no held reads");

    return {
      answered: store.rows.answered,
      loaded: store.rows.loaded(TASK_LIST),
      loadedOf: store.rows.loaded,
      held: store.held,
      queues: store.queues,
      close: Scope.close(scope, Exit.void),
    };
  });

/** The waiting writes `tab` lays back as it opens, none where it keeps no queues. */
const restored = (tab: { readonly queues: LocalQueues | undefined }) =>
  tab.queues === undefined ? Effect.succeed([]) : tab.queues.outbox.restored;

/** `tab`'s queues, which only the tab that writes keeps. */
const queuesOf = (tab: { readonly queues: LocalQueues | undefined }) =>
  tab.queues === undefined ? Effect.die("the tab keeps no queues") : Effect.succeed(tab.queues);

/** The names of every database `on` keeps. */
const databaseNames = (on: Browser) =>
  Effect.promise(() => on.databases.databases()).pipe(
    Effect.map((databases) => databases.flatMap(({ name }) => (name === undefined ? [] : [name]))),
  );

/** Deletes `on`'s database `name`, as an older build's sign-out deletes the rows' store alone. */
const deleted = (on: Browser, name: string) =>
  Effect.promise(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = on.databases.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      }),
  );

/** Waits until the databases `on` keeps satisfy `until`, as a delete one tab asks of another settles. */
const settled = (on: Browser, until: (names: readonly string[]) => boolean) =>
  Effect.promise(() => new Promise((resolve) => setImmediate(resolve))).pipe(
    Effect.andThen(databaseNames(on)),
    Effect.repeat({ until, times: 100 }),
  );

it.effect("deletes the account's store and its waiting writes at a sign-out", () =>
  Effect.gen(function* () {
    const on = browser();
    const tab = yield* tabOpened(on);
    yield* tab.answered(wholeAnswer([FIRST], "1"));
    yield* (yield* queuesOf(tab)).outbox.added(RENAME);
    yield* tab.close;

    yield* webLocalStore(on).forget(ACCOUNT);

    assert.deepEqual(yield* databaseNames(on), []);
    const after = yield* tabOpened(on);
    assert.equal(yield* after.loaded, undefined);
    assert.deepEqual(yield* restored(after), []);
  }),
);

it.effect("deletes every other account's store as an account signs in, and keeps its own", () =>
  Effect.gen(function* () {
    const on = browser();
    const dana = yield* tabOpened(on);
    yield* dana.answered(wholeAnswer([FIRST], "1"));
    yield* dana.close;

    // Dana's session ended with no tab open; Lee signs in on the same browser.
    const lee = yield* tabOpened(on, "user-lee");
    yield* lee.answered(wholeAnswer([SECOND], "2"));

    yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve))).pipe(
      Effect.andThen(databaseNames(on)),
      // Lee's store, its held reads' store, and its queues' are all that stand once Dana's go.
      Effect.repeat({ until: (names) => names.length === 3, times: 100 }),
    );

    assert.deepEqual(yield* lee.loaded, keptLoad([SECOND], "2"));
    assert.equal(yield* (yield* tabOpened(on)).loaded, undefined);
  }),
);

it.effect(
  "loads a held read's answer in a later tab of the same account at its version alone, and none in another account's",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const chat = { read: "managerChat", version: 2, key: "agent-1" };
      const dana = yield* tabOpened(on);
      yield* dana.held.kept(chat, '{"messages":[]}', { entries: 4, characters: 1024 });
      yield* dana.close;

      const later = yield* tabOpened(on);
      assert.equal(yield* later.held.loaded(chat), '{"messages":[]}');
      assert.equal(yield* later.held.loaded({ ...chat, version: 3 }), undefined);
      yield* later.close;

      const lee = yield* tabOpened(on, "user-lee");
      assert.equal(yield* lee.held.loaded(chat), undefined);
    }),
);

it.effect(
  "lets the held reads and the waiting writes go with the rows' store when a build that keeps none deletes it at a sign-out, whether or not a tab stands open",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const chat = { read: "managerChat", version: 1, key: "agent-1" };
      const bound = { entries: 4, characters: 1024 };

      // An older build's tab signs out while this build's tab stands open, deleting only the rows' store.
      const open = yield* tabOpened(on);
      yield* open.held.kept(chat, '{"messages":[]}', bound);
      yield* (yield* queuesOf(open)).outbox.added(RENAME);
      yield* deleted(on, "vespin.local:user-dana");
      yield* settled(on, (names) => names.length === 0);
      assert.deepEqual(yield* databaseNames(on), []);
      yield* open.close;

      // An older build's tab signs out with none of this build's open, and the account signs in again.
      const closed = yield* tabOpened(on);
      yield* closed.held.kept(chat, '{"messages":[]}', bound);
      yield* (yield* queuesOf(closed)).outbox.added(RENAME);
      yield* closed.close;
      yield* deleted(on, "vespin.local:user-dana");
      const again = yield* tabOpened(on);
      assert.equal(yield* again.held.loaded(chat), undefined);
      assert.deepEqual(yield* restored(again), []);
      yield* (yield* queuesOf(again)).outbox.added(RENAME);
      yield* again.close;

      // An older build's tab signs out, and the tab that makes the rows' store again never deletes the queues beside it, as an older build's would not.
      yield* deleted(on, "vespin.local:user-dana");
      const deleteDatabase = on.databases.deleteDatabase.bind(on.databases);

      vi.spyOn(on.databases, "deleteDatabase").mockImplementation((name) =>
        deleteDatabase(name.endsWith(":queues") ? "vespin.elsewhere" : name),
      );

      assert.deepEqual(yield* restored(yield* tabOpened(on)), []);
    }),
);

it.effect(
  "lays the writer tab's waiting writes and refused messages back after its reload, and never in a tab that reads beside it",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const refusedMessage = { agentId: "agent-1", text: "Ship it" };
      const writer = yield* tabOpened(on);
      const reader = yield* tabOpened(on);
      const kept = yield* queuesOf(writer);

      // The writer keeps a rename asked offline, twice under its key as a resend would, and an agent message the service refused.
      yield* kept.outbox.added(RENAME);
      yield* kept.outbox.added(RENAME);
      yield* kept.refused.keep([refusedMessage]);

      // A tab beside the writer keeps its writes in memory and lays none of the writer's back, so it never sends them too.
      assert.equal(reader.queues, undefined);

      // The writer reloads while the rename still waits, and its next page lays it back once, beside the reader still open.
      yield* writer.close;
      const reloaded = yield* tabOpened(on);
      const laidBack = yield* queuesOf(reloaded);
      assert.deepEqual(yield* laidBack.outbox.restored, [RENAME]);
      assert.deepEqual(yield* laidBack.refused.kept, [refusedMessage]);
      assert.deepEqual(yield* restored(yield* tabOpened(on)), []);

      // Once it is sent and stands down, no later page lays it back.
      yield* laidBack.outbox.removed(RENAME);
      yield* reloaded.close;
      yield* reader.close;
      const later = yield* tabOpened(on);
      assert.deepEqual(yield* restored(later), []);

      // A write kept more than a week before its page opens again is let go unsent, while the service still remembers its key.
      yield* (yield* queuesOf(later)).outbox.added(RENAME);
      yield* later.close;
      yield* TestClock.adjust("8 days");
      assert.deepEqual(yield* restored(yield* tabOpened(on)), []);
    }),
);

it.effect(
  "keeps nothing a tab held from before another tab let its key go, and keeps again once the tab that let it go reads it again",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const chat = { read: "managerChat", version: 1, key: "agent-1" };
      const writer = yield* tabOpened(on);
      const reader = yield* tabOpened(on);

      const bound = { entries: 4, characters: 1024 };

      yield* writer.held.kept(chat, '{"messages":[]}', bound);
      yield* reader.held.forgotten(chat);
      assert.equal(yield* writer.held.loaded(chat), undefined);

      // The writer lets go of the answer it held from before the delete, which keeps it no more.
      yield* writer.held.kept(chat, '{"messages":[]}', bound);
      assert.equal(yield* writer.held.loaded(chat), undefined);

      // The writer's own read is refused for good, then answers again once access comes back, which is kept.
      yield* writer.held.forgotten(chat);
      yield* writer.held.kept(chat, '{"messages":["again"]}', bound);
      assert.equal(yield* writer.held.loaded(chat), '{"messages":["again"]}');
    }),
);

it.effect(
  "lets go of a key's kept answer another tab outdated, and keeps the writer's next answer of it",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const chat = { read: "managerChat", version: 1, key: "agent-1" };
      const writer = yield* tabOpened(on);
      const reader = yield* tabOpened(on);
      const bound = { entries: 4, characters: 1024 };

      yield* writer.held.kept(chat, '{"messages":[]}', bound);
      // As the host lets go of it, by `forgotten` where a store outdates nothing (`heldKeptDrawnWhen`).
      yield* reader.held.outdated?.(chat) ?? reader.held.forgotten(chat);
      const outdated = yield* writer.held.loaded(chat);
      yield* writer.held.kept(chat, '{"messages":["newer"]}', bound);

      assert.deepEqual(
        { outdated, kept: yield* writer.held.loaded(chat) },
        { outdated: undefined, kept: '{"messages":["newer"]}' },
      );
    }),
);
