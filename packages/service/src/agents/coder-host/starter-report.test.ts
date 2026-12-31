import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { agentBootOf, failAgentBoot } from "@repo/database/models/agent-boot-store";
import {
  type Agent,
  createAgent,
  readAgentOfConversation,
} from "@repo/database/models/agent-store";
import { bookAgentWakeup } from "@repo/database/models/agent-wakeups";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { releaseWaitedTurn } from "@repo/database/models/turn-state";
import {
  type SettledAgentTurn,
  SettledTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { messages, turns } from "@repo/database/schemas/storage";
import { task as taskRow } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openChiefOfStaff,
  openWorkspace,
  setPrimaryRepository,
} from "@repo/database/testing";
import { BOOT_FAILURE, BOOT_PHASE, BOOT_STEP } from "@repo/features/agent-boot";
import { AGENT_KIND, AGENT_PAYER } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { RUN_STATUS, TURN_FAILURE } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";

import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq, sql } from "drizzle-orm";
import { Clock, DateTime, Duration, Effect, ErrorReporter, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { endedAt } from "../../testing/agent-turns.js";
import { githubReaching } from "../../testing/github-app-fake.js";
import { scriptedHarnessLayer } from "../../testing/native-harness-fake.js";
import { recordingSessions } from "../../testing/recording-sessions.js";
import {
  MACHINE_UP,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { bootAskedAgain, bootFailureReported, startBoot } from "./boot.js";
import { pausedTurnListener } from "./paused-turns.js";
import { agentBootChecks } from "./reconcile.js";
import { reportToStarter } from "./starter-report.js";
import { hostAwayDetail } from "./status.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const T0 = new Date("2026-10-28T12:00:00Z").getTime();

const REPORT = "Opened the pull request; the checks are green and auto-merge is armed.";

const openStarted = () =>
  Effect.gen(function* () {
    const db = yield* Database;
    const member = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });
    const organizationId = yield* openWorkspace(member);
    yield* connectAgentApiKeys(member);
    const task = yield* createTask(member, { organizationId });
    const start = { taskId: task.id, descriptionSnapshot: null, repository: null };

    const choice = {
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.API_KEY,
    };

    const starter = Option.getOrThrow(
      yield* createAgent(member, {
        ...start,
        prompt: "Orchestrate the rollout.",
        idempotencyKey: randomUUID(),
        ...choice,
      }),
    ).agent;

    const agent = Option.getOrThrow(
      yield* createAgent(member, {
        ...start,
        prompt: "Record the starter.",
        title: "Record the starter",
        idempotencyKey: randomUUID(),
        startedByAgentId: starter.id,
        ...choice,
      }),
    ).agent;

    const sessionId = `wrun_${randomUUID()}`;
    yield* claimRuntimeSession(
      { userId: member, conversationId: starter.conversationId },
      sessionId,
      new Date(T0 - 60_000),
    );

    return { member, starter, agent, sessionId };
  });

const openStartedByChiefOfStaff = () =>
  Effect.gen(function* () {
    const db = yield* Database;
    const member = `user-${randomUUID()}`;
    const teammate = `user-${randomUUID()}`;
    yield* db.insert(user).values([
      { id: member, name: "Test User", email: `${member}@app.test` },
      { id: teammate, name: "Teammate", email: `${teammate}@app.test` },
    ]);
    const organizationId = yield* openWorkspace(member);
    yield* joinWorkspace(organizationId, teammate);
    yield* connectAgentApiKeys(member);
    yield* connectAgentApiKeys(teammate);
    const chief = yield* openChiefOfStaff(member, organizationId);
    const task = yield* createTask(teammate, { organizationId });

    const agent = Option.getOrThrow(
      yield* createAgent(teammate, {
        taskId: task.id,
        descriptionSnapshot: null,
        repository: null,
        prompt: "Record the starter.",
        title: "Record the starter",
        idempotencyKey: randomUUID(),
        startedByAgentId: chief.id,
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        payer: AGENT_PAYER.API_KEY,
      }),
    ).agent;

    const chiefSession = `wrun_${randomUUID()}`;
    yield* claimRuntimeSession(
      { userId: member, conversationId: chief.conversationId },
      chiefSession,
      new Date(T0 - 60_000),
    );

    return { teammate, chiefSession, agent };
  });

const reporting = (agentSessions: ReturnType<typeof recordingSessions>) =>
  Layer.succeed(SettledTurnListener, {
    heard: (turn) =>
      Effect.flatMap(readAgentOfConversation(turn.userId, turn.conversationId), (agent) =>
        reportToStarter(agentSessions.sessionsFor, turn, agent),
      ).pipe(
        Effect.orDie,
        Effect.provide(Layer.merge(githubReaching([]).layer, memorySandbox().layer)),
      ),
  });

const MODEL_REFUSED =
  "The 'gpt-5.1-codex' model is not supported when using Codex with a ChatGPT account.; modelNotFound";

const said = (agentSessions: ReturnType<typeof recordingSessions>) =>
  agentSessions.sent.map((each) => JSON.stringify(each.message.message)).join("\n");

it.layer(SUITE)("a started agent's final message handed to its starter", (it) => {
  it.effect("a failed turn's notice carries the provider's reason, its credentials redacted", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { agent } = yield* openStarted();
      const key = "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789";

      yield* endedAt(
        agent,
        RUN_STATUS.FAILED,
        T0,
        undefined,
        TURN_FAILURE.MODEL,
        `${MODEL_REFUSED}; sent with ${key}`,
      ).pipe(Effect.provide(reporting(agentSessions)));

      const notice = said(agentSessions);
      assert.ok(notice.includes(MODEL_REFUSED), notice);
      assert.ok(!notice.includes(key), notice);
    }),
  );

  it.effect("a turn whose Mac went away tells its starter which Mac", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { agent } = yield* openStarted();
      const detail = hostAwayDetail("Studio");

      yield* endedAt(
        agent,
        RUN_STATUS.FAILED,
        T0,
        undefined,
        TURN_FAILURE.MACHINE_AWAY,
        detail,
      ).pipe(Effect.provide(reporting(agentSessions)));

      const notice = said(agentSessions);
      assert.ok(notice.includes(detail), notice);
    }),
  );

  it.effect("a lost runner's stderr never reaches its starter", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { agent } = yield* openStarted();
      const printed = "PASSWORD=hunter2";

      yield* endedAt(
        agent,
        RUN_STATUS.FAILED,
        T0,
        undefined,
        TURN_FAILURE.RUNNER_LOST,
        `runner exited 1: ${printed}`,
      ).pipe(Effect.provide(reporting(agentSessions)));

      const notice = said(agentSessions);
      assert.ok(notice.includes("failed its turn"), notice);
      assert.ok(!notice.includes("hunter2"), notice);
    }),
  );

  it.effect("a quiet finish wakes the starter, unless the agent booked a wakeup", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { agent } = yield* openStarted();

      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, T0, REPORT).pipe(
        Effect.provide(reporting(agentSessions)),
      );

      const notice = said(agentSessions);
      assert.ok(notice.includes("finished its turn"), notice);
      assert.ok(notice.includes(REPORT), notice);

      yield* bookAgentWakeup(agent.id, { at: new Date(T0 + 600_000), prompt: "Read the checks." });
      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, T0 + 1_000, REPORT).pipe(
        Effect.provide(reporting(agentSessions)),
      );

      assert.equal(agentSessions.sent.length, 1);
    }),
  );

  it.effect("a finish whose stored message does not read still wakes the starter, saying so", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { agent } = yield* openStarted();
      const db = yield* Database;

      const garbled = Layer.effect(
        SettledTurnListener,
        Effect.map(SettledTurnListener, (listener) => ({
          heard: (turn: SettledAgentTurn) =>
            db
              .update(messages)
              .set({ parts: sql`'[{"type":"text"}]'::jsonb` })
              .where(eq(messages.conversationId, agent.conversationId))
              .pipe(Effect.orDie, Effect.andThen(listener.heard(turn))),
        })),
      ).pipe(Layer.provide(reporting(agentSessions)));

      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, T0, REPORT).pipe(Effect.provide(garbled));

      const notice = said(agentSessions);
      expect(notice).toContain("finished its turn");
      expect(notice).toContain("(it could not be read)");
    }),
  );

  it.effect("a private Chief of Staff hears from the agent it started for a teammate", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { chiefSession, agent } = yield* openStartedByChiefOfStaff();

      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, T0, REPORT).pipe(
        Effect.provide(reporting(agentSessions)),
      );

      expect(agentSessions.sent.map((each) => each.sessionId)).toEqual([chiefSession]);
      expect(said(agentSessions)).toContain(REPORT);
    }),
  );

  it.effect("nothing is handed to a starter whose owner cannot read the agent's repository", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { agent } = yield* openStartedByChiefOfStaff();
      const db = yield* Database;
      yield* db
        .update(agentTable)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN })
        .where(eq(agentTable.id, agent.id));
      yield* setPrimaryRepository(agent.id, "acme/private");

      yield* endedAt(agent, RUN_STATUS.FAILED, T0, REPORT).pipe(
        Effect.provide(reporting(agentSessions)),
      );

      expect(agentSessions.sent).toEqual([]);
    }),
  );

  it.effect("nothing is handed to a starter that stands in another workspace", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { member, starter, agent } = yield* openStarted();
      const elsewhere = yield* openWorkspace(member);
      const db = yield* Database;
      yield* db
        .update(agentTable)
        .set({ organizationId: elsewhere })
        .where(eq(agentTable.id, starter.id));

      yield* endedAt(agent, RUN_STATUS.FAILED, T0, REPORT).pipe(
        Effect.provide(reporting(agentSessions)),
      );

      assert.deepEqual(agentSessions.sent, []);
    }),
  );
});

const RESETS_AT = new Date(T0 + 3 * 60 * 60_000);

const LATER_RESET = new Date(T0 + 8 * 60 * 60_000);

const pauseReporting = (agentSessions: ReturnType<typeof recordingSessions>) =>
  Layer.merge(
    pausedTurnListener.pipe(
      Layer.provide(Layer.mergeAll(githubReaching([]).layer, memorySandbox().layer, noNetwork)),
    ),
    scriptedHarnessLayer(() => agentSessions.sessions),
  );

const targetOf = (agent: Agent) => ({
  userId: agent.userId,
  conversationId: agent.conversationId,
});

const turnRunningOn = (agent: Agent) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* (yield* Database).insert(turns).values({
      id,
      ...targetOf(agent),
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.RUNNING,
      queuedAt: new Date(T0),
      startedAt: new Date(T0),
    });

    return id;
  });

const heldUntil = (agent: Agent, turnId: string, until: Date) =>
  Effect.flatMap(storeWriter({ tools: CODER_TOOL_SET }), (writer) =>
    writer.holdTurn(targetOf(agent), { turnId, until }),
  );

it.layer(SUITE)("a started agent's pause at its usage limit handed to its starter", (it) => {
  it.effect("names the agent, its model, and when it resumes, once for each limit it meets", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(T0);
      const agentSessions = recordingSessions();
      const { agent, sessionId } = yield* openStarted();
      const hearing = Effect.provide(pauseReporting(agentSessions));
      const turnId = yield* turnRunningOn(agent);

      yield* heldUntil(agent, turnId, RESETS_AT).pipe(hearing);
      yield* heldUntil(agent, turnId, RESETS_AT).pipe(hearing);

      const notice = said(agentSessions);
      expect(agentSessions.sent.map((each) => each.sessionId)).toEqual([sessionId]);
      expect(notice).toContain(agent.id);
      expect(notice).toContain("anthropic/claude-opus-5.5");
      expect(notice).toContain(RESETS_AT.toISOString());

      yield* releaseWaitedTurn(turnId, RESETS_AT, true);
      yield* heldUntil(agent, turnId, RESETS_AT).pipe(hearing);
      expect(agentSessions.sent).toHaveLength(1);

      yield* releaseWaitedTurn(turnId, RESETS_AT, true);
      yield* heldUntil(agent, turnId, LATER_RESET).pipe(hearing);
      expect(agentSessions.sent).toHaveLength(2);

      const next = yield* turnRunningOn(agent);
      yield* heldUntil(agent, next, LATER_RESET).pipe(hearing);
      expect(agentSessions.sent).toHaveLength(3);
    }),
  );

  it.effect("wakes the starter for one turn when several agents pause together", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(T0);
      const agentSessions = recordingSessions();
      const { member, starter, agent } = yield* openStarted();

      const second = Option.getOrThrow(
        yield* createAgent(member, {
          taskId: agent.taskId ?? "",
          descriptionSnapshot: null,
          repository: null,
          prompt: "Second.",
          idempotencyKey: randomUUID(),
          startedByAgentId: starter.id,
          model: agent.model,
          effort: "high",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.API_KEY,
        }),
      ).agent;

      yield* Effect.forEach(
        [agent, second],
        (each) =>
          Effect.flatMap(turnRunningOn(each), (turnId) => heldUntil(each, turnId, RESETS_AT)),
        { discard: true },
      ).pipe(Effect.provide(pauseReporting(agentSessions)));

      const woken = yield* (yield* Database)
        .select({ id: turns.id })
        .from(turns)
        .where(eq(turns.conversationId, starter.conversationId));

      expect(said(agentSessions)).toContain(agent.id);
      expect(said(agentSessions)).toContain(second.id);
      expect(woken).toHaveLength(1);
    }),
  );

  it.effect(
    "a Manager's pause reaches its owner's Chief of Staff once, whoever started it, and no teammate's",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(T0);
        const agentSessions = recordingSessions();
        const hearing = Effect.provide(pauseReporting(agentSessions));
        const { member, starter, agent, sessionId } = yield* openStarted();
        const workspaceId = agent.organizationId ?? "";
        const teammate = `user-${randomUUID()}`;
        yield* (yield* Database)
          .insert(user)
          .values({ id: teammate, name: "Teammate", email: `${teammate}@app.test` });
        yield* joinWorkspace(workspaceId, teammate);
        yield* connectAgentApiKeys(teammate);
        const chief = yield* openChiefOfStaff(member, workspaceId);
        const teammatesChief = yield* openChiefOfStaff(teammate, workspaceId);
        const chiefSession = `wrun_${randomUUID()}`;
        const before = new Date(T0 - 60_000);
        yield* claimRuntimeSession(targetOf(chief), chiefSession, before);
        yield* claimRuntimeSession(targetOf(teammatesChief), `wrun_${randomUUID()}`, before);

        const managerStartedBy = (startedByAgentId: string | undefined) =>
          Effect.map(
            createAgent(member, {
              taskId: null,
              workspaceId,
              descriptionSnapshot: null,
              repository: null,
              prompt: null,
              title: "Growth",
              kind: AGENT_KIND.MANAGER,
              idempotencyKey: randomUUID(),
              ...(startedByAgentId === undefined ? undefined : { startedByAgentId }),
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              payer: AGENT_PAYER.API_KEY,
            }),
            (made) => Option.getOrThrow(made).agent,
          );

        const linesSent = () =>
          new Map(
            agentSessions.sent.map(({ message, sessionId: session }) => [
              `${message.lineId}:${session}`,
              session,
            ]),
          );

        const toldOfPause = (paused: Agent) =>
          Effect.gen(function* () {
            const sentBefore = linesSent();
            const turnId = yield* turnRunningOn(paused);
            yield* heldUntil(paused, turnId, RESETS_AT).pipe(hearing);
            yield* releaseWaitedTurn(turnId, RESETS_AT, true);
            yield* heldUntil(paused, turnId, RESETS_AT).pipe(hearing);

            return [...linesSent()].flatMap(([line, session]) =>
              sentBefore.has(line) ? [] : [session],
            );
          });

        const manager = yield* managerStartedBy(undefined);
        expect(yield* toldOfPause(manager)).toEqual([chiefSession]);
        const notice = said(agentSessions);
        expect(notice).toContain(manager.id);
        expect(notice).toContain("a Manager of the member you serve");
        expect(notice).toContain("anthropic/claude-opus-5.5");
        expect(notice).toContain(RESETS_AT.toISOString());

        expect(yield* toldOfPause(yield* managerStartedBy(chief.id))).toEqual([chiefSession]);
        expect(yield* toldOfPause(chief)).toEqual([]);

        const startedByAgent = yield* managerStartedBy(starter.id);
        const turnId = yield* turnRunningOn(startedByAgent);
        const refused: string[] = [];

        const starterUnreachable = {
          ...agentSessions,
          sessions: {
            ...agentSessions.sessions,
            send: (session: string, message: SessionMessage) =>
              session === sessionId
                ? Effect.suspend(() => {
                    refused.push(session);

                    return Effect.die(new Error("the starter cannot be reached"));
                  })
                : agentSessions.sessions.send(session, message),
          },
        };

        yield* heldUntil(startedByAgent, turnId, RESETS_AT).pipe(
          Effect.provide(pauseReporting(starterUnreachable)),
        );
        expect(refused).toEqual([sessionId]);
        expect(agentSessions.sent.at(-1)?.sessionId).toBe(chiefSession);
        expect(said(agentSessions)).toContain(startedByAgent.id);

        expect(yield* toldOfPause(agent)).not.toContain(chiefSession);
      }),
  );

  it.effect("says nothing for a device that is offline, or to a starter whose task is done", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(T0);
      const agentSessions = recordingSessions();
      const hearing = Effect.provide(pauseReporting(agentSessions));
      const { agent } = yield* openStarted();
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      yield* writer.enqueueTurn(targetOf(agent), {
        turnId: randomUUID(),
        origin: TURN_ORIGIN.TYPED,
        runtimeTurnId: "t0",
      });
      yield* writer.holdQueuedTurnsForDevice(targetOf(agent)).pipe(hearing);

      const done = yield* openStarted();
      yield* (yield* Database)
        .update(taskRow)
        .set({ status: TASK_STATUS.DONE })
        .where(eq(taskRow.id, done.starter.taskId ?? ""));
      const turnId = yield* turnRunningOn(done.agent);
      yield* heldUntil(done.agent, turnId, RESETS_AT).pipe(hearing);

      expect(agentSessions.sent).toEqual([]);
    }),
  );
});

it.layer(SUITE)("a started agent's failed boot handed to its starter", (it) => {
  it.effect("a first launch that fails to boot tells its starter why", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { member, agent } = yield* openStarted();

      const failing = {
        ...agentSessions.sessions,
        boot: () =>
          Effect.succeed({
            outcome: SESSION_SEND_OUTCOME.ACCEPTED,
            sessionId: `wrun_${randomUUID()}`,
            up: Effect.succeed(BOOT_FAILURE.CHECKOUT_FAILED),
          } as const),
      };

      yield* startBoot(failing, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Record the starter.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId: member } },
      }).pipe(Effect.provide(githubReaching([]).layer));

      const notice = said(agentSessions);
      expect(agentSessions.sent).toHaveLength(1);
      expect(notice).toContain("failed to boot");
      expect(notice).toContain("the repository couldn't be checked out");
      expect(notice).toContain(agent.id);
    }),
  );

  it.effect.each([
    { name: "a sandbox that didn't open", failure: BOOT_FAILURE.MACHINE_UNAVAILABLE, boots: 2 },
    { name: "a missed deadline", failure: BOOT_FAILURE.NO_RESPONSE, boots: 1 },
    { name: "a sandbox refusal", failure: BOOT_FAILURE.SANDBOX_REFUSED, boots: 1 },
  ])(
    "a first launch failed by $name boots $boots times before its starter hears once",
    ({ failure, boots }) =>
      Effect.gen(function* () {
        const agentSessions = recordingSessions();
        const { member, agent } = yield* openStarted();
        let booted = 0;

        const failing = {
          ...agentSessions.sessions,
          boot: () =>
            Effect.sync(() => {
              booted += 1;

              return {
                outcome: SESSION_SEND_OUTCOME.ACCEPTED,
                sessionId: `wrun_${randomUUID()}`,
                up: Effect.succeed(failure),
              } as const;
            }),
        };

        yield* startBoot(failing, agent, {
          id: randomUUID(),
          sendKey: randomUUID(),
          text: "Record the starter.",
          attachments: [],
          line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId: member } },
        }).pipe(Effect.provide(githubReaching([]).layer));

        expect(booted).toBe(boots);
        expect(agentSessions.sent).toHaveLength(1);
        expect(said(agentSessions)).toContain("failed to boot");
      }),
  );

  it.effect("a boot whose host is still downloading its image waits and asks again", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { member, agent } = yield* openStarted();
      const downloads = 30;
      let booted = 0;

      const sessions = {
        ...agentSessions.sessions,
        boot: () =>
          Effect.sync(() => {
            booted += 1;

            return {
              outcome: SESSION_SEND_OUTCOME.ACCEPTED,
              sessionId: `wrun_${randomUUID()}`,
              up: Effect.succeed(
                booted > downloads ? MACHINE_UP.AWAITS_HOST : MACHINE_UP.AWAITS_IMAGE,
              ),
            } as const;
          }),
      };

      const sessionsFor = () => Effect.succeed(sessions);

      const checks = agentBootChecks(
        (failed, boot) => bootFailureReported(failed, boot, sessionsFor),
        (waiting, attempt) => bootAskedAgain(waiting, attempt, sessionsFor),
      );

      yield* TestClock.setTime(agent.createdAt.getTime());
      yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Record the starter.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId: member } },
      }).pipe(Effect.provide(githubReaching([]).layer));

      for (let minute = 1; minute <= downloads; minute += 1) {
        expect(Option.getOrThrow(yield* agentBootOf(agent.id))).toMatchObject({
          phase: BOOT_PHASE.STARTING,
          step: BOOT_STEP.IMAGE,
          phaseAt: agent.createdAt,
        });
        yield* TestClock.adjust(Duration.minutes(1));
        yield* checks
          .handle(agent.id, yield* Clock.currentTimeMillis)
          .pipe(Effect.provide(githubReaching([]).layer));
      }

      expect(booted).toBe(downloads + 1);
      expect(Option.getOrThrow(yield* agentBootOf(agent.id)).phase).toBe(BOOT_PHASE.STARTING);
      expect(agentSessions.sent).toEqual([]);
    }),
  );

  it.effect.each([
    {
      name: "boots once the limit lifts",
      limitedFor: 2,
      settledElsewhere: false,
      boots: 3,
      failure: undefined,
      told: 0,
    },
    {
      name: "fails once, at the boot's own deadline, if the limit never lifts",
      limitedFor: Number.POSITIVE_INFINITY,
      settledElsewhere: false,
      boots: 10,
      failure: BOOT_FAILURE.SANDBOX_REFUSED,
      told: 1,
    },
    {
      name: "says nothing once another worker settled it",
      limitedFor: Number.POSITIVE_INFINITY,
      settledElsewhere: true,
      boots: 1,
      failure: BOOT_FAILURE.MACHINE_UNAVAILABLE,
      told: 0,
    },
  ])("a rate-limited boot $name", ({ limitedFor, settledElsewhere, boots, failure, told }) =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { member, agent } = yield* openStarted();
      const database = yield* Effect.context<DatabaseServices>();
      const reports: string[] = [];

      const reporter = ErrorReporter.make(({ error }) => {
        reports.push(error.message);
      });

      let booted = 0;

      const sessions = {
        ...agentSessions.sessions,
        boot: () =>
          Effect.sync(() => {
            booted += 1;

            return {
              outcome: SESSION_SEND_OUTCOME.ACCEPTED,
              sessionId: `wrun_${randomUUID()}`,
              up: Effect.gen(function* () {
                if (settledElsewhere) {
                  yield* failAgentBoot(
                    agent.id,
                    BOOT_FAILURE.MACHINE_UNAVAILABLE,
                    yield* DateTime.nowAsDate,
                    1,
                  ).pipe(Effect.provideContext(database), Effect.orDie);
                }

                return booted > limitedFor
                  ? MACHINE_UP.AWAITS_HOST
                  : { retryAfterSeconds: 60, said: "the start limit is reached" };
              }),
            } as const;
          }),
      };

      const sessionsFor = () => Effect.succeed(sessions);

      const checks = agentBootChecks(
        (failed, boot) => bootFailureReported(failed, boot, sessionsFor),
        (waiting, attempt) => bootAskedAgain(waiting, attempt, sessionsFor),
      );

      yield* TestClock.setTime(agent.createdAt.getTime());
      yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Record the starter.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId: member } },
      }).pipe(
        Effect.provide(githubReaching([]).layer),
        Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([reporter])),
      );

      yield* TestClock.adjust(Duration.seconds(59));
      yield* checks
        .handle(agent.id, yield* Clock.currentTimeMillis)
        .pipe(
          Effect.provide(githubReaching([]).layer),
          Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([reporter])),
        );
      expect(booted).toBe(1);
      yield* TestClock.adjust(Duration.seconds(1));

      for (let minute = 1; minute < boots; minute += 1) {
        yield* checks
          .handle(agent.id, yield* Clock.currentTimeMillis)
          .pipe(
            Effect.provide(githubReaching([]).layer),
            Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([reporter])),
          );
        yield* TestClock.adjust(Duration.minutes(1));
      }

      const boot = Option.getOrThrow(yield* agentBootOf(agent.id));
      expect({ booted, attempt: boot.attempt, failure: boot.failure }).toEqual({
        booted: boots,
        attempt: 1,
        failure,
      });
      expect(agentSessions.sent).toHaveLength(told);
      expect(reports).toHaveLength(told);
    }),
  );

  it.effect(
    "a private Chief of Staff hears that the agent it started for a teammate failed to boot",
    () =>
      Effect.gen(function* () {
        const agentSessions = recordingSessions();
        const { teammate, chiefSession, agent } = yield* openStartedByChiefOfStaff();

        const failing = {
          ...agentSessions.sessions,
          boot: () =>
            Effect.succeed({
              outcome: SESSION_SEND_OUTCOME.ACCEPTED,
              sessionId: `wrun_${randomUUID()}`,
              up: Effect.succeed(BOOT_FAILURE.CHECKOUT_FAILED),
            } as const),
        };

        yield* startBoot(failing, agent, {
          id: randomUUID(),
          sendKey: randomUUID(),
          text: "Record the starter.",
          attachments: [],
          line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId: teammate } },
        }).pipe(Effect.provide(githubReaching([]).layer));

        expect(agentSessions.sent.map((each) => each.sessionId)).toEqual([chiefSession]);
        expect(said(agentSessions)).toContain("failed to boot");
      }),
  );
});
