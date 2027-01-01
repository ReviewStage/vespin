import { failureFactsSchema } from "@repo/features/failure-facts";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import {
  defineMetric,
  METRIC_KIND,
  QUEUED_WRITE_NAMES,
  type QueuedWriteName,
  SyncTelemetry,
} from "@repo/sync";
import { Clock, Duration, Effect, Schema } from "effect";
import { waitOrRegained } from "./live-follow.js";

const RESEND = {
  WINDOW: Duration.minutes(10),
  FIRST_WAIT: Duration.seconds(2),
  LONGEST_WAIT: Duration.seconds(30),
} as const;

const RESEND_ATTEMPTS = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.resend.attempts",
  attributes: { write: QUEUED_WRITE_NAMES },
});

const RESEND_EXHAUSTED = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.resend.exhausted",
  attributes: { write: QUEUED_WRITE_NAMES },
});

const isFailureFacts = Schema.is(failureFactsSchema);

type Untaken<Answer> = Extract<Answer, { readonly failure: unknown }>;

export interface ResendGuards<Answer> {
  readonly write: QueuedWriteName;
  readonly still: () => boolean;
  readonly resending?: Effect.Effect<void>;
  readonly waiting?: (answer: Untaken<Answer>) => Effect.Effect<void>;
}

function unanswered<Answer extends object>(answer: Answer): answer is Untaken<Answer> {
  if (!("failure" in answer)) return false;
  const cause = "cause" in answer && isFailureFacts(answer.cause) ? answer.cause : undefined;

  return writeUntakenOf(cause) === WRITE_UNTAKEN.UNANSWERED;
}

export function sentUntilAnswered<Answer extends object>(
  attempt: Effect.Effect<Answer>,
  guards: ResendGuards<Answer>,
): Effect.Effect<Answer> {
  return Effect.gen(function* () {
    const telemetry = yield* SyncTelemetry;
    const attributes = { write: guards.write };
    let answer = yield* attempt;

    if (!unanswered(answer)) return answer;
    yield* guards.waiting?.(answer) ?? Effect.void;
    const since = yield* Clock.currentTimeMillis;
    let wait = RESEND.FIRST_WAIT;

    const left = Effect.map(Clock.currentTimeMillis, (now) =>
      Math.max(0, Duration.toMillis(RESEND.WINDOW) - (now - since)),
    );

    while (unanswered(answer) && guards.still()) {
      const before = yield* left;

      if (before > 0) yield* waitOrRegained(Duration.min(wait, Duration.millis(before)));

      if (!guards.still()) return answer;

      if ((yield* left) === 0) {
        telemetry.count(RESEND_EXHAUSTED, 1, attributes);

        return answer;
      }

      telemetry.count(RESEND_ATTEMPTS, 1, attributes);
      yield* guards.resending ?? Effect.void;
      answer = yield* attempt;
      wait = Duration.min(Duration.times(wait, 2), RESEND.LONGEST_WAIT);
    }

    return answer;
  });
}
