import { expect, it } from "@effect/vitest";
import { SyncTelemetry } from "@repo/sync";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { followStream } from "./follow-stream.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";

it.effect("a followed stream counts why it went unheard, and opens again", () =>
  Effect.gen(function* () {
    const telemetry = recordingTelemetry();
    const taken: string[] = [];
    let opens = 0;

    async function* ending() {
      yield "first";
    }

    async function* breaking() {
      yield "second";
      throw new Error("a member's words");
    }

    async function* quiet() {
      await new Promise<never>(() => undefined);
      yield "never";
    }

    const open = async () => {
      opens += 1;

      if (opens === 1) throw new Error("a member's words");

      if (opens === 2) return ending();

      return opens === 3 ? breaking() : quiet();
    };

    const following = yield* followStream(open, (view: string) => taken.push(view)).pipe(
      Effect.provideService(SyncTelemetry, telemetry.sink),
      Effect.forkChild,
    );

    for (let second = 0; second < 5; second++) {
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 0)));
      yield* TestClock.adjust("1 second");
    }

    yield* Fiber.interrupt(following);

    expect(taken).toEqual(["first", "second"]);
    expect(telemetry.of("sync.stream.failures")).toEqual([
      { value: 1, kind: "unopened" },
      { value: 1, kind: "ended" },
      { value: 1, kind: "broken" },
    ]);
  }),
);
