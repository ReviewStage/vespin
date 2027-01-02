import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { createLiveQueryCollection, type LoadSubsetOptions } from "@tanstack/db";
import { Deferred, Effect, Exit, Fiber, Schema, Scope } from "effect";
import {
  type CollectionsStore,
  type EntityPool,
  entityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  type KeptAnswer,
  type PoolRead,
  type PoolStore,
  type RestoredBehind,
  ROW_GONE,
  ROWS_IN_COLLECTION,
  type RowKind,
  type RowsStore,
  readByField,
  type StoredKind,
  type WriteDeclaration,
  wholeChange,
} from "./entity-pool.js";
import type { InvalidationEvent } from "./invalidation-bus.js";
import { ephemeral, NOT_KEPT } from "./read-keeping.js";
import type { KeepCollection, RowCollection } from "./synced-collection.js";
import { SyncTelemetry } from "./telemetry.js";
import { nodeKeptCollections, recordingTelemetry } from "./testing/index.js";

const rowSchema = Schema.Struct({ id: Schema.String, name: Schema.String });

type Row = typeof rowSchema.Type;

const STORED: RowKind<Row, FieldChange<Row>> = {
  ...fieldKind((row: Row) => row.id),
  stored: { name: "row", version: 1 },
  byKeys: readByField("id"),
};

const KEPT = { name: "rows", kind: "row", row: ROWS_IN_COLLECTION } as const;

const KEPT_AS_ROWS = { ...KEPT, row: rowSchema } as const;

type PersistedRead = (
  options: LoadSubsetOptions,
) => Promise<readonly { readonly key: string; readonly value: Row }[] | undefined>;

type ReadsThrough = (read: PersistedRead) => PersistedRead;

function readingThrough(keep: KeepCollection, reads: ReadsThrough): KeepCollection {
  return (config) => {
    const made = keep(config);

    if (made.utils !== undefined)
      made.utils.readPersistedRows = reads(made.utils.readPersistedRows);

    return made;
  };
}

function opened(file: string, reads?: ReadsThrough) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const database = nodeKeptCollections(file);
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );

    const keep =
      reads === undefined
        ? database.keep
        : (stored: StoredKind) => readingThrough(database.keep(stored), reads);

    const collections: CollectionsStore = { keep, scope, heldRows: undefined };

    return { collections, close: Scope.close(scope, Exit.void) };
  });
}

function poolOver(store: PoolStore) {
  return entityPool({
    mintKey: () => "key",
    replayedForMs: Number.POSITIVE_INFINITY,
    replayRefused: Effect.void,
    store,
  });
}

function standing(
  pool: EntityPool,
  read: Partial<PoolRead<Row, FieldChange<Row>>> = {},
  kind: RowKind<Row, FieldChange<Row>> = STORED,
) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();

    const rows: HeldRows<Row, FieldChange<Row>> = yield* Scope.provide(scope)(
      pool.stand(kind, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.HOLDER),
        ...read,
      }),
    );

    return { rows, letGo: Scope.close(scope, Exit.void) };
  });
}

const keptIds = (pool: EntityPool) => Effect.map(keptRows(pool), (rows) => rows.map(([id]) => id));

const folder = Effect.acquireRelease(
  Effect.sync(() => mkdtempSync(join(tmpdir(), "stored-kind-"))),
  (path) => Effect.sync(() => rmSync(path, { recursive: true, force: true })),
);

function launch<A>(
  file: string,
  step: (pool: EntityPool) => Effect.Effect<A>,
  reads?: ReadsThrough,
) {
  return Effect.gen(function* () {
    const database = yield* opened(file, reads);

    return yield* Effect.scoped(
      Effect.flatMap(poolOver({ collections: () => database.collections }), step),
    ).pipe(Effect.ensuring(database.close));
  });
}

const firstTwoOf = (rows: RowCollection<Row, string>) =>
  createLiveQueryCollection({
    query: (q) =>
      q
        .from({ row: rows })
        .orderBy(({ row }) => row.name, { direction: "desc", stringSort: "lexical" })
        .limit(2),
    startSync: true,
  });

const FIRST_TWO: RowKind<Row, FieldChange<Row>, ReturnType<typeof firstTwoOf>> = {
  ...STORED,
  first: firstTwoOf,
};

const ADA = { id: "a", name: "Ada" };
const BO = { id: "b", name: "Bo" };
const CY = { id: "c", name: "Cy" };

function seeded(file: string) {
  return launch(file, (pool) =>
    Effect.gen(function* () {
      const owner = yield* standing(pool, { owns: true, kept: KEPT });
      yield* owner.rows.answer([ADA, BO, CY], { cursor: { at: "1" } });
    }),
  );
}

it.effect(
  "a stored kind's rows and its kept read's cursor outlast the launch, and a read letting go of a row, by its answer or its scope, leaves it kept",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, kept: KEPT });
          yield* owner.rows.answer([ADA, BO], { cursor: { at: "7" } });
          const plan = yield* standing(pool);
          yield* plan.rows.answer([ADA]);
          yield* plan.rows.answer([]);
          yield* plan.letGo;
          yield* owner.letGo;
        }),
      );

      const next = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, kept: KEPT });

          return {
            stored: owner.rows.stored,
            loaded: owner.rows.loaded,
            ids: yield* keptIds(pool),
            onDisk: pool.standing(STORED)?.onDisk,
          };
        }),
      );

      assert.deepEqual(next, {
        stored: { at: "7" },
        loaded: true,
        ids: ["a", "b"],
        onDisk: true,
      });
    }),
);

it.effect(
  "only the read that answers every row removes a kept one: its gone deletes a row it never took this launch, and its whole answer replaces what is kept, but what another read holds",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      const ids = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const plan = yield* standing(pool);
          yield* plan.rows.answer([CY], { gone: ["a"] });
          const afterPlan = yield* keptIds(pool);
          const owner = yield* standing(pool, { owns: true, kept: KEPT });
          yield* owner.rows.answer([], { gone: ["a"], cursor: { at: "2" } });
          const afterGone = yield* keptIds(pool);
          yield* owner.rows.answer([{ id: "d", name: "Di" }], { cursor: { at: "3" } });

          return { afterPlan, afterGone, afterWhole: yield* keptIds(pool) };
        }),
      );

      assert.deepEqual(ids, {
        afterPlan: ["a", "b", "c"],
        afterGone: ["b", "c"],
        afterWhole: ["c", "d"],
      });
    }),
);

it.effect(
  "a pool on another account's database shows none of the first's rows, nor its cursor",
  () =>
    Effect.gen(function* () {
      const root = yield* folder;
      const first = yield* opened(join(root, "first.sqlite"));
      const second = yield* opened(join(root, "second.sqlite"));
      let open: CollectionsStore | undefined = first.collections;

      const seen = yield* Effect.scoped(
        Effect.gen(function* () {
          const pool = yield* poolOver({ collections: () => open });
          const owner = yield* standing(pool, { owns: true, kept: KEPT });
          yield* owner.rows.answer([ADA], { cursor: { at: "9" } });
          yield* owner.letGo;
          yield* first.close;
          open = second.collections;
          const next = yield* standing(pool, { owns: true, kept: KEPT });

          return {
            stored: next.rows.stored,
            row: pool.row(STORED, "a"),
            ids: yield* keptIds(pool),
          };
        }),
      );

      yield* second.close;
      assert.deepEqual(seen, { stored: undefined, row: undefined, ids: [] });
    }),
);

function keptRows(pool: EntityPool) {
  return Effect.flatMap(pool.collection(STORED), (collection) =>
    Effect.promise(async () => {
      const query = createLiveQueryCollection({
        query: (q) => q.from({ row: collection }),
        startSync: true,
        gcTime: 0,
      });

      await query.preload();
      const rows = query.toArray.map((row) => [row.id, row.name] as const).sort();
      await query.cleanup();

      return rows;
    }),
  );
}

function writing(
  change: FieldChange<Row>,
  txid: string | undefined,
): WriteDeclaration<Row, FieldChange<Row>, string, void> {
  return {
    kind: STORED,
    keys: (id) => [id],
    change: () => change,
    send: () => Effect.succeed({ answer: undefined, txid }),
  };
}

const RENAMED: FieldChange<Row> = () => ({ name: "Renamed" });
const REMOVED: FieldChange<Row> = () => ROW_GONE;

it.effect(
  "a write a stored kind confirms while no read holds its row, and no launch read it from disk, lands over the row kept on disk",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          yield* pool.write(writing(RENAMED, undefined), "b");
          yield* pool.write(writing(REMOVED, undefined), "c");
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        }),
      );

      assert.deepEqual(yield* launch(file, keptRows), [
        ["a", "Ada"],
        ["b", "Renamed"],
      ]);
    }),
);

it.effect(
  "a write a stored kind confirms while no read holds its row, and whose read of that row from disk fails, gives up its confirm and loads no other row",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      const refused: ReadsThrough = () => () => Promise.reject(new Error("refused"));

      const inMemory = yield* launch(
        file,
        (pool) =>
          Effect.gen(function* () {
            yield* pool.write(writing(RENAMED, undefined), "b");
            yield* Effect.repeat(Effect.yieldNow, { times: 20 });

            return [ADA, BO, CY].map(({ id }) => pool.row(STORED, id)?.name);
          }),
        refused,
      );

      assert.deepEqual(
        { inMemory, kept: yield* launch(file, keptRows) },
        {
          inMemory: [undefined, undefined, undefined],
          kept: [
            ["a", "Ada"],
            ["b", "Bo"],
            ["c", "Cy"],
          ],
        },
      );
    }),
);

it.effect(
  "a write confirmed through a read that came to hold its row while an earlier write read that row from disk lands after the earlier write",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      let releaseFirst = (): void => undefined;

      const firstHeld = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });

      let calls = 0;

      const firstLast: ReadsThrough = (read) => async (options) => {
        calls += 1;

        if (calls === 1) await firstHeld;

        return read(options);
      };

      yield* launch(
        file,
        (pool) =>
          Effect.gen(function* () {
            yield* pool.write(
              writing(() => ({ name: "First" }), undefined),
              "b",
            );
            const holder = yield* standing(pool);
            yield* holder.rows.answer([BO]);
            yield* pool.write(
              writing(() => ({ name: "Second" }), undefined),
              "b",
            );
            yield* Effect.repeat(Effect.yieldNow, { times: 20 });
            releaseFirst();
            yield* Effect.repeat(Effect.yieldNow, { times: 40 });
          }),
        firstLast,
      );

      assert.deepEqual(yield* launch(file, keptRows), [
        ["a", "Ada"],
        ["b", "Second"],
        ["c", "Cy"],
      ]);
    }),
);

it.effect(
  "a write a stored kind refuses while no read holds its row lands what its refusal carries over the row kept on disk",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          yield* pool.write(
            {
              ...writing(RENAMED, undefined),
              send: () =>
                Effect.succeed({
                  refused: undefined,
                  taken: (): Partial<Row> => ({ name: "Refused" }),
                }),
            },
            "b",
          );
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        }),
      );

      assert.deepEqual(yield* launch(file, keptRows), [
        ["a", "Ada"],
        ["b", "Refused"],
        ["c", "Cy"],
      ]);
    }),
);

it.effect(
  "a write a stored kind confirms while no read holds its row lands the whole row its confirm carries on disk",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      const saved = { ...BO, name: "Saved" };

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          yield* pool.write(
            {
              ...writing(RENAMED, undefined),
              send: () =>
                Effect.succeed({ answer: undefined, txid: undefined, taken: wholeChange(saved) }),
            },
            "b",
          );
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        }),
      );

      assert.deepEqual(yield* launch(file, keptRows), [
        ["a", "Ada"],
        ["b", "Saved"],
        ["c", "Cy"],
      ]);
    }),
);

it.effect(
  "a write over a row a launch only loaded from disk stands until the read that answers every row carries it, and lands there, a removal included, where the service names no transaction",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      const during = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const confirmed = yield* Deferred.make<void>();

          yield* standing(pool, {
            owns: true,
            kept: KEPT,
            confirmation: () => () => Deferred.await(confirmed),
          });

          yield* keptRows(pool);
          yield* pool.write(writing(RENAMED, "tx-1"), "a");
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });
          const shown = pool.row(STORED, "a")?.name;
          yield* Deferred.succeed(confirmed, undefined);

          return shown;
        }),
      );

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          yield* standing(pool, { owns: true, kept: KEPT });
          yield* keptRows(pool);
          yield* pool.write(writing(RENAMED, undefined), "b");
          yield* pool.write(writing(REMOVED, undefined), "c");
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        }),
      );

      const kept = yield* launch(file, keptRows);

      assert.equal(during, "Renamed", "the write stands while the read has not carried it");
      assert.deepEqual(kept, [
        ["a", "Ada"],
        ["b", "Renamed"],
      ]);
    }),
);

it.effect(
  "the read that answers every row keeps a row it holds but never took this launch, and every other read sees what it answered at once",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, kept: KEPT });
          yield* owner.rows.answer([ADA, BO], { cursor: { at: "1" } });
        }),
      );

      const seen = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, kept: KEPT });
          const plan = yield* standing(pool);
          yield* plan.rows.answer([BO]);
          yield* owner.rows.answer([{ id: "b", name: "Bo updated" }], { held: ["a", "b"] });

          return {
            plan: plan.rows.rows().map((row) => row.name),
            row: pool.row(STORED, "b")?.name,
          };
        }),
      );

      const kept = yield* launch(file, keptRows);

      assert.deepEqual(seen, { plan: ["Bo updated"], row: "Bo updated" });
      assert.deepEqual(kept, [
        ["a", "Ada"],
        ["b", "Bo updated"],
      ]);
    }),
);

it.effect(
  "a stored kind held in memory because no database opened keeps neither its rows nor its kept read's cursor in the rows store, so the next launch reads it whole, and stands as not on disk",
  () =>
    Effect.gen(function* () {
      const kept: string[] = [];

      const reading = yield* Effect.scoped(
        Effect.gen(function* () {
          const pool = yield* poolOver({
            collections: () => undefined,
            rows: {
              answered: (answer) =>
                Effect.sync(() => {
                  kept.push(answer.read);
                }),
              loaded: () => Effect.succeed({ rows: [ADA], cursor: { at: "9" } }),
            },
          });

          const owner = yield* standing(pool, { owns: true, kept: KEPT });
          yield* owner.rows.answer([ADA, BO], { cursor: { at: "7" } });

          return {
            stored: owner.rows.stored,
            loaded: owner.rows.loaded,
            held: owner.rows.rows().map((row) => row.id),
            onDisk: pool.standing(STORED)?.onDisk,
          };
        }),
      );

      assert.deepEqual(
        { ...reading, kept },
        { stored: undefined, loaded: false, held: [ADA.id, BO.id], onDisk: false, kept: [] },
      );
    }),
);

it.effect(
  "a made row a write confirms on a stored kind is drawn from its press on, with no moment between leaving the pending rows and its kept row being read",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      const seen = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          yield* standing(pool, { owns: true, kept: KEPT });
          const collection = yield* pool.collection(STORED);

          const query = createLiveQueryCollection({
            query: (q) => q.from({ row: collection }),
            startSync: true,
            gcTime: 0,
          });

          yield* Effect.promise(() => query.preload());
          const drawn: boolean[] = [];

          const look = () => {
            const kept = query.toArray.some((row) => row.id === ADA.id);
            drawn.push(kept || pool.standing(STORED)?.pending.has(ADA.id) === true);
          };

          const subscription = query.subscribeChanges(look, { includeInitialState: false });
          const stop = pool.watch(look);
          yield* pool.write(writing({ made: ADA }, undefined), ADA.id);

          const landed: Effect.Effect<void> = Effect.suspend(() =>
            query.toArray.some((row) => row.id === ADA.id) &&
            pool.standing(STORED)?.pending.has(ADA.id) !== true
              ? Effect.void
              : Effect.andThen(Effect.yieldNow, landed),
          );

          yield* landed;
          stop();
          subscription.unsubscribe();
          yield* Effect.promise(() => query.cleanup());

          return drawn;
        }),
      );

      assert.ok(seen.length > 0);
      assert.deepEqual(
        seen.filter((shown) => !shown),
        [],
      );
    }),
);

it.effect(
  "a stored kind kept off disk keeps its kept read's rows and cursor in the rows store wherever its collection is not on disk",
  () =>
    Effect.gen(function* () {
      const kept: string[] = [];

      const reading = yield* Effect.scoped(
        Effect.gen(function* () {
          const pool = yield* poolOver({
            collections: () => undefined,
            rows: {
              answered: (answer) =>
                Effect.sync(() => {
                  kept.push(answer.read);
                }),
              loaded: () => Effect.succeed({ rows: [ADA], cursor: { at: "9" } }),
            },
          });

          const rows: HeldRows<Row, FieldChange<Row>> = yield* pool.stand(
            { ...STORED, keptOffDisk: true },
            {
              redraw: () => Effect.void,
              confirmation: () => undefined,
              kept: KEPT_AS_ROWS,
              owns: true,
            },
          );

          const loaded = rows.rows().map((row) => row.id);
          yield* rows.answer([ADA, BO], { cursor: { at: "7" } });

          return { stored: rows.stored, loaded, onDisk: rows.onDisk };
        }),
      );

      assert.deepEqual(
        { ...reading, kept },
        { stored: { at: "9" }, loaded: [ADA.id], onDisk: false, kept: [KEPT.name] },
      );
    }),
);

it.effect(
  "a read that restores holds the rows it kept at the last launch, cut by what it keeps, before the service answers, and an owner's next whole answer deletes every row no read holds",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      const cold = {
        name: "cold",
        kind: "row",
        row: ROWS_IN_COLLECTION,
        keeps: (row: Row) => row.id !== CY.id,
      } as const;

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, restores: true, kept: KEPT });
          const colder = yield* standing(pool, { restores: true, kept: cold });
          yield* owner.rows.answer([ADA, BO, CY], { cursor: { at: "7" } });
          yield* colder.rows.answer([BO, CY]);
          yield* owner.rows.answer([CY, ADA], { cursor: { at: "8" } });
        }),
      );

      const next = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, restores: true, kept: KEPT });
          const colder = yield* standing(pool, { restores: true, kept: cold });
          const restored = owner.rows.rows().map((row) => row.name);
          const coldRestored = colder.rows.rows().map((row) => row.name);
          const unkept = owner.rows.holds("d");
          yield* owner.rows.answer([ADA], { cursor: { at: "9" } });

          return {
            restored,
            coldRestored,
            unkept,
            answered: owner.rows.rows().map((row) => row.name),
            ids: yield* keptIds(pool),
          };
        }),
      );

      assert.deepEqual(next, {
        restored: ["Cy", "Ada"],
        coldRestored: ["Bo"],
        unkept: false,
        answered: ["Ada"],
        ids: ["a", "b"],
      });
    }),
);

it.effect(
  "a stored kind asked for while its store is still opening waits for the store, and stands on disk",
  () =>
    Effect.gen(function* () {
      const database = yield* opened(join(yield* folder, "account.sqlite"));
      const settled = yield* Deferred.make<void>();
      let open: CollectionsStore | undefined;

      const onDisk = yield* Effect.scoped(
        Effect.gen(function* () {
          const pool = yield* poolOver({
            collections: () => open,
            settled: Deferred.await(settled),
          });

          const stood = yield* Effect.forkChild(standing(pool));

          for (let turn = 0; turn < 10; turn += 1) yield* Effect.yieldNow;
          open = database.collections;
          yield* Deferred.succeed(settled, undefined);
          yield* Fiber.join(stood);

          return pool.standing(STORED)?.onDisk;
        }),
      ).pipe(Effect.ensuring(database.close));

      assert.equal(onDisk, true);
    }),
);

it.effect(
  "a warmed stored kind holds its first window's rows until its store closes, and answers a press for that window with the window it holds",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* seeded(file);

      const built: ReturnType<typeof firstTwoOf>[] = [];
      let preloads = 0;

      const counted: typeof FIRST_TWO = {
        ...FIRST_TWO,
        first: (rows) => {
          const window = firstTwoOf(rows);
          const preload = window.preload.bind(window);
          window.preload = () => {
            preloads += 1;

            return preload();
          };

          built.push(window);

          return window;
        },
      };

      const held = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const [, pressed] = yield* Effect.all([pool.warm(counted), pool.first(counted)], {
            concurrency: "unbounded",
          });

          const collection = yield* pool.collection(counted);
          const shown = pressed?.toArray.map((row) => row.id);
          const again = yield* pool.first(counted);

          return {
            kept: [...collection.keys()].sort(),
            shown,
            warmed: pressed === built[0] && again === built[0],
          };
        }),
      );

      assert.deepEqual(
        { ...held, built: built.length, preloads },
        { kept: [BO.id, CY.id], shown: [CY.id, BO.id], warmed: true, built: 1, preloads: 1 },
      );
    }),
);

it.effect(
  "a stored kind whose first window failed to load lets that window go once, and is warmed again on the next ask",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      let asked = 0;
      let cleaned = 0;

      const failingOnce: RowKind<Row, FieldChange<Row>> = {
        ...FIRST_TWO,
        first: (rows) => {
          asked += 1;

          return asked === 1
            ? {
                preload: () => Promise.reject(new Error("not loaded")),
                cleanup: async () => {
                  cleaned += 1;
                },
              }
            : createLiveQueryCollection({
                query: (q) =>
                  q
                    .from({ row: rows })
                    .orderBy(({ row }) => row.name, { direction: "desc", stringSort: "lexical" })
                    .limit(2),
                startSync: true,
              });
        },
      };

      yield* seeded(file);

      const held = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          yield* pool.warm(failingOnce);
          yield* pool.warm(failingOnce);
          const collection = yield* pool.collection(failingOnce);

          return [...collection.keys()].sort();
        }),
      );

      assert.deepEqual({ held, cleaned }, { held: [BO.id, CY.id], cleaned: 1 });
    }),
);

it.effect(
  "a read that restores takes no cursor where it kept no held keys, so it reads its rows whole again rather than moves over an empty set",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, kept: KEPT });
          yield* owner.rows.answer([ADA, BO], { cursor: { at: "7" } });
        }),
      );

      const next = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, restores: true, kept: KEPT });

          return { stored: owner.rows.stored, loaded: owner.rows.loaded };
        }),
      );

      assert.deepEqual(next, { stored: undefined, loaded: false });
    }),
);

it.effect(
  "a stale row a moved answer carries does not decide whether a restoring read keeps the row it holds",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      const keeping = { ...KEPT, keeps: (row: Row) => row.name !== "Left" } as const;

      yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, restores: true, kept: keeping });
          yield* owner.rows.answer([ADA], { at: 5n, cursor: { at: "5" } });
          yield* owner.rows.answer([{ ...ADA, name: "Left" }], { at: 3n, gone: [] });
        }),
      );

      const restored = yield* launch(file, (pool) =>
        Effect.map(standing(pool, { owns: true, restores: true, kept: keeping }), (owner) =>
          owner.rows.rows().map((row) => row.name),
        ),
      );

      assert.deepEqual(restored, ["Ada"]);
    }),
);

const RANKED = (row: Row) => -row.name.charCodeAt(0);

function seededHeld(file: string) {
  return launch(file, (pool) =>
    Effect.gen(function* () {
      const owner = yield* standing(pool, {
        owns: true,
        restores: true,
        ranks: RANKED,
        kept: KEPT,
      });

      yield* owner.rows.answer([ADA, BO, CY], { cursor: { at: "7" } });
    }),
  );
}

const FIRST_OF_HELD: RestoredBehind<Row> = { with: (held) => held.slice(0, 1) };

function restoringFirst(pool: EntityPool, restores: RestoredBehind<Row> = FIRST_OF_HELD) {
  return standing(pool, { owns: true, restores, ranks: RANKED, kept: KEPT });
}

const names = (rows: HeldRows<Row, FieldChange<Row>>) => rows.rows().map((row) => row.name);

it.effect(
  "a read restoring behind a first window stands with the first of its held keys read from disk, and once restored, the rest read by their keys, draws those same rows, in place, with the rest after them",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      yield* seededHeld(file);

      const seen = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* restoringFirst(pool);
          const atStand = owner.rows.rows();
          yield* owner.rows.restored;
          const restored = owner.rows.rows();

          return {
            atStand: atStand.map((row) => row.name),
            restored: restored.map((row) => row.name),
            sameRow: restored[0] === atStand[0],
          };
        }),
      );

      assert.deepEqual(seen, { atStand: ["Cy"], restored: ["Cy", "Bo", "Ada"], sameRow: true });
    }),
);

const MANY: readonly Row[] = Array.from({ length: 250 }, (_, at) => ({
  id: `m${String(at).padStart(3, "0")}`,
  name: `Row ${at}`,
}));

const BY_ID = (row: Row) => Number(row.id.slice(1));

it.effect("a read restoring more held keys than one part reads every part, in rank order", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "account.sqlite");
    const read = { owns: true, ranks: BY_ID, kept: KEPT } as const;

    yield* launch(file, (pool) =>
      Effect.gen(function* () {
        const owner = yield* standing(pool, { ...read, restores: true });
        yield* owner.rows.answer(MANY, { cursor: { at: "7" } });
      }),
    );

    const restored = yield* launch(file, (pool) =>
      Effect.gen(function* () {
        const owner = yield* standing(pool, {
          ...read,
          restores: FIRST_OF_HELD,
        });

        yield* owner.rows.restored;

        return names(owner.rows);
      }),
    );

    assert.deepEqual(
      restored,
      MANY.map((row) => row.name),
    );
  }),
);

it.effect(
  "a write made after a read stands with its first window and before it is restored lands, in the read and on disk",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      yield* seededHeld(file);

      const seen = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* restoringFirst(pool);
          yield* pool.write(writing(RENAMED, undefined), CY.id);
          const written = names(owner.rows);
          yield* owner.rows.restored;

          return { written, restored: names(owner.rows) };
        }),
      );

      assert.deepEqual(seen, { written: ["Renamed"], restored: ["Renamed", "Bo", "Ada"] });
      assert.deepEqual(yield* launch(file, keptRows), [
        ["a", "Ada"],
        ["b", "Bo"],
        ["c", "Renamed"],
      ]);
    }),
);

it.effect(
  "a write confirmed on a held key before its part is restored lands, in the read and on disk",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      yield* seededHeld(file);

      const seen = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* restoringFirst(pool);
          yield* pool.write(writing(RENAMED, undefined), BO.id);
          yield* owner.rows.restored;

          return names(owner.rows);
        }),
      );

      assert.deepEqual(seen, ["Cy", "Renamed", "Ada"]);
      assert.deepEqual(yield* launch(file, keptRows), [
        ["a", "Ada"],
        ["b", "Renamed"],
        ["c", "Cy"],
      ]);
    }),
);

it.effect(
  "a read restoring behind a first window whose read from disk fails stands with its held rows restored whole",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      yield* seededHeld(file);

      const refused: ReadsThrough = () => () => Promise.reject(new Error("refused"));

      const seen = yield* launch(
        file,
        (pool) => Effect.map(restoringFirst(pool), (owner) => names(owner.rows)),
        refused,
      );

      assert.deepEqual(seen, ["Cy", "Bo", "Ada"]);
    }),
);

it.effect(
  "a first window read from disk before an owner's whole answer, and handed over after it, brings back no row that answer left out",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      yield* seededHeld(file);

      const read = Promise.withResolvers<void>();
      const handed = Promise.withResolvers<void>();

      const held: ReadsThrough = (through) => async (options) => {
        const rows = await through(options);

        read.resolve();
        await handed.promise;

        return rows;
      };

      const seen = yield* launch(
        file,
        (pool) =>
          Effect.gen(function* () {
            const restoring = yield* Effect.forkChild(restoringFirst(pool));

            yield* Effect.promise(() => read.promise);

            const owner = yield* standing(pool, {
              owns: true,
              kept: { name: "owner", kind: "row", row: ROWS_IN_COLLECTION },
            });

            yield* owner.rows.answer([ADA, BO], { cursor: { at: "8" } });
            handed.resolve();
            const restored = yield* Fiber.join(restoring);
            const atStand = names(restored.rows);
            yield* restored.rows.restored;

            return { atStand, restored: names(restored.rows) };
          }),
        held,
      );

      assert.deepEqual(seen, { atStand: [], restored: ["Bo", "Ada"] });
    }),
);

it.effect(
  "a moved answer heard after a read stands with its first window and before it is restored is applied over the rows it restores",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      yield* seededHeld(file);

      const seen = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* restoringFirst(pool);
          yield* owner.rows.answer(
            [
              { ...BO, name: "Bob" },
              { ...CY, name: "Cyd" },
            ],
            { gone: [] },
          );

          return names(owner.rows);
        }),
      );

      assert.deepEqual(seen, ["Cyd", "Bob", "Ada"]);
    }),
);

const OTHER: RowKind<Row, FieldChange<Row>> = {
  ...fieldKind((row: Row) => row.id),
  stored: { name: "other", version: 1 },
};

it.effect(
  "past the held-rows budget, the stored kind used longest ago that nothing holds lets go of its rows in memory, and its rows are read from disk again",
  () =>
    Effect.gen(function* () {
      const database = yield* opened(join(yield* folder, "account.sqlite"));

      const seen = yield* Effect.scoped(
        Effect.gen(function* () {
          const budgeted = { ...database.collections, heldRows: 2 };
          const pool = yield* poolOver({ collections: () => budgeted });
          const plan = yield* standing(pool);
          yield* plan.rows.answer([ADA, BO]);
          yield* plan.letGo;
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });
          const withRoom = pool.row(STORED, ADA.id)?.name;
          const other = yield* standing(pool, {}, OTHER);
          yield* other.rows.answer([CY, { id: "d", name: "Di" }, { id: "e", name: "Ev" }]);
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });

          return {
            withRoom,
            pastBudget: pool.row(STORED, ADA.id)?.name,
            inUse: pool.row(OTHER, CY.id)?.name,
            fromDisk: yield* keptIds(pool),
          };
        }),
      ).pipe(Effect.ensuring(database.close));

      assert.deepEqual(seen, {
        withRoom: "Ada",
        pastBudget: undefined,
        inUse: "Cy",
        fromDisk: [ADA.id, BO.id],
      });
    }),
);

it.effect(
  "a memory warning releases every stored kind nothing holds, an empty one included, and keeps the one a read holds",
  () =>
    Effect.gen(function* () {
      const database = yield* opened(join(yield* folder, "account.sqlite"));

      const seen = yield* Effect.scoped(
        Effect.gen(function* () {
          const pool = yield* poolOver({ collections: () => database.collections });
          const plan = yield* standing(pool);
          yield* plan.letGo;
          const other = yield* standing(pool, {}, OTHER);
          yield* other.rows.answer([CY]);
          yield* pool.relieve;

          return {
            empty: pool.standing(STORED) === undefined,
            held: pool.row(OTHER, CY.id)?.name,
          };
        }),
      ).pipe(Effect.ensuring(database.close));

      assert.deepEqual(seen, { empty: true, held: "Cy" });
    }),
);

const UNSTORED: RowKind<Row, FieldChange<Row>> = fieldKind((row: Row) => row.id);

const PLAN: RowKind<Row, FieldChange<Row>> = { ...STORED, stored: { name: "plan", version: 1 } };

const AGENT: RowKind<Row, FieldChange<Row>> = { ...STORED, stored: { name: "agent", version: 1 } };

const poolMeasured = (heldRows?: number) =>
  Effect.gen(function* () {
    const telemetry = recordingTelemetry();
    const database = yield* opened(join(yield* folder, "account.sqlite"));
    yield* Effect.addFinalizer(() => database.close);
    const collections = { ...database.collections, heldRows };

    const pool = yield* Effect.provideService(
      poolOver({ collections: () => collections }),
      SyncTelemetry,
      telemetry.sink,
    );

    const measured = (name: string) =>
      telemetry.of(name).map(({ value, attributes }) => ({ value, ...attributes }));

    return { pool, measured };
  });

const settling = Effect.repeat(Effect.yieldNow, { times: 20 });

it.effect(
  "the pool measures the rows it holds by kind when asked and at a memory warning, a kind outside the list unnamed, and counts what the warning let go and what was in use",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { pool, measured } = yield* poolMeasured();
        const plan = yield* standing(pool, {}, PLAN);
        yield* plan.rows.answer([ADA, BO]);
        yield* plan.letGo;
        const agent = yield* standing(pool, {}, AGENT);
        yield* agent.rows.answer([CY]);
        const other = yield* standing(pool, {}, OTHER);
        yield* other.rows.answer([ADA]);
        const unstored = yield* standing(pool, {}, UNSTORED);
        yield* unstored.rows.answer([ADA, BO, CY]);

        yield* settling;
        yield* pool.measure;

        const held = (snapshot: string) => [
          { value: 3, kind: "unstored", snapshot },
          { value: 2, kind: "plan", snapshot },
          { value: 1, kind: "agent", snapshot },
          { value: 1, kind: "unlisted", snapshot },
        ];

        assert.deepEqual(measured("sync.pool.rows"), held("periodic"));

        yield* pool.relieve;
        assert.deepEqual(measured("sync.pool.rows").slice(4), held("memory_warning"));

        const reason = "memory_warning";
        assert.deepEqual(measured("sync.pool.evictions"), [
          { value: 1, kind: "plan", reason, outcome: "evicted" },
          { value: 1, kind: "agent", reason, outcome: "skipped_not_idle" },
          { value: 1, kind: "unlisted", reason, outcome: "skipped_not_idle" },
        ]);
      }),
    ),
);

it.effect(
  "past the held-rows budget, the pool counts each kind it let go, and the kinds in use once until it fits again",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { pool, measured } = yield* poolMeasured(2);
        const plan = yield* standing(pool, {}, PLAN);
        yield* plan.rows.answer([ADA, BO]);
        yield* plan.letGo;
        yield* settling;
        const agent = yield* standing(pool, { owns: true, kept: KEPT }, AGENT);
        yield* agent.rows.answer([ADA, BO, CY]);
        yield* settling;
        yield* agent.rows.answer([ADA, BO, { ...CY, name: "Cyd" }]);
        yield* settling;

        const reason = "budget";
        const evicted = { value: 1, kind: "plan", reason, outcome: "evicted" };
        const skipped = { value: 1, kind: "agent", reason, outcome: "skipped_not_idle" };
        assert.deepEqual(measured("sync.pool.evictions"), [evicted, skipped]);

        yield* agent.rows.answer([ADA]);
        yield* settling;
        yield* agent.rows.answer([ADA, BO, CY]);
        yield* settling;
        assert.deepEqual(measured("sync.pool.evictions"), [evicted, skipped, skipped]);
      }),
    ),
);

it.effect("a write to a row not in memory counts whether the disk held it, never its key", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "account.sqlite");
    yield* seeded(file);

    const lookups = (ids: readonly string[], reads?: ReadsThrough) => {
      const telemetry = recordingTelemetry();

      return launch(
        file,
        (pool) =>
          Effect.andThen(
            Effect.forEach(ids, (id) => pool.write(writing(RENAMED, undefined), id)),
            settling,
          ),
        reads,
      ).pipe(
        Effect.provideService(SyncTelemetry, telemetry.sink),
        Effect.map(() => telemetry.of("sync.pool.disk_lookups")),
      );
    };

    const name = "sync.pool.disk_lookups";

    const counted = (outcome: string) => ({
      name,
      value: 1,
      attributes: { kind: "unlisted", outcome },
    });

    assert.deepEqual(yield* lookups([ADA.id, "task-secret"]), [counted("hit"), counted("miss")]);
    assert.deepEqual(yield* lookups([BO.id], () => () => Promise.resolve(undefined)), [
      counted("unread"),
    ]);
  }),
);

it.effect(
  "a row another read holds, deleted here while the rows store's read of it is still out, stays deleted once that read lands",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const released = yield* Deferred.make<void>();

        const pool = yield* poolOver({
          collections: () => undefined,
          rows: {
            answered: () => Effect.void,
            loaded: () => Effect.succeed({ rows: [ADA, BO], cursor: { at: "1" } }),
            held: () => Effect.succeed({ keys: [ADA.id, BO.id], cursor: { at: "1" } }),
            keyed: (_read, keys) => {
              const found = [ADA, BO].filter((row) => keys.includes(row.id));

              return keys.includes(BO.id)
                ? Effect.as(Deferred.await(released), found)
                : Effect.succeed(found);
            },
          },
        });

        const owner = yield* standing(
          pool,
          { owns: true, restores: FIRST_OF_HELD, kept: KEPT_AS_ROWS },
          UNSTORED,
        );

        const restoring = yield* Effect.forkChild(owner.rows.restored);
        yield* Effect.yieldNow;
        const elsewhere = yield* standing(pool, {}, UNSTORED);
        yield* elsewhere.rows.answer([BO]);
        yield* pool.write({ ...writing(REMOVED, undefined), kind: UNSTORED }, BO.id);
        yield* Deferred.succeed(released, undefined);
        yield* Fiber.join(restoring);

        assert.deepEqual(names(owner.rows), ["Ada"]);
      }),
    ),
);

function storedRows(
  keyed: (keys: readonly string[]) => Effect.Effect<readonly Row[] | undefined>,
  loaded: Effect.Effect<readonly Row[] | undefined>,
) {
  const answered: KeptAnswer[] = [];

  const rows: RowsStore = {
    answered: (answer) =>
      Effect.sync(() => {
        answered.push(answer);
      }),
    loaded: () =>
      Effect.map(loaded, (found) =>
        found === undefined ? undefined : { rows: found, cursor: { at: "1" } },
      ),
    held: () => Effect.succeed({ keys: [ADA.id, BO.id, CY.id], cursor: { at: "1" } }),
    keyed: (_read, keys) => keyed(keys),
  };

  return { answered, rows };
}

it.effect(
  "a row deleted here while a read restores it whole, after its part failed to load, stays deleted once the whole read lands",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const released = yield* Deferred.make<void>();

        const store = storedRows(
          (keys) => Effect.succeed(keys.includes(BO.id) ? undefined : [ADA]),
          Effect.as(Deferred.await(released), [ADA, BO, CY]),
        );

        const pool = yield* poolOver({ collections: () => undefined, rows: store.rows });

        const owner = yield* standing(
          pool,
          { owns: true, restores: FIRST_OF_HELD, kept: KEPT_AS_ROWS },
          UNSTORED,
        );

        const restoring = yield* Effect.forkChild(owner.rows.restored);
        yield* Effect.yieldNow;
        const elsewhere = yield* standing(pool, {}, UNSTORED);
        yield* elsewhere.rows.answer([BO]);
        yield* pool.write({ ...writing(REMOVED, undefined), kind: UNSTORED }, BO.id);
        yield* Deferred.succeed(released, undefined);
        yield* Fiber.join(restoring);

        assert.deepEqual(names(owner.rows), ["Ada", "Cy"]);
      }),
    ),
);

it.effect(
  "a read whose rows behind its first window fail to load, whole too, keeps what a delta answers without letting go of them or moving its cursor, and keeps the next whole answer whole with its cursor",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const store = storedRows(
          (keys) => Effect.succeed(keys.includes(BO.id) ? undefined : [ADA]),
          Effect.undefined,
        );

        const pool = yield* poolOver({ collections: () => undefined, rows: store.rows });

        const owner = yield* standing(
          pool,
          { owns: true, restores: FIRST_OF_HELD, kept: KEPT_AS_ROWS },
          UNSTORED,
        );

        const di = { id: "d", name: "Di" };
        yield* owner.rows.answer([di], { gone: [], cursor: { at: "2" } });
        yield* owner.rows.answer([ADA, BO, CY, di], {
          held: [ADA.id, BO.id, CY.id, di.id],
          cursor: { at: "3" },
        });

        assert.deepEqual(
          store.answered.map(({ held, deleted, cursor }) => ({
            every: "every" in held ? held.every : undefined,
            deleted,
            cursor,
          })),
          [
            { every: undefined, deleted: [], cursor: undefined },
            { every: [ADA.id, BO.id, CY.id, di.id], deleted: [], cursor: { at: "3" } },
          ],
        );
      }),
    ),
);

it.effect(
  "a stored kind that names scopes wakes those of the rows an answer moves, and every scope when the whole table is replaced",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "account.sqlite");
      const scoped: RowKind<Row, FieldChange<Row>> = { ...STORED, scopesOf: (row) => [row.name] };

      const heard = yield* launch(file, (pool) =>
        Effect.gen(function* () {
          const owner = yield* standing(pool, { owns: true, kept: KEPT }, scoped);
          const events: Omit<InvalidationEvent, "kind">[] = [];

          pool.invalidations.subscribe([{ kind: scoped, scopeId: "Ada" }], ({ kind, ...event }) => {
            assert.equal(kind, scoped);
            events.push(event);
          });

          yield* owner.rows.answer([ADA], { gone: [] });
          yield* owner.rows.answer([BO], { gone: [] });
          yield* owner.rows.answer([{ ...ADA, name: "Ada L" }], { gone: [] });
          yield* owner.rows.answer([BO, CY]);

          return events;
        }),
      );

      assert.deepEqual(heard, [
        { scopes: new Set(["Ada"]), keys: ["a"], source: "sync" },
        { scopes: new Set(["Ada", "Ada L"]), keys: ["a"], source: "sync" },
        { scopes: "all", keys: ["b", "c", "a"], source: "sync" },
      ]);
    }),
);
