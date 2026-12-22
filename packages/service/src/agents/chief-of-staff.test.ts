import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { readAgent } from "@repo/database/models/agent-store";
import { listAutomations } from "@repo/database/models/automation-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { latestTurnsOf } from "@repo/database/models/message-reads";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { saveProviderKey, setProviderKeyStatus } from "@repo/database/models/provider-key-store";
import { storeWriter } from "@repo/database/models/writer";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { BUILT_IN_AUTOMATION } from "@repo/features/automation-presets";
import { AUTOMATION_ACTION, AUTOMATION_TARGET } from "@repo/features/automation-wire";
import { harnessOfProvider } from "@repo/features/harness-spec";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { RUN_EVENT, RUN_STATUS, TURN_FAILURE } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Duration, Effect, Fiber, Layer, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { sealGeminiPlan } from "../accounts/gemini-plan-credential.js";
import {
  AutomationCadence,
  AutomationCadenceUnavailable,
} from "../automations/automation-cadence.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { scriptedHarnessLayer } from "../testing/native-harness-fake.js";
import { chiefOfStaffEnsured, resolvedChiefOfStaffCheckInPrompt } from "./chief-of-staff.js";
import { introduceOpenedManager } from "./coder-host/manager-intro.js";
import { routedSessions } from "./coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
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

  it.effect("runs a saved Opus 5.5 default on Opus 5.6, its successor", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;
      yield* writeAccountPreferences(userId, {
        agent: { model: "anthropic/claude-opus-5.5", effort: "high" },
      });
      yield* connectAgentApiKeys(userId, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });

      assert.deepEqual(yield* chiefChoice(userId, workspaceId), {
        model: "anthropic/claude-opus-5.6",
        effort: "high",
      });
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
          model: "anthropic/claude-opus-5.6",
          effort: "medium",
        });
      }),
  );

  it.effect("teaches its weekday check-in to learn working style from approvals and reverts", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;

      yield* chiefOfStaffEnsured({ userId, workspaceId });

      const [checkIn] = yield* listAutomations(userId, { organizationId: workspaceId });
      expect(checkIn).toBeDefined();
      const prompt = checkIn?.action.prompt ?? "";

      expect(prompt).toContain(`${AGENT_TOOL.SETTINGS}({ action: "get", key: "workingStyle" })`);
      expect(prompt).toContain("last two weeks");
      expect(prompt).toContain("last 6 invisible pull requests");
      expect(prompt).toContain("merge those on green from now on?");
      expect(prompt).toContain("6 small visible fixes");
      expect(prompt).toContain("30 days");
      expect(prompt).toContain("reverted");
      expect(prompt).toContain("Undo card");
    }),
  );
});

it("serves the live weekday check-in prompt to existing Chiefs of Staff while keeping custom prompts", () => {
  const original = [
    "It's your weekday check-in.",
    `Look over your tasks and agents (\`${AGENT_TOOL.LIST_TASKS}\`, \`${AGENT_TOOL.LIST_AGENTS}\`): what finished, what is stuck or failed, and what waits on the person you serve.`,
    "Message them in your chat only when something changed since your last check-in or needs their call. When nothing did, send nothing.",
  ].join("\n");

  const withRanking = [
    original,
    `Then, if their open asks changed since your last ranking, rank their Inbox: read them with \`${AGENT_TOOL.LIST_OPEN_ASKS}\` and pass the whole order with \`${AGENT_TOOL.RANK_INBOX}\`.`,
  ].join("\n");

  const fromOriginal = resolvedChiefOfStaffCheckInPrompt(
    {
      preset: BUILT_IN_AUTOMATION.CHIEF_OF_STAFF_CHECK_IN,
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: original },
    },
    { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF },
  );

  const fromRanking = resolvedChiefOfStaffCheckInPrompt(
    {
      preset: BUILT_IN_AUTOMATION.CHIEF_OF_STAFF_CHECK_IN,
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: withRanking },
    },
    { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF },
  );

  expect(fromOriginal).toBe(fromRanking);
  expect(fromOriginal).toContain("workingStyle");
  expect(fromOriginal).toContain("last 6 invisible pull requests");
  expect(fromOriginal).toContain("Undo card");

  const custom = "Check on my releases every morning.";

  expect(
    resolvedChiefOfStaffCheckInPrompt(
      {
        preset: BUILT_IN_AUTOMATION.CHIEF_OF_STAFF_CHECK_IN,
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: custom },
      },
      { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF },
    ),
  ).toBe(custom);

  expect(
    resolvedChiefOfStaffCheckInPrompt(
      {
        preset: BUILT_IN_AUTOMATION.CHIEF_OF_STAFF_CHECK_IN,
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: withRanking },
      },
      { managerRole: null },
    ),
  ).toBe(withRanking);
});

const handed: string[] = [];

const FIRST_OPEN_REFUSED = scriptedHarnessLayer((account) => ({
  open: () =>
    Effect.sync(() => {
      handed.push(account);

      return handed.length === 1
        ? ({ outcome: SESSION_SEND_OUTCOME.FAILED, status: 503 } as const)
        : ({ outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `wrun_${account}` } as const);
    }),
  send: (sessionId) =>
    Effect.sync(() => {
      handed.push(sessionId);

      return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: sessionId } as const;
    }),
  cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
  reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
}));

const opening = Layer.mergeAll(
  getTestDB(),
  memorySandbox().layer,
  LOCAL_AGENT_ENVIRONMENT,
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

const lostBeforeItStarted = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
    const target = { userId, conversationId: agent.conversationId };
    const [queued] = (yield* latestTurnsOf(userId, [agent.conversationId])).values();
    assert.ok(queued !== undefined);
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    yield* writer.consume(target, {
      kind: RUN_EVENT.TURN_ENDED,
      conversationId: sessionKey(agent.conversationId),
      turnId: queued.id,
      sequence: 1,
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.LINE_UNTAKEN,
      responseIds: [],
      at: yield* Clock.currentTimeMillis,
    });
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

      const refusedThenSent = [yield* opened(), yield* opened(), yield* opened()];
      yield* lostBeforeItStarted(userId, Option.getOrThrow(made));
      const lostThenSent = [yield* opened(), yield* opened()];

      assert.deepEqual(
        [refusedThenSent, lostThenSent],
        [
          [false, true, false],
          [true, false],
        ],
      );
      assert.equal(handed.length, 3);
    }),
  );
});
