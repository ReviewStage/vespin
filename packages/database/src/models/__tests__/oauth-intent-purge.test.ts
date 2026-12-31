import { expect, it } from "@effect/vitest";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { OAUTH_INTENT_FLOW } from "../../oauth-intent-vocabulary.js";
import { oauthIntent } from "../../schemas/oauth-intent.js";
import { getTestDB, openAccount } from "../../testing/index.js";
import { openStateIntent, purgeExpiredIntents } from "../oauth-intent-store.js";

const AT = new Date("2026-12-31T04:00:00Z");
const DAY = Duration.toMillis(Duration.days(1));

it.layer(getTestDB())("the expired intents purge", (it) => {
  it.effect("deletes an intent once it has been expired for a day", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(AT.getTime());

      const open = (userId: string, lifetime: Duration.Duration) =>
        openStateIntent({
          flow: OAUTH_INTENT_FLOW.GITHUB_CONNECT,
          userId,
          organizationId: null,
          provider: null,
          lifetime,
        });

      const [stale, recent] = [yield* openAccount, yield* openAccount];
      yield* open(stale, Duration.minutes(10));
      yield* open(recent, Duration.minutes(20));

      expect(yield* purgeExpiredIntents(AT.getTime() + DAY)).toBe(0);
      expect(
        yield* purgeExpiredIntents(AT.getTime() + DAY + Duration.toMillis(Duration.minutes(15))),
      ).toBe(1);

      const left = yield* Database.use((db) =>
        db.select({ userId: oauthIntent.userId }).from(oauthIntent),
      );

      expect(left).toEqual([{ userId: recent }]);
    }),
  );
});
