import { createHash, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { GITHUB_CONNECT_CLAIM } from "@repo/features/github-connection-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { INSTALL_INTENT_PROVIDER } from "../../integration-vocabulary.js";
import { OAUTH_INTENT_FLOW } from "../../oauth-intent-vocabulary.js";
import {
  accountChatGptDeviceLogin,
  accountGeminiPlanLogin,
  accountProviderKey,
} from "../../schemas/account-provider-key.js";
import { member } from "../../schemas/auth.js";
import { githubConnectIntent } from "../../schemas/github-connect-intent.js";
import { githubInstallIntent } from "../../schemas/github-install-intent.js";
import { integrationInstallIntent } from "../../schemas/integration-installation.js";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import { withChatGptDeviceLoginLocked } from "../chatgpt-device-login-store.js";
import {
  beginGeminiPlanLogin,
  dropGeminiPlanLogin,
  recordGeminiPlanLoginCommand,
  withGeminiPlanLoginLocked,
} from "../gemini-plan-login-store.js";
import { claimGitHubConnectIntent } from "../github-connection-store.js";
import { spendIntegrationInstallIntent } from "../integration-installation-store.js";
import { recordIntentInstallation, spendStateIntent } from "../oauth-intent-store.js";
import { saveProviderKey } from "../provider-key-store.js";

const AT = new Date("2026-12-23T17:00:00Z");
const LAPSES = new Date("2026-12-23T17:10:00Z");
const SEALED = { keyVersion: 1, sealedDataKey: "data", sealedKey: "key" };

const hashOf = (state: string) => createHash("sha256").update(state).digest("hex");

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

it.layer(getTestDB())("a sign-in started before its intents moved to oauth_intent", (it) => {
  it.effect("finishes a GitHub connect, a GitHub install, and an integration install, once", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(AT.getTime());
      const userId = yield* openAccount;
      const organizationId = yield* openWorkspace(userId);

      const [connect, install, linear, left] = [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
      ];

      const times = { expiresAt: LAPSES, createdAt: AT };
      const owned = { userId, organizationId, ...times };
      const provider = INSTALL_INTENT_PROVIDER.LINEAR;

      yield* Database.use((db) =>
        db.insert(githubConnectIntent).values({ id: connect, userId, ...times }),
      );
      yield* Database.use((db) =>
        db.insert(githubInstallIntent).values({ stateHash: hashOf(install), ...owned }),
      );
      yield* Database.use((db) =>
        db.insert(integrationInstallIntent).values([
          { stateHash: hashOf(linear), provider, ...owned },
          { stateHash: hashOf(left), provider, ...owned },
        ]),
      );

      expect(yield* claimGitHubConnectIntent(yield* memberDb(userId), connect)).toBe(
        GITHUB_CONNECT_CLAIM.CLAIMED,
      );
      expect(yield* claimGitHubConnectIntent(yield* memberDb(userId), connect)).toBe(
        GITHUB_CONNECT_CLAIM.CLAIMED,
      );

      const asked = { flow: OAUTH_INTENT_FLOW.GITHUB_INSTALL, provider: null, state: install };
      yield* recordIntentInstallation(asked, 42);
      expect(yield* spendStateIntent(asked)).toStrictEqual(
        Option.some({ userId, organizationId, installationId: 42 }),
      );
      expect(yield* spendStateIntent(asked)).toStrictEqual(Option.none());

      expect(yield* spendIntegrationInstallIntent(provider, linear)).toStrictEqual(
        Option.some({ userId, organizationId }),
      );
      expect(yield* spendIntegrationInstallIntent(provider, linear)).toStrictEqual(Option.none());

      yield* TestClock.adjust(Duration.minutes(11));
      expect(yield* spendIntegrationInstallIntent(provider, left)).toStrictEqual(Option.none());
      expect(yield* claimGitHubConnectIntent(yield* memberDb(userId), connect)).toBe(
        GITHUB_CONNECT_CLAIM.EXPIRED,
      );
    }),
  );

  it.effect("polls a ChatGPT login for its own account alone", () =>
    Effect.gen(function* () {
      const [userId, other] = [yield* openAccount, yield* openAccount];
      const organizationId = yield* openWorkspace(userId);
      const loginId = randomUUID();
      yield* Database.use((db) =>
        db.insert(accountChatGptDeviceLogin).values({
          loginId,
          organizationId,
          userId,
          adds: true,
          sealedCodes: "sealed",
          expiresAt: LAPSES,
          createdAt: AT,
        }),
      );

      const read = (asker: string, id: string) =>
        withChatGptDeviceLoginLocked({ userId: asker, loginId: id }, (row) =>
          Effect.succeed(Option.getOrUndefined(row)),
        );

      expect(yield* read(other, loginId)).toBe(undefined);
      expect(yield* read(userId, "not-a-uuid")).toBe(undefined);
      const standing = { organizationId, adds: true, sealedCodes: "sealed", outcome: null };
      expect(yield* read(userId, loginId)).toStrictEqual({ ...standing, expiresAt: LAPSES });
      expect(yield* read(userId, loginId)).toStrictEqual({ ...standing, expiresAt: LAPSES });

      yield* Database.use((db) => db.delete(member).where(eq(member.userId, userId)));
      expect(yield* read(userId, loginId), "a member who left has no login").toBe(undefined);
    }),
  );

  it.effect("polls a Google AI plan login, and a new one drops it with its sandbox", () =>
    Effect.gen(function* () {
      const [userId, other] = [yield* openAccount, yield* openAccount];
      const organizationId = yield* openWorkspace(userId);
      const key = yield* subscribed(userId, organizationId);
      const [polled, replaced] = [randomUUID(), randomUUID()];

      const row = {
        organizationId,
        userId,
        commandId: "cmd",
        codeSentAt: AT,
        replaces: key,
        expiresAt: LAPSES,
        createdAt: AT,
      };

      yield* Database.use((db) =>
        db.insert(accountGeminiPlanLogin).values([
          { ...row, loginId: polled, sandboxName: "sandbox-polled" },
          { ...row, loginId: replaced, sandboxName: "sandbox-replaced" },
        ]),
      );

      expect(yield* geminiLogin(other, polled)).toBe(undefined);
      expect(yield* dropGeminiPlanLogin({ userId: other, loginId: polled })).toStrictEqual(
        Option.none(),
      );
      expect(yield* geminiLogin(userId, polled)).toStrictEqual({
        organizationId,
        sandboxName: "sandbox-polled",
        adds: true,
        replaces: key,
        commandId: "cmd",
        codeSentAt: AT,
        outcome: null,
        expiresAt: LAPSES,
      });
      expect(yield* dropGeminiPlanLogin({ userId, loginId: polled })).toStrictEqual(
        Option.some("sandbox-polled"),
      );

      const dropped = yield* beginGeminiPlanLogin(
        { userId, loginId: randomUUID() },
        organizationId,
        "sandbox-new",
        {},
        LAPSES,
        AT,
      );

      expect(dropped).toStrictEqual(["sandbox-replaced"]);
    }),
  );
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
