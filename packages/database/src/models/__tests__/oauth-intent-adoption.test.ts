import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { GITHUB_CONNECT_CLAIM } from "@repo/features/github-connection-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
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
  saveProviderKey(
    userId,
    workspaceId,
    PROVIDER_KEY_PROVIDER.GOOGLE,
    PROVIDER_KEY_KIND.GEMINI_PLAN,
    SEALED,
    "hint",
    null,
    AT,
    null,
    { add: true },
  );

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

      assert.equal(yield* claimGitHubConnectIntent(connect, userId), GITHUB_CONNECT_CLAIM.CLAIMED);
      assert.equal(yield* claimGitHubConnectIntent(connect, userId), GITHUB_CONNECT_CLAIM.CLAIMED);

      const asked = { flow: OAUTH_INTENT_FLOW.GITHUB_INSTALL, provider: null, state: install };
      yield* recordIntentInstallation(asked, 42);
      assert.deepEqual(
        yield* spendStateIntent(asked),
        Option.some({ userId, organizationId, installationId: 42 }),
      );
      assert.deepEqual(yield* spendStateIntent(asked), Option.none());

      assert.deepEqual(
        yield* spendIntegrationInstallIntent(provider, linear),
        Option.some({ userId, organizationId }),
      );
      assert.deepEqual(yield* spendIntegrationInstallIntent(provider, linear), Option.none());

      yield* TestClock.adjust(Duration.minutes(11));
      assert.deepEqual(yield* spendIntegrationInstallIntent(provider, left), Option.none());
      assert.equal(yield* claimGitHubConnectIntent(connect, userId), GITHUB_CONNECT_CLAIM.EXPIRED);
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

      assert.equal(yield* read(other, loginId), undefined);
      assert.equal(yield* read(userId, "not-a-uuid"), undefined);
      const standing = { organizationId, adds: true, sealedCodes: "sealed", outcome: null };
      assert.deepEqual(yield* read(userId, loginId), { ...standing, expiresAt: LAPSES });
      assert.deepEqual(yield* read(userId, loginId), { ...standing, expiresAt: LAPSES });

      yield* Database.use((db) => db.delete(member).where(eq(member.userId, userId)));
      assert.equal(yield* read(userId, loginId), undefined, "a member who left has no login");
    }),
  );

  it.effect("polls a Google AI plan login, and a new one drops it with its sandbox", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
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

      assert.deepEqual(yield* geminiLogin(userId, polled), {
        organizationId,
        sandboxName: "sandbox-polled",
        adds: true,
        replaces: key,
        commandId: "cmd",
        codeSentAt: AT,
        outcome: null,
        expiresAt: LAPSES,
      });
      assert.deepEqual(
        yield* dropGeminiPlanLogin({ userId, loginId: polled }),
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

      assert.deepEqual(dropped, ["sandbox-replaced"]);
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
      assert.equal((yield* geminiLogin(userId, loginId))?.replaces, key);
      yield* Database.use((db) =>
        db.delete(accountProviderKey).where(eq(accountProviderKey.id, key)),
      );
      const orphaned = yield* geminiLogin(userId, loginId);
      assert.deepEqual([orphaned?.replaces, orphaned?.adds], [null, true]);

      const unknown = yield* geminiLogin(userId, yield* begun("no-such-subscription"));
      assert.deepEqual([unknown?.replaces, unknown?.adds], [null, true]);
    }),
  );
});
