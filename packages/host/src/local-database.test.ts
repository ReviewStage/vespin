import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { entityPool, ephemeral, NOT_KEPT } from "@repo/sync";
import { Context, Effect, Exit, Fiber, Layer, Path, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { afterEach, expect, vi } from "vitest";
import { DEVICE_KEPT_KINDS } from "./device-stored.js";
import { localHeldKept } from "./held-kept.js";
import { INBOX_THREAD } from "./inbox-collections.js";
import { KEPT_LIST } from "./kept-lists.js";
import { KEEPS_INBOX, localCopy } from "./local-copy.js";
import {
  keptRowsHash,
  type LocalDatabaseConnection,
  LocalDatabaseDriver,
  openLocalDatabase,
} from "./local-database.js";
import { localRows } from "./local-rows.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer, nodeSqlitePrimitives } from "./node/index.js";
import { storageTelemetryIn } from "./storage-telemetry.js";

const ACCOUNT = "account-1";

const WRITTEN_AT_READ = 1;

const TEMP_STORE_MEMORY = 2;

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

afterEach(() => vi.restoreAllMocks());

const databaseFile = (root: string, accountId: string) =>
  Effect.map(Path.Path, (path) => path.join(root, "accounts", accountId, "local.sqlite"));

const count = (root: string, accountId: string, table: string) =>
  Effect.scoped(
    Effect.map(
      openLocalDatabase(root, accountId),
      (database) => database.prepare(`SELECT count(*) AS n FROM ${table}`).all()[0]?.n,
    ),
  );

const filled = (root: string, accountId: string) =>
  Effect.scoped(
    Effect.map(openLocalDatabase(root, accountId), (database) => {
      database.prepare("INSERT INTO row VALUES (?, ?, ?)").run("plan", "p1", "{}");
      database
        .prepare("INSERT INTO held VALUES (?, ?, ?, ?, ?)")
        .run("taskList", "", "plan", "p1", 0);
      database.prepare("INSERT INTO cursor VALUES (?, ?, ?)").run("taskList", "", "7");
      database
        .prepare("INSERT INTO outbox (name, idempotency_key, input) VALUES (?, ?, ?)")
        .run("renameTask", "k1", "{}");
      database.prepare("INSERT INTO refused (entry) VALUES (?)").run("{}");
    }),
  );

it.effect("opens a database the user alone may read, holding every table", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const fileSystem = yield* FileSystem.FileSystem;

    const tables = yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
        database
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .all()
          .map((table) => table.name)
          .sort(),
      ),
    );

    assert.deepEqual(tables, [
      "cursor",
      "draft",
      "held",
      "held_read",
      "meta",
      "outbox",
      "refused",
      "row",
    ]);
    const info = yield* fileSystem.stat(yield* databaseFile(root, ACCOUNT));
    assert.equal(info.mode & 0o777, 0o600);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("sorts in memory, never spilling a sort to a file on main's disk", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();

    const [stored] = yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
        database.prepare("PRAGMA temp_store").all(),
      ),
    );

    assert.equal(stored?.temp_store, TEMP_STORE_MEMORY);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const INVITATION = {
  id: "invitation-1",
  email: "grace@app.test",
  role: null,
  expiresAt: 1,
  workspaceId: "workspace-1",
};

it.effect("keeps the kept rows and held reads an older build left at older shapes", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const { name: read, kind } = KEPT_LIST.INVITATIONS;
    const invitations = { read, kind, workspace: undefined };
    const held = { read: "memories", version: 1, key: "workspace-1" };
    const answer = '"older \u{1F642}"';

    yield* filled(root, ACCOUNT);
    yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) => {
        database.exec(`
          PRAGMA user_version = 0;
          DELETE FROM meta;
          INSERT INTO meta VALUES ('schemaHash', 'older shapes');
          DROP TABLE held_read;
          CREATE TABLE held_read (
            read TEXT NOT NULL,
            key TEXT NOT NULL,
            version INTEGER NOT NULL,
            at INTEGER NOT NULL,
            json TEXT NOT NULL,
            PRIMARY KEY (read, key)
          ) WITHOUT ROWID;
        `);
        database
          .prepare("INSERT INTO held_read VALUES (?, ?, ?, ?, ?)")
          .run(held.read, held.key, held.version, 1, answer);
        database
          .prepare("INSERT INTO row VALUES (?, ?, ?)")
          .run(invitations.kind, INVITATION.id, JSON.stringify(INVITATION));
        database
          .prepare("INSERT INTO row VALUES (?, ?, ?)")
          .run(invitations.kind, "gone/shape", "{}");

        for (const [position, key] of [INVITATION.id, "gone/shape"].entries())
          database
            .prepare("INSERT INTO held VALUES (?, ?, ?, ?, ?)")
            .run(invitations.read, "", invitations.kind, key, position);
        database.prepare("INSERT INTO cursor VALUES (?, ?, ?)").run(invitations.read, "", '"7"');
      }),
    );

    const [loaded, kept, size] = yield* Effect.scoped(
      Effect.flatMap(openLocalDatabase(root, ACCOUNT), (database) =>
        Effect.all([
          localRows(database).loaded(invitations),
          localHeldKept(database, storageTelemetryIn(Context.empty())).loaded(held),
          Effect.sync(() => database.prepare("SELECT size FROM held_read").all()[0]?.size),
        ]),
      ),
    );

    assert.deepEqual(loaded, { rows: [INVITATION], cursor: undefined });
    assert.equal(kept, answer);
    assert.equal(size, answer.length);
    assert.equal(yield* count(root, ACCOUNT, "outbox"), 1);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const MEMBER = { userId: "user-1", name: "Dana", image: null };

const KEPT_READS = [
  { ...KEPT_LIST.INVITATIONS, key: INVITATION.id, row: INVITATION },
  { ...KEPT_LIST.FORMER, key: MEMBER.userId, row: MEMBER },
];

const keptReadsAfter = Effect.fnUntraced(function* (
  before: (database: LocalDatabaseConnection) => void,
) {
  const root = yield* temporaryDirectoryScoped();

  yield* Effect.scoped(
    Effect.map(openLocalDatabase(root, ACCOUNT), (database) => {
      const row = database.prepare("INSERT INTO row VALUES (?, ?, ?)");
      const held = database.prepare("INSERT INTO held VALUES (?, ?, ?, ?, ?)");

      for (const { name, kind, key, row: kept } of KEPT_READS) {
        const texts = { [key]: JSON.stringify(kept), "gone/shape": "{}", corrupt: "{" };

        for (const [position, [at, text]] of Object.entries(texts).entries()) {
          row.run(kind, at, text);
          held.run(name, "", kind, at, position);
        }

        database.prepare("INSERT INTO cursor VALUES (?, ?, ?)").run(name, "", '"7"');
      }

      database.prepare("INSERT INTO cursor VALUES (?, ?, ?)").run("retiredRead", "", '"7"');
      before(database);
    }),
  );

  return yield* Effect.scoped(
    Effect.map(openLocalDatabase(root, ACCOUNT), (database) => {
      const keys = (table: string, kind: string) =>
        database
          .prepare(`SELECT key FROM ${table} WHERE kind = ? ORDER BY key`)
          .all(kind)
          .map(({ key }) => key);

      const cursorOf = (read: string) =>
        database.prepare("SELECT cursor FROM cursor WHERE read = ?").all(read)[0]?.cursor;

      const [invitations, former] = KEPT_READS.map(({ name, kind }) => ({
        rows: keys("row", kind),
        held: keys("held", kind),
        cursor: cursorOf(name),
      }));

      return {
        invitations,
        former,
        retired: { rows: keys("row", "retiredKind"), cursor: cursorOf("retiredRead") },
        wholeHash: database.prepare("SELECT value FROM meta WHERE key = 'schemaHash'").all(),
      };
    }),
  );
});

const untouched = (key: string) => {
  const keys = [key, "corrupt", "gone/shape"].sort();

  return { rows: keys, held: keys, cursor: '"7"' };
};

const readAgain = (key: string) => ({ rows: [key], held: [key], cursor: null });

const NOTHING_CHANGED = {
  invitations: untouched(INVITATION.id),
  former: untouched(MEMBER.userId),
  retired: { rows: [], cursor: '"7"' },
  wholeHash: [],
};

const RETIRED_GONE = { ...NOTHING_CHANGED, retired: { rows: [], cursor: null } };

const INVITATIONS_CHANGED = { ...RETIRED_GONE, invitations: readAgain(INVITATION.id) };

const EVERY_KIND_CHANGED = { ...INVITATIONS_CHANGED, former: readAgain(MEMBER.userId) };

const INVITATIONS_HASH_OLDER = `
  UPDATE meta SET value = 'older shape' WHERE key = 'schemaHash:workspaceInvitation';
`;

const RETIRED_KIND_LAID = `
  INSERT INTO row VALUES ('retiredKind', 'r1', '{}');
  INSERT INTO meta VALUES ('schemaHash:retiredKind', 'older shape');
`;

const KIND_HASHES_GONE = "DELETE FROM meta WHERE key LIKE 'schemaHash:%';";

const wholeHashLaid = (hash: string) => `INSERT INTO meta VALUES ('schemaHash', '${hash}');`;

it.effect.each([
  ["touches nothing where no kind's schema changed", () => "", NOTHING_CHANGED],
  [
    "lets go of the misshapen and corrupt rows and the cursors of the changed kind alone",
    () => INVITATIONS_HASH_OLDER,
    INVITATIONS_CHANGED,
  ],
  [
    "lets go of the rows of a kind no longer kept, leaving the kept kinds alone",
    () => RETIRED_KIND_LAID,
    RETIRED_GONE,
  ],
  [
    "keeps every cursor of a store with only the whole hash, where that hash is this build's",
    (whole: string) => `${KIND_HASHES_GONE}${wholeHashLaid(whole)}`,
    NOTHING_CHANGED,
  ],
  [
    "reads every kind again in a store with only the whole hash, where that hash is another",
    () => `${KIND_HASHES_GONE}${wholeHashLaid("older shapes")}`,
    EVERY_KIND_CHANGED,
  ],
  [
    "reads every kind again where an older build wrote last, though the hashes by kind still match",
    () => wholeHashLaid("older shapes"),
    EVERY_KIND_CHANGED,
  ],
] as const)("an open of the kept rows %s", ([, sql, expected]) =>
  Effect.gen(function* () {
    const whole = yield* keptRowsHash;

    assert.deepEqual(yield* keptReadsAfter((database) => database.exec(sql(whole))), expected);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect(
  "loads a kept read's keys with its own cursor and its rows as they stand, through async reads a write lands between",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      const { name: read, kind } = KEPT_LIST.TASK_LIST_PLANS;
      const plans = { read, kind, workspace: undefined };
      const padding = "x".repeat(4_000);
      const keys = Array.from({ length: 200 }, (_, at) => `p${at}`);
      const plan = (key: string, title: string) => ({ id: key, title, padding });

      const loaded = yield* Effect.scoped(
        Effect.flatMap(openLocalDatabase(root, ACCOUNT), (database) => {
          for (const [position, key] of keys.entries()) {
            database
              .prepare("INSERT INTO row VALUES (?, ?, ?)")
              .run(kind, key, JSON.stringify(plan(key, "kept")));
            database
              .prepare("INSERT INTO held VALUES (?, ?, ?, ?, ?)")
              .run(read, "", kind, key, position);
          }

          database.prepare("INSERT INTO cursor VALUES (?, ?, ?)").run(read, "", '"7"');

          let reads = 0;

          const writtenMeanwhile = () => {
            database.prepare("DELETE FROM held WHERE read = ? AND key = ?").run(read, "p100");
            database.prepare("DELETE FROM row WHERE kind = ? AND key = ?").run(kind, "p100");
            database
              .prepare("UPDATE row SET row = ? WHERE kind = ? AND key = ?")
              .run(JSON.stringify(plan("p5", "renamed")), kind, "p5");
            database
              .prepare("INSERT INTO row VALUES (?, ?, ?)")
              .run(kind, "p200", JSON.stringify(plan("p200", "kept")));
            database
              .prepare("INSERT INTO held VALUES (?, ?, ?, ?, ?)")
              .run(read, "", kind, "p200", keys.length);
            database.prepare("UPDATE cursor SET cursor = ? WHERE read = ?").run('"8"', read);
          };

          const waiting: LocalDatabaseConnection = {
            ...database,
            allAsync: async (sql, parameters) => {
              await Promise.resolve();

              if (reads === WRITTEN_AT_READ) writtenMeanwhile();
              reads += 1;

              return database.prepare(sql).all(...parameters);
            },
          };

          return localRows(waiting).loaded(plans);
        }),
      );

      assert.deepEqual(loaded, {
        rows: keys
          .filter((key) => key !== "p100")
          .map((key) => plan(key, key === "p5" ? "renamed" : "kept")),
        cursor: "7",
      });
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("keeps a kept answer too big for one transaction whole, with its cursor", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const { name: read, kind } = KEPT_LIST.TASK_LIST_PLANS;
    const keys = Array.from({ length: 1_201 }, (_, at) => `p${at}`);
    const plan = (key: string) => ({ id: key, title: `Plan ${key}` });

    const loaded = yield* Effect.scoped(
      Effect.flatMap(openLocalDatabase(root, ACCOUNT), (database) =>
        Effect.andThen(
          localRows(database).answered({
            read,
            kind,
            workspace: undefined,
            cursor: "7",
            upserted: keys.map((key) => ({ key, row: plan(key) })),
            deleted: [],
            held: { every: keys },
          }),
          localRows(database).loaded({ read, kind, workspace: undefined }),
        ),
      ),
    );

    assert.deepEqual(loaded, { rows: keys.map(plan), cursor: "7" });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect(
  "keeps a whole answer's held order and cursor together across a write cut off before its end",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      const { name: read, kind } = KEPT_LIST.TASK_LIST_PLANS;
      const name = { read, kind, workspace: undefined };
      const plan = (key: string) => ({ id: key, title: `Plan ${key}` });
      const first = Array.from({ length: 600 }, (_, at) => `p${at}`);
      const next = ["p600", ...first.filter((key) => key !== "p3")];

      const answer = (keys: readonly string[], cursor: string) => ({
        ...name,
        cursor,
        upserted: keys.map((key) => ({ key, row: plan(key) })),
        deleted: [],
        held: { every: keys },
      });

      const opened = <A>(step: (database: LocalDatabaseConnection) => Effect.Effect<A>) =>
        Effect.scoped(Effect.flatMap(openLocalDatabase(root, ACCOUNT), step));

      yield* opened((database) => localRows(database).answered(answer(first, "7")));

      yield* opened((database) => {
        const cutOff: LocalDatabaseConnection = {
          ...database,
          prepare: (sql) => {
            if (sql.startsWith("INSERT OR REPLACE INTO cursor")) throw new Error("killed");

            return database.prepare(sql);
          },
        };

        return localRows(cutOff).answered(answer(next, "8"));
      });

      expect(yield* opened((database) => localRows(database).loaded(name))).toEqual({
        rows: first.map(plan),
        cursor: "7",
      });

      yield* opened((database) => localRows(database).answered(answer(next, "8")));

      expect(yield* opened((database) => localRows(database).loaded(name))).toEqual({
        rows: next.map(plan),
        cursor: "8",
      });
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("keeps the row of an answer written while a bigger one is still being written", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const { name: read, kind } = KEPT_LIST.TASK_LIST_PLANS;
    const other = KEPT_LIST.TASK_LIST_AGENTS.name;
    const keys = Array.from({ length: 1_201 }, (_, at) => `p${at}`);
    const plan = (key: string, title: string) => ({ id: key, title });

    const loaded = yield* Effect.scoped(
      Effect.flatMap(openLocalDatabase(root, ACCOUNT), (database) =>
        Effect.gen(function* () {
          const rows = localRows(database);

          const writing = yield* Effect.forkChild(
            rows.answered({
              read,
              kind,
              workspace: undefined,
              upserted: keys.map((key) => ({ key, row: plan(key, "first") })),
              deleted: [],
              held: { every: keys },
              cursor: undefined,
            }),
          );

          yield* Effect.yieldNow;

          yield* rows.answered({
            read: other,
            kind,
            workspace: undefined,
            upserted: [{ key: "p1200", row: plan("p1200", "renamed") }],
            deleted: [],
            held: { every: ["p1200"] },
            cursor: undefined,
          });

          yield* Fiber.join(writing);

          return yield* rows.loaded({ read: other, kind, workspace: undefined });
        }),
      ),
    );

    assert.deepEqual(loaded?.rows, [plan("p1200", "renamed")]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("never opens another account's database", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* filled(root, ACCOUNT);

    assert.equal(yield* count(root, "account-2", "outbox"), 0);
    assert.equal(yield* count(root, ACCOUNT, "outbox"), 1);

    const climbed = yield* Effect.exit(Effect.scoped(openLocalDatabase(root, "../account-1")));
    assert.ok(Exit.isFailure(climbed));
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("keeps and loads held reads in a database an older build kept them in", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const name = { read: "memories", version: 1, key: "workspace-1" };

    yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) => {
        database.exec(`
          PRAGMA user_version = 0;
          DROP TABLE held_read;
          CREATE TABLE held_read (
            read TEXT NOT NULL,
            key TEXT NOT NULL,
            version INTEGER NOT NULL,
            at INTEGER NOT NULL,
            json TEXT NOT NULL,
            PRIMARY KEY (read, key)
          ) WITHOUT ROWID;
        `);
        database
          .prepare("INSERT INTO held_read VALUES (?, ?, ?, ?, ?)")
          .run(name.read, name.key, name.version, 1, '"older"');
      }),
    );

    const loaded = yield* Effect.scoped(
      Effect.flatMap(openLocalDatabase(root, ACCOUNT), (database) => {
        const held = localHeldKept(database, storageTelemetryIn(Context.empty()));

        return Effect.andThen(
          held.kept(name, '"newer"', { entries: 10, characters: 1024 }),
          held.loaded(name),
        );
      }),
    );

    assert.equal(loaded, '"newer"');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("migrates an older build's tables at the first open alone", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    const exec = vi.spyOn(DatabaseSync.prototype, "exec");

    const migrationsAtOpen = Effect.gen(function* () {
      prepare.mockClear();
      exec.mockClear();
      yield* Effect.scoped(openLocalDatabase(root, ACCOUNT));

      return [...prepare.mock.calls, ...exec.mock.calls].flatMap(([sql]) =>
        /table_info|DELETE FROM held_read/u.test(sql) ? [sql] : [],
      );
    });

    assert.deepEqual(yield* migrationsAtOpen, [
      "PRAGMA table_info(held_read)",
      "PRAGMA table_info(outbox)",
      "DELETE FROM held_read WHERE size = 0",
    ]);
    assert.deepEqual(yield* migrationsAtOpen, []);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("lets go of a held read an older build kept in a sized table at the next open", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const name = { read: "memories", version: 1, key: "workspace-1" };

    yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) => {
        database.exec("PRAGMA user_version = 0;");
        database
          .prepare("INSERT INTO held_read (read, key, version, at, json) VALUES (?, ?, ?, ?, ?)")
          .run(name.read, name.key, name.version, 1, '"unsized"');
      }),
    );

    const loaded = yield* Effect.scoped(
      Effect.flatMap(openLocalDatabase(root, ACCOUNT), (database) =>
        localHeldKept(database, storageTelemetryIn(Context.empty())).loaded(name),
      ),
    );

    assert.equal(loaded, undefined);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect(
  "the desktop opens no kept store, and keeps no stored kind on disk, until a family names one, so the Inbox stands in memory and reads whole",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* temporaryDirectoryScoped("local-database-desktop-");
        const local = yield* localCopy(yield* sqliteBackend(root));

        yield* local.open(ACCOUNT, {
          kept: () => [],
          moves: Stream.empty,
          restored: () => Effect.void,
        });

        const pool = yield* entityPool({
          mintKey: () => "key",
          replayedForMs: Number.POSITIVE_INFINITY,
          replayRefused: Effect.void,
          store: local.store,
        });

        yield* pool.stand(INBOX_THREAD, {
          owns: true,
          kept: ephemeral(NOT_KEPT.KIND),
          redraw: () => Effect.void,
          confirmation: () => undefined,
        });

        const path = yield* Path.Path;
        const fileSystem = yield* FileSystem.FileSystem;

        assert.deepEqual(
          {
            storeOpened: yield* fileSystem.exists(
              path.join(root, "accounts", ACCOUNT, "collections.sqlite"),
            ),
            inboxKept: local.keepsInbox,
            onDisk: pool.standing(INBOX_THREAD)?.onDisk,
          },
          { storeOpened: false, inboxKept: KEEPS_INBOX.NEVER, onDisk: false },
        );
      }),
    ).pipe(Effect.provide(platform)),
);

const DEVICE_KEPT_DRIVER = Layer.effect(
  LocalDatabaseDriver,
  Effect.gen(function* () {
    const driver = yield* LocalDatabaseDriver;

    return {
      ...driver,
      collections:
        driver.collections === undefined
          ? undefined
          : { ...driver.collections, kept: DEVICE_KEPT_KINDS },
    };
  }),
).pipe(Layer.provide(nodeSqliteDriverLayer));

it.effect("the desktop keeps the Inbox's words store", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("local-database-words-");
      const path = yield* Path.Path;
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = path.join(root, "accounts", ACCOUNT);
      const words = path.join(folder, "words.sqlite");
      yield* fileSystem.makeDirectory(folder, { recursive: true });
      yield* fileSystem.writeFileString(words, "left by a launch that kept the Inbox");

      const opened = yield* (yield* sqliteBackend(root)).open(ACCOUNT);
      yield* opened.collections;

      assert.deepEqual(
        {
          collections: yield* fileSystem.exists(path.join(folder, "collections.sqlite")),
          words: yield* fileSystem.exists(words),
        },
        { collections: true, words: true },
      );
    }),
  ).pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, DEVICE_KEPT_DRIVER))),
);

it.effect("opens the words store at the first search, waiting while the app is away", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped("local-database-words-");
    const node = yield* LocalDatabaseDriver;
    const { collections } = node;
    assert.ok(collections !== undefined);
    const wordsOpens: string[] = [];
    let live = 0;
    let changed: (away: boolean) => Promise<void> = () => Promise.resolve();

    const driver = LocalDatabaseDriver.of({
      ...node,
      collections: {
        kept: DEVICE_KEPT_KINDS,
        open: async (file) => ({ ...(await collections.open(file)), words: undefined }),
      },
      words: async (file) => {
        wordsOpens.push(file);
        const database = nodeSqlitePrimitives(file);
        live += 1;

        return {
          ...database,
          close: async () => {
            live -= 1;
            await database.close();
          },
        };
      },
      away: (listener) => {
        changed = listener;

        return () => undefined;
      },
    });

    const opened = Effect.flatMap(
      Effect.provideService(sqliteBackend(root), LocalDatabaseDriver, driver),
      (backend) => Effect.flatMap(backend.open(ACCOUNT), (store) => store.collections),
    );

    yield* Effect.scoped(opened);
    assert.equal(wordsOpens.length, 0, "a launch that never searches opens no words");

    yield* Effect.scoped(
      Effect.gen(function* () {
        const kept = yield* opened;
        assert.ok(kept !== undefined);

        yield* Effect.promise(() => changed(true));
        const search = kept.words.threadsSaying(["ship"]);
        yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));
        assert.equal(wordsOpens.length, 0, "the app is away");

        yield* Effect.promise(() => changed(false));
        assert.deepEqual(yield* Effect.promise(() => search), new Map());
        yield* Effect.promise(() => kept.words.threadsSaying(["ship"]));
        assert.deepEqual({ opens: wordsOpens.length, live }, { opens: 1, live: 1 });

        yield* Effect.promise(() => changed(true));
        assert.equal(live, 0, "parked with the app");
        yield* Effect.promise(() => changed(false));
        assert.equal(live, 1);
      }),
    );
    assert.equal(live, 0, "closed with the account");
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
