import { type CollectionsStore, entityPool } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { Effect, Exit, Scope } from "effect";
import { keptRowsNow } from "../kept-rows-now.js";
import type { KeptReadNow } from "../local-database.js";

export type ReadsNow = (readNow: KeptReadNow) => KeptReadNow;

export function poolOn(file: string, readsNow?: ReadsNow, stepMs?: number) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file, stepMs);
    const scope = yield* Scope.make();
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );

    const collections: CollectionsStore = {
      keep: database.keep,
      rowsNow: readsNow === undefined ? undefined : keptRowsNow(readsNow(database.readNow)),
      scope,
      heldRows: undefined,
    };

    const pool = yield* Scope.provide(scope)(
      entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
        store: { collections: () => collections },
      }),
    );

    return { pool, scope, close: Scope.close(scope, Exit.void) };
  });
}
