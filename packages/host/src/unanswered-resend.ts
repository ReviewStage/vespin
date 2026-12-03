import { failureFactsSchema } from "@repo/features/failure-facts";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { Clock, Duration, Effect, Schema } from "effect";
import { waitOrRegained } from "./live-follow.js";

const RESEND = {
  WINDOW: Duration.minutes(10),
  FIRST_WAIT: Duration.seconds(2),
  LONGEST_WAIT: Duration.seconds(30),
} as const;

const isFailureFacts = Schema.is(failureFactsSchema);

type Untaken<Answer> = Extract<Answer, { readonly failure: unknown }>;

export interface ResendGuards<Answer> {
  readonly still: () => boolean;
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

      if (before === 0) return answer;
      yield* waitOrRegained(Duration.min(wait, Duration.millis(before)));

      if (!guards.still() || (yield* left) === 0) return answer;
      answer = yield* attempt;
      wait = Duration.min(Duration.times(wait, 2), RESEND.LONGEST_WAIT);
    }

    return answer;
  });
}
