import { type CollectionsStore, entityPool } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { Effect, Exit, Scope } from "effect";

export function poolOn(file: string) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file);
    const scope = yield* Scope.make();
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );
    const collections: CollectionsStore = { keep: database.keep, scope, heldRows: undefined };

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
