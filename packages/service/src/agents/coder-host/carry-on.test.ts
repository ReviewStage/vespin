import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { latestTurnsOf, readAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_FAILURE, AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { CARRY_ON_REASON, DEFAULT_SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, ErrorReporter, Layer, Option } from "effect";
import { TURN_FAILURE } from "../../core.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { queueAtTurnEnd } from "./agent-queue.js";
import { CARRY_ON_OUTCOME, decidedCarryOn } from "./carry-on.js";
import { CODER_TOOL_SET } from "./tool-set.js";

type ReportedAttributes = Parameters<Parameters<typeof ErrorReporter.make>[0]>[0]["attributes"];

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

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
});
