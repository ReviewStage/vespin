import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Fiber, Schema } from "effect";
import { type AccountSql, accountSqlOver, inOneTurn } from "./account-sql.js";
import { initialAppState } from "./client/app-state-store.js";
import { HOST_ACTS } from "./contract/index.js";
import { accountHeldKept, keptAsIs, keptNested } from "./held-kept.js";
import type { HostActTable } from "./host-acts.js";
import { keptNowOf } from "./kept-now.js";
import type { KeptReadNow } from "./local-database.js";
import { CREATE_TABLES } from "./local-tables.js";
import { nodeSqlitePrimitives } from "./node/index.js";
import { TEST_RUN } from "./testing/app-state.js";
import { memoryKept } from "./testing/memory-kept.js";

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
  keptAsIs(accountHeldKept(sql), {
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
