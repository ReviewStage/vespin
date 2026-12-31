import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { accountProviderKey } from "../../schemas/account-provider-key.js";
import { member } from "../../schemas/auth.js";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import {
  beginGeminiPlanLogin,
  recordGeminiPlanLoginCommand,
  withGeminiPlanLoginLocked,
} from "../gemini-plan-login-store.js";
import { saveProviderKey } from "../provider-key-store.js";

const AT = new Date("2026-12-23T17:00:00Z");
const LAPSES = new Date("2026-12-23T17:10:00Z");
const SEALED = { keyVersion: 1, sealedDataKey: "data", sealedKey: "key" };

const geminiLogin = (userId: string, loginId: string) =>
  withGeminiPlanLoginLocked({ userId, loginId }, (row) =>
    Effect.succeed(Option.getOrUndefined(row)),
  );

const subscribed = (userId: string, workspaceId: string) =>
  saveProviderKey({
    userId,
    workspaceId,
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
    sealed: SEALED,
    hint: "hint",
    fastAccess: null,
    now: AT,
    placement: { add: true },
  });

it.layer(getTestDB())("a Google AI plan login that replaces a subscription", (it) => {
  it.effect("adds one, never overwriting another, once that subscription is gone", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const organizationId = yield* openWorkspace(userId);
      yield* subscribed(userId, organizationId);
      const key = yield* subscribed(userId, organizationId);

      const begun = (subscriptionId: string) => {
        const loginId = randomUUID();

        return Effect.as(
          beginGeminiPlanLogin(
            { userId, loginId },
            organizationId,
            "sandbox",
            { subscriptionId },
            LAPSES,
            AT,
          ),
          loginId,
        );
      };

      const loginId = yield* begun(key);
      expect((yield* geminiLogin(userId, loginId))?.replaces).toBe(key);
      yield* Database.use((db) =>
        db.delete(accountProviderKey).where(eq(accountProviderKey.id, key)),
      );
      const orphaned = yield* geminiLogin(userId, loginId);
      expect([orphaned?.replaces, orphaned?.adds]).toStrictEqual([null, true]);

      const unknown = yield* geminiLogin(userId, yield* begun("no-such-subscription"));
      expect([unknown?.replaces, unknown?.adds]).toStrictEqual([null, true]);
    }),
  );
});

it.layer(getTestDB())("a Google AI plan login whose member left", (it) => {
  it.effect("takes no sandbox, so the one just started for it is deleted", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const owner = { userId, loginId: randomUUID() };
      const workspace = yield* openWorkspace(userId);
      yield* beginGeminiPlanLogin(owner, workspace, "sandbox", {}, LAPSES, AT);

      expect(yield* recordGeminiPlanLoginCommand(owner, "sandbox", "cmd")).toBe(true);
      yield* Database.use((db) => db.delete(member).where(eq(member.userId, userId)));
      expect(yield* recordGeminiPlanLoginCommand(owner, "sandbox", "cmd")).toBe(false);
    }),
  );
});
