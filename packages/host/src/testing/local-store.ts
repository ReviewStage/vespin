import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { Effect, Exit, Layer, Scope, Stream } from "effect";
import { localCopy, type RefusedMessages } from "../local-copy.js";
import { sqliteBackend } from "../local-sqlite.js";
import { nodeSqliteDriverLayer } from "../node/index.js";

export const localPlatform = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  nodeSqliteDriverLayer,
);

export const NO_REFUSED: RefusedMessages = {
  kept: () => [],
  moves: Stream.empty,
  restored: () => Effect.void,
};

export function localStore(stateRoot: string) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const local = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(Scope.provide(scope));

    return { local, quit: Scope.close(scope, Exit.void) };
  });
}
