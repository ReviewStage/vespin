import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer } from "effect";
import { afterEach, vi } from "vitest";
import { keptCollectionsOver, keptSqliteStore, type SqlitePrimitives } from "./kept-sqlite.js";
import { portedKeptStore } from "./kept-sqlite-remote.js";
import { KEPT_KINDS, keptCollectionsAt, LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqlitePrimitives } from "./node/index.js";
import { accountDatabaseAt } from "./node/node-sqlite-driver.js";
import {
  type SqliteEvicted,
  SqliteReports,
  type StorageTelemetry,
  storageTelemetry,
} from "./storage-telemetry.js";
import { inProcessOver } from "./testing/in-process-kept-store.js";
import { localPlatform } from "./testing/local-store.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";
import { keptWordsIn } from "./web-store/web-kept-sqlite.js";

const SECRET = "words a member wrote";

const UNBOUNDED = Number.MAX_SAFE_INTEGER;

const ACCOUNT = "account-1";

afterEach(() => vi.restoreAllMocks());

function handClock() {
  const clock = { now: 0 };
  vi.spyOn(performance, "now").mockImplementation(() => clock.now);

  return clock;
}

const SECRET_READ = `SELECT '${SECRET}' AS said FROM outbox WHERE name = ?`;

const queried = (primitives: SqlitePrimitives) =>
  Effect.promise(async () => {
    await primitives.exec("CREATE TABLE IF NOT EXISTS outbox (name TEXT)");
    await primitives.run("INSERT INTO c_abc123_4 VALUES (?)", [SECRET]).catch(() => undefined);
    await primitives.all(SECRET_READ, [SECRET]);
    await primitives.all("SELECT 1 AS n FROM (SELECT 2)", []);
  });

const QUERIED = [
  { operation: "create", table: "outbox" },
  { operation: "insert", table: "collection_rows" },
  { operation: "select", table: "outbox" },
  { operation: "select", table: "other" },
];

const overNode = (telemetry: StorageTelemetry) => nodeSqlitePrimitives(":memory:", telemetry);

const overOpfs = (telemetry: StorageTelemetry) =>
  keptWordsIn({ execute: () => Promise.resolve([]) }, telemetry);

for (const [name, opened] of [
  ["node", overNode],
  ["OPFS", overOpfs],
] as const) {
  it.effect(`times each ${name} statement by its operation and table alone`, () => {
    const recording = recordingTelemetry();

    return Effect.gen(function* () {
      yield* queried(opened(yield* storageTelemetry));

      assert.deepEqual(
        recording.named("storage.sqlite.query").map(({ attributes }) => attributes),
        QUERIED,
      );
      assert.ok(!JSON.stringify(recording.metrics).includes(SECRET));
    }).pipe(Effect.provide(recording.layer));
  });

  it.effect(`warns of a ${name} statement over 50 ms, and of none at 50 ms`, () => {
    const recording = recordingTelemetry();

    return Effect.gen(function* () {
      const primitives = opened(yield* storageTelemetry);
      yield* queried(primitives);
      const warned = recording.warnings.length;
      let step = 50;
      let now = 0;

      vi.spyOn(performance, "now").mockImplementation(() => {
        now += step;

        return now;
      });
      yield* Effect.promise(() => primitives.all(SECRET_READ, [SECRET]));
      assert.equal(recording.warnings.length, warned);

      step = 51;
      yield* Effect.promise(() => primitives.all(SECRET_READ, [SECRET]));
      yield* Effect.yieldNow;

      assert.deepEqual(recording.warnings.slice(warned), [
        [["a SQLite query was slow"], { operation: "select", table: "outbox", milliseconds: 51 }],
      ]);
    }).pipe(Effect.provide(recording.layer));
  });
}

it.effect("tells a statement's wait for its turn from the time it ran", () => {
  const recording = recordingTelemetry();

  return Effect.gen(function* () {
    const clock = handClock();
    const primitives = nodeSqlitePrimitives(":memory:", yield* storageTelemetry);

    const store = yield* Effect.promise(() =>
      keptSqliteStore(
        {
          ...primitives,
          exec: async (sql) => {
            clock.now += 10;
            await primitives.exec(sql);
          },
        },
        { budgetBytes: UNBOUNDED },
      ),
    );

    yield* Effect.promise(async () => store.sized?.());
    recording.metrics.length = 0;

    yield* Effect.promise(() =>
      Promise.all(
        ["first", "second"].map((name) => store.opened({ name, version: 2, readsFrom: 1 })),
      ),
    );

    const attributes = { operation: "transaction" };
    assert.deepEqual(
      recording.metrics.filter(({ name }) => name.startsWith("storage.sqlite.queue")),
      [
        { name: "storage.sqlite.queue_wait", value: 0, attributes },
        { name: "storage.sqlite.queue_run", value: 20, attributes },
        { name: "storage.sqlite.queue_wait", value: 20, attributes },
        { name: "storage.sqlite.queue_run", value: 20, attributes },
      ],
    );
    yield* Effect.promise(() => store.close());
  }).pipe(Effect.provide(recording.layer));
});

it.effect("times an incremental vacuum, and records none where no page is free", () => {
  const recording = recordingTelemetry();

  return Effect.gen(function* () {
    const clock = handClock();
    const primitives = nodeSqlitePrimitives(":memory:", yield* storageTelemetry);

    const store = yield* Effect.promise(() =>
      keptSqliteStore(
        {
          ...primitives,
          exec: async (sql) => {
            if (sql.startsWith("PRAGMA incremental_vacuum")) clock.now += 10;
            await primitives.exec(sql);
          },
        },
        { budgetBytes: 0 },
      ),
    );

    yield* Effect.promise(async () => store.sized?.());
    assert.deepEqual(recording.named("storage.sqlite.vacuum"), []);

    yield* Effect.promise(async () => {
      await primitives.exec("CREATE TABLE filler (body BLOB)");
      await primitives.exec("INSERT INTO filler VALUES (zeroblob(400000))");
      await primitives.exec("DROP TABLE filler");
      await store.sized?.();
    });

    assert.deepEqual(recording.named("storage.sqlite.vacuum"), [
      { name: "storage.sqlite.vacuum", value: 20, attributes: { outcome: "ok" } },
    ]);
    yield* Effect.promise(() => store.close());
  }).pipe(Effect.provide(recording.layer));
});

const driverOf = (accountDatabase: boolean) =>
  Layer.effect(
    LocalDatabaseDriver,
    Effect.map(LocalDatabaseDriver, (node) => ({
      ...node,
      ...(node.collections === undefined
        ? undefined
        : { collections: { ...node.collections, kept: KEPT_KINDS.EVERY } }),
      account: { chosen: () => Promise.resolve(accountDatabase), open: accountDatabaseAt },
    })),
  ).pipe(Layer.provideMerge(localPlatform));

const TIMED = { OPEN: "storage.sqlite.open", MIGRATION: "storage.sqlite.migration" };

const openings = (recording: ReturnType<typeof recordingTelemetry>) =>
  recording.metrics.flatMap(({ name, attributes }) =>
    name === TIMED.OPEN || name === TIMED.MIGRATION ? [[name, attributes]] : [],
  );

for (const [accountDatabase, stores] of [
  [
    false,
    [
      [TIMED.OPEN, { store: "local", outcome: "ok" }],
      [TIMED.MIGRATION, { store: "local", migration: "tables", outcome: "ok" }],
      [TIMED.OPEN, { store: "collections", outcome: "ok" }],
    ],
  ],
  [
    true,
    [
      [TIMED.OPEN, { store: "account", outcome: "ok" }],
      [TIMED.MIGRATION, { store: "account", migration: "tables", outcome: "ok" }],
    ],
  ],
] as const) {
  it.live(
    `times opening and migrating ${accountDatabase ? "the account's one file" : "the local files"}`,
    () => {
      const recording = recordingTelemetry();

      return Effect.gen(function* () {
        const backend = yield* sqliteBackend(yield* temporaryDirectoryScoped());
        yield* (yield* backend.open(ACCOUNT)).collections;

        assert.deepEqual(openings(recording), stores);
      }).pipe(
        Effect.scoped,
        Effect.provide(Layer.merge(driverOf(accountDatabase), recording.layer)),
      );
    },
  );
}

it.live("records a migration that fails as failed", () => {
  const recording = recordingTelemetry();

  return Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const driver = yield* LocalDatabaseDriver;

    const exit = yield* Effect.exit(
      Effect.flatMap(sqliteBackend(root), (backend) => backend.open(ACCOUNT)).pipe(
        Effect.provideService(LocalDatabaseDriver, {
          ...driver,
          open: (file) => ({
            ...driver.open(file),
            exec: () => {
              throw new Error(SECRET);
            },
          }),
        }),
      ),
    );

    assert.equal(exit._tag, "Failure");
    assert.deepEqual(openings(recording), [
      [TIMED.OPEN, { store: "local", outcome: "ok" }],
      [TIMED.MIGRATION, { store: "local", migration: "tables", outcome: "failed" }],
    ]);
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(driverOf(false), recording.layer)));
});

it.effect(
  "tells how many kinds a store over its budget dropped, and nothing when it dropped none",
  () => {
    const recording = recordingTelemetry();
    const evictions: SqliteEvicted[] = [];

    const sizedWith = (evictedKinds: number) =>
      Effect.gen(function* () {
        const store = yield* Effect.promise(() =>
          keptSqliteStore(nodeSqlitePrimitives(":memory:"), { budgetBytes: UNBOUNDED }),
        );

        const kept = yield* keptCollectionsAt(
          {
            kept: KEPT_KINDS.EVERY,
            open: async () => ({
              ...keptCollectionsOver(store),
              sized: async () => ({ fileBytes: 4096, evictedKinds }),
            }),
          },
          "collections",
          ACCOUNT,
        );

        yield* kept.sized ?? Effect.void;
      });

    return Effect.gen(function* () {
      yield* sizedWith(0);
      yield* sizedWith(2);

      assert.deepEqual(recording.of("storage.sqlite.evicted_kinds"), [{ value: 2 }]);
      assert.deepEqual(evictions, [{ fileBytes: 4096, evictedKinds: 2 }]);
    }).pipe(
      Effect.scoped,
      Effect.provide(recording.layer),
      Effect.provideService(SqliteReports, {
        migrated: () => undefined,
        evicted: (evicted) => void evictions.push(evicted),
      }),
    );
  },
);

it.live("records in the kept store's own process to the sink its services hold", () => {
  const recording = recordingTelemetry();

  return Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped(), "collections.sqlite");
    const spawn = inProcessOver(nodeSqlitePrimitives, yield* Effect.context<never>());
    const store = yield* Effect.promise(() => portedKeptStore(spawn, file, UNBOUNDED));
    yield* Effect.promise(() => store.close());

    assert.ok(recording.named("storage.sqlite.query").length > 0);
    assert.ok(recording.named("storage.sqlite.queue_wait").length > 0);
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeFileSystem.layer, recording.layer)));
});
