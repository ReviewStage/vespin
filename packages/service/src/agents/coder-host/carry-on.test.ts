/**
 * carry-on.test.ts -- a turn cut off by its runner going away carried on by itself: the decision over what was read, and the carry-on's line sent once through a local agent's Mac and never again for the carry-on's own turn.
 *
 * Synthetic accounts, agents, Macs, and keys throughout.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { latestTurnsOf, readAgent } from "@repo/database/models/agent-store";
import { queuedTurnOf } from "@repo/database/models/turn-state";
import { storeWriter, turnWaitingLines } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { sentLineId } from "@repo/wire/host-ids";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Effect, ErrorReporter, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { RUN_EVENT, RUN_TURN_ORIGIN, sessionKey, TURN_TRIGGER } from "../../core.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  LOCAL_AGENT_ENVIRONMENT,
  localAgentSessions,
  type WarmLocalAgent,
  warmLocalAgent,
} from "../../testing/local-agent.js";
import { settledDeviceAgentLine } from "../device-agent.js";
import { queueAtTurnEnd } from "./agent-queue.js";
import { carryOnKey } from "./carry-on.js";
import { CODER_TOOL_SET } from "./tool-set.js";

/** What a recording error reporter is handed of each report. */
type ReportedAttributes = Parameters<Parameters<typeof ErrorReporter.make>[0]>[0]["attributes"];

/** The sessions a carry-on is sent through: the account's, over its Macs alone, under the deployment's environment. */
const sessionsFor = (account: string) =>
  localAgentSessions(account).pipe(Effect.provide(LOCAL_AGENT_ENVIRONMENT));

/** No GitHub, no network, and sandboxes kept in memory, which a Mac's agent never reaches. */
const UNREACHED = Layer.mergeAll(NO_GITHUB, noNetwork, memorySandbox().layer);

/**
 * The developer's line to the warm agent written as its send writes it, and
 * the turn it queued started by the runner, which took the line. Note that
 * the clock moves first, so the turn is queued at an instant of its own
 * after the warm agent's first and reads as the newest.
 */
const turnRunning = (warm: WarmLocalAgent, text: string) =>
  Effect.gen(function* () {
    yield* TestClock.adjust("1 second");
    const target = { userId: warm.userId, conversationId: warm.agent.conversationId };
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      target,
      { text, clientKey: text, sender: { kind: MESSAGE_SENDER.MEMBER, userId: warm.userId } },
      Effect.succeed(true),
    );
    const turnId = Option.getOrThrow(yield* queuedTurnOf(target.conversationId));
    yield* writer.consume(target, {
      kind: RUN_EVENT.TURN_STARTED,
      conversationId: sessionKey(target.conversationId),
      turnId,
      sequence: 1,
      origin: RUN_TURN_ORIGIN.TYPED,
      trigger: TURN_TRIGGER.ASK,
      at: yield* Clock.currentTimeMillis,
    });
    yield* writer.takeAwaitingLine(target, { text, turnId });

    return turnId;
  });

/** The developer's line steered into the agent's running turn after its runner went, so no runner takes it. */
const steeredUntaken = (warm: WarmLocalAgent, text: string) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      { userId: warm.userId, conversationId: warm.agent.conversationId },
      { text, clientKey: text, sender: { kind: MESSAGE_SENDER.MEMBER, userId: warm.userId } },
      Effect.succeed(true),
    );
  });

/** The client ids of the lines the agent's newest turn awaits and has not taken, oldest first. */
const newestTurnAwaits = (warm: WarmLocalAgent) =>
  Effect.gen(function* () {
    const { userId, agent } = warm;
    const newest = (yield* latestTurnsOf(userId, [agent.conversationId])).get(agent.conversationId);
    const target = { userId, conversationId: agent.conversationId };

    return (yield* turnWaitingLines(target, newest?.id ?? "")).map((line) => line.clientId);
  });

/** The queue's step at the agent's turn's end, as the settled-turn listener runs it, over the agent as it stands. */
const turnEnded = (warm: WarmLocalAgent) =>
  Effect.gen(function* () {
    const agent = Option.getOrThrow(yield* readAgent(warm.userId, warm.agent.id));
    yield* queueAtTurnEnd(sessionsFor, agent);
  });

it.layer(Layer.mergeAll(getTestDB(), LOCAL_AGENT_ENVIRONMENT, UNREACHED))(
  "a local agent's turn cut off",
  (it) => {
    it.effect(
      "a turn whose runner its Mac saw exit is reported as a lost runner's, as the sweep reports one",
      () =>
        Effect.gen(function* () {
          const reported: ReportedAttributes[] = [];

          const reporting = ErrorReporter.layer([
            ErrorReporter.make(({ attributes }) => {
              reported.push(attributes);
            }),
          ]);

          const warm = yield* warmLocalAgent;
          const lost = yield* turnRunning(warm, "Now the emails.");
          yield* TestClock.adjust("1 second");

          yield* settledDeviceAgentLine(warm.userId, warm.deviceId, warm.launchId, 1).pipe(
            Effect.provide(reporting),
          );

          assert.deepEqual(
            reported.map(({ agentId, turnIds, failure, exitCode }) => ({
              agentId,
              turnIds,
              failure,
              exitCode,
            })),
            [{ agentId: warm.agent.id, turnIds: lost, failure: "runner_lost", exitCode: "1" }],
          );
        }),
    );

    it.effect(
      "a line sent to the turn that its lost runner never took follows the carry-on into the carry-on's turn",
      () =>
        Effect.gen(function* () {
          const warm = yield* warmLocalAgent;
          const lost = yield* turnRunning(warm, "Now the emails.");
          yield* steeredUntaken(warm, "Also plan the settings.");
          yield* TestClock.adjust("1 second");
          yield* settledDeviceAgentLine(warm.userId, warm.deviceId, warm.launchId, 1);

          yield* turnEnded(warm);

          assert.deepEqual(
            yield* newestTurnAwaits(warm),
            [sentLineId(carryOnKey(lost)), sentLineId("Also plan the settings.")],
            "the carry-on's turn awaits the carry-on, then the line the lost turn never took",
          );
        }),
    );
  },
);
