import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  writeAccountPreferences,
  writeMemberPreferences,
} from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { readAgent } from "@repo/database/models/agent-store";
import { listAutomations } from "@repo/database/models/automation-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  listProviderKeyRows,
  saveProviderKey,
  setPlanOfferedModels,
  setProviderKeyStatus,
} from "@repo/database/models/provider-key-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { AGENT_TOOL, RETIRED_TOOL } from "@repo/features/agent-tools";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { BUILT_IN_AUTOMATION } from "@repo/features/automation-presets";
import { AUTOMATION_ACTION, AUTOMATION_TARGET } from "@repo/features/automation-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Deferred, Duration, Effect, Fiber, Layer, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { sealGeminiPlan } from "../accounts/gemini-plan-credential.js";
import {
  AutomationCadence,
  AutomationCadenceUnavailable,
} from "../automations/automation-cadence.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { chiefOfStaffEnsured, resolvedChiefOfStaffCheckInPrompt } from "./chief-of-staff.js";
import { CHECK_IN_LEARNING_LINES } from "./chief-of-staff-check-in.js";
import { NativeAgentSessions } from "./coder-host/runtime-sessions.js";

const refusingCadence = (asked: Deferred.Deferred<void>) => ({
  keep: () =>
    Effect.andThen(
      Deferred.succeed(asked, undefined),
      Effect.fail(new AutomationCadenceUnavailable({ operation: "keep", code: "refused" })),
    ),
  forget: () => Effect.void,
  publish: () => Effect.void,
  fireDue: Effect.succeed(0),
});

const madeChief = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  yield* writeAccountPreferences(yield* memberDb(userId), { setupFinished: true });
  yield* writeAccountTimeZone(yield* memberDb(userId), "America/New_York");

  return { userId, workspaceId };
});

const geminiPlanSaved = (userId: string, workspaceId: string) => {
  const sealed = sealGeminiPlan(
    Result.getOrThrow(parseKeyRing(AGENT_KEY_RING)),
    userId,
    { token: "plan-token", authState: undefined },
    "1.5.21",
  );

  return Effect.as(
    saveProviderKey({
      userId,
      workspaceId,
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      sealed,
      hint: "Google AI",
      fastAccess: null,
      now: new Date(0),
    }),
    sealed,
  );
};

const chiefChoice = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    yield* chiefOfStaffEnsured({ userId, workspaceId });

    const [checkIn] = yield* listAutomations(yield* memberDb(userId), {
      organizationId: workspaceId,
    });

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
  it.effect(
    "starts no turn when made, and wakes itself on weekdays at 9:00 in its owner's time zone",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId } = yield* madeChief;
        yield* connectAgentApiKeys(userId, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });
        const reached: string[] = [];

        yield* chiefOfStaffEnsured({ userId, workspaceId }).pipe(
          Effect.provideService(NativeAgentSessions, {
            sessions: (_runtime, account) => {
              reached.push(account);

              return Option.none();
            },
          }),
        );

        const [checkIn, ...others] = yield* listAutomations(yield* memberDb(userId), {
          organizationId: workspaceId,
        });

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

        const chief = Option.getOrThrow(yield* readAgent(userId, checkIn.targetAgentId));
        assert.equal(chief.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF);
        assert.deepEqual(
          reached,
          [],
          "its chat opens on the client's welcome, so no turn writes one",
        );
      }),
  );

  it.effect(
    "pauses its check-in when the schedule cannot be kept, so it never shows on and dead",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId } = yield* madeChief;

        const asked = yield* Deferred.make<void>();

        const ensuring = yield* Effect.forkChild(
          chiefOfStaffEnsured({ userId, workspaceId }).pipe(
            Effect.provideService(AutomationCadence, refusingCadence(asked)),
          ),
        );

        yield* Deferred.await(asked);
        yield* TestClock.adjust(Duration.minutes(1));
        yield* Fiber.join(ensuring);

        const [checkIn] = yield* listAutomations(yield* memberDb(userId), {
          organizationId: workspaceId,
        });

        assert.ok(checkIn !== undefined);
        assert.equal(checkIn.enabled, false);
      }),
  );

  it.effect("runs a saved Sonnet 5.5 default on Sonnet 5.6, its successor", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;
      yield* writeMemberPreferences(yield* memberDb(userId), workspaceId, {
        agent: { model: "anthropic/claude-sonnet-5.5", effort: "high" },
      });
      yield* connectAgentApiKeys(userId, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });

      assert.deepEqual(yield* chiefChoice(userId, workspaceId), {
        model: "anthropic/claude-sonnet-5.6",
        effort: "high",
      });
    }),
  );

  it.effect("runs on Gemini 4 Neon at medium when its owner connected only Gemini", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;

      yield* geminiPlanSaved(userId, workspaceId);

      assert.deepEqual(yield* chiefChoice(userId, workspaceId), {
        model: "google/gemini-4-neon",
        effort: "medium",
      });
    }),
  );

  it.effect("runs on a Gemini model its owner's plan offers where the default is not one", () =>
    Effect.gen(function* () {
      const { userId, workspaceId } = yield* madeChief;
      yield* geminiPlanSaved(userId, workspaceId);
      const kind = PROVIDER_KEY_KIND.GEMINI_PLAN;
      const [plan] = yield* listProviderKeyRows(userId, workspaceId, kind);
      assert.ok(plan !== undefined);
      yield* setPlanOfferedModels({
        userId,
        provider: plan.provider,
        kind,
        models: ["gemini-4-hydrogen"],
        savedBy: plan.createdAt,
        subscriptionId: plan.id,
      });

      assert.deepEqual(yield* chiefChoice(userId, workspaceId), {
        model: "google/gemini-4-hydrogen",
        effort: "medium",
      });
    }),
  );

  it.effect(
    "leaves a saved Gemini default whose plan Google signed out for a working Claude key",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId } = yield* madeChief;
        yield* writeMemberPreferences(yield* memberDb(userId), workspaceId, {
          agent: { model: "google/gemini-4-neon", effort: "high" },
        });
        yield* connectAgentApiKeys(userId, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });
        const plan = yield* geminiPlanSaved(userId, workspaceId);
        yield* setProviderKeyStatus(
          userId,
          workspaceId,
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

      const [checkIn] = yield* listAutomations(yield* memberDb(userId), {
        organizationId: workspaceId,
      });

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
    `Then, if their open asks changed since your last ranking, rank their Inbox: read them with \`${AGENT_TOOL.LIST_OPEN_ASKS}\` and pass the whole order with \`${RETIRED_TOOL.RANK_INBOX}\`.`,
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

  const fromRankingAndLearning = resolvedChiefOfStaffCheckInPrompt(
    {
      preset: BUILT_IN_AUTOMATION.CHIEF_OF_STAFF_CHECK_IN,
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: [withRanking, ...CHECK_IN_LEARNING_LINES].join("\n"),
      },
    },
    { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF },
  );

  expect(fromOriginal).toBe(fromRanking);
  expect(fromOriginal).toBe(fromRankingAndLearning);
  expect(fromOriginal).not.toContain(RETIRED_TOOL.RANK_INBOX);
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
