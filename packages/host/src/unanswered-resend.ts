/**
 * unanswered-resend.ts -- a member's message to an agent the service never answered, sent again under its own key until the service answers it or a bounded window passes.
 *
 * A message to an agent, from its box or to a Manager's chat, goes under the
 * key its window minted for it (`clientKey`), and the service drops one sent
 * again under a key it already wrote (`STEER_OUTCOME.REPEATED`), so a message
 * sent again lands once however many times it went. One the service did not
 * answer, as offline, or past its deadline (`WRITE_UNTAKEN.UNANSWERED`), is
 * sent again after a wait that doubles from `RESEND.FIRST_WAIT` to
 * `RESEND.LONGEST_WAIT`, each wait ended the moment the service answers again
 * (`waitOrRegained`), until it is answered, the service refuses it for good,
 * or `RESEND.WINDOW` has passed since it first went unanswered; its last
 * answer is then its caller's, so a message the service never took stands
 * Not sent only past the window. Note that it is sent again only while the
 * account that sent it is still signed in (`ResendGuards.still`), because a
 * member's words never go under another's credential.
 */

import { failureFactsSchema } from "@repo/features/failure-facts";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { Clock, Duration, Effect, Schema } from "effect";
import { waitOrRegained } from "./live-follow.js";

/** How long a message the service never answered is sent again for, and the waits between its sends. */
const RESEND = {
  WINDOW: Duration.minutes(10),
  FIRST_WAIT: Duration.seconds(2),
  LONGEST_WAIT: Duration.seconds(30),
} as const;

const isFailureFacts = Schema.is(failureFactsSchema);

/** A send's answer that says why it was not taken. */
type Untaken<Answer> = Extract<Answer, { readonly failure: unknown }>;

/** What a send sent again reads of the host as it goes. */
export interface ResendGuards<Answer> {
  /** Whether the account that sent the message is still the one signed in, so it may go again. */
  readonly still: () => boolean;
  /** Run once, with the first unanswered answer, as the message starts waiting to go again. */
  readonly waiting?: (answer: Untaken<Answer>) => Effect.Effect<void>;
}

/** Whether `answer` is the service's silence, which the message's key may be sent again under, rather than its word. */
function unanswered<Answer extends object>(answer: Answer): answer is Untaken<Answer> {
  if (!("failure" in answer)) return false;
  const cause = "cause" in answer && isFailureFacts(answer.cause) ? answer.cause : undefined;

  return writeUntakenOf(cause) === WRITE_UNTAKEN.UNANSWERED;
}

/** `attempt` sent, and sent again under the same key while the service leaves it unanswered, as the header says; its last answer. */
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

    /** How long is left of the window, none once it has passed. */
    const left = Effect.map(Clock.currentTimeMillis, (now) =>
      Math.max(0, Duration.toMillis(RESEND.WINDOW) - (now - since)),
    );

    // Note that no wait runs past the window and none is sent once it has passed, so nothing goes after it.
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
