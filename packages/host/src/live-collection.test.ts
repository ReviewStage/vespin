// live-collection.test.ts -- a held read that has drawn never goes back to loading: failures, Try again, answers, a reconnect, and a second hold each leave it holding rows (docs/SYNC.md).
import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import type { LIVE_READ } from "@repo/features/live-wire";
import { Deferred, Effect } from "effect";
import type { AppAccountPreferences, AppHostReads } from "./app-state.js";
import { NO_KEYS_HELD } from "./app-state.js";
import { NO_TURNING } from "./held-kept.js";
import { HELD_STANDING, type HeldStanding, heldRead, standingHolds } from "./held-read.js";
import { type HeldAnswers, heldSlice } from "./live-collection.js";

type Preferences = AppHostReads[typeof LIVE_READ.ACCOUNT_PREFERENCES];

const USER = "user-1";

/** A preferences answer, told apart from another by its notifications alone. */
function preferences(slackNotifications: boolean): Preferences {
  return {
    agent: undefined,
    chaptersModel: CHAPTERS_MODEL.SONNET,
    slackNotifications,
    sounds: { list: [], choices: { finish: undefined, ask: undefined } },
  };
}

it.effect(
  "a held read with a kept copy draws at once, and stays drawn through failures, Try again, an answer, a reconnect, and a second hold",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        // Note that every slice the host tells is recorded, so a read laid unread for one tell and drawn again on the next, a flash a window would paint, fails the test as surely as one left unread.
        const standings: HeldStanding[] = [];
        const following = yield* Deferred.make<HeldAnswers<Preferences>>();

        const slice = yield* heldSlice<typeof LIVE_READ.ACCOUNT_PREFERENCES, string>({
          empty: NO_KEYS_HELD,
          path: (userId) => [userId],
          gate: () => true,
          follow: (_userId, answers) =>
            Effect.andThen(Deferred.succeed(following, answers), Effect.never),
          tell: (told: AppAccountPreferences) => standings.push(heldRead(told[USER]).standing),
          kept: {
            loaded: () => Effect.succeed(preferences(false)),
            keep: () => Effect.void,
            forget: () => Effect.void,
            ...NO_TURNING,
          },
          keptFails: true,
        });

        yield* slice.hold(USER);
        const answers = yield* Deferred.await(following);

        answers.unanswered();
        yield* slice.retry(USER);
        answers.unanswered();
        answers.answered(preferences(true));
        answers.unanswered();
        // Note that the account gate opening again, as a reconnect does, follows the key anew, and a second window holding it asks it again.
        yield* slice.open;
        yield* Effect.scoped(slice.hold(USER));
        answers.redrawn(preferences(false));

        assert.equal(standings[0], HELD_STANDING.KEPT, "the kept copy is the first thing drawn");
        assert.deepEqual(
          standings.filter((standing) => !standingHolds(standing)),
          [],
          `no tell after the first draw stands loading or failed: ${standings.join(", ")}`,
        );
        assert.equal(standings.at(-1), HELD_STANDING.LIVE);
      }),
    ),
);
