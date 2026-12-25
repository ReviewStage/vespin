import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { NO_ROLLOUTS, ROLLOUT, rolloutsFrom } from "@repo/features/rollouts";
import { Effect } from "effect";
import { rendererClientLaunch } from "./renderer-client-launch";

const SERVICE = "https://service.example.test";

const SWITCHED = { client: { serviceBaseUrl: SERVICE }, heldBy: 0 };

function fakeStore(...waiting: string[]) {
  let reads = 0;

  const queuedWrites = Effect.sync(() => {
    reads += 1;

    return waiting.length;
  });

  const launch = (rollouts = rolloutsFrom({ [ROLLOUT.DESKTOP_RENDERER_CLIENT]: true })) =>
    rendererClientLaunch({ rollouts, hostedServiceBaseUrl: SERVICE }, queuedWrites);

  return { launch, drain: () => waiting.splice(0), reads: () => reads };
}

it.effect("a launch with writes still queued stays on the main process's client", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* fakeStore("rename", "pin").launch(), { client: undefined, heldBy: 2 });
  }),
);

it.effect("a launch with an empty queue switches to the window's client", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* fakeStore().launch(), SWITCHED);
  }),
);

it.effect("a queue that drains mid-launch switches on the next launch", () =>
  Effect.gen(function* () {
    const store = fakeStore("rename");
    const held = yield* store.launch();
    store.drain();
    assert.equal(held.client, undefined);
    assert.equal(store.reads(), 1);
    assert.deepEqual(yield* store.launch(), SWITCHED);
  }),
);

it.effect("a queue that could not be read holds the switch and counts no writes", () =>
  Effect.gen(function* () {
    const rollouts = rolloutsFrom({ [ROLLOUT.DESKTOP_RENDERER_CLIENT]: true });

    assert.deepEqual(
      yield* rendererClientLaunch(
        { rollouts, hostedServiceBaseUrl: SERVICE },
        Effect.succeed(undefined),
      ),
      { client: undefined, heldBy: 0 },
    );
  }),
);

it.effect("a launch with the rollout off never reads the queue", () =>
  Effect.gen(function* () {
    const store = fakeStore("rename");
    assert.deepEqual(yield* store.launch(NO_ROLLOUTS), { client: undefined, heldBy: 0 });
    assert.equal(store.reads(), 0);
  }),
);
