import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { HELD_MARK, type StoredKind, syncedCollection } from "@repo/sync";
import { BasicIndex, createLiveQueryCollection, IR, type LoadSubsetOptions } from "@tanstack/db";
import { managedStorageTarget } from "@tanstack/db-sqlite-persistence-core";
import { Effect, Predicate } from "effect";
import { accountStoreOver } from "./account-store.js";
import { type KeptSqliteStore, keptCollectionsOver, keptSqliteStore } from "./kept-sqlite.js";
import { portedKeptStore } from "./kept-sqlite-remote.js";
import { nodeSqlitePrimitives } from "./node/index.js";
import { inProcessOver } from "./testing/in-process-kept-store.js";

interface Row {
  readonly id: string;
  readonly text: string;
}

const UNBOUNDED = Number.MAX_SAFE_INTEGER;

const MEGABYTE = 1024 * 1024;

const OLDEST: StoredKind = { name: "oldest", version: 1 };

const LARGE: StoredKind = { name: "large", version: 1 };

const NEWEST: StoredKind = { name: "newest", version: 1 };

function rowsOf(kind: StoredKind, count: number, size: number): ReadonlyMap<string, Row> {
  return new Map(
    Array.from({ length: count }, (_, n) => [
      `${kind.name}-${n}`,
      { id: `${kind.name}-${n}`, text: "x".repeat(size) },
    ]),
  );
}

type Rank = number | string | boolean | null | { readonly a: number } | readonly number[];

interface Ranked {
  readonly id: string;
  readonly rank?: Rank;
}

const ranked = (ranks: readonly (Rank | undefined)[]) =>
  new Map<string, Ranked>(
    ranks.map((rank, n) => {
      const id = `r${String(ranks.length - n).padStart(2, "0")}`;

      return [id, rank === undefined ? { id } : { id, rank }];
    }),
  );

const RANKED_KINDS = [
  {
    kind: { name: "numbers", version: 1 },
    rows: ranked([5, 3, null, 3, 9, undefined, 1.5, 3, -2, 7, null, 12, 0, 3, 8]),
    pushed: true,
    equals: [3, 1.5, 42],
    ranges: true,
  },
  {
    kind: { name: "mostly-null", version: 1 },
    rows: ranked([
      ...Array.from({ length: 30 }, (_, n) => (n % 5 === 0 ? undefined : null)),
      7,
      6,
      9,
      3,
      1,
      4,
      3,
      5,
    ]),
    pushed: true,
    equals: [9],
    ranges: true,
  },
  {
    kind: { name: "texts", version: 1 },
    rows: ranked([
      "pear",
      "Apple",
      "[Draft]",
      "apple",
      null,
      "😀 pin",
      "zeta",
      "{x",
      "apple",
      "Äpfel",
      "b",
      "a b",
    ]),
    pushed: true,
    equals: [],
  },
  {
    kind: { name: "booleans", version: 1 },
    rows: ranked([
      true,
      false,
      null,
      true,
      undefined,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      null,
      true,
    ]),
    pushed: true,
    equals: [],
  },
  {
    kind: { name: "objects", version: 1 },
    rows: ranked(["b", { a: 1 }, "a", [2], null, "c"]),
    pushed: false,
    equals: [],
  },
  {
    kind: { name: "unordered-numbers", version: 1 },
    rows: ranked([3, Number.NaN, 1, Number.POSITIVE_INFINITY, null, 2, Number.NEGATIVE_INFINITY]),
    pushed: false,
    equals: [2],
    ranges: false,
  },
  {
    kind: { name: "mixed", version: 1 },
    rows: ranked([3, "3", 10, "10", null, 2, "b", 1]),
    pushed: false,
    equals: [3],
    ranges: false,
  },
  {
    kind: { name: "unsafe-integers", version: 1 },
    rows: ranked([1, 2 ** 60 + 256, 5, 2 ** 60, null, 3]),
    pushed: false,
    equals: [5],
  },
  {
    kind: { name: "after-nul", version: 1 },
    rows: ranked(["a\u0000\uE000", "a\u0000😀", "b", null, "a"]),
    pushed: false,
    equals: [],
  },
  {
    kind: { name: "lone-surrogates", version: 1 },
    rows: ranked(["\uDC00", "😀", "a", "\uD800x", "z"]),
    pushed: false,
    equals: ["\uDC00", "\uD800x"],
  },
  {
    kind: { name: "orders-part", version: 1 },
    rows: ranked(["", "😀", "a", "�", "𝄞", "z", null, "m"]),
    pushed: false,
    equals: [],
  },
] as const;

const WINDOWS = [
  { direction: "asc", nulls: "first", limit: 3, offset: 0 },
  { direction: "asc", nulls: "last", limit: 4, offset: 2 },
  { direction: "desc", nulls: "first", limit: 3, offset: 0 },
  { direction: "desc", nulls: "last", limit: 5, offset: 1 },
] as const;

const RANK = new IR.PropRef(["rank"]);

const EVERY_ROW = new IR.Value(true);

const RANGES = [
  new IR.Func("gt", [RANK, new IR.Value(2)]),
  new IR.Func("lte", [RANK, new IR.Value(3)]),
];

const COUNTED = { KIND: "kind", ANSWER: "answer" } as const;

type Counted = (typeof COUNTED)[keyof typeof COUNTED];

interface RankedKind {
  readonly pushed: boolean;
  readonly equals: readonly (number | string)[];
  readonly ranges?: boolean;
}

interface RankedRequest {
  readonly label: string;
  readonly pushes: boolean;
  readonly counted: Counted;
  readonly asked: LoadSubsetOptions;
  readonly whole: LoadSubsetOptions;
}

function requestsFor({ pushed, equals, ranges }: RankedKind): readonly RankedRequest[] {
  const windows = WINDOWS.map((window) => {
    const orderBy = [
      {
        expression: RANK,
        compareOptions: {
          direction: window.direction,
          nulls: window.nulls,
          stringSort: "lexical" as const,
        },
      },
    ];

    return {
      label: `${window.direction} ${window.nulls} ${window.offset}+${window.limit}`,
      pushes: pushed,
      counted: COUNTED.KIND,
      asked: { orderBy, limit: window.limit, offset: window.offset },
      whole: { where: EVERY_ROW, orderBy, limit: window.limit, offset: window.offset },
    };
  });

  const equalities = equals.map((value) => {
    const where = new IR.Func("eq", [RANK, new IR.Value(value)]);

    return {
      label: `rank = ${value}`,
      pushes: true,
      counted: COUNTED.KIND,
      asked: { where },
      whole: { where: new IR.Func("and", [where, EVERY_ROW]) },
    };
  });

  const windowsOfRange = (ranges === undefined ? [] : RANGES).map((where) => ({
    label: `rank ${where.name}`,
    pushes: ranges === true,
    counted: COUNTED.ANSWER,
    asked: { where },
    whole: { where: new IR.Func("not", [new IR.Func("not", [where])]) },
  }));

  const nothingAsked = {
    label: "an empty and",
    pushes: false,
    counted: COUNTED.KIND,
    asked: { where: new IR.Func("and", []) },
    whole: { where: EVERY_ROW },
  };

  return [...windows, ...equalities, ...windowsOfRange, nothingAsked];
}

interface FailingOpen {
  store: KeptSqliteStore | undefined;
  closing: Promise<void> | undefined;
  armed: boolean;
}

const opened = (file: string, budgetBytes: number) =>
  Effect.acquireRelease(
    Effect.promise(async () =>
      keptCollectionsOver(await keptSqliteStore(nodeSqlitePrimitives(file), { budgetBytes })),
    ),
    (database) => Effect.promise(() => database.close()),
  );

const storeAt = (file: string) =>
  Effect.acquireRelease(
    Effect.promise(() => keptSqliteStore(nodeSqlitePrimitives(file), { budgetBytes: UNBOUNDED })),
    (store) => Effect.promise(() => store.close()),
  );

const countingStore = (file: string) =>
  Effect.gen(function* () {
    const read = { rows: 0 };
    const primitives = nodeSqlitePrimitives(file);

    const store = yield* Effect.acquireRelease(
      Effect.promise(() =>
        keptSqliteStore(
          {
            ...primitives,
            all: async (sql, params) => {
              const rows = await primitives.all(sql, params);

              read.rows += rows.filter((row) => "value" in row).length;

              return rows;
            },
          },
          { budgetBytes: UNBOUNDED },
        ),
      ),
      (made) => Effect.promise(() => made.close()),
    );

    return { store, primitives, read };
  });

const keptCount = (file: string, budgetBytes: number, kind: StoredKind) =>
  Effect.scoped(
    Effect.gen(function* () {
      const database = yield* opened(file, budgetBytes);
      const synced = yield* syncedCollection((row: Row) => row.id, database.keep(kind));

      return yield* Effect.promise(async () => {
        const query = createLiveQueryCollection({
          query: (q) => q.from({ row: synced.collection }),
          startSync: true,
          gcTime: 0,
        });

        await query.preload();
        const { size } = query;
        await query.cleanup();

        return size;
      });
    }),
  );

it.effect(
  "a transaction that fails while recording opens, closed before it settles, still records every open in the order it was made",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
      const primitives = nodeSqlitePrimitives(file);

      const failing: FailingOpen = { store: undefined, closing: undefined, armed: false };

      const store = yield* Effect.promise(() =>
        keptSqliteStore(
          {
            ...primitives,
            run: async (sql, params) => {
              if (!failing.armed || !sql.includes("kind_opened") || params[0] !== "a") {
                return primitives.run(sql, params);
              }

              failing.armed = false;
              failing.closing = failing.store?.close();
              await failing.store?.opened({ name: "b", version: 1 });
              throw new Error("disk I/O error");
            },
            exec: async (sql) => {
              await primitives.exec(sql);

              if (sql === "ROLLBACK") throw new Error("cannot rollback - no transaction is active");
            },
          },
          { budgetBytes: UNBOUNDED },
        ),
      );

      failing.store = store;
      yield* Effect.promise(() => store.opened({ name: "a", version: 1 }));
      failing.armed = true;

      yield* Effect.promise(async () => {
        await store
          .adapterAt(1)
          .claimCacheGeneration?.("a")
          .catch(() => undefined);
        await failing.closing;
      });

      const reopened = nodeSqlitePrimitives(file);

      const recorded = yield* Effect.promise(() =>
        reopened.all("SELECT name FROM kind_opened ORDER BY at", []),
      );

      yield* Effect.promise(() => reopened.close());

      assert.deepEqual(
        recorded.map((row) => row.name),
        ["a", "b"],
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("a write the disk has no room for fails with that, not with its rollback", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
    const primitives = nodeSqlitePrimitives(file);

    yield* Effect.promise(async () => {
      const store = await keptSqliteStore(primitives, { budgetBytes: UNBOUNDED });
      await store.generations.claimCacheGeneration?.("a");
      await primitives.exec("PRAGMA max_page_count = 1");
      await store.opened({ name: "a".repeat(MEGABYTE), version: 1 });

      await expect(store.generations.claimCacheGeneration?.("b")).rejects.toThrow(
        "database or disk is full",
      );

      await store.close();
    });
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

const FILES_MADE = [
  {
    made: "made by the store",
    before: [],
    sizedOn: "the evicting open",
    shrinks: true,
    evicted: 2,
  },
  {
    made: "made without incremental vacuum",
    before: ["CREATE TABLE made_before (id INTEGER)"],
    sizedOn: "the evicting open",
    shrinks: false,
    evicted: 2,
  },
  { made: "made by the store", before: [], sizedOn: "the next open", shrinks: true, evicted: 0 },
] as const;

it.effect.each(FILES_MADE)(
  "a store $made, opened over its budget, drops whole kinds, the one opened longest ago first, until what it holds fits, keeps the rest, and, only once asked for its size after the first draw, shrinks its file where it can in small steps and says how many it dropped and how large its file is, sized on $sizedOn",
  ({ before, sizedOn, shrinks, evicted }) =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");

      yield* Effect.promise(async () => {
        const made = nodeSqlitePrimitives(file);

        for (const sql of before) await made.exec(sql);
        await made.close();
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* opened(file, UNBOUNDED);

          for (const [kind, rows] of [
            [OLDEST, rowsOf(OLDEST, 10, 100)],
            [LARGE, rowsOf(LARGE, 2000, 2000)],
            [NEWEST, rowsOf(NEWEST, 10, 100)],
          ] as const) {
            const synced = yield* syncedCollection((row: Row) => row.id, database.keep(kind));
            synced.take(rows);
          }
        }),
      );

      const { fitsBeforeSized, size } = yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* opened(file, MEGABYTE);
          const fitsBeforeSized = statSync(file).size <= MEGABYTE;

          if (sizedOn === "the next open") return { fitsBeforeSized, size: undefined };

          return { fitsBeforeSized, size: yield* Effect.promise(async () => database.sized?.()) };
        }),
      );

      const resized =
        size ??
        (yield* Effect.scoped(
          Effect.flatMap(opened(file, MEGABYTE), (database) =>
            Effect.promise(async () => database.sized?.()),
          ),
        ));

      const kept = {
        oldest: yield* keptCount(file, MEGABYTE, OLDEST),
        large: yield* keptCount(file, MEGABYTE, LARGE),
        newest: yield* keptCount(file, MEGABYTE, NEWEST),
        fitsBeforeSized,
        fitsOnDisk: statSync(file).size <= MEGABYTE,
        evictedKinds: resized?.evictedKinds,
        reportsItsFile:
          resized !== undefined && resized.fileBytes > 0 && resized.fileBytes <= MEGABYTE,
      };

      assert.deepEqual(kept, {
        oldest: 0,
        large: 0,
        newest: 10,
        fitsBeforeSized: false,
        fitsOnDisk: shrinks,
        evictedKinds: evicted,
        reportsItsFile: shrinks,
      });
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "a store over its budget opens before it looks for kinds to drop, then drops the oldest one this session has not opened",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");

      yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* opened(file, UNBOUNDED);

          for (const [kind, rows] of [
            [OLDEST, rowsOf(OLDEST, 10, 100)],
            [LARGE, rowsOf(LARGE, 2000, 2000)],
          ] as const) {
            const synced = yield* syncedCollection((row: Row) => row.id, database.keep(kind));
            synced.take(rows);
          }
        }),
      );

      const steps: string[] = [];
      const primitives = nodeSqlitePrimitives(file);

      const size = yield* Effect.promise(async () => {
        const store = await keptSqliteStore(
          {
            ...primitives,
            all: async (sql, params) => {
              if (sql.includes("FROM kind_opened")) {
                await new Promise((resolve) => setImmediate(resolve));
                steps.push("looked");
              }

              return primitives.all(sql, params);
            },
          },
          { budgetBytes: MEGABYTE },
        );

        steps.push("opened");
        await store.opened(OLDEST);
        const sized = await store.sized?.();
        await store.close();

        return sized;
      });

      assert.deepEqual(
        {
          steps,
          evictedKinds: size?.evictedKinds,
          oldest: yield* keptCount(file, UNBOUNDED, OLDEST),
          large: yield* keptCount(file, UNBOUNDED, LARGE),
        },
        { steps: ["opened", "looked"], evictedKinds: 1, oldest: 10, large: 0 },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "an account's store sets its database's journal mode once, and optimizes when sized rather than as it closes",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "account.sqlite");
      const primitives = nodeSqlitePrimitives(file);
      const ran: string[] = [];

      yield* Effect.promise(async () => {
        const account = await accountStoreOver(
          {
            ...primitives,
            exec: async (sql) => {
              if (/journal_mode|optimize/.test(sql)) ran.push(sql);
              await primitives.exec(sql);
            },
          },
          { budgetBytes: UNBOUNDED },
        );

        const store = await account.store();
        await store.sized?.();
        ran.push("closing");
        await store.close();
        await account.close();
      });

      assert.deepEqual(ran, ["PRAGMA journal_mode = WAL", "PRAGMA optimize", "closing"]);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "a window or an equality pushed down to SQL answers the rows the full read answers, and a window reads fewer only where SQLite orders like it",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
      const { store, read } = yield* countingStore(file);

      const database = keptCollectionsOver(store);
      const answers = [];

      for (const ranks of RANKED_KINDS) {
        const { kind, rows } = ranks;
        const synced = yield* syncedCollection((row: Ranked) => row.id, database.keep(kind));
        synced.take(rows);
        yield* Effect.promise(() => synced.collection.stateWhenReady());

        const claim = yield* Effect.promise(async () =>
          store.adapterAt(1).claimCacheGeneration?.(kind.name),
        );

        assert.ok(claim);
        const target = managedStorageTarget(claim.storageCollectionId, claim.claimId);
        const ctx = { cacheGenerationClaimId: claim.claimId };

        for (const { label, pushes, counted, asked, whole } of requestsFor(ranks)) {
          read.rows = 0;

          const answered = yield* Effect.promise(() =>
            store.adapterAt(1).loadSubset(target, asked, ctx),
          );

          const readForAsk = read.rows;

          const full = yield* Effect.promise(() =>
            store.adapterAt(1).loadSubset(target, whole, ctx),
          );

          answers.push({
            kind: kind.name,
            label,
            same: answered.map((row) => row.key).join() === full.map((row) => row.key).join(),
            pushedAsExpected:
              (counted === COUNTED.KIND
                ? readForAsk < rows.size
                : readForAsk === answered.length) === pushes,
          });
        }
      }

      assert.deepEqual(
        answers.filter((answer) => !answer.same || !answer.pushedAsExpected),
        [],
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "a window read after a write that mixes its sort field's types answers the rows the full read answers",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");

      const store = yield* storeAt(file);

      const kind = { name: "turns-mixed", version: 1 };

      const synced = yield* syncedCollection(
        (row: Ranked) => row.id,
        keptCollectionsOver(store).keep(kind),
      );

      const claim = yield* Effect.promise(async () =>
        store.adapterAt(1).claimCacheGeneration?.(kind.name),
      );

      assert.ok(claim);
      const target = managedStorageTarget(claim.storageCollectionId, claim.claimId);
      const ctx = { cacheGenerationClaimId: claim.claimId };
      const [window] = requestsFor({ pushed: true, equals: [] });

      assert.ok(window);

      const keysOf = (asked: typeof window.asked | typeof window.whole) =>
        Effect.promise(async () =>
          (await store.adapterAt(1).loadSubset(target, asked, ctx)).map((row) => row.key).join(),
        );

      synced.take(ranked([5, 3, 9, 1, 7, 2]));
      yield* Effect.promise(() => synced.collection.stateWhenReady());
      yield* keysOf(window.asked);
      synced.take(ranked([3, "3", 10, "10", 2, "b", 1]));
      yield* Effect.promise(() => synced.collection.stateWhenReady());

      assert.equal(yield* keysOf(window.asked), yield* keysOf(window.whole));
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

interface Owned {
  readonly id: string;
  readonly owner?: string | number;
  readonly top?: boolean | number;
  readonly rank?: number | null;
}

const OWNED: readonly Omit<Owned, "id">[] = [
  { owner: "a", top: true, rank: 5 },
  { owner: "a", top: true, rank: 3 },
  { owner: "a", top: true, rank: 3 },
  { owner: "a", top: true, rank: null },
  { owner: "a", top: true, rank: 9 },
  { owner: "a", top: true, rank: 1 },
  { owner: "a", top: true },
  ...Array.from({ length: 9 }, (_, n) => ({ owner: "a", top: true, rank: 12 + n })),
  { owner: "a", top: false, rank: 8 },
  { owner: "a", top: 1, rank: 7 },
  { owner: "a", rank: 6 },
  { owner: "b", top: true, rank: 4 },
  { owner: "b", top: true, rank: 6 },
  { owner: "c", top: true, rank: 2 },
  { owner: "c", top: true, rank: Number.NaN },
  { owner: "c", top: true, rank: Number.POSITIVE_INFINITY },
  { owner: "c", top: true, rank: null },
  { owner: "c", top: true, rank: 1 },
  { owner: 3, top: true, rank: 2 },
  { owner: "3", top: true, rank: 10 },
  { top: true, rank: 11 },
];

const OWNER = new IR.PropRef(["owner"]);

const TOP = new IR.PropRef(["top"]);

const eqOf = (field: IR.PropRef, value: string | number | boolean) =>
  new IR.Func("eq", [field, new IR.Value(value)]);

const SELECTIONS = [
  {
    label: "owner a, top",
    where: new IR.Func("and", [eqOf(OWNER, "a"), eqOf(TOP, true)]),
    wider: true,
  },
  {
    label: "top, owner 3",
    where: new IR.Func("and", [eqOf(TOP, true), eqOf(OWNER, 3)]),
    wider: false,
  },
  { label: "owner b", where: eqOf(OWNER, "b"), wider: false },
  { label: "owner c", where: eqOf(OWNER, "c"), wider: false },
];

it.effect(
  "a window of equal fields pushed down to SQL answers the rows the full read answers, and reads fewer where the selection is wider than the window",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
      const { store, primitives, read } = yield* countingStore(file);

      const kind = { name: "owned", version: 1 };

      const synced = yield* syncedCollection(
        (row: Owned) => row.id,
        keptCollectionsOver(store).keep(kind),
      );

      synced.collection.createIndex((row) => row.owner, {
        indexType: BasicIndex,
        options: { persistedWith: [["top"], ["rank"]] },
      });
      synced.take(
        new Map(OWNED.map((row, n) => [`o${String(n).padStart(2, "0")}`, { id: `o${n}`, ...row }])),
      );
      yield* Effect.promise(() => synced.collection.stateWhenReady());

      const claim = yield* Effect.promise(async () =>
        store.adapterAt(1).claimCacheGeneration?.(kind.name),
      );

      assert.ok(claim);
      const target = managedStorageTarget(claim.storageCollectionId, claim.claimId);
      const ctx = { cacheGenerationClaimId: claim.claimId };
      const answers = [];

      for (const selection of SELECTIONS) {
        for (const window of WINDOWS) {
          const orderBy = [
            {
              expression: RANK,
              compareOptions: { direction: window.direction, nulls: window.nulls },
            },
          ];

          const paged = { orderBy, limit: window.limit, offset: window.offset };
          read.rows = 0;

          const answered = yield* Effect.promise(() =>
            store.adapterAt(1).loadSubset(target, { ...paged, where: selection.where }, ctx),
          );

          const readForAsk = read.rows;
          read.rows = 0;

          const full = yield* Effect.promise(() =>
            store
              .adapterAt(1)
              .loadSubset(
                target,
                { ...paged, where: new IR.Func("and", [selection.where, EVERY_ROW]) },
                ctx,
              ),
          );

          answers.push({
            label: `${selection.label}, ${window.direction} ${window.nulls} ${window.offset}+${window.limit}`,
            same: answered.map((row) => row.key).join() === full.map((row) => row.key).join(),
            pushed: !selection.wider || readForAsk < read.rows,
          });
        }
      }

      const indexes = yield* Effect.promise(() =>
        primitives.all("SELECT sql FROM sqlite_master WHERE type = 'index'", []),
      );

      assert.ok(
        indexes.some(({ sql }) => /'\$\.owner'[\s\S]*'\$\.top'[\s\S]*'\$\.rank'/.test(String(sql))),
      );

      assert.deepEqual(
        answers.filter((answer) => !answer.same || !answer.pushed),
        [],
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("a reopened store creates again a persisted index missing from its file", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
    const kind = { name: "indexed", version: 1 };

    const indexesIn = () =>
      Effect.promise(async () => {
        const raw = nodeSqlitePrimitives(file);

        const rows = await raw.all(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND sql LIKE '%$.text%'",
          [],
        );

        await raw.close();

        return rows.map((row) => String(row.name));
      });

    const created = (rows: ReadonlyMap<string, Row>) =>
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* opened(file, UNBOUNDED);

          const synced = yield* syncedCollection((row: Row) => row.id, database.keep(kind));

          synced.collection.createIndex((row) => row.text, { indexType: BasicIndex });
          synced.take(rows);

          yield* Effect.promise(async () => {
            const query = createLiveQueryCollection({
              query: (q) => q.from({ row: synced.collection }),
              startSync: true,
              gcTime: 0,
            });

            await query.preload();
            await query.cleanup();
          });
        }),
      );

    const rows = rowsOf(kind, 3, 8);
    yield* created(rows);
    const [index] = yield* indexesIn();
    yield* created(rows);

    yield* Effect.promise(async () => {
      const raw = nodeSqlitePrimitives(file);
      await raw.exec(`DROP INDEX "${index}"`);
      await raw.close();
    });

    yield* created(rows);

    assert.deepEqual(yield* indexesIn(), [index]);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

const DRAWN: StoredKind = { name: "drawn", version: 1 };
const LATER: StoredKind = { name: "later", version: 1 };

const drawnFrom = (store: KeptSqliteStore, kind: StoredKind, rows?: ReadonlyMap<string, Row>) =>
  Effect.gen(function* () {
    const synced = yield* syncedCollection(
      (row: Row) => row.id,
      keptCollectionsOver(store).keep(kind),
    );

    synced.collection.createIndex((row) => row.text, { indexType: BasicIndex });

    if (rows !== undefined) synced.take(rows);

    return yield* Effect.promise(async () => {
      const query = createLiveQueryCollection({
        query: (q) => q.from({ row: synced.collection }),
        startSync: true,
        gcTime: 0,
      });

      await query.preload();
      const ids = query.toArray.map((row) => row.id).sort();
      await query.cleanup();

      return ids;
    });
  });

it.effect(
  "a launch commits nothing to its file until it settles, and writes later claims at once",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
      const rows = rowsOf(DRAWN, 3, 8);
      const later = rowsOf(LATER, 2, 8);

      yield* Effect.scoped(
        Effect.flatMap(storeAt(file), (store) =>
          Effect.andThen(drawnFrom(store, DRAWN, rows), drawnFrom(store, LATER, later)),
        ),
      );

      const observer = yield* Effect.acquireRelease(
        Effect.sync(() => nodeSqlitePrimitives(file)),
        (primitives) => Effect.promise(() => primitives.close()),
      );

      const committed = () =>
        Effect.promise(async () => {
          const [row] = await observer.all("PRAGMA data_version", []);

          return row?.data_version;
        });

      const store = yield* storeAt(file);
      const before = yield* committed();
      const drawn = yield* drawnFrom(store, DRAWN);
      const afterDraw = yield* committed();

      yield* Effect.promise(async () => store.generations.settleCacheClaims?.());
      const afterSettle = yield* committed();
      const drawnLater = yield* drawnFrom(store, LATER);

      assert.deepEqual(
        {
          drawn,
          drawnLater,
          beforeDraw: afterDraw === before,
          afterSettle: afterSettle === afterDraw,
          afterLater: (yield* committed()) === afterSettle,
        },
        {
          drawn: [...rows.keys()].sort(),
          drawnLater: [...later.keys()].sort(),
          beforeDraw: true,
          afterSettle: false,
          afterLater: false,
        },
      );
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("a window whose unwritten claim another window rotated away refuses its next read", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
    const rows = rowsOf(DRAWN, 3, 8);

    yield* Effect.scoped(Effect.flatMap(storeAt(file), (store) => drawnFrom(store, DRAWN, rows)));

    const first = yield* storeAt(file);
    const second = yield* storeAt(file);

    const read = yield* Effect.promise(async () => {
      const claim = await first.adapterAt(1).claimCacheGeneration?.(DRAWN.name);

      assert.ok(claim);
      const target = managedStorageTarget(claim.storageCollectionId, claim.claimId);

      return () =>
        first
          .adapterAt(1)
          .loadSubset(target, {}, { cacheGenerationClaimId: claim.claimId })
          .then(
            (loaded) => loaded.map((row) => String(row.key)).sort(),
            (cause: unknown) => (cause instanceof Error ? cause.message : String(cause)),
          );
    });

    const beforeRotation = yield* Effect.promise(read);

    yield* Effect.promise(async () => {
      const claim = await second.adapterAt(1).claimCacheGeneration?.(DRAWN.name);

      assert.ok(claim);
      const rotated = await second.adapterAt(1).rotateCacheGeneration?.(DRAWN.name, claim.claimId);

      assert.ok(rotated);
      await second.adapterAt(1).releaseCacheGenerationClaim?.(rotated.claimId);
    });

    const afterRotation = yield* Effect.promise(read);

    assert.deepEqual(
      {
        beforeRotation,
        refused:
          Predicate.isString(afterRotation) &&
          afterRotation.startsWith("Persisted cache claim is no longer active"),
      },
      { beforeRotation: [...rows.keys()].sort(), refused: true },
    );
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "a lapsed claim still reads and is taken again while its generation is still the current one, stays lapsed once another window rotated it away, and a claim held on another generation is never moved",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");

      yield* Effect.scoped(
        Effect.flatMap(storeAt(file), (store) => drawnFrom(store, DRAWN, rowsOf(DRAWN, 3, 8))),
      );

      const first = yield* storeAt(file);
      const second = yield* storeAt(file);

      const renewals = yield* Effect.promise(async () => {
        const claim = await first.adapterAt(1).claimCacheGeneration?.(DRAWN.name);

        assert.ok(claim);
        const lapsed = () => first.adapterAt(1).releaseCacheGenerationClaim?.(claim.claimId);

        const renewed = () =>
          first.adapterAt(1).renewCacheGenerationClaim?.(claim.storageCollectionId, claim.claimId);

        const read = () =>
          first
            .adapterAt(1)
            .loadSubset(
              managedStorageTarget(claim.storageCollectionId, claim.claimId),
              {},
              { cacheGenerationClaimId: claim.claimId },
            )
            .then(
              (rows) => rows.length,
              () => "refused",
            );

        await lapsed();
        const lapsedRead = await read();
        const current = await renewed();
        await lapsed();
        const other = await second.adapterAt(1).claimCacheGeneration?.(DRAWN.name);

        assert.ok(other);

        const rotated = await second
          .adapterAt(1)
          .rotateCacheGeneration?.(DRAWN.name, other.claimId);

        assert.ok(rotated);
        const elsewhere = await second.adapterAt(1).claimCacheGeneration?.(LATER.name);

        assert.ok(elsewhere);

        const moved = await first
          .adapterAt(1)
          .renewCacheGenerationClaim?.(elsewhere.storageCollectionId, rotated.claimId);

        const held = await second
          .adapterAt(1)
          .renewCacheGenerationClaim?.(rotated.storageCollectionId, rotated.claimId);

        await second.adapterAt(1).releaseCacheGenerationClaim?.(rotated.claimId);

        return {
          lapsedRead,
          rotatedAwayRead: await read(),
          retaken: current !== undefined,
          moved: moved !== undefined,
          held: held !== undefined,
          rotatedAway: await renewed(),
        };
      });

      assert.deepEqual(renewals, {
        lapsedRead: 3,
        rotatedAwayRead: "refused",
        retaken: true,
        moved: false,
        held: true,
        rotatedAway: undefined,
      });
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "a collection written more than 1,000 times keeps its newest 1,000 log rows and every kept row",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");
      const rows = rowsOf(DRAWN, 1_005, 8);

      yield* Effect.scoped(
        Effect.gen(function* () {
          const store = yield* storeAt(file);

          const synced = yield* syncedCollection(
            (row: Row) => row.id,
            keptCollectionsOver(store).keep(DRAWN),
          );

          for (const [id, row] of rows) synced.patch(new Map([[id, row]]), []);
          yield* Effect.promise(() => synced.collection.stateWhenReady());
        }),
      );

      const logged = yield* Effect.promise(async () => {
        const raw = nodeSqlitePrimitives(file);
        const [log] = await raw.all("SELECT COUNT(*) AS count FROM applied_tx", []);
        await raw.close();

        return log?.count;
      });

      const reopened = yield* storeAt(file);

      expect({ logged, kept: yield* drawnFrom(reopened, DRAWN) }).toEqual({
        logged: 1_000,
        kept: [...rows.keys()].sort(),
      });
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

const STORES = [
  ["in its own process", storeAt],
  [
    "through the port",
    (file: string) =>
      Effect.acquireRelease(
        Effect.promise(() => portedKeptStore(inProcessOver(nodeSqlitePrimitives), file, UNBOUNDED)),
        (store) => Effect.promise(() => store.close()),
      ),
  ],
] as const;

it.effect.each(STORES)(
  "a kind whose version moved opens with none of its rows nor its cursor, one that still reads the kept version keeps its rows and held keys without its cursor, and one whose version stands keeps all, %s",
  ([, storeIn]) =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");

      const launched = (kind: StoredKind, rows?: ReadonlyMap<string, Row>) =>
        Effect.scoped(
          Effect.gen(function* () {
            const synced = yield* syncedCollection(
              (row: Row) => row.id,
              keptCollectionsOver(yield* storeIn(file)).keep(kind),
            );

            if (rows !== undefined)
              synced.take(rows, [
                { name: "cursor", value: "7" },
                { name: HELD_MARK, value: [...rows.keys()] },
              ]);
            yield* synced.accepted();
            const held = yield* synced.read({});

            return {
              ids: [...(held?.keys() ?? [])].sort(),
              cursor: synced.mark("cursor")?.value,
              held: synced.mark(HELD_MARK)?.value,
            };
          }),
        );

      const drawn = rowsOf(DRAWN, 2, 8);
      const later = rowsOf(LATER, 2, 8);
      yield* launched(DRAWN, drawn);
      yield* launched(LATER, later);
      const moved: StoredKind = { ...DRAWN, version: 2 };

      assert.deepEqual(
        {
          moved: yield* launched(moved),
          standing: yield* launched(LATER),
          refilled: yield* Effect.andThen(launched(moved, drawn), launched(moved)),
          readable: yield* launched({ ...DRAWN, version: 4, readsFrom: 2 }),
          unreadable: yield* launched({ ...DRAWN, version: 6, readsFrom: 5 }),
        },
        {
          moved: { ids: [], cursor: undefined, held: undefined },
          standing: { ids: [...later.keys()].sort(), cursor: "7", held: [...later.keys()] },
          refilled: { ids: [...drawn.keys()].sort(), cursor: "7", held: [...drawn.keys()] },
          readable: { ids: [...drawn.keys()].sort(), cursor: undefined, held: [...drawn.keys()] },
          unreadable: { ids: [], cursor: undefined, held: undefined },
        },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);
