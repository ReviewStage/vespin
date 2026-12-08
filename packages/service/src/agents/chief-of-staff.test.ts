import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { readAgent } from "@repo/database/models/agent-store";
import { listAutomations } from "@repo/database/models/automation-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { AUTOMATION_TARGET } from "@repo/features/automation-wire";
import { harnessOfProvider } from "@repo/features/harness-spec";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Fiber, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import {
  AutomationCadence,
  AutomationCadenceUnavailable,
} from "../automations/automation-cadence.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { scriptedHarnessLayer } from "../testing/native-harness-fake.js";
import { chiefOfStaffEnsured } from "./chief-of-staff.js";
import { introduceOpenedManager } from "./coder-host/manager-intro.js";
import { routedSessions } from "./coder-host/runtime-sessions.js";
import {
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type TypedTurn,
} from "./sessions/agent-sessions.js";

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

const services = Layer.mergeAll(getTestDB(), noNetwork, memorySandbox().layer);

const opens: string[] = [];

const FIRST_OPEN_REFUSED = scriptedHarnessLayer((account) => ({
  open: () =>
    Effect.sync(() => {
      opens.push(account);

      return opens.length === 1
        ? ({ outcome: SESSION_SEND_OUTCOME.FAILED, status: 503 } as const)
        : ({ outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `wrun_${account}` } as const);
    }),
  send: (sessionId) =>
    Effect.succeed({ outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: sessionId }),
  cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
  reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
}));

const opening = Layer.mergeAll(
  getTestDB(),
  memorySandbox().layer,
  NO_GITHUB,
  FIRST_OPEN_REFUSED,
  modelCatalogOf([
    {
      id: AGENT_DEFAULT_CHOICE.model,
      name: "Claude Opus 5.5",
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["low", "medium", "high", "max"],
    },
  ]),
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
});

it.layer(opening)("a Chief of Staff whose greeting never ran", (it) => {
  it.effect("greets its member as they open its chat, until its greeting goes through", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;
      yield* connectAgentApiKeys(userId, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });

      const made = yield* ensureChiefOfStaff(
        { userId, workspaceId },
        {
          model: AGENT_DEFAULT_CHOICE.model,
          effort: AGENT_DEFAULT_CHOICE.effort,
          runtime: harnessOfProvider(MODEL_PROVIDER.ANTHROPIC),
          permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
        },
      );

      const opened = () =>
        introduceOpenedManager(routedSessions<TypedTurn>(userId), Option.getOrThrow(made), userId);

      const greeted = [yield* opened(), yield* opened(), yield* opened()];

      assert.deepEqual(greeted, [false, true, false]);
      assert.equal(opens.length, 2);
    }),
  );
});
