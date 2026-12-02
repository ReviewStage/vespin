import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ServiceReach, type ServiceReachState } from "@repo/features";
import { ForegroundClock } from "@repo/runtime/effect";
import { Effect, Exit, Scope, SubscriptionRef } from "effect";
import { runModeFor } from "../run-mode.js";
import { AppStateStore, initialAppState } from "./app-state-store.js";
import { linkNetworkWatch } from "./network-watch.js";

/**
 * What a window reads of the network: the document's `network` slice follows
 * the platform's network as it announces it, either way, and the service's
 * reach as its calls set it, moves the version only when the answer moved,
 * runs what catches up once each time the app can reach the service again,
 * and stops following once the client's scope closes.
 */

const RUN = {
  launch: { profile: "idle", captureMode: false, fixtureMode: false },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

/**
 * A store, the machine's network as the test announces it, first `online`,
 * and the service's reach its calls would set, first answered at the clock's
 * start, the watch linked into `scope`, how many times it ran `regained`,
 * which reads again as `reRead` does, and what the watch reported.
 */
function watched(
  scope: Scope.Closeable,
  online = true,
  reRead: (reach: SubscriptionRef.SubscriptionRef<ServiceReachState>) => Effect.Effect<void> = () =>
    Effect.void,
) {
  return Effect.gen(function* () {
    const machine = yield* SubscriptionRef.make(online);
    const regained = { times: 0 };
    const reported: string[] = [];

    const foreground = yield* ForegroundClock;

    const reach = yield* SubscriptionRef.make<ServiceReachState>({
      reachable: true,
      answeredAt: foreground.now(),
    });

    const state = new AppStateStore(initialAppState(RUN, false, []), yield* Effect.context());
    yield* linkNetworkWatch({
      state,
      online: SubscriptionRef.changes(machine),
      regained: Effect.andThen(
        Effect.sync(() => {
          regained.times += 1;
        }),
        reRead(reach),
      ),
      report: (message) => reported.push(message),
    }).pipe(Scope.provide(scope), Effect.provideService(ServiceReach, reach));

    return { machine, reach, state, regained, reported, at: foreground.now() };
  });
}

it.effect("a network found again catches up once, and a loss or a steady network does not", () =>
  Effect.gen(function* () {
    const scope = yield* Scope.make();
    const { machine, regained } = yield* watched(scope);
    yield* SubscriptionRef.set(machine, true);
    yield* Effect.yieldNow;
    assert.equal(regained.times, 0, "a network there at launch was never lost");

    yield* SubscriptionRef.set(machine, false);
    yield* Effect.yieldNow;
    assert.equal(regained.times, 0);

    yield* SubscriptionRef.set(machine, true);
    yield* Effect.yieldNow;
    assert.equal(regained.times, 1);
    yield* Scope.close(scope, Exit.void);
  }),
);

it.effect(
  "the service unanswered is said at once, and catches up only once it answers again with the network back",
  () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();
      const { machine, reach, state, regained, at } = yield* watched(scope);

      yield* SubscriptionRef.set(reach, { reachable: false, answeredAt: at });
      yield* SubscriptionRef.set(machine, false);
      yield* Effect.yieldNow;
      assert.deepEqual(state.snapshot().network, {
        online: false,
        reachable: false,
      });

      yield* SubscriptionRef.set(machine, true);
      yield* Effect.yieldNow;
      assert.equal(regained.times, 0, "the network back while the service still does not answer");

      yield* SubscriptionRef.set(reach, { reachable: true, answeredAt: at });
      yield* Effect.yieldNow;
      assert.deepEqual(state.snapshot().network, {
        online: true,
        reachable: true,
      });
      assert.equal(regained.times, 1);
      yield* Scope.close(scope, Exit.void);
    }),
);
