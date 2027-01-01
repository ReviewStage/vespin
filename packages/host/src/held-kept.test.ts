import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { SyncTelemetry } from "@repo/sync";
import { Context, Effect, Fiber, Schema } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { type AccountSql, accountSqlOver, inOneTurn } from "./account-sql.js";
import { initialAppState } from "./client/app-state-store.js";
import { HOST_ACTS } from "./contract/index.js";
import {
  accountHeldKept,
  HELD_KEPT_CHARACTERS,
  HELD_KEPT_CHARACTERS_A_SWEEP,
  HELD_KEPT_CHARACTERS_EACH,
  HELD_KEPT_CHARACTERS_SWEPT_TO,
  type HeldKeptStore,
  keptAsIs,
  keptNested,
  localHeldKept,
} from "./held-kept.js";
import { HELD_READ_OVER_ROOM_GONE } from "./held-read-sweep.js";
import type { HostActTable } from "./host-acts.js";
import { keptNowOf } from "./kept-now.js";
import { portedAccountStore } from "./kept-sqlite-remote.js";
import type { KeptReadNow, LocalDatabaseConnection } from "./local-database.js";
import { CREATE_TABLES } from "./local-tables.js";
import { nodeSqlitePrimitives } from "./node/index.js";
import { storageTelemetry, storageTelemetryIn } from "./storage-telemetry.js";
import { TEST_RUN } from "./testing/app-state.js";
import { inProcessOver } from "./testing/in-process-kept-store.js";
import { memoryKept } from "./testing/memory-kept.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";

interface ButtonKey {
  readonly agentId: string;
  readonly buttonId: string;
}

it.effect(
  "a nested read keeps each answer under its outer id beside the others, lets the earliest go past its bound, and forgets one alone",
  () =>
    Effect.gen(function* () {
      const kept = keptNested(memoryKept(), {
        read: "buttons",
        version: 1,
        entries: 10,
        each: 2,
        outerOf: (key: ButtonKey) => key.agentId,
        innerOf: (key: ButtonKey) => key.buttonId,
        schema: Schema.String,
      });

      const one = { agentId: "agent-1", buttonId: "b1" };
      const two = { agentId: "agent-1", buttonId: "b2" };
      const three = { agentId: "agent-1", buttonId: "b3" };
      const other = { agentId: "agent-2", buttonId: "b1" };

      yield* kept.keep(one, "Approve");
      yield* kept.keep(two, "Reject");
      yield* kept.keep(other, "Elsewhere");
      assert.equal(yield* kept.loaded(one), "Approve");
      assert.equal(yield* kept.loaded(two), "Reject");
      assert.equal(yield* kept.loaded(other), "Elsewhere", "another agent's button of the same id");

      yield* kept.keep(three, "Later");
      assert.equal(yield* kept.loaded(one), undefined, "the earliest goes past the bound of two");

      yield* kept.forget(two);
      assert.equal(yield* kept.loaded(two), undefined);
      assert.equal(yield* kept.loaded(three), "Later", "a forget lets go of its answer alone");
    }),
);

it.effect(
  "a nested read leaves an answer past the room it names unkept, letting go of the one kept under its key before, and the others under its entry standing",
  () =>
    Effect.gen(function* () {
      const kept = keptNested(memoryKept(), {
        read: "buttons",
        version: 1,
        entries: 10,
        each: 3,
        characters: 20,
        outerOf: (key: ButtonKey) => key.agentId,
        innerOf: (key: ButtonKey) => key.buttonId,
        schema: Schema.String,
      });

      const one = { agentId: "agent-1", buttonId: "b1" };
      const two = { agentId: "agent-1", buttonId: "b2" };

      yield* kept.keep(one, "Approve");
      yield* kept.keep(two, "Reject");
      yield* kept.keep(two, "Reject, and say why at length");
      assert.equal(
        yield* kept.loaded(two),
        undefined,
        "the answer past its room, and the one before it",
      );
      assert.equal(yield* kept.loaded(one), "Approve", "another answer under the entry stands");
    }),
);

const accountSql = (readsNow: (reader: KeptReadNow) => KeptReadNow | undefined) =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped("held-kept-").pipe(
      Effect.provide(NodeFileSystem.layer),
    );

    const file = join(folder, "account.sqlite");

    const primitives = yield* Effect.acquireRelease(
      Effect.sync(() => nodeSqlitePrimitives(file)),
      ({ close }) => Effect.promise(close),
    );

    yield* Effect.promise(() => primitives.exec(`PRAGMA journal_mode = WAL; ${CREATE_TABLES}`));

    const reader = yield* Effect.acquireRelease(
      Effect.sync(() => new DatabaseSync(file)),
      (database) => Effect.sync(() => database.close()),
    );

    return {
      ...accountSqlOver(inOneTurn(primitives)),
      readNow: readsNow((sql, parameters) => reader.prepare(sql).all(...parameters)),
    } satisfies AccountSql;
  });

const PAGES = HOST_ACTS.TASKS_PAGES_FOLLOW;

const pagesKept = (sql: AccountSql) =>
  keptAsIs(accountHeldKept(sql, storageTelemetryIn(Context.empty())), {
    read: "pages",
    version: 1,
    entries: 10,
    keyOf: (taskId: string) => taskId,
    schema: Schema.Array(Schema.String),
  });

it.live.each<{
  readonly name: string;
  readonly readsNow: (reader: KeptReadNow) => KeptReadNow | undefined;
  readonly drawn: readonly string[] | undefined;
}>([
  { name: "drawn where the store reads at once", readsNow: (reader) => reader, drawn: ["Notes"] },
  {
    name: "left out where the store only reads async",
    readsNow: () => undefined,
    drawn: undefined,
  },
  {
    name: "left out while the store is closed in the background",
    readsNow: () => () => undefined,
    drawn: undefined,
  },
  {
    name: "left out when the store refuses to read at once",
    readsNow: () => () => {
      throw new Error("database is locked");
    },
    drawn: undefined,
  },
])("an answer the account database keeps is $name on a first frame, and loads either way", (each) =>
  Effect.gen(function* () {
    const kept = pagesKept(yield* accountSql(each.readsNow));
    yield* kept.keep("task-a", ["Notes"]);

    const follows: Pick<HostActTable, "TASKS_PAGES_FOLLOW"> = {
      TASKS_PAGES_FOLLOW: {
        hold: () => Effect.void,
        now: () => ({ path: ["task", "task-a"], rows: kept.loaded("task-a") }),
      },
    };

    // SAFETY: the one follow asked below is the only handler this table is read for.
    const acts = {
      ...Object.fromEntries(Object.keys(HOST_ACTS).map((name) => [name, {}])),
      ...follows,
    } as HostActTable;

    const state = {
      ...initialAppState(TEST_RUN, true, []),
      version: 1,
      window: { fullScreen: false },
    };

    const frame = keptNowOf(acts, yield* Effect.context<never>())(state, [
      { kind: PAGES.kind, key: { taskId: "task-a" } },
    ]);

    assert.deepEqual(
      frame[PAGES.slice].task,
      each.drawn === undefined ? {} : { "task-a": { rows: each.drawn, kept: true } },
    );
    assert.deepEqual(yield* kept.loaded("task-a"), ["Notes"]);
  }).pipe(Effect.scoped),
);

it.live("a load asked while its answer is being replaced or forgotten waits for that write", () =>
  Effect.gen(function* () {
    const kept = pagesKept(yield* accountSql((reader) => reader));
    yield* kept.keep("task-a", ["Earlier"]);
    yield* kept.keep("task-b", ["Beside"]);

    const replacing = yield* Effect.forkChild(kept.keep("task-a", ["Later"]), {
      startImmediately: true,
    });

    assert.deepEqual(Effect.runSync(kept.loaded("task-b")), ["Beside"]);
    assert.deepEqual(yield* kept.loaded("task-a"), ["Later"]);
    yield* Fiber.join(replacing);

    const forgetting = yield* Effect.forkChild(kept.forget("task-a"), { startImmediately: true });
    assert.equal(yield* kept.loaded("task-a"), undefined);
    yield* Fiber.join(forgetting);
  }).pipe(Effect.scoped),
);

interface WatchedStore {
  readonly store: HeldKeptStore;
  readonly ran: readonly string[];
  readonly room: Effect.Effect<number>;
}

const ROOM = "SELECT SUM(size) AS room FROM held_read";

const roomOf = Schema.decodeUnknownSync(Schema.Tuple([Schema.Struct({ room: Schema.Number })]));

const localWatched = Effect.gen(function* () {
  const database = yield* Effect.acquireRelease(
    Effect.sync(() => new DatabaseSync(":memory:")),
    (opened) => Effect.sync(() => opened.close()),
  );

  database.exec(CREATE_TABLES);
  const ran: string[] = [];

  const connection: LocalDatabaseConnection = {
    exec: (sql) => database.exec(sql),
    prepare: (sql) => {
      ran.push(sql);
      const statement = database.prepare(sql);

      return {
        run: (...parameters) => void statement.run(...parameters),
        all: (...parameters) => statement.all(...parameters),
      };
    },
    close: () => database.close(),
  };

  return {
    store: localHeldKept(connection, yield* storageTelemetry),
    ran,
    room: Effect.sync(() => roomOf(database.prepare(ROOM).all())[0].room),
  } satisfies WatchedStore;
});

const watchedOver = (sql: AccountSql) =>
  Effect.gen(function* () {
    const ran: string[] = [];

    return {
      store: accountHeldKept(
        {
          ...sql,
          heldReadsSwept: (within) => {
            ran.push(HELD_READ_OVER_ROOM_GONE);

            return sql.heldReadsSwept(within);
          },
        },
        yield* storageTelemetry,
      ),
      ran,
      room: Effect.promise(async () => roomOf(await sql.all(ROOM))[0].room),
    } satisfies WatchedStore;
  });

const accountWatched = Effect.flatMap(
  accountSql((reader) => reader),
  watchedOver,
);

const portedWatched = Effect.gen(function* () {
  const { sql } = yield* Effect.acquireRelease(
    Effect.promise(() =>
      portedAccountStore(
        inProcessOver(() => nodeSqlitePrimitives(":memory:")),
        "account.sqlite",
        Number.MAX_SAFE_INTEGER,
      ),
    ),
    ({ close }) => Effect.promise(close),
  );

  yield* Effect.promise(() => sql.batch([{ sql: CREATE_TABLES }]));

  return yield* watchedOver(sql);
});

it.effect.each([
  { name: "local", measuredAs: "local", watched: localWatched },
  { name: "account", measuredAs: "account", watched: accountWatched },
  { name: "account's own process", measuredAs: "account", watched: portedWatched },
])(
  "the $name store stays within its room without sizing every kept answer at each write, and measures each sweep by counts alone",
  (each) => {
    const recording = recordingTelemetry();

    return Effect.gen(function* () {
      const { store, ran, room } = yield* each.watched;
      const json = "x".repeat(HELD_KEPT_CHARACTERS_EACH);
      const writes = (HELD_KEPT_CHARACTERS / HELD_KEPT_CHARACTERS_EACH) * 1.5;
      const nameOf = (key: number) => ({ read: "pages", version: 1, key: `task-${key}` });

      for (let key = 0; key < writes; key += 1) {
        yield* store.kept(nameOf(key), json, { entries: writes, characters: json.length });
        yield* TestClock.adjust(1);
        const held = yield* room;
        assert.ok(held <= HELD_KEPT_CHARACTERS, `${held} held`);
      }

      assert.equal(yield* store.loaded(nameOf(0)), undefined, "the oldest goes");
      assert.equal(yield* store.loaded(nameOf(writes - 1)), json, "the newest stands");

      const scans = ran.filter((sql) => sql.includes("SELECT read, key")).length;
      const most = 1 + (writes * json.length) / HELD_KEPT_CHARACTERS_A_SWEEP;
      assert.ok(scans > 0 && scans <= most, `${scans} scans over ${writes} writes`);

      const swept = recording.of("storage.held_read.sweep_characters");
      const evicted = recording.of("storage.held_read.sweep_evicted");

      const total = (of: readonly { readonly value: number }[]) =>
        of.reduce((sum, { value }) => sum + value, 0);

      assert.equal(recording.of("storage.held_read.sweep").length, scans);
      assert.equal(swept.length, scans);
      assert.equal(swept[0]?.value, json.length, "the first write's sweep finds it alone");
      assert.equal(evicted[0]?.value, 0);
      assert.ok(swept.some(({ value }) => value > HELD_KEPT_CHARACTERS_SWEPT_TO));
      assert.equal(total(evicted), writes - (yield* room) / json.length);

      const measures = recording.metrics.filter(({ name }) =>
        name.startsWith("storage.held_read."),
      );

      assert.ok(measures.every(({ value }) => Number.isFinite(value) && value >= 0));
      assert.deepEqual(
        new Set(measures.map(({ attributes }) => JSON.stringify(attributes))),
        new Set([JSON.stringify({ store: each.measuredAs })]),
      );
    }).pipe(Effect.scoped, Effect.provide(recording.layer));
  },
);

it.effect("a held read that takes over 50ms at once is reported by its phase alone", () => {
  const telemetry = recordingTelemetry();

  return Effect.gen(function* () {
    let now = 0;

    const sql = yield* accountSql((reader) => (query, parameters) => {
      now += 60;

      return reader(query, parameters);
    });

    yield* Effect.acquireRelease(
      Effect.sync(() => vi.spyOn(performance, "now").mockImplementation(() => now)),
      (clock) => Effect.sync(() => clock.mockRestore()),
    );

    yield* pagesKept(sql).loaded("a member's task");
    assert.deepEqual(telemetry.named("host.delivery.slow"), [
      { name: "host.delivery.slow", value: 60, attributes: { phase: "read_now" } },
    ]);
  }).pipe(Effect.scoped, Effect.provideService(SyncTelemetry, telemetry.sink));
});
