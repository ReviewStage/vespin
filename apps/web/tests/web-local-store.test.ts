import assert from "node:assert/strict";
import { access, appendFile, mkdir, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { accountDatabaseOf, accountStoreOver } from "@repo/host/account-store";
import { DEVICE_KEPT_KINDS } from "@repo/host/device-stored";
import {
  KEEPS_INBOX,
  type LocalDrafts,
  LocalStoreBackend,
  type LocalStoreBackendSeam,
} from "@repo/host/effect";
import {
  HELD_KEPT_CHARACTERS,
  HELD_KEPT_CHARACTERS_A_SWEEP,
  HELD_KEPT_CHARACTERS_EACH,
} from "@repo/host/held-kept";
import { type KeptOpening, KeptOpenings } from "@repo/host/kept-openings";
import {
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
} from "@repo/host/kept-sqlite";
import { localCopy } from "@repo/host/local-copy";
import { KEPT_KINDS } from "@repo/host/local-database";
import { nodeSqlitePrimitives } from "@repo/host/node";
import { recordingTelemetry } from "@repo/host/testing/recording-telemetry";
import {
  type AccountMemory,
  type CollectionsDisk,
  type EarlyTerms,
  earlyDisk,
  forgetWebStores,
  memoryStorage,
  type RawDisk,
  type TabLocks,
  usableOpfsDisk,
  webLocalStore,
  webStoreLayer,
} from "@repo/host/web-store";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import type { KeptAnswer, KeptLoad } from "@repo/sync";
import {
  Context,
  Deferred,
  Effect,
  ErrorReporter,
  Exit,
  Fiber,
  Layer,
  Predicate,
  Scope,
} from "effect";
import { TestClock } from "effect/testing";
import { IDBDatabase, IDBFactory, IDBIndex, IDBKeyRange } from "fake-indexeddb";
import { afterEach, vi } from "vitest";
import { KEPT_TURN, keptTurnIds, type Turn } from "./support/kept-turns";

const ACCOUNT = "user-dana";

const TASK_LIST = { read: "taskList", kind: "task", workspace: "w1" } as const;

const FIRST = { id: "t1", name: "First" };
const SECOND = { id: "t2", name: "Second" };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const answer = (change: Partial<KeptAnswer>): KeptAnswer => ({
  ...TASK_LIST,
  upserted: [],
  deleted: [],
  held: { every: [] },
  cursor: undefined,
  ...change,
});

const wholeAnswer = (rows: readonly { readonly id: string }[], syncId: string) =>
  answer({
    upserted: rows.map((row) => ({ key: row.id, row })),
    held: { every: rows.map((row) => row.id) },
    cursor: { syncId },
  });

const keptLoad = (rows: readonly object[], syncId: string): KeptLoad => ({
  rows,
  cursor: { syncId },
});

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

const browser = () => ({
  databases: new IDBFactory(),
  keyRange: IDBKeyRange,
  locks: browserLocks(),
});

type Browser = ReturnType<typeof browser>;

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
      drafts: store.drafts,
      close: Scope.close(scope, Exit.void),
    };
  });

type TabDrafts = { readonly drafts: LocalDrafts | undefined };

const restored = ({ drafts }: TabDrafts) =>
  drafts === undefined ? Effect.succeed([]) : drafts.restored;

const DRAFT = { id: "task-1", draft: "Mine.", base: "", current: "Theirs." };

const draftsOf = ({ drafts }: TabDrafts) =>
  drafts === undefined ? Effect.die("the tab keeps no drafts") : Effect.succeed(drafts);

const drafted = (tab: TabDrafts, draft = DRAFT) =>
  Effect.flatMap(draftsOf(tab), (drafts) => drafts.kept(draft.id, JSON.stringify(draft)));

const databaseNames = (on: Browser) =>
  Effect.promise(() => on.databases.databases()).pipe(
    Effect.map((databases) => databases.flatMap(({ name }) => (name === undefined ? [] : [name]))),
  );

const deleted = (on: Browser, name: string) =>
  Effect.promise(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = on.databases.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      }),
  );

const metaWritten = (on: Browser, name: string, record: { key: string; value: string }) =>
  Effect.promise(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = on.databases.open(name);

        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const transaction = database.transaction(["meta"], "readwrite");

          transaction.objectStore("meta").put(record);
          transaction.oncomplete = () => {
            database.close();
            resolve();
          };

          transaction.onerror = () => reject(transaction.error);
        };
      }),
  );

it.effect("deletes the account's store, its held reads and its drafts at a sign-out", () =>
  Effect.gen(function* () {
    const on = browser();
    const tab = yield* tabOpened(on);
    yield* tab.answered(wholeAnswer([FIRST], "1"));
    yield* drafted(tab);
    yield* tab.close;

    yield* webLocalStore(on).forget(ACCOUNT);

    assert.deepEqual(yield* databaseNames(on), []);
    const after = yield* tabOpened(on);
    assert.equal(yield* after.loaded, undefined);
    assert.deepEqual(yield* restored(after), []);
  }),
);

it.effect("restores a key answered ahead of the held rows before them after a reload", () =>
  Effect.gen(function* () {
    const on = browser();
    const tab = yield* tabOpened(on);
    const third = { id: "t3", name: "Third" };
    yield* tab.answered(wholeAnswer([FIRST], "1"));

    yield* tab.answered(
      answer({
        upserted: [SECOND, third].map((row) => ({ key: row.id, row })),
        held: { appended: [third.id], ahead: [SECOND.id] },
        cursor: { syncId: "2" },
      }),
    );

    yield* tab.close;

    assert.deepEqual(yield* (yield* tabOpened(on)).loaded, keptLoad([SECOND, FIRST, third], "2"));
  }),
);

const KEPT_WITH_INBOX = new Set([KEPT_TURN.name, ...DEVICE_KEPT_KINDS]);

const folderIn = (folder: string) => ({
  keys: async function* () {
    yield* await readdir(folder);
  },
  removeEntry: (entry: string, options: { readonly recursive: boolean }) =>
    rm(join(folder, entry), options).catch((failure: NodeJS.ErrnoException) => {
      throw failure.code === "ENOENT" ? new DOMException(entry, "NotFoundError") : failure;
    }),
  getFileHandle: async (entry: string, { create }: { readonly create: boolean }) => {
    const file = join(folder, entry);

    if (create) await appendFile(file, "");
    else
      await access(file).catch(() => {
        throw new DOMException(entry, "NotFoundError");
      });

    return { kind: "file" };
  },
  getDirectoryHandle: (name: string) => directoryIn(join(folder, name)),
});

const directoryIn = async (folder: string) => {
  await readdir(folder).catch(() => {
    throw new DOMException(folder, "NotFoundError");
  });

  return folderIn(folder);
};

const diskIn = (directory: string): CollectionsDisk => ({
  root: async () => ({ getDirectoryHandle: (name) => directoryIn(join(directory, name)) }),
  open: async (path) => {
    const file = join(directory, path);
    await mkdir(dirname(file), { recursive: true });

    return keptCollectionsOver(
      await keptSqliteStore(nodeSqlitePrimitives(file), { budgetBytes: Number.MAX_SAFE_INTEGER }),
    );
  },
  words: async (path) => {
    const file = join(directory, path);
    await mkdir(dirname(file), { recursive: true });

    return nodeSqlitePrimitives(file);
  },
});

interface RawFile {
  readonly primitives: SqlitePrimitives;
  readonly close: () => Promise<void>;
}

interface RawWatch {
  readonly held?: (path: string) => Promise<void>;
  readonly opened?: (path: string) => void;
  readonly closed?: (path: string) => void;
}

const rawDiskIn = (directory: string, watch: RawWatch = {}): RawDisk<RawFile> => ({
  root: diskIn(directory).root,
  raw: async (path) => {
    await watch.held?.(path);
    const file = join(directory, path);
    await mkdir(dirname(file), { recursive: true });
    const primitives = nodeSqlitePrimitives(file);
    watch.opened?.(path);

    return {
      primitives,
      close: async () => {
        await primitives.close();
        watch.closed?.(path);
      },
    };
  },
  collections: async ({ primitives }) =>
    keptCollectionsOver(
      await keptSqliteStore(primitives, { budgetBytes: Number.MAX_SAFE_INTEGER }),
    ),
  words: async ({ primitives }) => primitives,
  account: async ({ primitives }) =>
    accountDatabaseOf(await accountStoreOver(primitives, { budgetBytes: Number.MAX_SAFE_INTEGER })),
});

const FREE: EarlyTerms = { free: () => Promise.resolve(true), expire: () => undefined };

const DANA_PATHS = ["vc/user-dana/c.sqlite", "vc/user-dana/w.sqlite"];

const memoryOf = () => {
  const items = new Map<string, string>();

  const memory: AccountMemory = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };

  return { items, memory };
};

const SAID = { messageId: "message-1", threadId: "thread-1", words: "ship it" };

const keptSaying = (store: LocalStoreBackendSeam, account: string, said: boolean) =>
  Effect.scoped(
    Effect.gen(function* () {
      const opened = yield* store.open(account);
      const collections = yield* opened.collections;

      if (collections === undefined) return yield* Effect.die("the tab keeps no kind on disk");

      return yield* Effect.promise(async () => {
        if (said) await collections.words.replaced([SAID]);

        return [...(await collections.words.threadsSaying(["ship"])).keys()];
      });
    }),
  );

const keptTurns = (store: LocalStoreBackendSeam, account: string, taken: readonly Turn[] = []) =>
  Effect.scoped(
    Effect.gen(function* () {
      const opened = yield* store.open(account);

      return yield* keptTurnIds(yield* opened.collections, taken);
    }),
  );

it.effect(
  "deletes the account's kept rows and their words from disk at a sign-out, so neither it nor the next account reads them",
  () =>
    Effect.gen(function* () {
      const { items, memory } = memoryOf();
      const disk = earlyDisk(rawDiskIn(yield* temporaryDirectoryScoped("web-kept-")), memory, FREE);
      const store = webLocalStore({ ...browser(), kept: KEPT_WITH_INBOX, disk });
      yield* keptTurns(store, ACCOUNT, [{ id: "turn-1", text: "Ship it" }]);
      yield* keptSaying(store, ACCOUNT, true);

      const reopened = {
        rows: yield* keptTurns(store, ACCOUNT),
        words: yield* keptSaying(store, ACCOUNT, false),
      };

      yield* store.forget(ACCOUNT);
      const rememberedAfterSignOut = [...items.values()];

      assert.deepEqual(
        {
          reopened,
          rememberedAfterSignOut,
          signedBackIn: {
            rows: yield* keptTurns(store, ACCOUNT),
            words: yield* keptSaying(store, ACCOUNT, false),
          },
          next: {
            rows: yield* keptTurns(store, "user-lee"),
            words: yield* keptSaying(store, "user-lee", false),
          },
        },
        {
          reopened: { rows: ["turn-1"], words: [SAID.threadId] },
          rememberedAfterSignOut: [],
          signedBackIn: { rows: [], words: [] },
          next: { rows: [], words: [] },
        },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("closes the words store with the account when nothing was searched", () =>
  Effect.gen(function* () {
    const onDisk = diskIn(yield* temporaryDirectoryScoped("web-kept-"));
    let live = 0;

    const disk: CollectionsDisk = {
      ...onDisk,
      words: async (path, telemetry) => {
        const words = await onDisk.words?.(path, telemetry);
        assert.ok(words !== undefined);
        live += 1;

        return {
          ...words,
          close: async () => {
            live -= 1;
            await words.close();
          },
        };
      },
    };

    const store = webLocalStore({ ...browser(), kept: KEPT_WITH_INBOX, disk });

    const whileOpen = yield* Effect.scoped(
      Effect.gen(function* () {
        yield* (yield* store.open(ACCOUNT)).collections;

        return live;
      }),
    );

    assert.deepEqual({ whileOpen, afterClose: live }, { whileOpen: 1, afterClose: 0 });
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "keeps a tab's words in memory when their store never opens, and still forgets the account at a sign-out",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("web-kept-");
      const onDisk = diskIn(directory);
      const opened = yield* Deferred.make<void>();

      const disk: CollectionsDisk = {
        ...onDisk,
        open: (path, telemetry) =>
          onDisk.open(path, telemetry).then(
            (database) => {
              setImmediate(() => Deferred.doneUnsafe(opened, Effect.void));

              return database;
            },
            (failure: Error) => {
              Deferred.doneUnsafe(opened, Effect.die(failure));

              throw failure;
            },
          ),
        words: () => new Promise(() => undefined),
      };

      const store = webLocalStore({ ...browser(), kept: KEPT_WITH_INBOX, disk });
      const saying = yield* Effect.forkChild(keptSaying(store, ACCOUNT, true));

      yield* Deferred.await(opened);
      yield* TestClock.adjust("10 seconds");

      assert.deepEqual(yield* Fiber.join(saying), [SAID.threadId]);
      yield* store.forget(ACCOUNT);

      assert.deepEqual(yield* Effect.promise(() => readdir(join(directory, "vc"))), []);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("keeps another account's kept rows on disk while a tab of it still holds its store", () =>
  Effect.gen(function* () {
    const disk = diskIn(yield* temporaryDirectoryScoped("web-kept-"));
    const tab = { ...browser(), kept: KEPT_WITH_INBOX, disk };
    yield* keptTurns(webLocalStore(tab), ACCOUNT, [{ id: "turn-1", text: "Ship it" }]);

    const held = yield* Scope.make();
    yield* webLocalStore(tab).open(ACCOUNT).pipe(Scope.provide(held));
    yield* keptTurns(webLocalStore(tab), "user-lee");
    yield* webLocalStore(tab).forget("user-lee");
    yield* Scope.close(held, Exit.void);

    assert.deepEqual(yield* keptTurns(webLocalStore(tab), ACCOUNT), ["turn-1"]);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "deletes every account's store for a window that starts signed out, and nothing else",
  () =>
    Effect.gen(function* () {
      const disk = diskIn(yield* temporaryDirectoryScoped("web-kept-"));
      const tab = { ...browser(), kept: KEPT_WITH_INBOX, disk };
      yield* keptTurns(webLocalStore(tab), ACCOUNT, [{ id: "turn-1", text: "Ship it" }]);
      const drafts = tab.databases.open("drafts");
      yield* Effect.promise(() => vi.waitFor(() => assert.equal(drafts.readyState, "done")));
      drafts.result.close();
      const memory = memoryStorage();

      for (const key of ["app.host.files", "app.kept.account", "app.kept.words", "app.drafts"]) {
        memory.setItem(key, ACCOUNT);
      }

      yield* Effect.promise(() =>
        forgetWebStores(memory, tab.databases, { getDirectory: disk.root }),
      );

      assert.deepEqual(yield* databaseNames(tab), ["drafts"]);
      assert.equal(memory.length, 1);
      assert.equal(memory.key(0), "app.drafts");
      assert.deepEqual(yield* keptTurns(webLocalStore(tab), ACCOUNT), []);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("deletes every other account's store as an account signs in, and keeps its own", () =>
  Effect.gen(function* () {
    const on = browser();
    const dana = yield* tabOpened(on);
    yield* dana.answered(wholeAnswer([FIRST], "1"));
    yield* dana.close;
    const danas = yield* databaseNames(on);
    const danasDeleted = new Map(danas.map((name) => [name, Deferred.makeUnsafe<void, string>()]));
    const deleting = on.databases.deleteDatabase.bind(on.databases);

    vi.spyOn(on.databases, "deleteDatabase").mockImplementation((name) => {
      const request = deleting(name);
      const settled = danasDeleted.get(name);

      if (settled !== undefined) {
        request.addEventListener("success", () => Deferred.doneUnsafe(settled, Effect.void));
        request.addEventListener("error", () =>
          Deferred.doneUnsafe(settled, Effect.fail(`${name} could not be deleted`)),
        );
      }

      return request;
    });

    const lee = yield* tabOpened(on, "user-lee");
    yield* lee.answered(wholeAnswer([SECOND], "2"));
    yield* Effect.forEach(danasDeleted.values(), Deferred.await);

    assert.deepEqual(
      (yield* databaseNames(on)).filter((name) => danas.includes(name)),
      [],
    );
    assert.deepEqual(yield* lee.loaded, keptLoad([SECOND], "2"));
    assert.equal(yield* (yield* tabOpened(on)).loaded, undefined);
  }),
);

it.effect(
  "reopens an account's stores beside each other, writing nothing where nothing changed",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const first = yield* tabOpened(on);
      yield* drafted(first);
      yield* first.close;

      const heldName = `vespin.local:${ACCOUNT}:held`;
      const holding = on.databases.open(heldName);
      yield* Effect.promise(() => vi.waitFor(() => assert.equal(holding.readyState, "done")));
      on.databases.deleteDatabase(heldName);

      const opens = vi.spyOn(on.databases, "open");
      const transactions = vi.spyOn(IDBDatabase.prototype, "transaction");
      const opening = yield* Effect.forkChild(tabOpened(on), { startImmediately: true });

      yield* Effect.promise(() =>
        vi.waitFor(() =>
          assert.deepEqual(opens.mock.calls.map(([name]) => name).toSorted(), [
            `vespin.local:${ACCOUNT}`,
            heldName,
            `vespin.local:${ACCOUNT}:queues`,
          ]),
        ),
      ).pipe(Effect.ensuring(Effect.sync(() => holding.result.close())));

      const reopened = yield* Fiber.join(opening);
      assert.deepEqual([...new Set(transactions.mock.calls.map(([, mode]) => mode))], ["readonly"]);
      assert.deepEqual(yield* restored(reopened), [DRAFT]);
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
  "lets the held reads and the drafts go with the rows' store when a build that keeps none deletes it at a sign-out, whether or not a tab stands open",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const chat = { read: "managerChat", version: 1, key: "agent-1" };
      const bound = { entries: 4, characters: 1024 };

      const open = yield* tabOpened(on);
      yield* open.held.kept(chat, '{"messages":[]}', bound);
      yield* drafted(open);
      const rowsStore = "vespin.local:user-dana";
      const otherStores = (yield* databaseNames(on)).filter((name) => name !== rowsStore);
      const otherDeletes = new Map<string, Deferred.Deferred<void, string>>();
      const deleting = on.databases.deleteDatabase.bind(on.databases);

      const deleteSpy = vi.spyOn(on.databases, "deleteDatabase").mockImplementation((name) => {
        const request = deleting(name);

        if (otherStores.includes(name)) {
          const settled = Deferred.makeUnsafe<void, string>();
          otherDeletes.set(name, settled);
          request.addEventListener("success", () => Deferred.doneUnsafe(settled, Effect.void));
          request.addEventListener("error", () =>
            Deferred.doneUnsafe(settled, Effect.fail(`${name} could not be deleted`)),
          );
        }

        return request;
      });

      yield* Effect.gen(function* () {
        yield* deleted(on, rowsStore);
        assert.deepEqual([...otherDeletes.keys()].toSorted(), otherStores.toSorted());
        yield* Effect.forEach(otherDeletes.values(), Deferred.await);
      }).pipe(Effect.ensuring(Effect.sync(() => deleteSpy.mockRestore())));
      assert.deepEqual(yield* databaseNames(on), []);
      yield* open.close;

      const closed = yield* tabOpened(on);
      yield* closed.held.kept(chat, '{"messages":[]}', bound);
      yield* drafted(closed);
      yield* closed.close;
      yield* deleted(on, "vespin.local:user-dana");
      const again = yield* tabOpened(on);
      assert.equal(yield* again.held.loaded(chat), undefined);
      assert.deepEqual(yield* restored(again), []);
      yield* drafted(again);
      yield* again.close;

      yield* deleted(on, "vespin.local:user-dana");
      const deleteDatabase = on.databases.deleteDatabase.bind(on.databases);

      vi.spyOn(on.databases, "deleteDatabase").mockImplementation((name) =>
        deleteDatabase(name.endsWith(":queues") ? "vespin.elsewhere" : name),
      );

      assert.deepEqual(yield* restored(yield* tabOpened(on)), []);
    }),
);

it.effect(
  "lays the writer tab's drafts back after its reload, and never in a tab that reads beside it",
  () =>
    Effect.gen(function* () {
      const on = browser();
      const writer = yield* tabOpened(on);
      const reader = yield* tabOpened(on);

      assert.equal(yield* drafted(writer), true);
      assert.equal(reader.drafts, undefined);

      yield* writer.close;
      const reloaded = yield* tabOpened(on);
      assert.deepEqual(yield* restored(reloaded), [DRAFT]);
      assert.deepEqual(yield* restored(yield* tabOpened(on)), []);

      yield* (yield* draftsOf(reloaded)).settled(DRAFT.id);
      yield* reloaded.close;
      yield* reader.close;
      const later = yield* tabOpened(on);
      assert.deepEqual(yield* restored(later), []);

      yield* drafted(later);
      yield* later.close;
      yield* TestClock.adjust("8 days");
      assert.deepEqual(yield* restored(yield* tabOpened(on)), [DRAFT]);
    }),
);

const outboxOf = (on: Browser, left: readonly object[] = []) =>
  Effect.promise(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = on.databases.open(`vespin.local:${ACCOUNT}:queues`);

        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const transaction = database.transaction(["outbox"], "readwrite");
          const outbox = transaction.objectStore("outbox");

          for (const write of left) outbox.put(write);
          const counted = outbox.count();

          transaction.oncomplete = () => {
            database.close();
            resolve(counted.result);
          };

          transaction.onerror = () => reject(transaction.error);
        };
      }),
  );

it.effect(
  "a description edit an earlier build left unsent becomes its task's draft, and every other write it left is let go",
  () =>
    Effect.gen(function* () {
      const on = browser();
      yield* (yield* tabOpened(on)).close;
      const edit = { taskId: "task-2", edit: { description: { base: "Plan.", value: "Plan B." } } };

      const left = yield* outboxOf(on, [
        { name: "tasks.rename", key: "k1", input: '{"taskId":"task-1","name":"Mine"}', at: 5 },
        { name: "tasks.editDescription", key: "k2", input: JSON.stringify(edit), at: 6 },
      ]);

      assert.equal(left, 2);
      const upgraded = yield* tabOpened(on);
      assert.deepEqual(yield* restored(upgraded), [
        { id: "task-2", draft: "Plan B.", base: "Plan.", current: "Plan." },
      ]);
      yield* upgraded.close;
      assert.equal(yield* outboxOf(on), 0);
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

      yield* writer.held.kept(chat, '{"messages":[]}', bound);
      assert.equal(yield* writer.held.loaded(chat), undefined);

      yield* writer.held.forgotten(chat);
      yield* writer.held.kept(chat, '{"messages":["again"]}', bound);
      assert.equal(yield* writer.held.loaded(chat), '{"messages":["again"]}');

      const buttons = { read: "replyButtons", version: 1, key: "agent-2" };
      yield* writer.held.kept(buttons, '{"b1":"Approve"}', bound);
      yield* reader.held.forgotten(buttons);
      yield* TestClock.adjust("1 second");
      yield* (writer.held.stored ?? writer.held.loaded)(buttons);
      yield* writer.held.kept(buttons, '{"b1":"Approve","b2":"Reject"}', bound);
      assert.equal(yield* reader.held.loaded(buttons), undefined);
    }),
);

const heldRoom = (on: Browser) =>
  Effect.promise(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = on.databases.open(`vespin.local:${ACCOUNT}:held`);

        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const all = database.transaction(["heldRead"]).objectStore("heldRead").getAll();

          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            database.close();
            resolve(all.result.reduce((total, { size }) => total + size, 0));
          };
        };
      }),
  );

it.effect(
  "stays within the held reads' room without sizing every kept answer at each write, and measures each sweep by counts alone",
  () => {
    const recording = recordingTelemetry();

    return Effect.gen(function* () {
      const cursors = vi.spyOn(IDBIndex.prototype, "openKeyCursor");
      const on = browser();
      const { held } = yield* tabOpened(on);
      const json = "x".repeat(HELD_KEPT_CHARACTERS_EACH);
      const writes = (HELD_KEPT_CHARACTERS / HELD_KEPT_CHARACTERS_EACH) * 1.5;
      const nameOf = (key: number) => ({ read: "pages", version: 1, key: String(key) });

      for (let key = 0; key < writes; key += 1) {
        yield* held.kept(nameOf(key), json, { entries: writes, characters: json.length });
        const room = yield* heldRoom(on);
        assert.ok(room <= HELD_KEPT_CHARACTERS, `${room} held`);
      }

      assert.equal(yield* held.loaded(nameOf(0)), undefined, "the oldest goes");
      assert.equal(yield* held.loaded(nameOf(writes - 1)), json, "the newest stands");

      const scans = cursors.mock.calls.filter(
        ([range, direction]) => range === null && direction !== "prev",
      ).length;

      const most = 1 + (writes * json.length) / HELD_KEPT_CHARACTERS_A_SWEEP;
      assert.ok(scans > 0 && scans <= most, `${scans} scans over ${writes} writes`);

      const swept = recording.of("storage.held_read.sweep_characters");
      const evicted = recording.of("storage.held_read.sweep_evicted");
      assert.equal(recording.of("storage.held_read.sweep").length, scans);
      assert.deepEqual(swept[0], { value: json.length, store: "tab" });
      assert.deepEqual(evicted[0], { value: 0, store: "tab" });
      assert.equal(
        evicted.reduce((total, { value }) => total + value, 0),
        writes - (yield* heldRoom(on)) / json.length,
      );
      assert.ok(!JSON.stringify(recording.metrics).includes(ACCOUNT));
    }).pipe(Effect.provide(recording.layer));
  },
);

it.effect(
  "keeps the rows an older build kept at older shapes, letting go of those that no longer read",
  () =>
    Effect.gen(function* () {
      const on = browser();

      const former = {
        read: "workspaceFormer",
        kind: "workspaceFormer",
        workspace: undefined,
      } as const;

      const member = { userId: "user-1", name: "Dana", image: null };

      const older = yield* tabOpened(on);
      yield* older.answered({
        ...former,
        upserted: [
          { key: member.userId, row: member },
          { key: "gone/shape", row: {} },
        ],
        deleted: [],
        held: { every: [member.userId, "gone/shape"] },
        cursor: { syncId: "s1" },
      });
      yield* older.close;
      yield* metaWritten(on, `vespin.local:${ACCOUNT}`, {
        key: "schemaHash",
        value: "older shapes",
      });

      const later = yield* tabOpened(on);
      assert.deepEqual(yield* later.loadedOf(former), { rows: [member], cursor: undefined });
    }),
);

it.effect(
  "reports a kept store that fails to open by its store and failure, never its path or account",
  () =>
    Effect.gen(function* () {
      const reported: object[] = [];

      const workerFailed = Object.assign(new Error("A requested file could not be found"), {
        name: "OPFSWorkerRequestError",
        code: "INTERNAL",
        workerErrorName: "NotFoundError",
      });

      const disk: CollectionsDisk = {
        ...diskIn(yield* temporaryDirectoryScoped("web-kept-")),
        open: () => Promise.reject(workerFailed),
      };

      const store = webLocalStore({ ...browser(), kept: KEPT_WITH_INBOX, disk });

      const collections = yield* Effect.scoped(
        Effect.flatMap(store.open(ACCOUNT), (opened) => opened.collections),
      ).pipe(
        Effect.provide(
          ErrorReporter.layer([
            ErrorReporter.make(({ attributes }) => void reported.push(attributes)),
          ]),
        ),
      );

      assert.deepEqual(
        { collections, reported },
        {
          collections: undefined,
          reported: [
            {
              store: "collections",
              cause: "OPFSWorkerRequestError",
              inWorker: "NotFoundError",
              reason: "the kept store did not open",
            },
          ],
        },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

const openingsOf = (store: LocalStoreBackendSeam) =>
  Effect.gen(function* () {
    const openings: KeptOpening[] = [];
    const local = yield* localCopy(store);

    yield* local
      .open(ACCOUNT)
      .pipe(Effect.provideService(KeptOpenings, (opening) => void openings.push(opening)));

    yield* local.store.settled ?? Effect.void;

    return openings;
  });

it.effect("counts how a tab's kept store opened, and what kept its rows when it did not", () =>
  Effect.gen(function* () {
    const disk = diskIn(yield* temporaryDirectoryScoped("web-kept-"));
    const on = browser();
    const kept = KEPT_WITH_INBOX;
    const failing = (cause: Error) => ({ ...disk, open: () => Promise.reject(cause) });

    const inMemory = (failure_reason: string) => [
      { kept_opened: "failed", failure_reason, fallback: "memory" },
    ];

    assert.deepEqual(yield* openingsOf(webLocalStore({ ...on, kept, disk })), [
      { kept_opened: "opened" },
    ]);

    assert.deepEqual(
      yield* openingsOf(webLocalStore({ ...on, kept, disk })),
      inMemory("lock_held"),
      "a second tab, while the first still holds the store",
    );

    for (const [cause, reason] of [
      [new DOMException("timed out", "TimeoutError"), "timeout"],
      [new DOMException("full", "QuotaExceededError"), "quota"],
      [new Error("file is not a database"), "corrupt"],
      [new Error("/vc/user-dana/c.sqlite"), "other"],
    ] as const) {
      const store = webLocalStore({ ...browser(), kept, disk: failing(cause) });
      assert.deepEqual(yield* openingsOf(store), inMemory(reason));
    }

    assert.deepEqual(
      yield* openingsOf(webLocalStore({ ...browser(), kept, disk: undefined })),
      inMemory("other"),
      "a browser that refuses OPFS",
    );
    assert.deepEqual(yield* openingsOf(webLocalStore({ ...browser(), disk })), []);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("counts the one database a tab could not open, then the tab's own stores", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("web-kept-");

    const held = async (path: string) => {
      if (path.endsWith("a.sqlite")) throw new Error("database is locked");
    };

    const openings = yield* openingsOf(
      webLocalStore({
        ...browser(),
        kept: KEPT_WITH_INBOX,
        disk: earlyDisk(rawDiskIn(directory, { held }), memoryOf().memory, FREE),
        accountDatabase: true,
      }),
    );

    assert.deepEqual(openings, [
      { kept_opened: "failed", failure_reason: "lock_held" },
      { kept_opened: "opened" },
    ]);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("keeps the inbox whole in memory at once where the browser refuses OPFS", () =>
  Effect.gen(function* () {
    const { memory } = memoryOf();

    const disk = yield* Effect.promise(() =>
      usableOpfsDisk(
        { getDirectory: () => Promise.reject(new DOMException("private window", "SecurityError")) },
        memory,
        FREE.free,
      ),
    );

    const store = webLocalStore({ ...browser(), kept: KEPT_KINDS.EVERY, disk });

    assert.deepEqual(
      { disk, keepsInbox: store.keepsInbox },
      { disk: undefined, keepsInbox: KEEPS_INBOX.NEVER },
    );
  }),
);

it.effect("stands the store before OPFS answers, and learns of a refusal at the first open", () =>
  Effect.gen(function* () {
    const { databases, keyRange, locks } = browser();
    const directory = Promise.withResolvers<never>();
    let answered = false;

    vi.stubGlobal("indexedDB", databases);
    vi.stubGlobal("IDBKeyRange", keyRange);
    vi.stubGlobal("navigator", { locks, storage: { getDirectory: () => directory.promise } });

    const built = yield* Layer.build(webStoreLayer(memoryOf().memory));
    const backend = Context.getUnsafe(built, LocalStoreBackend);

    const onDisk = yield* Effect.forkChild(
      Effect.tap(backend.keepsOnDisk, () => Effect.sync(() => assert.ok(answered))),
      { startImmediately: true },
    );

    answered = true;
    directory.reject(new DOMException("private window", "SecurityError"));

    assert.equal(yield* Fiber.join(onDisk), false);
    const opened = yield* backend.open(ACCOUNT);
    assert.equal(yield* opened.collections, undefined);
  }),
);

it.effect(
  "closes the early open of the account kept last when another signs in, without waiting on it",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("web-kept-");
      const { items, memory } = memoryOf();
      const kept = KEPT_WITH_INBOX;

      const lee = webLocalStore({
        ...browser(),
        kept,
        disk: earlyDisk(rawDiskIn(directory), memory, FREE),
      });

      yield* keptTurns(lee, "user-lee", [{ id: "turn-lee", text: "Lee's" }]);
      const releasing = Promise.withResolvers<void>();
      const closed: string[] = [];
      const bothClosed = yield* Deferred.make<void>();

      const disk = earlyDisk(
        rawDiskIn(directory, {
          held: (path) => (path.includes("user-lee") ? releasing.promise : Promise.resolve()),
          closed: (path) => {
            closed.push(path);

            if (closed.length === 2) Deferred.doneUnsafe(bothClosed, Effect.void);
          },
        }),
        memory,
        FREE,
      );

      const dana = webLocalStore({ ...browser(), kept, disk });
      const rows = yield* keptTurns(dana, ACCOUNT, [{ id: "turn-1", text: "Ship it" }]);
      releasing.resolve();
      yield* Deferred.await(bothClosed);

      assert.deepEqual(
        { rows, closed: closed.toSorted(), remembered: [...items.values()] },
        {
          rows: ["turn-1"],
          closed: ["vc/user-lee/c.sqlite", "vc/user-lee/w.sqlite"],
          remembered: [ACCOUNT, ACCOUNT],
        },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

const keptBy = (disk: CollectionsDisk) =>
  keptTurns(webLocalStore({ ...browser(), kept: KEPT_WITH_INBOX, disk }), ACCOUNT, [
    { id: "turn-1", text: "Ship it" },
  ]);

it.effect(
  "takes the early open of the account kept last for its store, opening nothing twice",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("web-kept-");
      const { memory } = memoryOf();
      yield* keptBy(earlyDisk(rawDiskIn(directory), memory, FREE));
      const opened: string[] = [];

      const rows = yield* keptBy(
        earlyDisk(rawDiskIn(directory, { opened: (path) => void opened.push(path) }), memory, FREE),
      );

      assert.deepEqual(
        { rows, opened: opened.toSorted() },
        { rows: ["turn-1"], opened: DANA_PATHS },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

const heldElsewhere: EarlyTerms = { free: () => Promise.resolve(false), expire: () => undefined };

it.effect("opens nothing early while another tab holds the account's kept store", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("web-kept-");
    const { memory } = memoryOf();
    yield* keptBy(earlyDisk(rawDiskIn(directory), memory, FREE));
    const opened: string[] = [];

    const disk = earlyDisk(
      rawDiskIn(directory, { opened: (path) => void opened.push(path) }),
      memory,
      heldElsewhere,
    );

    yield* Effect.promise(async () => {
      await disk.early?.forgone();
    });

    assert.deepEqual(opened, []);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("opens the store afresh where its early open failed", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("web-kept-");
    const { memory } = memoryOf();
    yield* keptBy(earlyDisk(rawDiskIn(directory), memory, FREE));

    assert.deepEqual(yield* keptBy(earlyDisk(rawDiskIn(directory), memory, heldElsewhere)), [
      "turn-1",
    ]);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("closes an early open no store claimed once it expires", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("web-kept-");
    const { memory } = memoryOf();
    yield* keptBy(earlyDisk(rawDiskIn(directory), memory, FREE));
    const closed: string[] = [];
    const bothClosed = yield* Deferred.make<void>();
    let expired: () => void = () => undefined;

    earlyDisk(
      rawDiskIn(directory, {
        closed: (path) => {
          closed.push(path);

          if (closed.length === 2) Deferred.doneUnsafe(bothClosed, Effect.void);
        },
      }),
      memory,
      {
        free: () => Promise.resolve(true),
        expire: (unclaimed) => {
          expired = unclaimed;
        },
      },
    );

    expired();
    yield* Deferred.await(bothClosed);

    assert.deepEqual(closed.toSorted(), DANA_PATHS);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("waits on an early open its expiry is still closing before the store is forgotten", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("web-kept-");
    const { memory } = memoryOf();
    yield* keptBy(earlyDisk(rawDiskIn(directory), memory, FREE));
    const releasing = Promise.withResolvers<void>();
    const closed: string[] = [];
    let expired: () => void = () => undefined;

    const disk = earlyDisk(
      rawDiskIn(directory, {
        held: () => releasing.promise,
        closed: (path) => void closed.push(path),
      }),
      memory,
      {
        free: () => Promise.resolve(true),
        expire: (unclaimed) => {
          expired = unclaimed;
        },
      },
    );

    expired();

    const closedWhenForgotten = yield* Effect.promise(async () => {
      const forgone = disk.early?.forgone().then(() => closed.toSorted());
      releasing.resolve();

      return forgone;
    });

    assert.deepEqual(closedWhenForgotten, DANA_PATHS);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

const draftedIn = (opened: TabDrafts) =>
  Effect.map(
    Effect.flatMap(draftsOf(opened), (drafts) => drafts.restored),
    (drafts) =>
      drafts.map((draft) =>
        Predicate.hasProperty(draft, "id") ? draft.id : assert.fail("a draft names no task"),
      ),
  );

const SECOND_DRAFT = { ...DRAFT, id: "task-2" };
const THIRD_DRAFT = { ...DRAFT, id: "task-3" };

it.effect(
  "moves a tab's stores into one database and back, losing no draft and bringing none back",
  () =>
    Effect.gen(function* () {
      const { memory } = memoryOf();
      const directory = yield* temporaryDirectoryScoped("web-kept-");
      const on = browser();

      const launch = (accountDatabase: boolean) =>
        webLocalStore({
          ...on,
          kept: KEPT_WITH_INBOX,
          disk: earlyDisk(rawDiskIn(directory), memory, FREE),
          accountDatabase,
        });

      const inTab = <A, Failure>(
        accountDatabase: boolean,
        step: (opened: TabDrafts) => Effect.Effect<A, Failure>,
      ) =>
        Effect.scoped(
          Effect.gen(function* () {
            const opened = yield* launch(accountDatabase).open(ACCOUNT);
            yield* step(opened);

            return yield* draftedIn(opened);
          }),
        );

      yield* keptTurns(launch(false), ACCOUNT, [{ id: "turn-1", text: "Ship it" }]);
      yield* keptSaying(launch(false), ACCOUNT, true);

      yield* inTab(false, (opened) =>
        Effect.andThen(drafted(opened), drafted(opened, SECOND_DRAFT)),
      );

      const moved = {
        turns: yield* keptTurns(launch(true), ACCOUNT),
        said: yield* keptSaying(launch(true), ACCOUNT, false),
        drafts: yield* inTab(true, () => Effect.void),
      };

      assert.deepEqual(moved, {
        turns: ["turn-1"],
        said: [SAID.threadId],
        drafts: ["task-1", "task-2"],
      });

      const settled = (id: string) => (opened: TabDrafts) =>
        Effect.flatMap(draftsOf(opened), (drafts) => drafts.settled(id));

      yield* inTab(true, (opened) =>
        Effect.andThen(settled("task-1")(opened), drafted(opened, THIRD_DRAFT)),
      );

      assert.deepEqual(yield* inTab(false, () => Effect.void), ["task-2", "task-3"]);
      yield* inTab(false, settled("task-2"));
      assert.deepEqual(yield* inTab(true, () => Effect.void), ["task-3"]);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("opens the tab's own stores again only after a launch the one database failed", () =>
  Effect.gen(function* () {
    const { memory } = memoryOf();
    const directory = yield* temporaryDirectoryScoped("web-kept-");
    const on = browser();
    const open = vi.spyOn(on.databases, "open");
    const refused = () => Promise.reject(new Error("the file would not open"));

    const launch = (watch: RawWatch, added?: typeof DRAFT) =>
      Effect.scoped(
        Effect.gen(function* () {
          open.mockClear();

          const opened = yield* webLocalStore({
            ...on,
            kept: KEPT_WITH_INBOX,
            disk: earlyDisk(rawDiskIn(directory, watch), memory, FREE),
            accountDatabase: true,
          }).open(ACCOUNT);

          if (added !== undefined) yield* drafted(opened, added);

          return { drafts: yield* draftedIn(opened), opens: open.mock.calls.length };
        }),
      );

    yield* launch({}, DRAFT);
    assert.deepEqual(yield* launch({}), { drafts: ["task-1"], opens: 0 });

    yield* launch({ held: refused }, SECOND_DRAFT);
    const marker = join(directory, "vc", ACCOUNT, "a.tab-queues-used");
    yield* Effect.promise(async () => {
      await rm(marker);
      await mkdir(join(marker, "undeletable"), { recursive: true });
    });
    assert.deepEqual((yield* launch({})).drafts, ["task-1", "task-2"]);

    yield* Effect.promise(async () => {
      await rm(marker, { recursive: true });
      await appendFile(marker, "");
    });
    const after = yield* launch({});
    assert.deepEqual(after.drafts, ["task-1", "task-2"]);
    assert.ok(after.opens > 0);
    assert.deepEqual(yield* launch({}), { ...after, opens: 0 });
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("reads the tab's own stores in a second tab, which cannot open the one database", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("web-kept-");
    const { memory } = memoryOf();

    const tab = {
      ...browser(),
      kept: KEPT_WITH_INBOX,
      disk: earlyDisk(rawDiskIn(directory), memory, FREE),
      accountDatabase: true,
    };

    yield* webLocalStore(tab).open(ACCOUNT);
    const second = yield* webLocalStore(tab).open(ACCOUNT);

    assert.equal(second.drafts, undefined);
    assert.equal(yield* second.collections, undefined);
    assert.equal(yield* second.rows.loaded(TASK_LIST), undefined);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("times the tab's databases and its lock by store, never by account", () => {
  const recording = recordingTelemetry();

  return Effect.gen(function* () {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const on = browser();

    const locks: TabLocks = {
      request: (name, options, granted) => {
        now += 30;

        return on.locks.request(name, options, granted);
      },
    };

    const tab = yield* tabOpened({ ...on, locks });
    yield* tab.answered(wholeAnswer([FIRST], "1"));

    assert.deepEqual(recording.named("storage.lock.wait"), [
      { name: "storage.lock.wait", value: 30, attributes: { ask: "writer" } },
    ]);
    assert.deepEqual(
      recording
        .named("storage.idb.open")
        .map(({ attributes }) => attributes)
        .sort((one, other) => String(one.store).localeCompare(String(other.store))),
      ["held", "queues", "rows"].map((store) => ({ store, outcome: "ok" })),
    );
    assert.deepEqual(recording.named("storage.idb.transaction").at(-1)?.attributes, {
      store: "rows",
      mode: "readwrite",
      outcome: "ok",
    });
    assert.deepEqual(recording.named("storage.idb.error"), []);
    assert.ok(!JSON.stringify(recording.metrics).includes(ACCOUNT));
  }).pipe(Effect.provide(recording.layer));
});

it.effect("counts a failed open and a failed transaction by the exception's known name", () => {
  const recording = recordingTelemetry();

  return Effect.gen(function* () {
    const on = browser();
    const tab = yield* tabOpened(on);

    for (const name of ["QuotaExceededError", "user-dana's own error"]) {
      vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementationOnce(() => {
        throw new DOMException("user-dana's row", name);
      });
      yield* tab.loaded;
    }

    vi.spyOn(IDBFactory.prototype, "open").mockImplementationOnce(() => {
      throw new DOMException("user-dana's store", "VersionError");
    });
    yield* Effect.exit(Effect.scoped(webLocalStore(on).open(ACCOUNT)));

    assert.deepEqual(
      recording.named("storage.idb.error").map(({ value, attributes }) => [value, attributes]),
      [
        [1, { store: "rows", operation: "transaction", name: "QuotaExceededError" }],
        [1, { store: "rows", operation: "transaction", name: "other" }],
        [1, { store: "rows", operation: "open", name: "VersionError" }],
      ],
    );
    assert.ok(!JSON.stringify(recording.metrics).includes(ACCOUNT));
  }).pipe(Effect.provide(recording.layer));
});

it.effect(
  "times the opens that look for an account's earlier stores, an absent one no error",
  () => {
    const recording = recordingTelemetry();

    return Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("web-kept-");

      yield* webLocalStore({
        ...browser(),
        kept: KEPT_WITH_INBOX,
        disk: earlyDisk(rawDiskIn(directory), memoryOf().memory, FREE),
        accountDatabase: true,
      }).open(ACCOUNT);

      const opens = recording.named("storage.idb.open");
      assert.ok(opens.length > 0);
      assert.ok(
        opens.every(({ attributes }) => attributes.store === "rows" && attributes.outcome === "ok"),
      );
      assert.deepEqual(recording.named("storage.idb.error"), []);
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeFileSystem.layer, recording.layer)));
  },
);

it.effect("times the lock look an early open waits on before the store stands", () => {
  const recording = recordingTelemetry();

  return Effect.gen(function* () {
    const { databases, keyRange, locks } = browser();
    const looked = Promise.withResolvers<void>();
    const { memory } = memoryOf();
    memory.setItem("app.kept.account", ACCOUNT);

    const query = async () => {
      looked.resolve();

      return { held: [{ name: `vespin.local:${ACCOUNT}` }] };
    };

    vi.stubGlobal("indexedDB", databases);
    vi.stubGlobal("IDBKeyRange", keyRange);
    vi.stubGlobal("navigator", {
      locks: { ...locks, query },
      storage: { getDirectory: () => Promise.resolve({}) },
    });

    const built = yield* Layer.build(webStoreLayer(memory));
    yield* Context.getUnsafe(built, LocalStoreBackend).keepsOnDisk;
    yield* Effect.promise(() => looked.promise);
    yield* Effect.promise(() => Promise.resolve());

    assert.deepEqual(
      recording.named("storage.lock.wait").map(({ attributes }) => attributes),
      [{ ask: "early" }],
    );
  }).pipe(Effect.provide(recording.layer));
});
