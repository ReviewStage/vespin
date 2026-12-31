import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { LocalDatabaseDriver, openLocalDatabase } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import { previousStoreLaid } from "@repo/host/testing/previous-store";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { replicaStorageContract } from "@repo/sync/testing/replica-storage-contract";
import { Array as Arr, Effect, Layer, Predicate } from "effect";
import type { SQLiteBindParams, SQLiteBindValue } from "expo-sqlite";
import { expect } from "vitest";
import { expoFileSystem } from "./expo-file-system.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase, nodeValues } from "./node-sqlite-stand-in.js";

const ACCOUNT = "account-1";

function listed(params: SQLiteBindParams): readonly SQLiteBindValue[] {
  const values = Arr.isArray(params) ? params : Object.values(params);

  return values.map((value) => (Predicate.isBoolean(value) ? Number(value) : value));
}

function nodeAsyncConnection(file: string) {
  const database = new DatabaseSync(file);

  return {
    execAsync: async (source: string) => {
      database.exec(source);
    },
    getAllAsync: async <T>(source: string, params: SQLiteBindParams = []) =>
      // SAFETY: each statement TanStack's persistence reads names the columns of the row type it asks for.
      database.prepare(source).all(...nodeValues(listed(params))) as T[],
    runAsync: async (source: string, params: SQLiteBindParams = []) => {
      const ran = database.prepare(source).run(...nodeValues(listed(params)));

      return { lastInsertRowId: Number(ran.lastInsertRowid), changes: Number(ran.changes) };
    },
    getAllSync: (source: string, params: SQLiteBindParams) =>
      database.prepare(source).all(...nodeValues(listed(params))),
    closeAsync: async () => database.close(),
  };
}

const nodeOpenDatabaseAsync: Parameters<typeof expoSqliteDriver>[1] = async (
  name,
  _options,
  directory,
) => {
  const file = `${directory}/${name}`;

  return nodeAsyncConnection(file);
};

class NodeDirectory {
  private readonly path: string;

  constructor(uri: string) {
    this.path = fileURLToPath(uri);
  }

  get exists(): boolean {
    return existsSync(this.path) && statSync(this.path).isDirectory();
  }

  create(options: { readonly intermediates: boolean; readonly idempotent: boolean }): void {
    if (options.idempotent && this.exists) return;
    mkdirSync(this.path, { recursive: options.intermediates });
  }

  list(): readonly unknown[] {
    return readdirSync(this.path);
  }

  delete(): void {
    rmSync(this.path, { recursive: true });
  }
}

class NodeFile {
  private readonly path: string;

  constructor(uri: string) {
    this.path = fileURLToPath(uri);
  }

  get exists(): boolean {
    return existsSync(this.path) && statSync(this.path).isFile();
  }

  get parentDirectory(): NodeDirectory {
    return new NodeDirectory(pathToFileURL(dirname(this.path)).href);
  }

  textSync(): string {
    return readFileSync(this.path, "utf8");
  }

  writeSync(content: string | Uint8Array): void {
    writeFileSync(this.path, content);
  }

  moveSync(destination: NodeFile): void {
    renameSync(this.path, destination.path);
  }

  delete(): void {
    rmSync(this.path);
  }
}

const deviceWith = (accountDatabase: boolean) =>
  Layer.mergeAll(
    expoFileSystem({ File: NodeFile, Directory: NodeDirectory }),
    NodePath.layer,
    Layer.succeed(
      LocalDatabaseDriver,
      expoSqliteDriver(nodeOpenDatabase, nodeOpenDatabaseAsync, undefined, () =>
        Promise.resolve(accountDatabase),
      ),
    ),
  );

const device = deviceWith(false);

it.effect("keeps a row written through the driver for the next open", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));

    yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
        database.prepare("INSERT INTO row VALUES (?, ?, ?)").run("plan", "p1", '{"title":"Ship"}'),
      ),
    );

    const rows = yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
        database.prepare("SELECT kind, key, row FROM row WHERE kind = ?").all("plan"),
      ),
    );

    expect(rows).toEqual([{ kind: "plan", key: "p1", row: '{"title":"Ship"}' }]);
  }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "the kept collections let go of their file while the app is in the background, and a read asked there finishes once it reopens",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
      let open = 0;

      const counted: Parameters<typeof expoSqliteDriver>[1] = async (name, options, directory) => {
        const database = await nodeOpenDatabaseAsync(name, options, directory);
        open += 1;

        return {
          ...database,
          closeAsync: async () => {
            open -= 1;
            await database.closeAsync();
          },
        };
      };

      const { collections } = expoSqliteDriver(nodeOpenDatabase, counted);
      assert.ok(collections !== undefined);
      const kept = yield* Effect.promise(() => collections.open(`${root}/collections.sqlite`));
      const { parking, generations } = kept;
      assert.ok(parking !== undefined && generations?.claimCacheGeneration !== undefined);
      yield* Effect.promise(() => parking.park());
      const whileAway = open;
      const claiming = generations.claimCacheGeneration("inboxThread");
      yield* Effect.promise(() => parking.resume());
      const claimed = yield* Effect.promise(() => claiming);
      yield* Effect.promise(() => kept.close());

      expect({ whileAway, claimed: claimed.claimId.length > 0, afterClose: open }).toEqual({
        whileAway: 0,
        claimed: true,
        afterClose: 0,
      });
    }),
);

it.effect(
  "a move to the background while a write transaction is open lets it commit before the file closes",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
      let parkMidway: (() => Promise<void>) | undefined;
      let parkedMidway: (parked: Promise<void>) => void = () => undefined;

      const midway = new Promise<void>((parked) => {
        parkedMidway = parked;
      });

      let open = 0;

      const parkingMidway: Parameters<typeof expoSqliteDriver>[1] = async (
        name,
        options,
        directory,
      ) => {
        const database = await nodeOpenDatabaseAsync(name, options, directory);
        open += 1;

        return {
          ...database,
          execAsync: async (source: string) => {
            await database.execAsync(source);
            const park = parkMidway;

            if (source !== "BEGIN IMMEDIATE" || park === undefined) return;
            parkMidway = undefined;
            parkedMidway(park());
          },
          closeAsync: async () => {
            open -= 1;
            await database.closeAsync();
          },
        };
      };

      const { collections } = expoSqliteDriver(nodeOpenDatabase, parkingMidway);
      assert.ok(collections !== undefined);
      const kept = yield* Effect.promise(() => collections.open(`${root}/collections.sqlite`));
      const { parking, generations } = kept;
      assert.ok(parking !== undefined && generations?.claimCacheGeneration !== undefined);
      parkMidway = parking.park;

      const claiming = generations.claimCacheGeneration("inboxThread").then(
        () => "claimed",
        (cause: unknown) => String(cause),
      );

      yield* Effect.promise(() => midway);
      const whileAway = open;
      yield* Effect.promise(() => parking.resume());
      const claimed = yield* Effect.promise(() => claiming);
      yield* Effect.promise(() => kept.close());

      expect({ whileAway, claimed }).toEqual({ whileAway: 0, claimed: "claimed" });
    }),
);

type OpenAsync = Parameters<typeof expoSqliteDriver>[1];

type AsyncConnection = Awaited<ReturnType<OpenAsync>>;

const openedKept = Effect.gen(function* () {
  const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
  const connections: { readonly own: boolean; readonly database: AsyncConnection }[] = [];

  const recorded: OpenAsync = async (name, options, directory) => {
    const database = await nodeOpenDatabaseAsync(name, options, directory);
    connections.push({ own: options?.useNewConnection === true, database });

    return database;
  };

  const { collections, words } = expoSqliteDriver(nodeOpenDatabase, recorded);
  assert.ok(collections !== undefined && words !== undefined);
  const file = `${root}/collections.sqlite`;

  const kept = yield* Effect.acquireRelease(
    Effect.promise(() => collections.open(file)),
    (database) => Effect.promise(() => database.close()),
  );

  const { readNow, parking, generations } = kept;
  assert.ok(readNow !== undefined && parking !== undefined);
  assert.ok(generations !== undefined);

  return {
    root,
    file,
    connections,
    words,
    readNow,
    parking,
    generations,
  };
});

function settingsOf({ own, database }: { own: boolean; database: AsyncConnection }) {
  const setting = (name: string) =>
    Object.values(database.getAllSync(`PRAGMA ${name}`, [])[0] ?? {})[0];

  return {
    own,
    journal: setting("journal_mode"),
    synchronous: setting("synchronous"),
    busy: setting("busy_timeout"),
    readOnly: setting("query_only"),
  };
}

const WRITER = { own: false, journal: "wal", synchronous: 1, busy: 5000, readOnly: 0 };

const READER = { own: true, journal: "wal", synchronous: 2, busy: 50, readOnly: 1 };

it.effect(
  "the kept collections open in WAL with a writer and a reader of their own, and a reopen in front sets both again",
  () =>
    Effect.gen(function* () {
      const { root, connections, words, parking } = yield* openedKept;
      const opened = connections.map(settingsOf);
      yield* Effect.promise(() => parking.park());
      yield* Effect.promise(() => parking.resume());
      const reopened = connections.slice(2).map(settingsOf);
      const wordsKept = yield* Effect.promise(() => words(`${root}/words.sqlite`));
      const wordsOpened = connections.slice(4).map(settingsOf);
      yield* Effect.promise(() => wordsKept.close());

      expect({ opened, reopened, wordsOpened }).toEqual({
        opened: [WRITER, READER],
        reopened: [WRITER, READER],
        wordsOpened: [WRITER],
      });
    }),
);

it.effect(
  "a synchronous read answers the last committed rows while an async write is open, and nothing while the store is closed in the background",
  () =>
    Effect.gen(function* () {
      const { connections, readNow, parking } = yield* openedKept;
      const [writer] = connections;
      assert.ok(writer !== undefined);
      const { execAsync, runAsync } = writer.database;
      const read = () => readNow("SELECT id FROM kept WHERE id > ? ORDER BY id", [0])?.length;
      yield* Effect.promise(() => execAsync("CREATE TABLE kept (id INTEGER PRIMARY KEY)"));
      yield* Effect.promise(() => runAsync("INSERT INTO kept VALUES (?)", [1]));
      yield* Effect.promise(() => execAsync("BEGIN IMMEDIATE"));
      yield* Effect.promise(() => runAsync("INSERT INTO kept VALUES (?)", [2]));
      const whileWriting = read();
      yield* Effect.promise(() => execAsync("COMMIT"));
      const committed = read();
      yield* Effect.promise(() => parking.park());
      const whileAway = read();
      yield* Effect.promise(() => parking.resume());

      expect({ whileWriting, committed, whileAway, inFront: read() }).toEqual({
        whileWriting: 1,
        committed: 2,
        whileAway: undefined,
        inFront: 2,
      });
    }),
);

const HOLDS_WRITE_LOCK = `
const { DatabaseSync } = require("node:sqlite");
const { parentPort, workerData } = require("node:worker_threads");
const database = new DatabaseSync(workerData);
database.exec("BEGIN IMMEDIATE");
parentPort.postMessage("held");
setTimeout(() => { database.exec("COMMIT"); database.close(); }, 200);
`;

it.live("a write waits out another connection's write lock instead of failing busy", () =>
  Effect.gen(function* () {
    const { file, generations } = yield* openedKept;
    assert.ok(generations.claimCacheGeneration !== undefined);

    yield* Effect.promise(
      () =>
        new Promise((held, failed) => {
          const worker = new Worker(HOLDS_WRITE_LOCK, { eval: true, workerData: file });
          worker.once("message", held);
          worker.once("error", failed);
        }),
    );

    const impatient = new DatabaseSync(file);
    expect(() => impatient.exec("BEGIN IMMEDIATE")).toThrow("locked");
    impatient.close();
    const claiming = generations.claimCacheGeneration("inboxThread");
    const claimed = yield* Effect.promise(() => claiming);

    expect(claimed.claimId.length).toBeGreaterThan(0);
  }),
);

it.effect("a local database whose settings are refused closes its connection", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
    let closed = 0;

    const refusing: Parameters<typeof expoSqliteDriver>[0] = (name, options, directory) => {
      const database = nodeOpenDatabase(name, options, directory);

      return {
        ...database,
        execSync: () => {
          throw new Error("refused");
        },
        closeSync: () => {
          closed += 1;
          database.closeSync();
        },
      };
    };

    const { open } = expoSqliteDriver(refusing, nodeOpenDatabaseAsync);

    expect(() => open(`${root}/local.sqlite`)).toThrow("refused");
    expect(closed).toBe(1);
  }),
);

it.effect("a kept store whose file is no database closes its connection as its open fails", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
    const file = `${root}/collections.sqlite`;
    writeFileSync(file, "not a database".repeat(100));
    let open = 0;

    const counted: OpenAsync = async (name, options, directory) => {
      const database = await nodeOpenDatabaseAsync(name, options, directory);
      open += 1;

      return {
        ...database,
        closeAsync: async () => {
          open -= 1;
          await database.closeAsync();
        },
      };
    };

    const { collections } = expoSqliteDriver(nodeOpenDatabase, counted);
    assert.ok(collections !== undefined);

    const opened = yield* Effect.promise(() =>
      collections.open(file).then(
        () => "opened",
        () => "failed",
      ),
    );

    expect({ opened, open }).toEqual({ opened: "failed", open: 0 });
  }),
);

it.effect("a bigint past a double's range binds whole on both paths", () =>
  Effect.gen(function* () {
    const { root, readNow } = yield* openedKept;
    const whole = 9_223_372_036_854_775_807n;
    const { open } = expoSqliteDriver(nodeOpenDatabase, nodeOpenDatabaseAsync);
    const database = open(`${root}/whole.sqlite`);
    database.exec("CREATE TABLE whole (id INTEGER PRIMARY KEY)");
    database.prepare("INSERT INTO whole VALUES (?)").run(whole);

    const written = database
      .prepare("SELECT CAST(id AS TEXT) AS id FROM whole WHERE id = ?")
      .all(whole);

    database.close();

    expect({ written, read: readNow("SELECT CAST(? AS TEXT) AS id", [whole]) }).toEqual({
      written: [{ id: String(whole) }],
      read: [{ id: String(whole) }],
    });
  }),
);

it.live("queues a write from the background, holding no file open once it is written", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
    let connections = 0;
    let changed: (away: boolean) => Promise<void> = async () => undefined;

    const counted: typeof nodeOpenDatabaseAsync = async (...place) => {
      const connection = await nodeOpenDatabaseAsync(...place);
      connections += 1;

      return {
        ...connection,
        closeAsync: async () => {
          await connection.closeAsync();
          connections -= 1;
        },
      };
    };

    const { collections, ...driver } = expoSqliteDriver(
      nodeOpenDatabase,
      counted,
      (listener) => {
        changed = listener;

        return () => undefined;
      },
      () => Promise.resolve(true),
    );

    const backend = yield* sqliteBackend(root).pipe(
      Effect.provide(
        Layer.succeed(LocalDatabaseDriver, {
          ...driver,
          ...(collections === undefined
            ? undefined
            : { collections: { ...collections, kept: "every" } }),
        }),
      ),
    );

    const { queues, collections: opening } = yield* backend.open(ACCOUNT);

    const kept = yield* opening;

    if (queues === undefined || kept === undefined)
      return yield* Effect.die("the phone keeps none");
    yield* Effect.addFinalizer(() => kept.unparked ?? Effect.void);
    yield* Effect.promise(() => kept.words.threadsSaying(["ship"]));
    yield* Effect.promise(() => changed(true));
    expect(connections).toBe(0);

    const reply = { name: "messages.send", key: "k1", input: { text: "On my way" }, laidAt: 5 };
    yield* queues.outbox.added(reply);
    expect(connections).toBe(0);

    yield* Effect.promise(() => changed(false));
    expect(yield* queues.outbox.restored).toEqual([reply]);
  }).pipe(Effect.scoped, Effect.provide(device)),
);

it.live("a held read the one account database keeps loads with no async step", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
    const { held } = yield* Effect.flatMap(sqliteBackend(root), (backend) => backend.open(ACCOUNT));

    if (held === undefined) return yield* Effect.die("the phone keeps no held reads");
    const name = { read: "pages", version: 1, key: "task-a" };
    yield* held.kept(name, '["Notes"]', { entries: 10, characters: 100 });

    expect(Effect.runSync(held.loaded(name))).toBe('["Notes"]');
  }).pipe(Effect.scoped, Effect.provide(deviceWith(true))),
);

const phoneContract = (name: string, accountDatabase: boolean) =>
  replicaStorageContract(
    name,
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));

      return {
        storage: yield* sqliteBackend(root),
        leftByPreviousBuild: (accountId: string) => previousStoreLaid(root, accountId),
      };
    }).pipe(Effect.provide(deviceWith(accountDatabase))),
  );

phoneContract("iOS's SQLite through the Expo driver", false);

phoneContract("iOS's one account database through the Expo driver", true);
