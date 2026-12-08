import { it } from "@effect/vitest";
import { KEEPS_EVERY_KIND } from "@repo/host/local-database";
import { syncedCollection } from "@repo/sync";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect } from "effect";
import { assert } from "vitest";
import { usableOpfsDisk } from "../src/app/web-kept-collections";
import { storeFreeFor, webLocalStore } from "../src/app/web-local-store";

const KEPT_TURN = { name: "turn", version: 1 };

interface Turn {
  readonly id: string;
  readonly text: string;
}

const keptTurnsAfterOpen = (accountId: string, taken: readonly Turn[]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const disk = yield* Effect.promise(() =>
        usableOpfsDisk(navigator.storage, localStorage, (account) =>
          storeFreeFor(navigator.locks, account),
        ),
      );

      const store = webLocalStore({
        databases: indexedDB,
        keyRange: IDBKeyRange,
        locks: navigator.locks,
        kept: new Set([KEPT_TURN.name]),
        disk,
      });

      const opened = yield* store.open(accountId, KEEPS_EVERY_KIND);
      const collections = yield* opened.collections;

      if (collections === undefined) return yield* Effect.die("the kept store did not open");
      const synced = yield* syncedCollection((turn: Turn) => turn.id, collections.keep(KEPT_TURN));

      if (taken.length > 0) synced.take(new Map(taken.map((turn) => [turn.id, turn])));

      return yield* Effect.promise(async () => {
        const read = createLiveQueryCollection({
          query: (q) => q.from({ turn: synced.collection }),
          startSync: true,
          gcTime: 0,
        });

        await read.preload();
        const ids = read.toArray.map((turn) => turn.id);
        await read.cleanup();

        return ids;
      });
    }),
  );

it.effect("keeps an account's rows in the browser's own OPFS store across a reload", () =>
  Effect.gen(function* () {
    const accountId = crypto.randomUUID();

    yield* keptTurnsAfterOpen(accountId, [{ id: "turn-1", text: "Ship it" }]);

    assert.deepEqual(yield* keptTurnsAfterOpen(accountId, []), ["turn-1"]);
  }),
);
