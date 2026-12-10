import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { readAgent } from "@repo/database/models/agent-store";
import { listAutomations } from "@repo/database/models/automation-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { saveProviderKey, setProviderKeyStatus } from "@repo/database/models/provider-key-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { AUTOMATION_TARGET } from "@repo/features/automation-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Fiber, Layer, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { sealGeminiPlan } from "../accounts/gemini-plan-credential.js";
import {
  AutomationCadence,
  AutomationCadenceUnavailable,
} from "../automations/automation-cadence.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { chiefOfStaffEnsured } from "./chief-of-staff.js";

const REFUSING_CADENCE = {
  keep: () => Effect.fail(new AutomationCadenceUnavailable({ operation: "keep", code: "refused" })),
  forget: () => Effect.void,
  publish: () => Effect.void,
};

const madeChief = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  yield* writeAccountPreferences(userId, { setupFinished: true });
  yield* writeAccountTimeZone(userId, "America/New_York");

  return { userId, workspaceId };
});

const geminiPlanSaved = (userId: string) => {
  const sealed = sealGeminiPlan(
    Result.getOrThrow(parseKeyRing(AGENT_KEY_RING)),
    userId,
    { token: "plan-token", authState: undefined },
    "1.5.21",
  );

  return Effect.as(
    saveProviderKey(
      userId,
      PROVIDER_KEY_PROVIDER.GOOGLE,
      PROVIDER_KEY_KIND.GEMINI_PLAN,
      sealed,
      "Google AI",
      null,
      new Date(0),
    ),
    sealed,
  );
};

const chiefChoice = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    yield* chiefOfStaffEnsured({ userId, workspaceId });
    const [checkIn] = yield* listAutomations(userId, { organizationId: workspaceId });
    assert.ok(checkIn?.targetAgentId != null);
    const chief = Option.getOrThrow(yield* readAgent(userId, checkIn.targetAgentId));

    return { model: chief.model, effort: chief.effort };
  });

const services = Layer.mergeAll(
  getTestDB(),
  noNetwork,
  memorySandbox().layer,
  LOCAL_AGENT_ENVIRONMENT,
);

it.layer(services)("a new Chief of Staff", (it) => {
  it.effect("wakes itself on weekdays at 9:00 in its owner's time zone", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;

      yield* chiefOfStaffEnsured({ userId, workspaceId });

      const [checkIn, ...others] = yield* listAutomations(userId, { organizationId: workspaceId });
      assert.ok(checkIn !== undefined);
      assert.equal(others.length, 0);
      assert.deepEqual(checkIn.trigger, {
        kind: "schedule",
        cron: "0 9 * * 1-5",
        timezone: "America/New_York",
      });
      assert.equal(checkIn.enabled, true);
      assert.equal(checkIn.targetKind, AUTOMATION_TARGET.SAME_AGENT);
      assert.ok(checkIn.targetAgentId !== null);

      const chief = yield* readAgent(userId, checkIn.targetAgentId);
      assert.equal(Option.getOrThrow(chief).managerRole, MANAGER_ROLE.CHIEF_OF_STAFF);
    }),
  );

  it.effect(
    "pauses its check-in when the schedule cannot be kept, so it never shows on and dead",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId } = yield* madeChief;

        const ensuring = yield* Effect.forkChild(
          chiefOfStaffEnsured({ userId, workspaceId }).pipe(
            Effect.provideService(AutomationCadence, REFUSING_CADENCE),
          ),
        );

        yield* TestClock.adjust(Duration.minutes(1));
        yield* Fiber.join(ensuring);

        const [checkIn] = yield* listAutomations(userId, { organizationId: workspaceId });
        assert.ok(checkIn !== undefined);
        assert.equal(checkIn.enabled, false);
      }),
  );

  it.effect("runs on Gemini 4 Neon at medium when its owner connected only Gemini", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;

      yield* geminiPlanSaved(userId);

      assert.deepEqual(yield* chiefChoice(userId, workspaceId), {
        model: "google/gemini-4-neon",
        effort: "medium",
      });
    }),
  );

  it.effect(
    "leaves a saved Gemini default whose plan Google signed out for a working Claude key",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId } = yield* madeChief;
        yield* writeAccountPreferences(userId, {
          agent: { model: "google/gemini-4-neon", effort: "high" },
        });
        yield* connectAgentApiKeys(userId, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });
        const plan = yield* geminiPlanSaved(userId);
        yield* setProviderKeyStatus(
          userId,
          PROVIDER_KEY_PROVIDER.GOOGLE,
          plan.sealedKey,
          PROVIDER_KEY_STATUS.INVALID,
          new Date(0),
        );

        assert.deepEqual(yield* chiefChoice(userId, workspaceId), {
          model: "anthropic/claude-opus-5.5",
          effort: "medium",
        });
      }),
  );
});
