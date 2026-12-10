import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Duration, Effect, Exit, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { sessionClaimTable } from "../../schemas/session-claim.js";
import { getTestDB } from "../../testing/index.js";
import {
  SESSION_CLAIM,
  SessionClaimBusy,
  SessionClaimLost,
  withSessionClaim,
} from "../session-claims.js";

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

  it.effect("taken over while held ends its holder's work with the claim lost", () =>
    Effect.gen(function* () {
      const sessionId = `wrun_${randomUUID()}`;

      const holding = yield* Effect.forkChild(
        Effect.exit(withSessionClaim(sessionId, Effect.never)),
      );

      const heldRows = Database.use((db) =>
        db
          .select({ holder: sessionClaimTable.holder })
          .from(sessionClaimTable)
          .where(eq(sessionClaimTable.sessionId, sessionId)),
      );

      while ((yield* heldRows).length === 0) yield* Effect.yieldNow;

      yield* Database.use((db) =>
        db
          .update(sessionClaimTable)
          .set({ holder: randomUUID() })
          .where(eq(sessionClaimTable.sessionId, sessionId)),
      );

      yield* TestClock.adjust(SESSION_CLAIM.RENEW);

      assert.deepEqual(yield* Fiber.join(holding), Exit.fail(new SessionClaimLost({ sessionId })));
    }),
  );
});
