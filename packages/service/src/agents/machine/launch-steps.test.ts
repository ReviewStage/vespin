import { assert, it } from "@effect/vitest";
import { Deferred, Duration, Effect, Exit, Fiber, Logger } from "effect";
import { TestClock } from "effect/testing";
import { LAUNCH_STEP, launchStepsSummed, launchStepTimed } from "./launch-steps.js";

const capturedLogs = () => {
  const logged: string[] = [];

  const layer = Logger.layer([
    Logger.make((options) => {
      logged.push([options.message].flat().map(String).join(" "));
    }),
  ]);

  return { logged, layer };
};

it.effect("a launch step cut off while it runs still logs its time, as failed", () =>
  Effect.gen(function* () {
    const { logged, layer } = capturedLogs();
    const reached = yield* Deferred.make<void>();

    const uploading = yield* Effect.forkChild(
      Deferred.succeed(reached, undefined).pipe(
        Effect.andThen(Effect.never),
        launchStepTimed(LAUNCH_STEP.RUNNER_UPLOAD),
        Effect.provide(layer),
      ),
    );

    yield* Deferred.await(reached);
    yield* TestClock.adjust(Duration.seconds(3));
    yield* Fiber.interrupt(uploading);
    const exit = yield* Fiber.await(uploading);

    assert.ok(Exit.hasInterrupts(exit));
    assert.deepEqual(logged, ["launch step runner upload: 3000 ms, failed"]);
  }),
);

it.effect("an open that fails before its launch logs a summary that it never launched", () =>
  Effect.gen(function* () {
    const { logged, layer } = capturedLogs();

    const exit = yield* launchStepsSummed(() =>
      TestClock.adjust(Duration.seconds(2)).pipe(Effect.andThen(Effect.fail("refused"))),
    ).pipe(Effect.provide(layer), Effect.exit);

    assert.ok(Exit.isFailure(exit));
    assert.deepEqual(logged, ["launch steps: open 2000 ms, not launched, total 2000 ms, failed"]);
  }),
);
