import { expect, it } from "@effect/vitest";
import { Cause, Effect, ErrorReporter } from "effect";
import { afterResponse, keptAfterResponse } from "./after-response.js";

it.effect("work after the answer reports a defect once, and an expected failure not at all", () =>
  Effect.gen(function* () {
    const defect = new TypeError("a defect");
    const reported: unknown[] = [];
    const recorder = ErrorReporter.make(({ cause }) => reported.push(Cause.squash(cause)));
    const after = keptAfterResponse();

    yield* Effect.all([
      afterResponse("refused work", Effect.fail("refused")),
      afterResponse("broken work", Effect.die(defect)),
    ]).pipe(
      Effect.provide(after.layer),
      Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
    );

    yield* after.run;

    expect(reported).toEqual([defect]);
  }),
);
