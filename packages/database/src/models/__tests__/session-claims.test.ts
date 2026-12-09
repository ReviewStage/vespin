import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Duration, Effect, Exit } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { sessionClaimTable } from "../../schemas/session-claim.js";
import { getTestDB } from "../../testing/index.js";
import { SESSION_CLAIM, SessionClaimBusy, withSessionClaim } from "../session-claims.js";

const HELD = "held";

it.layer(getTestDB())("a session claim", (it) => {
  it.effect("left by a holder that died is taken over once it lapses, and never before", () =>
    Effect.gen(function* () {
      const sessionId = `wrun_${randomUUID()}`;
      yield* Database.use((db) =>
        db.insert(sessionClaimTable).values({
          sessionId,
          holder: randomUUID(),
          heldUntil: new Date(Duration.toMillis(SESSION_CLAIM.HOLD)),
        }),
      );

      const whileLive = yield* Effect.exit(
        withSessionClaim(sessionId, Effect.succeed(HELD), Duration.zero),
      );

      yield* TestClock.adjust(SESSION_CLAIM.HOLD);
      const onceLapsed = yield* withSessionClaim(sessionId, Effect.succeed(HELD), Duration.zero);

      assert.deepEqual(
        { whileLive, onceLapsed },
        { whileLive: Exit.fail(new SessionClaimBusy({ sessionId })), onceLapsed: HELD },
      );
    }),
  );
});
