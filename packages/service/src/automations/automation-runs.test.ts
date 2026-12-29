import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { agentSandboxRelease, recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import {
  archiveAgentCommitted,
  createAgent,
  lineSendersOf,
  readAgent,
} from "@repo/database/models/agent-store";
import {
  type Automation,
  type AutomationRun,
  automationRunToAct,
  createAutomation,
  listAutomationRuns,
  readAutomationToRun,
  recordAutomationRun,
} from "@repo/database/models/automation-store";
import { findTurnCause, TURN_CAUSE } from "@repo/database/models/from-message";
import { readMessageByClientId, sentLineStands } from "@repo/database/models/message-reads";
import { readAgentOriginsUngated } from "@repo/database/models/origins";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import type { ConversationTarget } from "@repo/database/models/writer";
import { ORIGIN_KIND } from "@repo/database/origin-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { automationRun, automation as automationTable } from "@repo/database/schemas/automation";
import { origin as originTable } from "@repo/database/schemas/origin";
import { messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openPrivateManager,
  openRunningTurn,
  startTask,
} from "@repo/database/testing";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_PAUSED_REASON,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationGuards,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_STATUS } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { and, desc, eq, inArray } from "drizzle-orm";
import { Clock, Context, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { HANDOVER_REFUSAL } from "../agents/coder-host/bounds.js";
import { releaseUnusedSandboxes } from "../agents/session-sandboxes.js";
import {
  type AgentSessions,
  KEY_REFUSAL,
  type KeyRefusal,
  PLAN_REFUSAL,
  type PlanRefusal,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../agents/sessions/agent-sessions.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { modelCatalogOf, type OfferedModel } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { openedOnBoot, scriptedHarnessLayer } from "../testing/native-harness-fake.js";
import { AutomationCadence } from "./automation-cadence.js";
import { automationCadenceFromEnvironment } from "./automation-run-consumer.js";
import { executeAutomationRun } from "./automation-runs.js";
import { memberAskedRun } from "./automation-writes.js";
import { reconsiderRunArchive } from "./run-archive.js";
import { recordRunOutcomeAfterTurn } from "./run-failures.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const RELAY = { owner: "Acme", name: "Relay" } as const;

const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 40 }, (_, index) => ({
  id: 7_000 + index,
  login: RELAY.owner,
  accountId: 70_000 + index,
  repositories: [RELAY],
}));

let installationsConnected = 0;
const SOL = "openai/gpt-6.1-sol";

const CATALOG: readonly OfferedModel[] = [
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
  { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
];

const SETTLES_WITHIN = { timeout: 10_000, interval: 20 };

const PROMPT = "Find the flakiest test in CI this week and fix it.";

interface Opened {
  readonly account: string;
  readonly message: SessionMessage;
}

type CredentialRefusal =
  | { readonly planRefusal: PlanRefusal }
  | { readonly keyRefusal: KeyRefusal };

function fakeAgentSessions(
  options: { readonly refusing?: () => CredentialRefusal | undefined } = {},
) {
  const opened: Opened[] = [];
  const sent: { readonly sessionId: string; readonly message: SessionMessage }[] = [];

  const sessions = (account: string): AgentSessions =>
    openedOnBoot({
      open: (message) =>
        Effect.sync(() => {
          opened.push({ account, message });

          return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `wrun_${randomUUID()}` };
        }),
      send: (sessionId, message) =>
        Effect.sync(() => {
          const refusal = options.refusing?.();

          if (refusal !== undefined) {
            return {
              outcome: SESSION_SEND_OUTCOME.FAILED,
              status: 403,
              ...refusal,
            } as const;
          }

          sent.push({ sessionId, message });

          return {
            outcome: SESSION_SEND_OUTCOME.ACCEPTED,
            sessionId,
            deliveryId: randomUUID(),
          } as const;
        }),
      cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
      reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
    });

  return {
    opened,
    sent,
    sessions,
    sessionsFor: (account: string) => Effect.succeed(sessions(account)),
  };
}

const ANALYTICS = recordingProductAnalytics();

const services = Layer.mergeAll(
  githubReaching(INSTALLATIONS).layer,
  modelCatalogOf(CATALOG),
  ANALYTICS.layer,
);

const openAutomation = (
  options: { readonly guards?: AutomationGuards; readonly archiveSuccessful?: boolean } = {},
) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();

    const task = yield* startTask(owner, {
      name: "Flaky tests",
      repository: `${RELAY.owner}/${RELAY.name}`,
    });

    yield* connectAgentApiKeys(owner);

    const installation = INSTALLATIONS[installationsConnected++];
    assert.ok(installation);
    yield* connectWorkspaceGitHub(task.workspaceId, installation);
    const now = yield* Clock.currentTimeMillis;

    const made = yield* createAutomation(yield* memberDb(owner), {
      organizationId: task.workspaceId,
      repositories: task.repository === null ? [] : [task.repository],
      name: "Flaky-test sweep",
      trigger: {
        kind: AUTOMATION_TRIGGER.SCHEDULE,
        cron: "0 9 * * 1-5",
        timezone: "UTC",
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: PROMPT,
        choice: { model: SOL, effort: "low" },
      },
      guards: options.guards ?? AUTOMATION_DEFAULT_GUARDS,
      nextRunAt: new Date(now - 60_000),
      webhookSecretHash: null,
      archiveSuccessful: options.archiveSuccessful ?? false,
    });

    return { owner, automation: Option.getOrThrow(made), now, workspaceId: task.workspaceId };
  });

const runNow = (automation: Automation, firedAt = new Date()) =>
  Effect.map(
    recordAutomationRun(automation, {
      dedupeKey: randomUUID(),
      firing: { kind: AUTOMATION_FIRING.MANUAL },
      firedAt,
    }),
    Option.getOrThrow,
  );

const startedNow = (agentSessions: ReturnType<typeof fakeAgentSessions>, automation: Automation) =>
  Effect.gen(function* () {
    const outcome = yield* executeAutomationRun(
      agentSessions.sessionsFor,
      yield* runNow(automation),
    ).pipe(Effect.provide(services));

    assert.equal(outcome?.status, AUTOMATION_RUN_STATUS.STARTED);

    return outcome?.status === AUTOMATION_RUN_STATUS.STARTED ? outcome.agentId : "";
  });

const lineSenderUnder = (target: ConversationTarget, clientKey: string) =>
  Effect.gen(function* () {
    const read = yield* readMessageByClientId(
      target.userId,
      target.conversationId,
      {},
      sentLineId(clientKey),
    );

    const id = read.ok ? read.value[0]?.id : undefined;

    return id === undefined ? undefined : (yield* lineSendersOf(target, [id])).get(id);
  });

const runCauseOfTurnTaking = (
  agent: { readonly id: string; readonly userId: string; readonly conversationId: string },
  runId: string,
) =>
  Effect.gen(function* () {
    const target = { userId: agent.userId, conversationId: agent.conversationId };
    const turnId = yield* openRunningTurn(target, []);
    yield* Database.use((db) =>
      db
        .update(messages)
        .set({ turnId })
        .where(
          and(
            eq(messages.conversationId, agent.conversationId),
            eq(messages.clientId, sentLineId(runId)),
          ),
        ),
    );

    const cause = yield* findTurnCause(
      { userId: agent.userId, agentId: agent.id, conversationId: agent.conversationId },
      { turnId, named: undefined },
    );

    const carried =
      cause.kind === TURN_CAUSE.CARRIED ? cause.origins.map((each) => each.originId) : [];

    const rows = yield* Database.use((db) =>
      db
        .select({ runId: originTable.automationRunId })
        .from(originTable)
        .where(inArray(originTable.id, carried)),
    );

    return rows.map((row) => row.runId);
  });

const toSameAgent = (automation: Automation, agentId: string) =>
  Effect.gen(function* () {
    yield* Database.use((db) =>
      db
        .update(automationTable)
        .set({ targetKind: AUTOMATION_TARGET.SAME_AGENT, targetAgentId: agentId })
        .where(eq(automationTable.id, automation.id)),
    );

    return { ...automation, targetKind: AUTOMATION_TARGET.SAME_AGENT, targetAgentId: agentId };
  });

const agentOfRun = (agentSessions: ReturnType<typeof fakeAgentSessions>, run: AutomationRun) =>
  Effect.map(
    executeAutomationRun(agentSessions.sessionsFor, run).pipe(Effect.provide(services)),
    (outcome) => (outcome?.status === AUTOMATION_RUN_STATUS.STARTED ? outcome.agentId : ""),
  );

const agentTurnFailed = (owner: string, agentId: string, failureDetail: string | null = null) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(owner, agentId);
    const { conversationId } = Option.getOrThrow(agent);
    const settledAt = new Date(yield* Clock.currentTimeMillis);

    const [turn] = yield* Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(eq(turns.conversationId, conversationId))
        .orderBy(desc(turns.queuedAt))
        .limit(1),
    );

    assert.ok(turn);
    yield* Database.use((db) =>
      db
        .update(turns)
        .set({ status: TURN_STATUS.FAILED, failure: "model", failureDetail, settledAt })
        .where(eq(turns.id, turn.id)),
    );
    yield* recordRunOutcomeAfterTurn(
      {
        userId: owner,
        conversationId,
        turnId: turn.id,
        status: TURN_STATUS.FAILED,
        failure: "model",
        failureDetail,
        ranMs: 0,
      },
      agent,
    );
  });

const runRow = (runId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ status: automationRun.status, reason: automationRun.reason })
        .from(automationRun)
        .where(eq(automationRun.id, runId)),
    ),
    ([row]) => row,
  );

const cadenceOn = (
  deployment: string | undefined,
  agentSessions: ReturnType<typeof fakeAgentSessions>,
) =>
  Effect.gen(function* () {
    vi.stubEnv("VERCEL_ENV", deployment);

    const web = yield* Layer.build(services);
    const native = yield* Layer.build(scriptedHarnessLayer(agentSessions.sessions));
    const route = Context.merge(web, native);

    const built = yield* Layer.build(automationCadenceFromEnvironment).pipe(
      Effect.provideContext(web),
    );

    const { publish, fireDue } = Context.get(built, AutomationCadence);

    return {
      publish: (...firing: Parameters<typeof publish>) =>
        publish(...firing).pipe(Effect.provideContext(route)),
      fireDue: fireDue.pipe(Effect.provideContext(route)),
    };
  });

const standingOf = (automationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [standing] = yield* db
      .select({ enabled: automationTable.enabled, nextRunAt: automationTable.nextRunAt })
      .from(automationTable)
      .where(eq(automationTable.id, automationId));

    assert.ok(standing);

    const runs = yield* db
      .select({ firing: automationRun.firing, status: automationRun.status })
      .from(automationRun)
      .where(eq(automationRun.automationId, automationId));

    return { ...standing, runs };
  });

const comesToStand = (
  automationId: string,
  expected: Effect.Success<ReturnType<typeof standingOf>>,
) =>
  Effect.flatMap(Effect.context<Database>(), (context) =>
    Effect.promise(() =>
      vi.waitFor(async () => {
        const standing = await Effect.runPromiseWith(context)(standingOf(automationId));
        expect(standing).toEqual(expected);
      }, SETTLES_WITHIN),
    ),
  );

const comesToOpen = (
  agentSessions: ReturnType<typeof fakeAgentSessions>,
  owners: readonly string[],
) =>
  Effect.promise(() =>
    vi.waitFor(() => {
      const accounts = agentSessions.opened.map(({ account }) => account);
      expect(accounts.filter((account) => owners.includes(account)).toSorted()).toEqual(
        owners.toSorted(),
      );
    }, SETTLES_WITHIN),
  );

afterEach(() => {
  vi.unstubAllEnvs();
});

it.layer(SUITE)("an automation's runs", (it) => {
  it.effect(
    "a private Manager's automation starts its agent on a private task of that Manager",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, automation, workspaceId } = yield* openAutomation();
        const manager = yield* openPrivateManager(owner, workspaceId);
        const teammate = yield* openAccount;
        yield* joinWorkspace(workspaceId, teammate);

        yield* Database.use((db) =>
          db
            .update(automationTable)
            .set({ privateManagerId: manager.id })
            .where(eq(automationTable.id, automation.id)),
        );

        const run = yield* runNow({ ...automation, privateManagerId: manager.id });
        const agentId = yield* agentOfRun(agentSessions, run);
        const started = Option.getOrThrow(yield* readAgent(owner, agentId));

        expect(started.privateManagerId).toBe(manager.id);
        expect(Option.isNone(yield* readAgent(teammate, agentId))).toBe(true);
      }),
  );

  it.effect(
    "the agent an automation hands every run to keeps a scheduled run's trail, and a member's run that starts it names no requester on it, since its later runs reuse that agent",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const standingAgentOf = (asked: boolean) =>
          Effect.gen(function* () {
            const { owner, automation } = yield* openAutomation();

            yield* Database.use((db) =>
              db
                .update(automationTable)
                .set({ targetKind: AUTOMATION_TARGET.SAME_AGENT, targetAgentId: null })
                .where(eq(automationTable.id, automation.id)),
            );

            const standing = {
              ...automation,
              targetKind: AUTOMATION_TARGET.SAME_AGENT,
              targetAgentId: null,
            };

            const run = Option.getOrThrow(
              yield* recordAutomationRun(standing, {
                dedupeKey: randomUUID(),
                firing: asked
                  ? { kind: AUTOMATION_FIRING.MANUAL }
                  : { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 0 },
                firedAt: new Date(),
              }),
            );

            if (asked) yield* memberAskedRun(owner)(run.id);
            const origins = yield* readAgentOriginsUngated(yield* agentOfRun(agentSessions, run));

            return origins.map((each) => [each.source.kind, each.requesterUserId]);
          });

        assert.deepEqual(
          [yield* standingAgentOf(false), yield* standingAgentOf(true)],
          [[[ORIGIN_KIND.AUTOMATION_RUN, null]], []],
        );
      }),
  );

  it.effect(
    "an automation that hands every run to the same agent sends that agent the run's prompt under the run's key and starts none, and a run whose agent is archived, or stands on a task its creator does not see, starts a fresh agent the automation keeps in its place, saying so",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, automation, workspaceId } = yield* openAutomation({
          guards: { ...AUTOMATION_DEFAULT_GUARDS, maxConcurrentRuns: 5 },
        });

        const first = yield* startedNow(agentSessions, automation);
        const agent = Option.getOrThrow(yield* readAgent(owner, first));
        yield* claimRuntimeSession(
          { userId: owner, conversationId: agent.conversationId },
          "wrun_same",
          new Date("2026-10-15T12:00:00Z"),
        );
        const same = yield* toSameAgent(automation, first);

        const run = yield* runNow(same);

        const outcome = yield* executeAutomationRun(agentSessions.sessionsFor, run).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(outcome, { status: AUTOMATION_RUN_STATUS.STARTED, agentId: first });
        assert.equal(agentSessions.opened.length, 1, "no second agent was started");
        assert.deepEqual(
          agentSessions.sent.map((each) => [each.sessionId, each.message.conversationId]),
          [["wrun_same", agent.conversationId]],
        );
        assert.ok(
          yield* sentLineStands(owner, agent.conversationId, sentLineId(run.id)),
          "the task stands as the creator's line under the run's key",
        );
        assert.deepEqual(
          yield* lineSenderUnder({ userId: owner, conversationId: agent.conversationId }, run.id),
          { kind: MESSAGE_SENDER.AUTOMATION, name: automation.name, automationId: automation.id },
        );
        assert.deepEqual(
          yield* runCauseOfTurnTaking(agent, run.id),
          [run.id],
          "the turn that takes the run's line comes from the run",
        );

        yield* archiveAgentCommitted(yield* memberDb(owner), first, true);
        const replacing = yield* runNow(same);
        const replaced = yield* agentOfRun(agentSessions, replacing);
        assert.notEqual(replaced, first);
        assert.equal(agentSessions.opened.length, 2, "a fresh agent was started in its place");
        assert.equal(agentSessions.sent.length, 1, "nothing was sent to the archived agent");
        assert.equal(
          Option.getOrThrow(yield* readAutomationToRun(automation.id)).targetAgentId,
          replaced,
          "the automation keeps the fresh agent",
        );

        const kept = (yield* listAutomationRuns(yield* memberDb(owner), automation.id)).find(
          (each) => each.id === replacing.id,
        );

        assert.deepEqual(
          [kept?.status, kept?.agentId, kept?.reason],
          [AUTOMATION_RUN_STATUS.STARTED, replaced, AUTOMATION_RUN_REASON.AGENT_REPLACED],
        );

        const teammate = yield* openGithubUser();
        yield* joinWorkspace(workspaceId, teammate);
        const repository = `${RELAY.owner}/${RELAY.name}`;

        const hidden = yield* createTask(teammate, {
          organizationId: workspaceId,
          name: "Billing",
          repository,
          githubAccess: GITHUB_ACCESS.TOKEN,
        });

        const theirs = yield* createAgent(teammate, {
          taskId: hidden.id,
          idempotencyKey: randomUUID(),
          model: SOL,
          effort: "low",
          repository,
          githubAccess: GITHUB_ACCESS.APP,
          descriptionSnapshot: "# Billing\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const aimed = yield* toSameAgent(automation, Option.getOrThrow(theirs).agent.id);
        const unseen = yield* agentOfRun(agentSessions, yield* runNow(aimed));
        assert.notEqual(unseen, Option.getOrThrow(theirs).agent.id);
        assert.equal(agentSessions.opened.length, 3, "a fresh agent was started in its stead");
        assert.equal(
          agentSessions.sent.length,
          1,
          "nothing was sent to the agent its creator does not see",
        );
      }),
  );

  it.effect(
    "a GitHub event's run handed to an agent in no repository, as a Manager is, is sent to that agent rather than skipped",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, automation, workspaceId } = yield* openAutomation();

        const made = yield* createAgent(owner, {
          taskId: null,
          workspaceId,
          idempotencyKey: randomUUID(),
          model: SOL,
          effort: "low",
          repository: null,
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          kind: AGENT_KIND.MANAGER,
        });

        const manager = Option.getOrThrow(made).agent;
        yield* claimRuntimeSession(
          { userId: owner, conversationId: manager.conversationId },
          "wrun_manager",
          new Date("2026-10-15T12:00:00Z"),
        );
        const aimed = yield* toSameAgent(automation, manager.id);

        const run = Option.getOrThrow(
          yield* recordAutomationRun(aimed, {
            dedupeKey: randomUUID(),
            firing: {
              kind: AUTOMATION_FIRING.GITHUB,
              event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
              repository: `${RELAY.owner}/${RELAY.name}`,
              number: 7,
            },
            firedAt: new Date(),
          }),
        );

        const outcome = yield* executeAutomationRun(agentSessions.sessionsFor, run).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(outcome, { status: AUTOMATION_RUN_STATUS.STARTED, agentId: manager.id });
        assert.deepEqual(
          agentSessions.sent.map((each) => each.sessionId),
          ["wrun_manager"],
        );

        const said = JSON.stringify(agentSessions.sent.map((each) => each.message.message));
        expect(said).toContain("in your chat with `chat_send`");
        expect(said).not.toContain("post a thread");
      }),
  );

  it.effect.each(["left its workspace", "deleted their account"])(
    "a run of an automation whose creator %s fails as creator-left and starts nothing, and the automation is turned off",
    (gone) =>
      Effect.gen(function* () {
        const { owner, automation, workspaceId } = yield* openAutomation();
        const agentSessions = fakeAgentSessions();
        yield* leaveWorkspace(workspaceId, owner);

        if (gone === "deleted their account") {
          yield* Database.use((db) =>
            db
              .update(automationTable)
              .set({ userId: null })
              .where(eq(automationTable.id, automation.id)),
          );
        }

        const outcome = yield* executeAutomationRun(
          agentSessions.sessionsFor,
          yield* runNow(automation),
        ).pipe(Effect.provide(services));

        assert.deepEqual(outcome, {
          status: AUTOMATION_RUN_STATUS.FAILED,
          reason: AUTOMATION_RUN_REASON.CREATOR_LEFT,
        });
        assert.deepEqual(agentSessions.opened, []);

        const [row] = yield* Database.use((db) =>
          db
            .select({ enabled: automationTable.enabled })
            .from(automationTable)
            .where(eq(automationTable.id, automation.id)),
        );

        assert.equal(row?.enabled, false);
      }),
  );

  it.effect(
    "a run of a private Manager's automation whose creator was removed from it fails as manager-unreachable and starts nothing, and three in a row turn it off",
    () =>
      Effect.gen(function* () {
        const { automation, workspaceId } = yield* openAutomation();
        const other = yield* openAccount;
        yield* joinWorkspace(workspaceId, other);
        const manager = yield* openPrivateManager(other, workspaceId);

        yield* Database.use((db) =>
          db
            .update(automationTable)
            .set({ privateManagerId: manager.id })
            .where(eq(automationTable.id, automation.id)),
        );

        const agentSessions = fakeAgentSessions();

        for (const _run of [1, 2, 3]) {
          const outcome = yield* executeAutomationRun(
            agentSessions.sessionsFor,
            yield* runNow({ ...automation, privateManagerId: manager.id }),
          ).pipe(Effect.provide(services));

          expect(outcome).toEqual({
            status: AUTOMATION_RUN_STATUS.FAILED,
            reason: AUTOMATION_RUN_REASON.MANAGER_UNREACHABLE,
          });
        }

        expect(agentSessions.opened).toEqual([]);

        const rows = yield* Database.use((db) =>
          db
            .select({ enabled: automationTable.enabled })
            .from(automationTable)
            .where(eq(automationTable.id, automation.id)),
        );

        expect(rows).toEqual([{ enabled: false }]);
      }),
  );

  it.effect(
    "a run's agent archived as its run finishes has its sandbox released by the next sweep, while a member's own agent used as long ago keeps its sandbox",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, automation, now } = yield* openAutomation({ archiveSuccessful: true });
        const runAgentId = yield* startedNow(agentSessions, automation);
        const runAgent = Option.getOrThrow(yield* readAgent(owner, runAgentId));
        const repository = `${RELAY.owner}/${RELAY.name}`;
        const task = yield* startTask(owner, { name: "Billing", repository });

        const own = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: SOL,
          effort: "low",
          repository,
          githubAccess: GITHUB_ACCESS.APP,
          descriptionSnapshot: "# Billing\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const usedAt = new Date(now);
        const use = { at: usedAt, writtenBefore: usedAt };
        yield* recordAgentSandboxOpen(runAgentId, { ...use, sandboxName: "run-sandbox" });

        yield* recordAgentSandboxOpen(Option.getOrThrow(own).agent.id, {
          ...use,
          sandboxName: "own-sandbox",
        });

        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ status: TURN_STATUS.SETTLED, settledAt: usedAt })
            .where(eq(turns.conversationId, runAgent.conversationId)),
        );

        yield* reconsiderRunArchive(runAgentId);
        assert.notEqual(Option.getOrThrow(yield* readAgent(owner, runAgentId)).archivedAt, null);
        yield* releaseUnusedSandboxes(now);

        const stateOf = (sandboxName: string) =>
          Effect.map(agentSandboxRelease(sandboxName), (row) => Option.getOrThrow(row).state);

        assert.deepEqual(
          [yield* stateOf("run-sandbox"), yield* stateOf("own-sandbox")],
          [AGENT_SANDBOX_STATE.RELEASED, AGENT_SANDBOX_STATE.LIVE],
        );
      }),
  );

  it.effect(
    "a member's agent archived an hour ago has its sandbox released by the sweep, while one archived since or unarchived keeps its sandbox",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openAutomation();
        const usedAt = new Date(yield* Clock.currentTimeMillis);

        const openedAgent = (sandboxName: string) =>
          Effect.gen(function* () {
            const made = yield* createAgent(owner, {
              taskId: null,
              workspaceId,
              idempotencyKey: randomUUID(),
              model: SOL,
              effort: "low",
              repository: null,
              descriptionSnapshot: null,
              prompt: null,
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            });

            const agentId = Option.getOrThrow(made).agent.id;

            yield* recordAgentSandboxOpen(agentId, {
              sandboxName,
              at: usedAt,
              writtenBefore: usedAt,
            });

            return agentId;
          });

        const archivedLong = yield* openedAgent("archived-long-sandbox");
        const archivedSince = yield* openedAgent("archived-since-sandbox");
        const unarchived = yield* openedAgent("unarchived-sandbox");

        yield* archiveAgentCommitted(yield* memberDb(owner), archivedLong, true);
        yield* archiveAgentCommitted(yield* memberDb(owner), unarchived, true);
        yield* archiveAgentCommitted(yield* memberDb(owner), unarchived, false);
        yield* TestClock.adjust("59 minutes");
        yield* archiveAgentCommitted(yield* memberDb(owner), archivedSince, true);
        yield* TestClock.adjust("1 minute");
        yield* releaseUnusedSandboxes(yield* Clock.currentTimeMillis);

        const stateOf = (sandboxName: string) =>
          Effect.map(agentSandboxRelease(sandboxName), (row) => Option.getOrThrow(row).state);

        assert.deepEqual(
          [
            yield* stateOf("archived-long-sandbox"),
            yield* stateOf("archived-since-sandbox"),
            yield* stateOf("unarchived-sandbox"),
          ],
          [AGENT_SANDBOX_STATE.RELEASED, AGENT_SANDBOX_STATE.LIVE, AGENT_SANDBOX_STATE.LIVE],
        );
      }),
  );
  it.effect(
    "a run's agent whose first launch still boots past the starting grace is neither archived nor settles its run's archive",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, automation, now } = yield* openAutomation({ archiveSuccessful: true });
        const runAgentId = yield* startedNow(agentSessions, automation);
        const runAgent = Option.getOrThrow(yield* readAgent(owner, runAgentId));

        yield* Database.use((db) =>
          db.delete(turns).where(eq(turns.conversationId, runAgent.conversationId)),
        );
        yield* Database.use((db) =>
          db
            .insert(agentBootTable)
            .values({
              agentId: runAgentId,
              phase: BOOT_PHASE.STARTING,
              phaseAt: new Date(now),
              deadlineAt: new Date(now + 60_000),
            })
            .onConflictDoUpdate({
              target: agentBootTable.agentId,
              set: { phase: BOOT_PHASE.STARTING },
            }),
        );
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ createdAt: new Date(now - STARTING_GRACE_MILLIS - 60_000) })
            .where(eq(agentTable.id, runAgentId)),
        );

        yield* reconsiderRunArchive(runAgentId);

        const [run] = yield* Database.use((db) =>
          db
            .select({ archiveSettledAt: automationRun.archiveSettledAt })
            .from(automationRun)
            .where(eq(automationRun.agentId, runAgentId)),
        );

        assert.equal(Option.getOrThrow(yield* readAgent(owner, runAgentId)).archivedAt, null);
        assert.equal(run?.archiveSettledAt, null);
      }),
  );
  it.effect(
    "a run whose agent's every turn failed is marked failed and retried once, and three such runs in a row pause the automation for failures",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, automation } = yield* openAutomation();

        const failedThroughRetry = Effect.gen(function* () {
          const run = Option.getOrThrow(
            yield* recordAutomationRun(automation, {
              dedupeKey: randomUUID(),
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              firedAt: new Date(yield* Clock.currentTimeMillis),
            }),
          );

          const agentId = yield* agentOfRun(agentSessions, run);
          yield* agentTurnFailed(owner, agentId);

          const retry = Option.getOrThrow(
            yield* automationRunToAct(automation.id, JSON.stringify(["retry", run.id])),
          );

          const retryAgentId = yield* agentOfRun(agentSessions, retry);
          yield* agentTurnFailed(owner, retryAgentId);

          return [yield* runRow(run.id), yield* runRow(retry.id)];
        });

        const failed = {
          status: AUTOMATION_RUN_STATUS.FAILED,
          reason: AUTOMATION_RUN_REASON.MODEL,
        };

        assert.deepEqual(yield* failedThroughRetry, [failed, failed]);
        yield* failedThroughRetry;

        const pausedOf = Effect.map(
          Database.use((db) =>
            db
              .select({ enabled: automationTable.enabled, pausedFor: automationTable.pausedFor })
              .from(automationTable)
              .where(eq(automationTable.id, automation.id)),
          ),
          ([row]) => row,
        );

        assert.deepEqual(yield* pausedOf, { enabled: true, pausedFor: null });
        yield* failedThroughRetry;
        assert.deepEqual(yield* pausedOf, {
          enabled: false,
          pausedFor: AUTOMATION_PAUSED_REASON.FAILURES,
        });
      }),
  );

  it.effect(
    "a run refused because no usable plan or key is connected fails as a missing credential and is not retried, whether the hand-over or the started turn is refused",
    () =>
      Effect.gen(function* () {
        const unretried = {
          run: {
            status: AUTOMATION_RUN_STATUS.FAILED,
            reason: AUTOMATION_RUN_REASON.CREDENTIAL_MISSING,
          },
          retried: false,
        };

        const standingOf = (automation: Automation, run: AutomationRun) =>
          Effect.gen(function* () {
            const retry = yield* automationRunToAct(
              automation.id,
              JSON.stringify(["retry", run.id]),
            );

            return { run: yield* runRow(run.id), retried: Option.isSome(retry) };
          });

        const firedAt = new Date(yield* Clock.currentTimeMillis);

        const refusals = [
          {
            refusal: { planRefusal: PLAN_REFUSAL.NONE },
            detail: HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.NONE],
          },
          {
            refusal: { planRefusal: PLAN_REFUSAL.SIGNED_OUT },
            detail: HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.SIGNED_OUT],
          },
          {
            refusal: { keyRefusal: KEY_REFUSAL.UNREADABLE },
            detail: HANDOVER_REFUSAL.KEY[KEY_REFUSAL.UNREADABLE],
          },
        ];

        for (const { refusal, detail } of refusals) {
          let refusing: CredentialRefusal | undefined;
          const agentSessions = fakeAgentSessions({ refusing: () => refusing });
          const { owner, automation } = yield* openAutomation();

          const started = yield* runNow(automation, firedAt);
          const agentId = yield* agentOfRun(agentSessions, started);
          yield* agentTurnFailed(owner, agentId, detail);
          expect(yield* standingOf(automation, started)).toEqual(unretried);

          refusing = refusal;
          const steered = yield* runNow(yield* toSameAgent(automation, agentId), firedAt);
          yield* agentOfRun(agentSessions, steered);
          expect(yield* standingOf(automation, steered)).toEqual(unretried);
        }
      }),
  );

  it.effect(
    "off Vercel, a due schedule fires once and moves to its next time, a one-time schedule fires and pauses, and a schedule paused or not yet due stays put",
    () =>
      Effect.gen(function* () {
        const dueAt = Date.parse("2026-12-14T09:00:00Z");
        const later = new Date(dueAt + 60_000);
        yield* TestClock.setTime(dueAt);
        const agentSessions = fakeAgentSessions();
        const cadence = yield* cadenceOn(undefined, agentSessions);

        const booked = (changes: Partial<typeof automationTable.$inferInsert>) =>
          Effect.gen(function* () {
            const { owner, automation } = yield* openAutomation();
            yield* Database.use((db) =>
              db
                .update(automationTable)
                .set({ nextRunAt: new Date(dueAt), ...changes })
                .where(eq(automationTable.id, automation.id)),
            );

            return { owner, id: automation.id };
          });

        const daily = yield* booked({});

        const once = yield* booked({
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            at: "2026-12-14T09:00",
            timezone: "UTC",
          },
        });

        const paused = yield* booked({ enabled: false });
        const early = yield* booked({ nextRunAt: later });

        expect(yield* cadence.fireDue).toBeGreaterThanOrEqual(2);
        expect(yield* cadence.fireDue).toBe(0);

        const runs = [
          {
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt },
            status: AUTOMATION_RUN_STATUS.STARTED,
          },
        ];

        yield* comesToStand(daily.id, {
          enabled: true,
          nextRunAt: new Date("2026-12-15T09:00:00Z"),
          runs,
        });
        yield* comesToStand(once.id, { enabled: false, nextRunAt: null, runs });
        yield* comesToOpen(agentSessions, [daily.owner, once.owner]);

        expect(yield* standingOf(paused.id)).toEqual({
          enabled: false,
          nextRunAt: new Date(dueAt),
          runs: [],
        });
        expect(yield* standingOf(early.id)).toEqual({ enabled: true, nextRunAt: later, runs: [] });
      }),
  );

  it.effect(
    "off Vercel, a published firing starts its agent once its delay has passed, and on a Preview it is recorded but never run",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const fired = yield* openAutomation();
        const previewed = yield* openAutomation();
        const firing = { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 2 } as const;

        const webhookOf = ({ id }: Automation) => ({
          automationId: id,
          dedupeKey: randomUUID(),
          firing,
          firedAt: 0,
          payload: "{}",
        });

        const preview = yield* cadenceOn("preview", agentSessions);
        yield* preview.publish(webhookOf(previewed.automation));
        expect(yield* preview.fireDue).toBe(0);

        const cadence = yield* cadenceOn(undefined, agentSessions);
        yield* cadence.publish(webhookOf(fired.automation), Duration.minutes(5));
        yield* TestClock.adjust(Duration.minutes(4));
        expect((yield* standingOf(fired.automation.id)).runs).toEqual([]);

        yield* TestClock.adjust(Duration.minutes(1));
        yield* comesToOpen(agentSessions, [fired.owner]);

        expect((yield* standingOf(fired.automation.id)).runs).toEqual([
          { firing, status: AUTOMATION_RUN_STATUS.STARTED },
        ]);
        expect((yield* standingOf(previewed.automation.id)).runs).toEqual([
          { firing, status: AUTOMATION_RUN_STATUS.QUEUED },
        ]);
      }),
  );
});
