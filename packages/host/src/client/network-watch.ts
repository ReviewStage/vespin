import { ServiceReach, type ServiceReachState } from "@repo/features";
import { ForegroundClock } from "@repo/runtime/effect";
import { Effect, Layer, type Scope, Stream, SubscriptionRef } from "effect";
import { type AppState, networkConnected } from "../app-state.js";
import type { AppStateStore } from "./app-state-store.js";

export const serviceReachLayer: Layer.Layer<ServiceReach> = Layer.effect(
  ServiceReach,
  Effect.gen(function* () {
    const foreground = yield* ForegroundClock;

    return yield* SubscriptionRef.make<ServiceReachState>({
      reachable: true,
      answeredAt: foreground.now(),
    });
  }),
);

export interface NetworkWatchDependencies {
  state: AppStateStore;
  online: Stream.Stream<boolean>;
  regained?: Effect.Effect<void>;
  report: (message: string) => void;
}

export const linkNetworkWatch = /* @__PURE__ */ Effect.fn("client/linkNetworkWatch")(function* (
  dependencies: NetworkWatchDependencies,
): Effect.fn.Return<void, never, Scope.Scope | ServiceReach> {
  const { state, online, regained = Effect.void, report } = dependencies;
  const scope = yield* Effect.scope;
  const reach = yield* ServiceReach;

  const moved = (change: (before: AppState["network"]) => AppState["network"]) =>
    Effect.catchDefect(
      Effect.withErrorReporting(
        Effect.suspend(() => {
          const before = state.snapshot().network;
          const after = change(before);

          if (
            after.online === before.online &&
            after.reachable === before.reachable &&
            after.updateNeeded === before.updateNeeded
          ) {
            return Effect.void;
          }

          state.update({ network: after });

          return networkConnected(after) && !networkConnected(before)
            ? Effect.asVoid(Effect.forkIn(regained, scope))
            : Effect.void;
        }),
        { defectsOnly: true },
      ),
      (defect) =>
        Effect.sync(() =>
          report(
            `the network watch could not note a change: ${defect instanceof Error ? defect.message : String(defect)}`,
          ),
        ),
    );

  yield* Effect.forkScoped(
    Stream.runForEach(Stream.changes(online), (found) =>
      moved((before) => ({ ...before, online: found })),
    ),
  );
  yield* Effect.forkScoped(
    Stream.runForEach(
      Stream.changes(Stream.map(SubscriptionRef.changes(reach), (found) => found.reachable)),
      (reachable) => moved((before) => ({ ...before, reachable })),
    ),
  );
  yield* Effect.forkScoped(
    Stream.runForEach(
      Stream.changes(
        Stream.map(SubscriptionRef.changes(reach), (found) => found.updateNeeded === true),
      ),
      (needed) =>
        moved(({ updateNeeded: _, ...rest }) => (needed ? { ...rest, updateNeeded: true } : rest)),
    ),
  );
});
