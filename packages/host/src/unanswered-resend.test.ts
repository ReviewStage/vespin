import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { SyncTelemetry } from "@repo/sync";
import { recordingTelemetry } from "@repo/sync/testing";
import { Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { sentUntilAnswered } from "./unanswered-resend.js";

const UNANSWERED = { failure: "unanswered", cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED } };

const TAKEN = { sent: true };

const WRITE = "messages.chatSend";

const CASES = [
  { ends: "is answered on its second resend", answeredOn: 3, attempts: 2, exhausted: 0 },
  { ends: "is answered at once", answeredOn: 1, attempts: 0, exhausted: 0 },
  {
    ends: "loses its account before the first resend",
    answeredOn: Number.POSITIVE_INFINITY,
    still: false,
    attempts: 0,
    exhausted: 0,
  },
  {
    ends: "goes unanswered for the whole window",
    answeredOn: Number.POSITIVE_INFINITY,
    attempts: 22,
    exhausted: 1,
  },
] as const;

it.effect.each(CASES)("a send that $ends counts its resends and whether they ran out", (given) =>
  Effect.gen(function* () {
    const telemetry = recordingTelemetry();
    const sends = { times: 0 };
    const resending = { told: 0 };

    const attempt = Effect.sync(() => {
      sends.times += 1;

      return sends.times >= given.answeredOn ? TAKEN : UNANSWERED;
    });

    const sending = yield* sentUntilAnswered(attempt, {
      write: WRITE,
      still: () => !("still" in given),
      resending: Effect.sync(() => {
        resending.told += 1;
      }),
    }).pipe(Effect.provideService(SyncTelemetry, telemetry.sink), Effect.forkChild);

    yield* TestClock.adjust(Duration.minutes(11));
    yield* Fiber.join(sending);

    const attributes = { write: WRITE };
    assert.equal(sends.times, given.attempts + 1);
    assert.equal(resending.told, given.attempts);
    assert.deepEqual(
      telemetry.of("sync.resend.attempts"),
      Array.from({ length: given.attempts }, () => ({
        name: "sync.resend.attempts",
        value: 1,
        attributes,
      })),
    );
    assert.equal(telemetry.of("sync.resend.exhausted").length, given.exhausted);
  }),
);
