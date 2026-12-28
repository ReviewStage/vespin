import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  type EntityPool,
  entityPool,
  ephemeral,
  NOT_KEPT,
  type RowCollection,
  type StoredKind,
  syncedCollection,
} from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection } from "@tanstack/db";
import {
  createSQLiteCorePersistenceAdapter,
  persistedCollectionOptions,
  SingleProcessCoordinator,
  type SQLiteDriver,
} from "@tanstack/db-sqlite-persistence-core";
import { Effect, Exit, Fiber, Layer, Path, Scope, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { INBOX_THREAD, type PlacedInboxRow, placedRow } from "./inbox-collections.js";
import { inboxKeptSlices } from "./inbox-rows.js";
import { type Parked, parked } from "./kept-parking.js";
import { localCopy } from "./local-copy.js";
import {
  type KeptCollectionsDatabase,
  type KeptWordsDatabase,
  LocalDatabaseDriver,
} from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { ITEM } from "./testing/agents-subject.js";

const NOW = 1_800_000_000_000;

const MINUTE = 60_000;

const DAY = 24 * 60 * MINUTE;

const PAST_CLAIM = 6 * MINUTE;

const ACCOUNT = "account-1";

const INBOX_STORED: StoredKind = INBOX_THREAD.stored ?? { name: "inboxThread", version: 0 };

function bound(params: readonly unknown[]): SQLInputValue[] {
  // SAFETY: the persistence binds SQLite's own values alone, text, numbers, null, and blobs, each of which `node:sqlite` takes.
  return params as SQLInputValue[];
}

function directOver(database: DatabaseSync): SQLiteDriver {
  let savepoints = 0;

  const direct: SQLiteDriver = {
    exec: async (sql) => {
      database.exec(sql);
    },
    // SAFETY: each statement the persistence reads names the columns of the row type it asks for, which is what a row of `node:sqlite` holds.
    query: (async (sql: string, params: readonly unknown[] = []) =>
      database.prepare(sql).all(...bound(params))) as SQLiteDriver["query"],
    run: async (sql, params = []) => {
      database.prepare(sql).run(...bound(params));
    },
    transaction: async (fn) => {
      savepoints += 1;
      const name = `sp_${savepoints}`;
      database.exec(`SAVEPOINT ${name}`);

      try {
        const result = await fn(direct);
        database.exec(`RELEASE SAVEPOINT ${name}`);

        return result;
      } catch (cause) {
        database.exec(`ROLLBACK TO SAVEPOINT ${name}`);
        database.exec(`RELEASE SAVEPOINT ${name}`);
        throw cause;
      }
    },
  };

  return direct;
}

function parkedDriver(database: Parked<DatabaseSync>): SQLiteDriver {
  let queue: Promise<unknown> = Promise.resolve();

  const inTurn = <T>(step: (open: DatabaseSync) => Promise<T>): Promise<T> => {
    const next = queue.then(
      () => database.use(step),
      () => database.use(step),
    );

    queue = next.catch(() => undefined);

    return next;
  };

  return {
    exec: (sql) => inTurn((open) => directOver(open).exec(sql)),
    query: (sql, params) => inTurn((open) => directOver(open).query(sql, params)),
    run: (sql, params) => inTurn((open) => directOver(open).run(sql, params)),
    transaction: (fn) =>
      inTurn(async (open) => {
        open.exec("BEGIN IMMEDIATE");

        try {
          const result = await fn(directOver(open));
          open.exec("COMMIT");

          return result;
        } catch (cause) {
          open.exec("ROLLBACK");
          throw cause;
        }
      }),
  };
}

interface ParkedFile {
  readonly database: KeptCollectionsDatabase;
  readonly parked: Parked<DatabaseSync>;
  readonly connections: () => number;
}

function parkedFile(file: string, now: () => number): ParkedFile {
  let connections = 0;

  const opening = () => {
    connections += 1;

    return new DatabaseSync(file);
  };

  const database = parked(
    opening(),
    async () => opening(),
    async (open) => {
      open.close();
      connections -= 1;
    },
  );

  const persistence = {
    adapter: createSQLiteCorePersistenceAdapter({ driver: parkedDriver(database), now }),
    coordinator: new SingleProcessCoordinator(),
  };

  return {
    database: {
      keep: (stored) => (config) =>
        persistedCollectionOptions({
          ...config,
          id: stored.name,
          schemaVersion: stored.version,
          persistence,
          syncMode: "on-demand",
        }),
      readNow: (sql, params) =>
        database
          .now()
          ?.prepare(sql)
          .all(...bound(params)),
      close: database.close,
      parking: database,
    },
    parked: database,
    connections: () => connections,
  };
}

function row(index: number, fields: Partial<InboxItem>): PlacedInboxRow {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

  return placedRow(
    { ...ITEM, id, key: `thread-${index}`, status: INBOX_STATUS.CLOSED, ...fields },
    null,
  );
}

const recent = Array.from({ length: 45 }, (_, index) =>
  row(index, { updatedAt: NOW - (index + 1) * MINUTE }),
);

const older = [
  row(104, { updatedAt: NOW - 2 * DAY }),
  row(105, { updatedAt: NOW - 30 * DAY }),
  row(106, { updatedAt: NOW - 5 * 365 * DAY }),
  row(107, { updatedAt: 1 }),
];

const everyThread = [...recent, ...older];

const ids = (rows: readonly { readonly id: string }[]) => rows.map(({ id }) => id).sort();

function idsOf(collection: RowCollection<PlacedInboxRow, string>) {
  return Effect.promise(async () => {
    const query = createLiveQueryCollection({
      query: (q) => q.from({ row: collection }),
      startSync: true,
      gcTime: 0,
    });

    await query.preload();
    const found = ids(query.toArray);
    await query.cleanup();

    return found;
  });
}

function keptIn(file: string) {
  return Effect.gen(function* () {
    const database = yield* Effect.acquireRelease(
      Effect.sync(() => nodeKeptCollections(file)),
      (opened) => Effect.promise(() => opened.close()),
    );

    return yield* syncedCollection(INBOX_THREAD.key, database.keep(INBOX_STORED));
  });
}

const seeded = (file: string, rows: readonly PlacedInboxRow[]) =>
  Effect.scoped(
    Effect.flatMap(keptIn(file), (synced) => {
      synced.replace(new Map(rows.map((each) => [each.id, each])));

      return synced.accepted();
    }),
  );

const keptIdsIn = (file: string) =>
  Effect.scoped(Effect.flatMap(keptIn(file), ({ collection }) => idsOf(collection)));

const turned = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));

const words: (file: string) => Promise<KeptWordsDatabase> = async (file) => {
  const database = new DatabaseSync(file);

  return {
    exec: async (sql) => {
      database.exec(sql);
    },
    run: async (sql, params) => {
      database.prepare(sql).run(...params);
    },
    all: async (sql, params) => database.prepare(sql).all(...params),
    close: async () => database.close(),
  };
};

const unrefused = { kept: () => [], moves: Stream.empty, restored: () => Effect.void };

function deviceOpened(root: string, rows: readonly PlacedInboxRow[], now: () => number = Date.now) {
  return Effect.gen(function* () {
    const path = yield* Path.Path;
    const folder = path.join(root, "accounts", ACCOUNT);
    yield* (yield* FileSystem.FileSystem).makeDirectory(folder, { recursive: true });
    const file = path.join(folder, "collections.sqlite");
    yield* seeded(file, rows);
    const node = yield* Effect.provide(Effect.service(LocalDatabaseDriver), nodeSqliteDriverLayer);
    let opened: ParkedFile | undefined;
    let changed: (away: boolean) => Promise<void> = async () => undefined;

    const driver = Layer.succeed(LocalDatabaseDriver, {
      ...node,
      collections: {
        open: async (file) => {
          opened = parkedFile(file, now);

          return opened.database;
        },
        kept: "every",
      },
      words,
      away: (listener) => {
        changed = listener;

        return () => {
          changed = async () => undefined;
        };
      },
    });

    const scope = yield* Scope.make();

    const local = yield* Scope.provide(scope)(
      Effect.flatMap(sqliteBackend(root), localCopy).pipe(Effect.provide(driver)),
    );

    yield* local.open(ACCOUNT, unrefused);
    yield* local.store.settled ?? Effect.void;

    const pool = yield* entityPool({
      mintKey: () => "key",
      replayRefused: Effect.void,
      store: local.store,
    });

    return {
      file,
      pool,
      moved: (isAway: boolean) => changed(isAway),
      away: (isAway: boolean) => Effect.promise(() => changed(isAway)),
      connections: () => opened?.connections(),
      close: Scope.close(scope, Exit.void),
    };
  });
}

const device = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

function keptIds(pool: EntityPool) {
  return Effect.flatMap(pool.collection(INBOX_THREAD), idsOf);
}

const inboxRead = {
  redraw: () => Effect.void,
  confirmation: () => undefined,
  kept: ephemeral(NOT_KEPT.HOLDER),
};

it.effect(
  "a process started in the background opens the kept store, and once it leaves and comes back to the front the Inbox reads its threads from the store open again",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      const opened = yield* deviceOpened(root, everyThread);
      const openedAway = opened.connections();
      yield* opened.away(true);
      const whileAway = opened.connections();
      yield* opened.away(false);
      const read = yield* keptIds(opened.pool);
      const front = opened.connections();
      yield* opened.close;

      assert.deepEqual(
        { openedAway, whileAway, front, read },
        { openedAway: 1, whileAway: 0, front: 1, read: ids(everyThread) },
      );
    }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "the account closing while the kept Inbox's read waits on a store closed in the background lets the read finish, and leaves no read on a closed store",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      const opened = yield* deviceOpened(root, everyThread);
      const collection = yield* opened.pool.collection(INBOX_THREAD);
      yield* opened.away(true);
      const slices = inboxKeptSlices(collection, NOW);
      const published: NonNullable<ReturnType<typeof slices.read>>[] = [];

      slices.watch(() => {
        const read = slices.read();

        if (read !== undefined) published.push(read);
      });

      yield* turned;
      yield* opened.close;
      yield* turned;

      assert.deepEqual(
        {
          slicesKept: inboxKeptSlices(collection, NOW) === slices,
          shortWhole: published.filter(
            ({ whole, rows }) => whole && rows.length < everyThread.length,
          ),
        },
        { slicesKept: false, shortWhole: [] },
      );
    }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "a close while the kept Inbox reads its older slices never publishes a whole Inbox short of the threads it keeps",
  () =>
    Effect.gen(function* () {
      const opened = yield* deviceOpened(yield* temporaryDirectoryScoped(), everyThread);
      const slices = inboxKeptSlices(yield* opened.pool.collection(INBOX_THREAD), NOW);
      const published: NonNullable<ReturnType<typeof slices.read>>[] = [];
      const moves: Promise<void>[] = [];

      yield* Effect.promise(
        () =>
          new Promise<void>((done) => {
            slices.watch(() => {
              const read = slices.read();

              if (read === undefined) return;
              published.push(read);

              if (moves.length === 0)
                moves.push(
                  opened
                    .moved(true)
                    .then(() => new Promise((next) => setImmediate(next)))
                    .then(() => opened.moved(false)),
                );

              if (read.whole) done();
            });
          }),
      );

      yield* Effect.promise(() => Promise.all(moves));
      yield* opened.close;

      assert.deepEqual(
        published.flatMap(({ whole, rows }) => (whole ? [ids(rows)] : [])),
        [ids(everyThread)],
      );
    }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "a stored kind's rows answered while its store is closed in the background reach the disk once it reopens",
  () =>
    Effect.gen(function* () {
      const [first, second] = recent;
      assert.ok(first !== undefined && second !== undefined);
      const opened = yield* deviceOpened(yield* temporaryDirectoryScoped(), [first]);
      const held = yield* opened.pool.stand(INBOX_THREAD, inboxRead);
      yield* opened.away(true);
      const answering = yield* Effect.forkChild(held.answer([second]));
      yield* turned;
      const whileAway = yield* keptIdsIn(opened.file);
      yield* opened.away(false);
      yield* Fiber.join(answering);
      yield* opened.close;

      assert.deepEqual(
        { whileAway, reopened: yield* keptIdsIn(opened.file) },
        { whileAway: ids([first]), reopened: ids([first, second]) },
      );
    }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "a stored read that waits through a close in the background and a reopen reads its rows from disk and counts as on disk",
  () =>
    Effect.gen(function* () {
      const opened = yield* deviceOpened(yield* temporaryDirectoryScoped(), everyThread);
      yield* opened.away(true);
      const reading = yield* Effect.forkChild(keptIds(opened.pool));
      yield* turned;
      yield* opened.away(false);
      const read = yield* Fiber.join(reading);
      const onDisk = opened.pool.standing(INBOX_THREAD)?.onDisk;
      yield* opened.close;

      assert.deepEqual({ read, onDisk }, { read: ids(everyThread), onDisk: true });
    }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "a process away past its kept store's claim comes back to the front reading the threads it keeps, and a thread answered then is kept for the next process though the process is suspended again at every step of its write",
  () =>
    Effect.gen(function* () {
      const answered = row(200, { updatedAt: NOW - MINUTE / 2 });
      const clock = { at: NOW, suspended: 0 };

      const opened = yield* deviceOpened(yield* temporaryDirectoryScoped(), everyThread, () => {
        clock.at += clock.suspended;

        return clock.at;
      });

      const held = yield* opened.pool.stand(INBOX_THREAD, inboxRead);
      yield* opened.away(true);
      clock.at += PAST_CLAIM;
      yield* opened.away(false);
      const read = yield* keptIds(opened.pool);
      clock.suspended = PAST_CLAIM;
      yield* held.answer([answered]);
      yield* opened.close;

      assert.deepEqual(
        { read, next: yield* keptIdsIn(opened.file) },
        { read: ids(everyThread), next: ids([...everyThread, answered]) },
      );
    }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "a device's own store answers a window of rows at once while it is open, and not while it is closed in the background",
  () =>
    Effect.gen(function* () {
      const [first] = recent;
      assert.ok(first !== undefined);
      const opened = yield* deviceOpened(yield* temporaryDirectoryScoped(), everyThread);
      yield* keptIds(opened.pool);
      yield* TestClock.adjust("1 minute");
      yield* keptIds(opened.pool);

      const now = () =>
        opened.pool.rowsNow(INBOX_THREAD, { where: { id: first.id } })?.map(({ id }) => id);

      const front = now();
      yield* opened.away(true);
      const whileAway = now();
      yield* opened.away(false);
      const back = now();
      yield* opened.close;

      assert.deepEqual(
        { front, whileAway, back },
        { front: [first.id], whileAway: undefined, back: [first.id] },
      );
    }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "the kept Inbox drawn while its store is closed in the background still counts as on disk",
  () =>
    Effect.gen(function* () {
      const opened = yield* deviceOpened(yield* temporaryDirectoryScoped(), everyThread);
      yield* opened.pool.stand(INBOX_THREAD, inboxRead);
      yield* opened.away(true);
      const standing = opened.pool.standing(INBOX_THREAD);
      yield* opened.away(false);
      yield* opened.close;

      assert.equal(standing?.onDisk, true);
    }).pipe(Effect.scoped, Effect.provide(device)),
);

function counted() {
  let opened = 0;
  let open = 0;
  const failing = { reopen: 0, close: 0 };

  const opening = async () => {
    if (failing.reopen > 0) {
      failing.reopen -= 1;
      throw new Error("the file is locked");
    }

    opened += 1;
    open += 1;

    return opened;
  };

  const closing = async () => {
    if (failing.close > 0) {
      failing.close -= 1;
      throw new Error("the file is busy");
    }

    open -= 1;
  };

  return { opening, closing, failing, open: () => open };
}

it.effect(
  "a reopen that fails refuses the reads asked after it at once, and the next return to the front reopens the store",
  () =>
    Effect.gen(function* () {
      const files = counted();
      const store = parked(yield* Effect.promise(files.opening), files.opening, files.closing);
      yield* Effect.promise(() => store.park());
      files.failing.reopen = 1;
      yield* Effect.promise(() => store.resume());

      const afterFailure = yield* Effect.promise(() =>
        store.use(async (file) => file).then(String, () => "refused"),
      );

      yield* Effect.promise(() => store.resume());
      const afterRetry = yield* Effect.promise(() => store.use(async (file) => file));

      assert.deepEqual(
        { afterFailure, afterRetry, open: files.open() },
        { afterFailure: "refused", afterRetry: 2, open: 1 },
      );
    }),
);

it.effect(
  "a return to the front while a write still holds the store open serves reads at once from the same connection, and a later move to the background still closes it",
  () =>
    Effect.gen(function* () {
      const files = counted();
      const store = parked(yield* Effect.promise(files.opening), files.opening, files.closing);
      let finish: () => void = () => undefined;

      const writing = store.use(
        () =>
          new Promise<void>((done) => {
            finish = done;
          }),
      );

      yield* turned;
      const parking = store.park();
      yield* turned;
      const whileAway = store.now();
      const resuming = store.resume();
      const inFront = store.now();
      const read = yield* Effect.promise(() => store.use(async (file) => file));
      yield* Effect.promise(() => Promise.all([parking, resuming]));
      const parkedAgain = store.park();
      finish();
      yield* Effect.promise(() => Promise.all([writing, parkedAgain]));

      assert.deepEqual(
        { whileAway, inFront, read, now: store.now(), open: files.open() },
        { whileAway: undefined, inFront: 1, read: 1, now: undefined, open: 0 },
      );
    }),
);

it.effect("a move to the background whose close fails keeps the store open for its reads", () =>
  Effect.gen(function* () {
    const files = counted();
    const store = parked(yield* Effect.promise(files.opening), files.opening, files.closing);
    files.failing.close = 1;
    yield* Effect.promise(() => store.park());
    const read = yield* Effect.promise(() => store.use(async (file) => file));
    yield* Effect.promise(() => store.park());

    assert.deepEqual({ read, open: files.open() }, { read: 1, open: 0 });
  }),
);
