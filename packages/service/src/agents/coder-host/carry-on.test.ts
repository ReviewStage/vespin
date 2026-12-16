import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { latestTurnsOf, readAgent } from "@repo/database/models/agent-store";
import { storeWriter } from "@repo/database/models/writer";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openRunningTurn,
  openWorkspace,
} from "@repo/database/testing";
import { CARRY_ON_REASON } from "@repo/wire";
import { Clock, Effect, Option } from "effect";
import { TURN_FAILURE } from "../../core.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { CARRY_ON_OUTCOME, decidedCarryOn } from "./carry-on.js";
import { CODER_TOOL_SET } from "./tool-set.js";

it.layer(getTestDB())("a cut-off turn's carry-on", (it) => {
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

      assert.deepEqual(yield* decidedCarryOn(agent, turn), {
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
});
