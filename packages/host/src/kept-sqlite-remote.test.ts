import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type StoredKind, syncedCollection } from "@repo/sync";
import type { WireBoundaryInput } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { managedStorageTarget } from "@tanstack/db-sqlite-persistence-core";
import { Cause, Effect, Option, Schema } from "effect";
import * as FileSystem from "effect/FileSystem";
import { accountSqlOver, inOneTurn } from "./account-sql.js";
import { keptCollectionsOver, type SqlitePrimitives } from "./kept-sqlite.js";
import {
  KEPT_STORE_CALL,
  portedKeptStore,
  type SpawnKeptStoreProcess,
} from "./kept-sqlite-remote.js";
import { keptWordsIn } from "./kept-words.js";
import { nodeSqlitePrimitives } from "./node/index.js";
import { inProcessOver } from "./testing/in-process-kept-store.js";

interface Row {
  readonly id: string;
  readonly text: string;
}

const KIND: StoredKind = { name: "rows", version: 1 };

const UNBOUNDED = Number.MAX_SAFE_INTEGER;

const ROWS = new Map<string, Row>(
  Array.from({ length: 300 }, (_, n) => [`row-${n}`, { id: `row-${n}`, text: `Row ${n}` }]),
);

const decodeRowsAnswer = Schema.decodeUnknownOption(
  Schema.Struct({ value: Schema.Array(Schema.Unknown) }),
);

const rowsAnswered = (message: WireBoundaryInput) =>
  Option.match(decodeRowsAnswer(message), { onNone: () => 0, onSome: ({ value }) => value.length });

const inThisProcess = inProcessOver((file) => nodeSqlitePrimitives(file));

const portedOver = (spawn: SpawnKeptStoreProcess, file: string) =>
  Effect.acquireRelease(
    Effect.promise(async () => keptCollectionsOver(await portedKeptStore(spawn, file, UNBOUNDED))),
    (database) => Effect.promise(() => database.close()),
  );

const ported = (file: string) => portedOver(inThisProcess, file);

const seeded = (file: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const database = yield* ported(file);
      const synced = yield* syncedCollection((row: Row) => row.id, database.keep(KIND));
      synced.take(ROWS);
    }),
  );

const newestTen = (spawn: SpawnKeptStoreProcess, file: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const database = yield* portedOver(spawn, file);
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

function heldUntilReleased(primitives: SqlitePrimitives) {
  let held: Promise<void> | undefined;
  let release = () => {};

  const waited =
    <Args extends unknown[], T>(step: (...args: Args) => Promise<T>) =>
    async (...args: Args) => {
      await held;

      return step(...args);
    };

  return {
    primitives: {
      exec: waited(primitives.exec),
      all: waited(primitives.all),
      run: waited(primitives.run),
      close: primitives.close,
    },
    hold: () => {
      held = new Promise((resolve) => {
        release = resolve;
      });
    },
    release: () => release(),
  };
}

it.effect("rows a kind keeps through the port read back after the store opens again", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("kept-sqlite-remote-"), "collections.sqlite");

    yield* seeded(file);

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

it.effect("a call the store's process answers in another call's shape fails", () =>
  Effect.gen(function* () {
    const misanswering: SpawnKeptStoreProcess = (parent) => ({
      send: ({ id, call }) =>
        queueMicrotask(() =>
          parent.onMessage(
            call === KEPT_STORE_CALL.SIZED ? { id, value: { fileBytes: "4096" } } : { id },
          ),
        ),
      kill: () => parent.onExit(),
    });

    const store = yield* Effect.promise(() => portedKeptStore(misanswering, "", UNBOUNDED));

    const [sized, claimed] = yield* Effect.promise(() =>
      Promise.allSettled([store.sized?.(), store.adapterAt(1).claimCacheGeneration?.(KIND.name)]),
    );

    expect([sized?.status, claimed?.status]).toEqual(["rejected", "rejected"]);
  }),
);

it.effect("a kept collection the store refuses as it starts fails with the store's own error", () =>
  Effect.gen(function* () {
    const refusing: SpawnKeptStoreProcess = (parent) => ({
      send: ({ id, call }) =>
        queueMicrotask(() =>
          parent.onMessage(
            call === KEPT_STORE_CALL.CLAIM_CACHE_GENERATION
              ? {
                  id,
                  failed: { name: "Error", message: "disk I/O error", code: "ERR_SQLITE_ERROR" },
                }
              : { id },
          ),
        ),
      kill: () => parent.onExit(),
    });

    const database = yield* portedOver(refusing, "");

    const cause = yield* syncedCollection((row: Row) => row.id, database.keep(KIND)).pipe(
      Effect.sandbox,
      Effect.flip,
    );

    const failure = Cause.squash(cause);

    assert.ok(failure instanceof Error);
    assert.ok(failure.cause instanceof Error);
    assert.equal(failure.cause.message, "disk I/O error");
  }),
);

it.effect(
  "a newest-first window on a kind brings its own rows across the port, not the kind's",
  () =>
    Effect.gen(function* () {
      const file = join(
        yield* temporaryDirectoryScoped("kept-sqlite-remote-"),
        "collections.sqlite",
      );

      yield* seeded(file);
      let rowsAcross = 0;

      const counted: SpawnKeptStoreProcess = (parent) =>
        inThisProcess({
          ...parent,
          onMessage: (message) => {
            rowsAcross += rowsAnswered(message);
            parent.onMessage(message);
          },
        });

      const window = yield* newestTen(counted, file);

      assert.deepEqual(
        { window, rowsAcross },
        {
          window: Array.from({ length: 10 }, (_, n) => `row-${99 - n}`),
          rowsAcross: 11,
        },
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("a close lets the calls the store took before it finish first", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("kept-sqlite-remote-"), "collections.sqlite");
    yield* seeded(file);
    const held = heldUntilReleased(nodeSqlitePrimitives(file));
    const served = inProcessOver(() => held.primitives);

    const releasedOnClose: SpawnKeptStoreProcess = (parent) => {
      const child = served(parent);

      return {
        send: (message) => {
          child.send(message);

          if (message.call === KEPT_STORE_CALL.CLOSE)
            queueMicrotask(() => queueMicrotask(held.release));
        },
        kill: child.kill,
      };
    };

    const store = yield* Effect.promise(() => portedKeptStore(releasedOnClose, file, UNBOUNDED));

    const claim = yield* Effect.promise(async () =>
      store.adapterAt(1).claimCacheGeneration?.(KIND.name),
    );

    assert.ok(claim);
    held.hold();

    const read = store
      .adapterAt(1)
      .loadSubset(
        managedStorageTarget(claim.storageCollectionId, claim.claimId),
        {},
        { cacheGenerationClaimId: claim.claimId },
      )
      .then(
        (rows) => rows.length,
        (cause: Error) => cause.message,
      );

    yield* Effect.promise(() => store.close());

    assert.equal(yield* Effect.promise(() => read), ROWS.size);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("a message's words kept through the port are read back after the store opens again", () =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped("kept-sqlite-remote-words-");
    const file = join(folder, "collections.sqlite");
    const wordsFile = join(folder, "words.sqlite");

    const saying = (said: boolean) =>
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* portedOver(inThisProcess, file);
          const opening = database.words?.(wordsFile);

          if (opening === undefined) return yield* Effect.die("the port opens no words");

          return yield* Effect.promise(async () => {
            const words = await keptWordsIn(accountSqlOver(inOneTurn(await opening)));

            if (said) {
              await words.replaced([
                { messageId: "message-1", threadId: "thread-1", words: "ship it" },
              ]);
            }

            const found = [...(await words.threadsSaying(["ship"])).keys()];
            await (await opening).close();

            return found;
          });
        }),
      );

    yield* saying(true);

    assert.deepEqual(
      {
        found: yield* saying(false),
        wordsKept: yield* (yield* FileSystem.FileSystem).exists(wordsFile),
      },
      { found: ["thread-1"], wordsKept: true },
    );
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);
