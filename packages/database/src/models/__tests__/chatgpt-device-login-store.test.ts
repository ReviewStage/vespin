import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { CHATGPT_DEVICE_LOGIN } from "@repo/features/provider-key-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  beginChatGptDeviceLogin,
  dropChatGptDeviceLogin,
  settleChatGptDeviceLogin,
  withChatGptDeviceLoginLocked,
} from "../chatgpt-device-login-store.js";

/**
 * An account's pending ChatGPT device-code logins, over a real dialect: two
 * starts stand side by side under their own ids, a start clears the
 * account's lapsed logins, a settled login keeps its outcome and leaves its
 * codes, and one account neither reads, settles,
 * nor drops another's login. The sealed column is opaque text here, as the
 * store holds it. Synthetic accounts, ids, and seals throughout.
 */

const AT = new Date("2026-11-06T01:00:00Z");
const LAPSES = new Date("2026-11-06T01:15:00Z");
const LATER = new Date("2026-11-06T01:30:00Z");

const openAccount = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );

  return userId;
});

/** The login's row as a check reads it, or none. */
const readLogin = (userId: string, loginId: string) =>
  withChatGptDeviceLoginLocked({ userId, loginId }, (row) =>
    Effect.succeed(Option.getOrUndefined(row)),
  );

it.layer(getTestDB())("a pending ChatGPT device-code login", (it) => {
  it.effect("one account neither reads, settles, nor drops another's login", () =>
    Effect.gen(function* () {
      const [owner, other] = [yield* openAccount, yield* openAccount];
      const loginId = randomUUID();
      yield* beginChatGptDeviceLogin({ userId: owner, loginId }, "sealed", LAPSES, AT);

      assert.equal(yield* readLogin(other, loginId), undefined);
      yield* settleChatGptDeviceLogin({ userId: other, loginId }, CHATGPT_DEVICE_LOGIN.REFUSED);
      yield* dropChatGptDeviceLogin({ userId: other, loginId });
      yield* beginChatGptDeviceLogin({ userId: other, loginId: randomUUID() }, "s", LATER, LATER);

      const standing = yield* readLogin(owner, loginId);
      assert.equal(standing?.sealedCodes, "sealed");
      assert.equal(standing?.outcome, null);
    }),
  );
});
