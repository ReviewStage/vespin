import { Data, Effect, FiberHandle, type Scope } from "effect";
import type { HeldFetch } from "./held-fetch.js";
import type { HeldKeyRead } from "./live-collection.js";

export class AccountWorkspaceKey extends Data.Class<{
  readonly userId: string;
  readonly workspaceId: string;
}> {}

interface WorkspaceAsked {
  readonly workspaceId: string;
}

export interface AccountWorkspaceFollow {
  readonly hold: (asked: WorkspaceAsked) => Effect.Effect<void, never, Scope.Scope>;
  readonly live: (asked: WorkspaceAsked) => HeldKeyRead | undefined;
  readonly retry: (asked: WorkspaceAsked) => Effect.Effect<void>;
  readonly open: Effect.Effect<void>;
}

export function accountWorkspaceFollow(
  read: Pick<HeldFetch<AccountWorkspaceKey, unknown>, "hold" | "live" | "retry">,
  accountId: () => string | undefined,
): AccountWorkspaceFollow {
  const takes = new Set<Effect.Effect<void>>();

  const keyOf = ({ workspaceId }: WorkspaceAsked) => {
    const userId = accountId();

    return userId === undefined ? undefined : new AccountWorkspaceKey({ userId, workspaceId });
  };

  return {
    hold: (asked) =>
      Effect.gen(function* () {
        const holding = yield* FiberHandle.make<void>();

        const take = Effect.suspend(() => {
          const key = keyOf(asked);

          return key === undefined
            ? FiberHandle.clear(holding)
            : Effect.asVoid(
                FiberHandle.run(
                  holding,
                  Effect.scoped(Effect.andThen(read.hold(key), Effect.never)),
                ),
              );
        });

        yield* Effect.acquireRelease(
          Effect.sync(() => takes.add(take)),
          () => Effect.sync(() => takes.delete(take)),
        );
        yield* take;
      }),
    live: (asked) => {
      const key = keyOf(asked);

      return key === undefined ? undefined : read.live(key);
    },
    retry: (asked) =>
      Effect.suspend(() => {
        const key = keyOf(asked);

        return key === undefined ? Effect.void : read.retry(key);
      }),
    open: Effect.suspend(() => Effect.forEach([...takes], (take) => take, { discard: true })),
  };
}
