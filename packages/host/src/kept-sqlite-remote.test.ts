import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type StoredKind, syncedCollection } from "@repo/sync";
import type { WireBoundaryInput } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect, Option, Schema } from "effect";
import { keptCollectionsOver } from "./kept-sqlite.js";
import {
  type KeptStoreAnswer,
  type KeptStoreRequest,
  portedKeptStore,
  type SpawnKeptStoreProcess,
} from "./kept-sqlite-remote.js";
import { serveKeptStore } from "./kept-sqlite-worker.js";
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

function cloned(message: KeptStoreAnswer | KeptStoreRequest): WireBoundaryInput {
  // SAFETY: what crosses a process's port is a structured clone of what was posted, as here.
  return structuredClone(message) as WireBoundaryInput;
}

const inThisProcess: SpawnKeptStoreProcess = (parent) => {
  let heard: ((message: WireBoundaryInput) => void) | undefined;
  let killed = false;

  serveKeptStore(
    {
      onMessage: (listener) => {
        heard = listener;
      },
      postMessage: (message) => queueMicrotask(() => parent.onMessage(cloned(message))),
    },
    (file) => nodeSqlitePrimitives(file),
  );

  return {
    send: (message) => {
      if (!killed) queueMicrotask(() => heard?.(cloned(message)));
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
      keptCollectionsOver(await portedKeptStore(inThisProcess, file, UNBOUNDED)),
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
    const store = yield* Effect.promise(() => portedKeptStore(inThisProcess, file, UNBOUNDED));
    yield* Effect.promise(() => store.close());

    const after = yield* Effect.promise(() =>
      store.opened(KIND.name).then(
        () => "answered",
        () => "failed",
      ),
    );

    assert.equal(after, "failed");
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

const decodeRowsAnswer = Schema.decodeUnknownOption(
  Schema.Struct({ value: Schema.Array(Schema.Unknown) }),
);

const rowsAnswered = (message: WireBoundaryInput) =>
  Option.match(decodeRowsAnswer(message), { onNone: () => 0, onSome: ({ value }) => value.length });

it.effect(
  "a newest-first window on a kind brings its own rows across the port, not the kind's",
  () =>
    Effect.gen(function* () {
      const file = join(
        yield* temporaryDirectoryScoped("kept-sqlite-remote-"),
        "collections.sqlite",
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* ported(file);
          const synced = yield* syncedCollection((row: Row) => row.id, database.keep(KIND));
          synced.take(ROWS);
        }),
      );

      let rowsAcross = 0;

      const counted: SpawnKeptStoreProcess = (parent) =>
        inThisProcess({
          ...parent,
          onMessage: (message) => {
            rowsAcross += rowsAnswered(message);
            parent.onMessage(message);
          },
        });

      const window = yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* Effect.acquireRelease(
            Effect.promise(async () =>
              keptCollectionsOver(await portedKeptStore(counted, file, UNBOUNDED)),
            ),
            (opened) => Effect.promise(() => opened.close()),
          );

          const synced = yield* syncedCollection((row: Row) => row.id, database.keep(KIND));

          return yield* Effect.promise(async () => {
            const query = createLiveQueryCollection({
              query: (q) =>
                q
                  .from({ row: synced.collection })
                  .orderBy(({ row }) => row.id, { direction: "desc", stringSort: "lexical" })
                  .limit(10),
              startSync: true,
              gcTime: 0,
            });

            await query.preload();
            const ids = query.toArray.map((row) => row.id);
            await query.cleanup();

            return ids;
          });
        }),
      );

      assert.deepEqual(
        { window, rowsAcross },
        {
          window: Array.from({ length: 10 }, (_, n) => `row-${99 - n}`),
          rowsAcross: 11,
        },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);
