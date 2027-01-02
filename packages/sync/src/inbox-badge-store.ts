import { Effect, Queue, type Scope } from "effect";
import type { InvalidationScope, Invalidations } from "./invalidation-bus.js";
import {
  ENTITY_KIND,
  type EntityRows,
  INBOX_THREAD_VIEWPORT,
  type QueryEngine,
  viewportScopeId,
} from "./store-contract.js";

const ATTENTION = {
  kind: ENTITY_KIND.INBOX_THREAD,
  where: { by: INBOX_THREAD_VIEWPORT.ATTENTION },
} as const;

export interface InboxBadgeStore {
  readonly read: () => number | undefined;
  readonly subscribe: (listener: () => void) => () => void;
}

export interface InboxBadgeStoreOptions<Failure> {
  readonly engine: Pick<QueryEngine<EntityRows, Failure>, "count">;
  readonly invalidations: Invalidations;
  readonly inboxThread: InvalidationScope["kind"];
  readonly onFailure: (failure: Failure) => Effect.Effect<void>;
}

export function inboxBadgeStore<Failure>({
  engine,
  invalidations,
  inboxThread,
  onFailure,
}: InboxBadgeStoreOptions<Failure>): Effect.Effect<InboxBadgeStore, never, Scope.Scope> {
  return Effect.gen(function* () {
    const listeners = new Set<() => void>();
    const moved = yield* Queue.sliding<void>(1);
    let counted: number | undefined;

    yield* Effect.acquireRelease(
      Effect.sync(() =>
        invalidations.subscribe([{ kind: inboxThread, scopeId: viewportScopeId(ATTENTION) }], () =>
          Queue.offerUnsafe(moved, undefined),
        ),
      ),
      (stop) => Effect.sync(stop),
    );

    const told = (count: number) =>
      Effect.suspend(() => {
        if (count === counted) return Effect.void;
        counted = count;

        return Effect.forEach(
          [...listeners],
          (listener) =>
            Effect.sync(listener).pipe(
              Effect.catchCause((cause) =>
                Effect.logError("An Inbox badge listener failed.", cause),
              ),
            ),
          { discard: true },
        );
      });

    const recounted = Effect.suspend(() => engine.count(ATTENTION)).pipe(
      Effect.flatMap(told),
      Effect.catch(onFailure),
    );

    yield* Queue.offer(moved, undefined);
    yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(moved), recounted)));

    return {
      read: () => counted,
      subscribe: (listener) => {
        listeners.add(listener);

        return () => {
          listeners.delete(listener);
        };
      },
    };
  });
}
