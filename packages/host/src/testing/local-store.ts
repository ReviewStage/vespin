// local-store.ts -- the account's local database as a host test opens it: Node's SQLite over a disk of the test's own, handed to a composer before its sign-in opens it, as the host's launch does.

import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { Effect, Exit, Layer, Scope, Stream } from "effect";
import { localCopy, type RefusedMessages } from "../local-copy.js";
import { sqliteBackend } from "../local-sqlite.js";
import { nodeSqliteDriverLayer } from "../node/index.js";

/** The platform a local database stands on here: Node's SQLite over a disk of the test's own. */
export const localPlatform = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  nodeSqliteDriverLayer,
);

/** No refused messages to keep or lay back, for a composer that sends none. */
export const NO_REFUSED: RefusedMessages = {
  kept: () => [],
  moves: Stream.empty,
  restored: () => Effect.void,
};

/** The account's local store on `stateRoot`, not yet opened, so a composer can be handed its held reads' store before its sign-in opens it. */
export function localStore(stateRoot: string) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const local = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(Scope.provide(scope));

    return { local, quit: Scope.close(scope, Exit.void) };
  });
}
