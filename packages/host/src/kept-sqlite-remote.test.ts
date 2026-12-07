import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type StoredKind, syncedCollection } from "@repo/sync";
import type { WireBoundaryInput } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect } from "effect";
import { keptCollectionsOver } from "./kept-sqlite.js";
import { portedSqlitePrimitives, type SpawnKeptSqliteProcess } from "./kept-sqlite-remote.js";
import { serveKeptSqlite } from "./kept-sqlite-worker.js";
import { nodeSqlitePrimitives } from "./node/index.js";

interface Row {
  readonly id: string;
  readonly text: string;
}

const KIND: StoredKind = { name: "rows", version: 1 };

const UNBOUNDED = Number.MAX_SAFE_INTEGER;

const ROWS = new Map<string, Row>(
  Array.from({ length: 300 }, (_, n) => [`row-${n}`, { id: `row-${n}`, text: `Row ${n}` }]),
);

const inThisProcess: SpawnKeptSqliteProcess = (parent) => {
  let heard: ((message: WireBoundaryInput) => void) | undefined;
  let killed = false;

  serveKeptSqlite(
    {
      onMessage: (listener) => {
        heard = listener;
      },
      postMessage: (message) => queueMicrotask(() => parent.onMessage(structuredClone(message))),
    },
    (file) => nodeSqlitePrimitives(file),
  );

  return {
    send: (message) => {
      if (!killed) queueMicrotask(() => heard?.(structuredClone(message)));
    },
    kill: () => {
      killed = true;
      parent.onExit();
    },
  };
};

const ported = (file: string) =>
  Effect.acquireRelease(
    Effect.promise(async () =>
      keptCollectionsOver(await portedSqlitePrimitives(inThisProcess, file), UNBOUNDED),
    ),
    (database) => Effect.promise(() => database.close()),
  );

it.effect("rows a kind keeps through the port read back after the store opens again", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("kept-sqlite-remote-"), "collections.sqlite");

    yield* Effect.scoped(
      Effect.gen(function* () {
        const database = yield* ported(file);
        const synced = yield* syncedCollection((row: Row) => row.id, database.keep(KIND));
        synced.take(ROWS);
      }),
    );

    const read = yield* Effect.scoped(
      Effect.gen(function* () {
        const database = yield* ported(file);
        const synced = yield* syncedCollection((row: Row) => row.id, database.keep(KIND));

        return yield* Effect.promise(async () => {
          const query = createLiveQueryCollection({
            query: (q) => q.from({ row: synced.collection }),
            startSync: true,
            gcTime: 0,
          });

          await query.preload();
          const rows = query.toArray.map((row) => row.text).sort();
          await query.cleanup();

          return rows;
        });
      }),
    );

    assert.deepEqual(read, [...ROWS.values()].map((row) => row.text).sort());
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("a call after the store's process exits fails rather than waiting on it", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("kept-sqlite-remote-"), "collections.sqlite");
    const primitives = yield* Effect.promise(() => portedSqlitePrimitives(inThisProcess, file));
    yield* Effect.promise(() => primitives.close());

    const after = yield* Effect.promise(() =>
      primitives.all("SELECT 1 AS one", []).then(
        () => "answered",
        () => "failed",
      ),
    );

    assert.equal(after, "failed");
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);
