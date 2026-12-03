// web-local-store.test.ts -- the tab's IndexedDB store of the account's kept reads, on fake-indexeddb: a sign-out deletes it, another account's sign-in deletes the last one's, and a held read's answer loads at its version in its own account alone.
import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { KeptAnswer, KeptLoad } from "@repo/sync";
import { Effect, Exit, Scope } from "effect";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, vi } from "vitest";
import { type TabLocks, webLocalStore } from "../src/app/web-local-store";

const ACCOUNT = "user-dana";

const TASK_LIST = { read: "taskList", kind: "task", workspace: "w1" } as const;

const FIRST = { id: "t1", name: "First" };
const SECOND = { id: "t2", name: "Second" };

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
      close: Scope.close(scope, Exit.void),
    };
  });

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

it.effect("deletes the account's store at a sign-out", () =>
  Effect.gen(function* () {
    const on = browser();
    const tab = yield* tabOpened(on);
    yield* tab.answered(wholeAnswer([FIRST], "1"));
    yield* tab.close;

    yield* webLocalStore(on).forget(ACCOUNT);

    assert.deepEqual(yield* databaseNames(on), []);
    assert.equal(yield* (yield* tabOpened(on)).loaded, undefined);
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
      // Lee's store and its held reads' store are all that stand once Dana's go.
      Effect.repeat({ until: (names) => names.length === 2, times: 100 }),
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
  "lets the held reads go with the rows' store when a build that keeps none deletes it at a sign-out, whether or not a tab stands open",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const chat = { read: "managerChat", version: 1, key: "agent-1" };
      const bound = { entries: 4, characters: 1024 };

      // An older build's tab signs out while this build's tab stands open, deleting only the rows' store.
      const open = yield* tabOpened(on);
      yield* open.held.kept(chat, '{"messages":[]}', bound);
      yield* deleted(on, "vespin.local:user-dana");
      yield* settled(on, (names) => names.length === 0);
      assert.deepEqual(yield* databaseNames(on), []);
      yield* open.close;

      // An older build's tab signs out with none of this build's open, and the account signs in again.
      const closed = yield* tabOpened(on);
      yield* closed.held.kept(chat, '{"messages":[]}', bound);
      yield* closed.close;
      yield* deleted(on, "vespin.local:user-dana");
      assert.equal(yield* (yield* tabOpened(on)).held.loaded(chat), undefined);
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
