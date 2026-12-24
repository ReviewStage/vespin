import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { NO_ROLLOUTS, ROLLOUT, type Rollouts } from "@repo/features/rollouts";
import { runModeFor } from "@repo/host";
import { Effect, SubscriptionRef } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { keepRollouts, rolloutsAtLaunch } from "./rollouts";

const ON: Rollouts = { ...NO_ROLLOUTS, [ROLLOUT.DESKTOP_RENDERER_CLIENT]: true };

const temporaryDirectory = Effect.flatMap(FileSystem.FileSystem, (files) =>
  files.makeTempDirectoryScoped({ prefix: "rollouts-" }),
);

const launchIn = (stateRoot: string) => ({
  stateRoot,
  packaged: true,
  runMode: runModeFor({ capture: false, fixture: false }),
  environment: {},
  report: () => undefined,
});

it.effect("a launch reads the last answer, and every flag is off without a readable one", () =>
  Effect.gen(function* () {
    const config = launchIn(yield* temporaryDirectory);
    const file = path.join(config.stateRoot, "rollouts.json");
    assert.deepEqual(rolloutsAtLaunch(config), NO_ROLLOUTS);

    fs.writeFileSync(file, "not json");
    assert.deepEqual(rolloutsAtLaunch(config), NO_ROLLOUTS);

    fs.writeFileSync(file, JSON.stringify({ ...ON, "a-flag-since-deleted": true }));
    assert.deepEqual(rolloutsAtLaunch(config), ON);

    const fixture = runModeFor({ capture: false, fixture: true });
    assert.deepEqual(rolloutsAtLaunch({ ...config, runMode: fixture }), NO_ROLLOUTS);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("APP_ROLLOUTS names what is on in a development run and is ignored when packaged", () =>
  Effect.gen(function* () {
    const config = {
      ...launchIn(yield* temporaryDirectory),
      environment: { APP_ROLLOUTS: ROLLOUT.DESKTOP_RENDERER_CLIENT },
    };

    assert.deepEqual(rolloutsAtLaunch(config), NO_ROLLOUTS);
    assert.deepEqual(rolloutsAtLaunch({ ...config, packaged: false }), ON);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "the file follows each hourly answer, outlasts a missing one, and is emptied when its account leaves",
  () =>
    Effect.gen(function* () {
      const config = launchIn(yield* temporaryDirectory);
      const account = yield* SubscriptionRef.make<string | undefined>(undefined);
      let answer: Rollouts | undefined = ON;
      let reads = 0;

      const read = Effect.sync(() => {
        reads += 1;

        return answer;
      });

      const signedInAs = (accountId: string | undefined) =>
        Effect.andThen(SubscriptionRef.set(account, accountId), TestClock.adjust(0));

      const launched = Effect.andThen(
        Effect.forkScoped(keepRollouts(config, SubscriptionRef.changes(account), read)),
        TestClock.adjust(0),
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* launched;
          assert.equal(reads, 0);

          yield* signedInAs("user-1");
          assert.equal(reads, 1);
          assert.deepEqual(rolloutsAtLaunch(config), ON);
        }),
      );

      yield* SubscriptionRef.set(account, undefined);
      yield* launched;
      assert.deepEqual(rolloutsAtLaunch(config), ON);

      answer = undefined;
      yield* signedInAs("user-1");
      assert.equal(reads, 2);
      assert.deepEqual(rolloutsAtLaunch(config), ON);

      answer = NO_ROLLOUTS;
      yield* TestClock.adjust("1 hour");
      assert.equal(reads, 3);
      assert.deepEqual(rolloutsAtLaunch(config), NO_ROLLOUTS);

      answer = ON;
      yield* TestClock.adjust("1 hour");
      assert.deepEqual(rolloutsAtLaunch(config), ON);

      answer = undefined;
      yield* signedInAs("user-2");
      assert.deepEqual(rolloutsAtLaunch(config), NO_ROLLOUTS);

      answer = ON;
      yield* TestClock.adjust("1 hour");
      assert.deepEqual(rolloutsAtLaunch(config), ON);

      yield* signedInAs(undefined);
      assert.deepEqual(rolloutsAtLaunch(config), NO_ROLLOUTS);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);
