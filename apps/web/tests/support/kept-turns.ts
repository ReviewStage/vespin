import type { LocalStoreBackendSeam } from "@repo/host/effect";
import { syncedCollection } from "@repo/sync";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect } from "effect";

export const KEPT_TURN = { name: "turn", version: 1 };

export interface Turn {
  readonly id: string;
  readonly text: string;
}

export const keptTurnIds = Effect.fnUntraced(function* (
  collections: Effect.Success<
    Effect.Success<ReturnType<LocalStoreBackendSeam["open"]>>["collections"]
  >,
  taken: readonly Turn[],
) {
  if (collections === undefined) return yield* Effect.die("the store keeps no kind on disk");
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
});
