import { expect, it } from "@effect/vitest";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { latestTurnsOf, readAgent } from "@repo/database/models/agent-store";
import { beatDevice } from "@repo/database/models/device-store";
import { cutOffTurnLines, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openRunningTurn,
  openWorkspace,
} from "@repo/database/testing";
import { DEVICE_LAUNCH_STEP, DEVICE_LAUNCH_UNSTARTED } from "@repo/features/device-agent-wire";
import { CARRY_ON_REASON } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { Clock, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { TURN_FAILURE } from "../../core.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { CARRY_ON_OUTCOME, decidedCarryOn } from "./carry-on.js";
import { HOST_VM_AWAY_DETAIL, launchStoppedDetail } from "./status.js";
import { CODER_TOOL_SET } from "./tool-set.js";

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

it.layer(getTestDB())("a cut-off turn's carry-on", (it) => {
  it.effect("carries a host VM agent's lost run on in a cloud agent's words", () =>
    Effect.gen(function* () {
      const agent = yield* openedAgent(true);
      yield* openRunningTurn({ userId: agent.userId, conversationId: agent.conversationId }, []);

      yield* settleRunnerLostTurns(
        yield* storeWriter({ tools: CODER_TOOL_SET }),
        agent.conversationId,
        yield* Clock.currentTimeMillis,
        undefined,
        undefined,
        TURN_FAILURE.RUNNER_LOST,
      );

      const turn = yield* latestTurn(agent.userId, agent.conversationId);

      expect(yield* decidedCarryOn(agent, turn)).toEqual({
        outcome: CARRY_ON_OUTCOME.RESUME,
        reason: CARRY_ON_REASON.RUNNER_LOST,
      });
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
        yield* beatDevice(agent.userId, agent.deviceId ?? "");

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
