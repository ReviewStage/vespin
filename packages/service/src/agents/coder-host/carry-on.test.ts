import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { carryOnsUnanswered } from "@repo/database/models/agent-carry-ons";
import { agentQueueNow, queueAgentMessage } from "@repo/database/models/agent-queue-store";
import { type Agent, latestTurnsOf, readAgent } from "@repo/database/models/agent-store";
import { beatDevice } from "@repo/database/models/device-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { cutOffTurnLines, storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { messages } from "@repo/database/schemas/storage";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  deviceDb,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
} from "@repo/database/testing";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { AGENT_FAILURE, AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_LAUNCH_STEP, DEVICE_LAUNCH_UNSTARTED } from "@repo/features/device-agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { CARRY_ON_REASON, DEFAULT_SANDBOX_PROVIDER } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, ErrorReporter, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { TURN_FAILURE } from "../../core.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { queueAtTurnEnd } from "./agent-queue.js";
import { CARRY_ON_OUTCOME, decidedCarryOn, REDELIVERY } from "./carry-on.js";
import { HOST_VM_AWAY_DETAIL, launchStoppedDetail } from "./status.js";
import { CODER_TOOL_SET } from "./tool-set.js";

type ReportedAttributes = Parameters<Parameters<typeof ErrorReporter.make>[0]>[0]["attributes"];

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const SESSION = "claude-code-0000000000000000000009";

const cloudAgentWithSession = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
  const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
  const target = { userId, conversationId: agent.conversationId };
  yield* claimRuntimeSession(target, SESSION, new Date(yield* Clock.currentTimeMillis));

  return { agent, target };
});

const runnerLost = (conversationId: string) =>
  Effect.gen(function* () {
    yield* settleRunnerLostTurns(
      yield* storeWriter({ tools: CODER_TOOL_SET }),
      conversationId,
      yield* Clock.currentTimeMillis,
      "failed the CLI could not start",
      undefined,
      TURN_FAILURE.RUNNER_LOST,
    );
  });

const queuedLine = (agent: Agent) =>
  Effect.gen(function* () {
    const target = { userId: agent.userId, conversationId: agent.conversationId };
    yield* queueAgentMessage(agent.userId, agent.id, { id: randomUUID(), text: "Then tidy up." });
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      target,
      {
        text: "Draft the plan.",
        clientKey: "plan",
        sender: { kind: MESSAGE_SENDER.MEMBER, userId: target.userId },
      },
      Effect.succeed(true),
    );
  });

const turnEnded = (agent: Agent) =>
  Effect.gen(function* () {
    const turn = (yield* latestTurnsOf(agent.userId, [agent.conversationId])).get(
      agent.conversationId,
    );

    const decided = yield* decidedCarryOn(agent, turn);
    const agentSessions = fakeAgentSessions();

    yield* queueAtTurnEnd(
      (account) => Effect.succeed(agentSessions.agentSessions(`deployment:${account}`)),
      agent,
    ).pipe(Effect.provide(NO_GITHUB));

    return {
      decided,
      startedAt: turn?.startedAt ?? null,
      handed: agentSessions.sent.map((sent) => sent.message.lineId),
      carryOns: yield* carryOnsUnanswered({
        userId: agent.userId,
        conversationId: agent.conversationId,
      }),
      paused: (yield* agentQueueNow(agent.id)).paused?.because,
    };
  });

const openedAgent = (hostVm: boolean) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

    if (hostVm) yield* movedOntoHostVm(userId, agentId, "Studio");

    return Option.getOrThrow(yield* readAgent(userId, agentId));
  });

const latestTurn = (userId: string, conversationId: string) =>
  Effect.map(latestTurnsOf(userId, [conversationId]), (turns) => turns.get(conversationId));

const launchStoppedUnstarted = (
  target: { readonly userId: string; readonly conversationId: string },
  clientKey: string,
  detail: string | undefined,
) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      target,
      { text: "Draft the plan.", clientKey, sender: { kind: MESSAGE_SENDER.APP } },
      Effect.succeed(true),
    );
    yield* TestClock.adjust(Duration.seconds(1));
    yield* settleRunnerLostTurns(
      writer,
      target.conversationId,
      yield* Clock.currentTimeMillis,
      detail,
      undefined,
      TURN_FAILURE.MODEL,
    );
  });

it.layer(SUITE)("a cut-off turn's carry-on", (it) => {
  it.effect("carries a host VM agent's lost run on in a cloud agent's words", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      yield* movedOntoHostVm(userId, agentId, "Studio");
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      const target = { userId, conversationId: agent.conversationId };
      yield* openRunningTurn(target, []);

      yield* settleRunnerLostTurns(
        yield* storeWriter({ tools: CODER_TOOL_SET }),
        agent.conversationId,
        yield* Clock.currentTimeMillis,
        undefined,
        undefined,
        TURN_FAILURE.RUNNER_LOST,
      );

      const turn = (yield* latestTurnsOf(userId, [agent.conversationId])).get(agent.conversationId);

      expect(yield* decidedCarryOn(agent, turn)).toEqual({
        outcome: CARRY_ON_OUTCOME.RESUME,
        reason: CARRY_ON_REASON.RUNNER_LOST,
      });
    }),
  );

  it.effect(
    "delivers a launch that never opened its turn again as it was, spending no carry-on and saying nothing of one",
    () =>
      Effect.gen(function* () {
        const { agent } = yield* cloudAgentWithSession;
        yield* queuedLine(agent);
        yield* runnerLost(agent.conversationId);

        expect(yield* turnEnded(agent)).toEqual({
          decided: { outcome: CARRY_ON_OUTCOME.REDELIVER },
          startedAt: null,
          handed: [sentLineId("plan")],
          carryOns: 0,
          paused: undefined,
        });
      }),
  );

  it.effect(
    "stops delivering a launch that never opens again once it has failed past the bound, and fails it visibly",
    () =>
      Effect.gen(function* () {
        const { agent } = yield* cloudAgentWithSession;
        yield* queuedLine(agent);
        const ended = [];

        for (let launch = 0; launch <= REDELIVERY.LIMIT; launch += 1) {
          yield* TestClock.adjust(Duration.seconds(1));
          yield* runnerLost(agent.conversationId);
          const { decided, handed, carryOns, paused } = yield* turnEnded(agent);
          ended.push({ decided: decided.outcome, handed: handed.length, carryOns, paused });
        }

        expect(ended).toEqual([
          ...Array.from({ length: REDELIVERY.LIMIT }, () => ({
            decided: CARRY_ON_OUTCOME.REDELIVER,
            handed: 1,
            carryOns: 0,
            paused: undefined,
          })),
          {
            decided: CARRY_ON_OUTCOME.NONE,
            handed: 0,
            carryOns: 0,
            paused: QUEUE_PAUSE.TURN_FAILED,
          },
        ]);
      }),
  );

  it.effect(
    "hands on the queue rather than pausing it when a launch that never opened left nothing to deliver again",
    () =>
      Effect.gen(function* () {
        const { agent } = yield* cloudAgentWithSession;
        yield* queuedLine(agent);
        yield* runnerLost(agent.conversationId);
        const db = yield* Database;

        yield* db
          .update(messages)
          .set({ withdrawnAt: new Date(yield* Clock.currentTimeMillis) })
          .where(eq(messages.clientId, sentLineId("plan")));

        const { decided, handed, paused } = yield* turnEnded(agent);

        expect({ decided, handed: handed.length, paused }).toEqual({
          decided: { outcome: CARRY_ON_OUTCOME.REDELIVER },
          handed: 1,
          paused: undefined,
        });
        expect(handed).not.toContain(sentLineId("plan"));
      }),
  );

  it.effect("carries on a turn that opened before its runner was lost, as before", () =>
    Effect.gen(function* () {
      const { agent, target } = yield* cloudAgentWithSession;
      yield* openRunningTurn(target, []);
      yield* runnerLost(agent.conversationId);
      const { decided, handed, carryOns, paused } = yield* turnEnded(agent);

      expect({ decided, handed: handed.length, carryOns, paused }).toEqual({
        decided: { outcome: CARRY_ON_OUTCOME.RESUME, reason: CARRY_ON_REASON.RUNNER_LOST },
        handed: 1,
        carryOns: 1,
        paused: undefined,
      });
    }),
  );

  it.effect("resumes a cloud agent's turn that made no progress before its deadline", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      yield* openRunningTurn({ userId, conversationId: agent.conversationId }, []);

      yield* settleRunnerLostTurns(
        yield* storeWriter({ tools: CODER_TOOL_SET }),
        agent.conversationId,
        yield* Clock.currentTimeMillis,
        undefined,
        undefined,
        TURN_FAILURE.NO_PROGRESS,
      );

      const turn = (yield* latestTurnsOf(userId, [agent.conversationId])).get(agent.conversationId);

      expect(yield* decidedCarryOn(agent, turn)).toEqual({
        outcome: CARRY_ON_OUTCOME.RESUME,
        reason: CARRY_ON_REASON.RUNNER_LOST,
      });
    }),
  );
  it.effect("does not carry on a cloud agent whose launch found its disk full", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      yield* openRunningTurn({ userId, conversationId: agent.conversationId }, []);

      yield* settleRunnerLostTurns(
        yield* storeWriter({ tools: CODER_TOOL_SET }),
        agent.conversationId,
        yield* Clock.currentTimeMillis,
        "failed agy's MCP config could not be written: ENOSPC: no space left on device",
        undefined,
        TURN_FAILURE.RUNNER_LOST,
      );

      const turn = (yield* latestTurnsOf(userId, [agent.conversationId])).get(agent.conversationId);

      expect(yield* decidedCarryOn(agent, turn)).toEqual({ outcome: CARRY_ON_OUTCOME.NONE });
    }),
  );

  it.effect(
    "rotates a Manager's sandbox and carries on once when its disk is full, and stops if the fresh sandbox also fails",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const opened = yield* openManagerAgent(userId, workspaceId);
        const manager = Option.getOrThrow(yield* readAgent(userId, opened.id));
        const target = { userId, conversationId: manager.conversationId };
        const sessionId = "claude-code-0000000000000000000001";
        const now = yield* Clock.currentTimeMillis;

        yield* claimRuntimeSession(target, sessionId, new Date(now));
        yield* openRunningTurn(target, []);

        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          manager.conversationId,
          now,
          "failed ENOSPC: no space left on device, write",
          undefined,
          TURN_FAILURE.RUNNER_LOST,
        );

        const firstTurn = (yield* latestTurnsOf(userId, [manager.conversationId])).get(
          manager.conversationId,
        );

        expect(yield* decidedCarryOn(manager, firstTurn)).toEqual({
          outcome: CARRY_ON_OUTCOME.RESUME,
          reason: CARRY_ON_REASON.RUNNER_LOST,
          freshSandbox: true,
        });

        const agentSessions = fakeAgentSessions({ sends: SESSION_SEND_OUTCOME.RETIRED });

        const sessionsFor = (account: string) =>
          Effect.succeed(agentSessions.agentSessions(`deployment:${account}`));

        const reported: ReportedAttributes[] = [];

        const reporting = ErrorReporter.layer([
          ErrorReporter.make(({ attributes }) => {
            reported.push(attributes);
          }),
        ]);

        yield* queueAtTurnEnd(sessionsFor, manager).pipe(
          Effect.provide(NO_GITHUB),
          Effect.provide(reporting),
        );

        expect(agentSessions.reset).toEqual([sessionId]);
        expect(agentSessions.opened).toHaveLength(1);
        expect(reported).toEqual([]);

        yield* openRunningTurn(target, []);
        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          manager.conversationId,
          yield* Clock.currentTimeMillis,
          "failed ENOSPC: no space left on device, write",
          undefined,
          TURN_FAILURE.RUNNER_LOST,
        );

        const secondTurn = (yield* latestTurnsOf(userId, [manager.conversationId])).get(
          manager.conversationId,
        );

        expect(yield* decidedCarryOn(manager, secondTurn)).toEqual({
          outcome: CARRY_ON_OUTCOME.NONE,
        });

        yield* queueAtTurnEnd(sessionsFor, manager).pipe(
          Effect.provide(NO_GITHUB),
          Effect.provide(reporting),
        );

        expect(agentSessions.reset).toEqual([sessionId]);
        expect(agentSessions.opened).toHaveLength(1);
        expect(reported).toEqual([
          {
            agentId: manager.id,
            conversationId: manager.conversationId,
            turnId: secondTurn?.id,
            agentKind: AGENT_KIND.MANAGER,
            sandboxProvider: DEFAULT_SANDBOX_PROVIDER,
            failure: AGENT_FAILURE.DISK_FULL,
            reason: "CloudSandboxDiskFull",
          },
        ]);
      }),
  );

  it.effect(
    "reports an unrecovered cloud coding agent's full disk, and does not report a local Mac's",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const cloudAgentId = yield* openAgentOnOwnTask(userId, workspaceId);
        const cloudAgent = Option.getOrThrow(yield* readAgent(userId, cloudAgentId));
        const localAgentId = yield* openAgentOnOwnTask(userId, workspaceId);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ machine: AGENT_MACHINE.DEVICE, sandboxProvider: null })
          .where(eq(agentTable.id, localAgentId));

        const localAgent = Option.getOrThrow(yield* readAgent(userId, localAgentId));
        const now = yield* Clock.currentTimeMillis;

        yield* openRunningTurn({ userId, conversationId: cloudAgent.conversationId }, []);
        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          cloudAgent.conversationId,
          now,
          "failed ENOSPC: no space left on device, write",
          undefined,
          TURN_FAILURE.RUNNER_LOST,
        );

        yield* openRunningTurn({ userId, conversationId: localAgent.conversationId }, []);
        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          localAgent.conversationId,
          now,
          "failed ENOSPC: no space left on device, write",
          undefined,
          TURN_FAILURE.RUNNER_LOST,
        );

        const cloudTurn = (yield* latestTurnsOf(userId, [cloudAgent.conversationId])).get(
          cloudAgent.conversationId,
        );

        const agentSessions = fakeAgentSessions({ sends: SESSION_SEND_OUTCOME.RETIRED });

        const sessionsFor = (account: string) =>
          Effect.succeed(agentSessions.agentSessions(`deployment:${account}`));

        const reported: ReportedAttributes[] = [];

        const reporting = ErrorReporter.layer([
          ErrorReporter.make(({ attributes }) => {
            reported.push(attributes);
          }),
        ]);

        yield* queueAtTurnEnd(sessionsFor, cloudAgent).pipe(
          Effect.provide(NO_GITHUB),
          Effect.provide(reporting),
        );
        yield* queueAtTurnEnd(sessionsFor, localAgent).pipe(
          Effect.provide(NO_GITHUB),
          Effect.provide(reporting),
        );

        expect(reported).toEqual([
          {
            agentId: cloudAgent.id,
            conversationId: cloudAgent.conversationId,
            turnId: cloudTurn?.id,
            agentKind: AGENT_KIND.CODER,
            sandboxProvider: DEFAULT_SANDBOX_PROVIDER,
            failure: AGENT_FAILURE.DISK_FULL,
            reason: "CloudSandboxDiskFull",
          },
        ]);
      }),
  );

  it.effect(
    "waits for the Mac that dropped a started turn, and carries it on once the Mac is seen again",
    () =>
      Effect.gen(function* () {
        const agent = yield* openedAgent(true);
        yield* openRunningTurn({ userId: agent.userId, conversationId: agent.conversationId }, []);
        yield* TestClock.adjust(Duration.seconds(1));

        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          HOST_VM_AWAY_DETAIL,
          undefined,
          TURN_FAILURE.MODEL,
        );

        const turn = yield* latestTurn(agent.userId, agent.conversationId);
        const whileAway = yield* decidedCarryOn(agent, turn);
        yield* TestClock.adjust(Duration.seconds(1));
        yield* beatDevice(yield* deviceDb(agent.userId, agent.deviceId ?? ""));

        expect(whileAway).toEqual({ outcome: CARRY_ON_OUTCOME.AWAIT_HOST });
        expect(yield* decidedCarryOn(agent, turn)).toEqual({
          outcome: CARRY_ON_OUTCOME.RESUME,
          reason: CARRY_ON_REASON.HOST_RESTART,
        });
      }),
  );

  it.effect("delivers a launch the Mac stopped before it started again, never carrying it on", () =>
    Effect.gen(function* () {
      const agent = yield* openedAgent(false);
      const target = { userId: agent.userId, conversationId: agent.conversationId };
      yield* launchStoppedUnstarted(
        target,
        "plan",
        launchStoppedDetail(DEVICE_LAUNCH_STEP.FETCHING),
      );
      const turn = yield* latestTurn(agent.userId, agent.conversationId);
      const lines = yield* cutOffTurnLines(target, turn?.id ?? "");

      expect(yield* decidedCarryOn(agent, turn)).toEqual({
        outcome: CARRY_ON_OUTCOME.REDELIVER,
      });
      expect(lines.map((line) => line.clientId)).toEqual([sentLineId("plan")]);
    }),
  );

  it.effect("stops delivering a launch again after three in a row stopped before starting", () =>
    Effect.gen(function* () {
      const agent = yield* openedAgent(false);
      const target = { userId: agent.userId, conversationId: agent.conversationId };
      const detail = launchStoppedDetail(DEVICE_LAUNCH_STEP.FETCHING);
      const decided = [];

      for (const clientKey of ["first", "second", "third"]) {
        yield* launchStoppedUnstarted(target, clientKey, detail);
        decided.push(
          yield* decidedCarryOn(agent, yield* latestTurn(agent.userId, agent.conversationId)),
        );
      }

      expect(decided).toEqual([
        { outcome: CARRY_ON_OUTCOME.REDELIVER },
        { outcome: CARRY_ON_OUTCOME.REDELIVER },
        { outcome: CARRY_ON_OUTCOME.NONE },
      ]);
    }),
  );

  it.effect("leaves a launch stopped for the member's GitHub sign-in to them", () =>
    Effect.gen(function* () {
      const agent = yield* openedAgent(false);

      yield* launchStoppedUnstarted(
        { userId: agent.userId, conversationId: agent.conversationId },
        "plan",
        launchStoppedDetail(DEVICE_LAUNCH_STEP.PREPARING, DEVICE_LAUNCH_UNSTARTED.GITHUB_SIGN_IN),
      );

      const turn = yield* latestTurn(agent.userId, agent.conversationId);

      expect(yield* decidedCarryOn(agent, turn)).toEqual({ outcome: CARRY_ON_OUTCOME.NONE });
    }),
  );
});
