import { expect, it } from "@effect/vitest";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { latestTurnsOf, readAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { storeWriter } from "@repo/database/models/writer";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
} from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { CARRY_ON_REASON } from "@repo/wire";
import { Clock, Effect, Layer, Option } from "effect";
import { TURN_FAILURE } from "../../core.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { queueAtTurnEnd } from "./agent-queue.js";
import { CARRY_ON_OUTCOME, decidedCarryOn } from "./carry-on.js";
import { CODER_TOOL_SET } from "./tool-set.js";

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

        yield* queueAtTurnEnd(sessionsFor, manager).pipe(Effect.provide(NO_GITHUB));

        expect(agentSessions.reset).toEqual([sessionId]);
        expect(agentSessions.opened).toHaveLength(1);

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

        yield* queueAtTurnEnd(sessionsFor, manager).pipe(Effect.provide(NO_GITHUB));

        expect(agentSessions.reset).toEqual([sessionId]);
        expect(agentSessions.opened).toHaveLength(1);
      }),
  );
});
