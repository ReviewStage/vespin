import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type StoredKind, syncedCollection } from "@repo/sync";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect } from "effect";
import { keptCollectionsOver, keptSqliteStore } from "./kept-sqlite.js";
import { nodeSqlitePrimitives } from "./node/index.js";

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

const opened = (file: string, budgetBytes: number) =>
  Effect.acquireRelease(
    Effect.promise(async () =>
      keptCollectionsOver(await keptSqliteStore(nodeSqlitePrimitives(file), budgetBytes)),
    ),
    (database) => Effect.promise(() => database.close()),
  );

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
  "a store opened over its budget drops whole kinds, the one opened longest ago first, until it fits on disk, and keeps the rest",
  () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("kept-sqlite-"), "collections.sqlite");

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

      const kept = {
        oldest: yield* keptCount(file, MEGABYTE, OLDEST),
        large: yield* keptCount(file, MEGABYTE, LARGE),
        newest: yield* keptCount(file, MEGABYTE, NEWEST),
        fitsOnDisk: statSync(file).size <= MEGABYTE,
      };

      assert.deepEqual(kept, { oldest: 0, large: 0, newest: 10, fitsOnDisk: true });
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);
