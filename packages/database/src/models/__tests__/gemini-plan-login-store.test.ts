import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { GEMINI_PLAN_LOGIN } from "@repo/features/provider-key-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  beginGeminiPlanLogin,
  dropGeminiPlanLogin,
  recordGeminiPlanLoginCodeSent,
  recordGeminiPlanLoginCommand,
  settleGeminiPlanLogin,
  withGeminiPlanLoginLocked,
} from "../gemini-plan-login-store.js";

/**
 * An account's pending Google AI plan login, over a real dialect: a start
 * drops the account's other logins and answers their sandboxes, a login
 * keeps its command, its code's sending, and how it settled, and one
 * account neither reads, moves, nor drops another's login. Synthetic
 * accounts, ids, and sandbox names throughout.
 */

const AT = new Date("2026-12-01T19:00:00Z");
const LAPSES = new Date("2026-12-01T19:10:00Z");

const openAccount = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );

  return userId;
});

/** The login's row as a check reads it, or none. */
const readLogin = (userId: string, loginId: string) =>
  withGeminiPlanLoginLocked({ userId, loginId }, (row) =>
    Effect.succeed(Option.getOrUndefined(row)),
  );

it.layer(getTestDB())("a pending Google AI plan login", (it) => {
  it.effect(
    "a start drops the account's other logins with their sandboxes, and a login keeps where its plan lands, its command, its code, and its outcome",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const [first, second] = [randomUUID(), randomUUID()];
        assert.deepEqual(
          yield* beginGeminiPlanLogin({ userId, loginId: first }, "sandbox-1", {}, LAPSES, AT),
          [],
        );
        assert.deepEqual(
          yield* beginGeminiPlanLogin(
            { userId, loginId: second },
            "sandbox-2",
            { subscriptionId: "plan-1" },
            LAPSES,
            AT,
          ),
          ["sandbox-1"],
        );
        assert.equal(yield* readLogin(userId, first), undefined);

        const owner = { userId, loginId: second };
        assert.equal(yield* recordGeminiPlanLoginCommand(owner, "cmd-1"), true);
        yield* recordGeminiPlanLoginCodeSent(owner, AT);
        yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.CONNECTED);

        assert.deepEqual(yield* readLogin(userId, second), {
          sandboxName: "sandbox-2",
          adds: false,
          replaces: "plan-1",
          commandId: "cmd-1",
          codeSentAt: AT,
          outcome: GEMINI_PLAN_LOGIN.CONNECTED,
          expiresAt: LAPSES,
        });

        assert.deepEqual(yield* dropGeminiPlanLogin(owner), Option.some("sandbox-2"));
        assert.equal(yield* readLogin(userId, second), undefined);
      }),
  );

  it.effect("one account neither reads, moves, nor drops another's login", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const other = yield* openAccount;
      const loginId = randomUUID();
      yield* beginGeminiPlanLogin(
        { userId: owner, loginId },
        "sandbox-own",
        { add: true },
        LAPSES,
        AT,
      );

      const theirs = { userId: other, loginId };
      assert.equal(yield* readLogin(other, loginId), undefined);
      assert.equal(yield* recordGeminiPlanLoginCommand(theirs, "cmd-other"), false);
      yield* recordGeminiPlanLoginCodeSent(theirs, AT);
      yield* settleGeminiPlanLogin(theirs, GEMINI_PLAN_LOGIN.REFUSED);
      assert.deepEqual(yield* dropGeminiPlanLogin(theirs), Option.none());
      // Note that the other account's start drops none of the owner's logins.
      yield* beginGeminiPlanLogin(
        { userId: other, loginId: randomUUID() },
        "sandbox-other",
        {},
        LAPSES,
        AT,
      );

      assert.deepEqual(yield* readLogin(owner, loginId), {
        sandboxName: "sandbox-own",
        adds: true,
        replaces: null,
        commandId: null,
        codeSentAt: null,
        outcome: null,
        expiresAt: LAPSES,
      });
    }),
  );
});
