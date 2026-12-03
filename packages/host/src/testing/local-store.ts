import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { Effect, Exit, Layer, Scope } from "effect";
import { localCopy } from "../local-copy.js";
import { sqliteBackend } from "../local-sqlite.js";
import { nodeSqliteDriverLayer } from "../node/index.js";

export const localPlatform = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  nodeSqliteDriverLayer,
);

export function localStore(stateRoot: string) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const local = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(Scope.provide(scope));

    return { local, quit: Scope.close(scope, Exit.void) };
  });
}
