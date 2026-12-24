import { Data, Effect, type Scope, Stream } from "effect";
import type { HeldFetch } from "./held-fetch.js";

export class AccountWorkspaceKey extends Data.Class<{
  readonly userId: string;
  readonly workspaceId: string;
}> {}

export interface ShownWorkspace {
  readonly shown: () => Effect.Effect<string | undefined>;
  readonly moved: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
}

export function toldWorkspacesHeld(
  read: Pick<HeldFetch<AccountWorkspaceKey, unknown>, "hold">,
  workspace: ShownWorkspace,
): Pick<HeldFetch<string, unknown>, "hold"> {
  return {
    hold: (userId) =>
      Effect.gen(function* () {
        const holding = new Set<string>();

        const holdShown = Effect.gen(function* () {
          const workspaceId = yield* workspace.shown();

          if (workspaceId === undefined || holding.has(workspaceId)) return;
          holding.add(workspaceId);
          yield* read.hold(new AccountWorkspaceKey({ userId, workspaceId }));
        });

        const moves = yield* workspace.moved;
        yield* holdShown;
        yield* Effect.forkScoped(Stream.runForEach(moves, () => holdShown));
      }),
  };
}
