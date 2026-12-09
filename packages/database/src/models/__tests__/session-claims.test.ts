import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { getTestDB } from "../../testing/index.js";
import { claimSession, releaseSessionClaim } from "../session-claims.js";

const CLAIMED_AT = new Date("2026-12-09T12:00:00Z");

const HELD_UNTIL = new Date("2026-12-09T12:05:00Z");

const LAPSED_AT = new Date("2026-12-09T12:06:00Z");

it.layer(getTestDB())("a session claim", (it) => {
  it.effect("refuses another holder until it is let go or lapses", () =>
    Effect.gen(function* () {
      const sessionId = `wrun_${randomUUID()}`;
      const first = randomUUID();
      const second = randomUUID();
      const third = randomUUID();

      const firstClaimed = yield* claimSession(sessionId, first, CLAIMED_AT, HELD_UNTIL);
      const secondWhileHeld = yield* claimSession(sessionId, second, CLAIMED_AT, HELD_UNTIL);
      const secondOnceLapsed = yield* claimSession(sessionId, second, LAPSED_AT, LAPSED_AT);
      yield* releaseSessionClaim(sessionId, second);
      const thirdOnceLetGo = yield* claimSession(sessionId, third, CLAIMED_AT, HELD_UNTIL);

      assert.deepEqual(
        { firstClaimed, secondWhileHeld, secondOnceLapsed, thirdOnceLetGo },
        {
          firstClaimed: true,
          secondWhileHeld: false,
          secondOnceLapsed: true,
          thirdOnceLetGo: true,
        },
      );
    }),
  );
});
