import type { Agent } from "@repo/database/models/agent-store";
import { type SettledAgentTurn, SettledTurnListener } from "@repo/database/models/writer";
import { postTurnStepNames } from "@repo/durable-agent";
import { Effect, Layer, Option, Result } from "effect";
import { afterResponse } from "../../http/after-response.js";
import { ApnsSender } from "../../push/apns.js";
import { workflowStartArmed } from "../durable-agent/due-check-outbox.js";
import { durableAfterTurnOn } from "../durable-agent/rollout-gate.js";
import { turnSettledStarted } from "../durable-agent/turn-settled-starts.js";
import {
  agentOfConversation,
  type SettledTurnAgentRead,
  type SettledTurnReach,
  settledTurnChain,
  vespinPostTurnSteps,
} from "../durable-agent/vespin-post-turn-steps.js";
import { outsideTransaction } from "./outside-transaction.js";
import { starterTold } from "./starter-report.js";

export const settledTurnListenerReading = (
  agentOf: SettledTurnAgentRead,
): Layer.Layer<SettledTurnListener, never, SettledTurnReach> =>
  Layer.effect(
    SettledTurnListener,
    Effect.gen(function* () {
      const reach = yield* Effect.context<SettledTurnReach>();

      const apns = yield* Effect.serviceOption(ApnsSender);

      const reported = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        starterTold(
          "a started agent's final message",
          settledTurnChain.starterReport(turn, agent).pipe(Effect.provideContext(reach)),
        );

      const posted = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "an agent's turn on Slack",
          settledTurnChain
            .slackPost(turn, agent)
            .pipe(Effect.provideContext(reach), outsideTransaction),
        );

      const postedOnGitHub = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "an agent's turn on GitHub",
          settledTurnChain
            .gitHubPost(turn, agent)
            .pipe(Effect.provideContext(reach), outsideTransaction),
        );

      const pushed = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "a settled turn's push",
          outsideTransaction(settledTurnChain.push(turn, agent, apns)),
        );

      const refreshed = (turn: SettledAgentTurn) =>
        afterResponse(
          "a settled turn's live activity",
          outsideTransaction(settledTurnChain.liveActivity(turn, apns)),
        );

      const archived = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "a finished automation run's archive",
          outsideTransaction(settledTurnChain.archiveReconsider(turn, agent)),
        );

      const archivedWithTask = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "a done task's agent archive",
          settledTurnChain
            .taskArchive(turn, agent)
            .pipe(Effect.provideContext(reach), outsideTransaction),
        );

      const outcomeRecorded = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "an automation run's outcome",
          outsideTransaction(settledTurnChain.runOutcome(turn, agent)),
        );

      const roundsPulledIn = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "a Chief of Staff's rounds after a turn",
          outsideTransaction(settledTurnChain.chiefOfStaffRounds(turn, agent)),
        );

      const handedOnReadingAfterArchive = (turn: SettledAgentTurn) =>
        afterResponse(
          "a coding agent's queue",
          settledTurnChain
            .queueAfterSettle(turn)
            .pipe(Effect.provideContext(reach), outsideTransaction),
        );

      const ranDurably = (turn: SettledAgentTurn) =>
        Effect.gen(function* () {
          yield* workflowStartArmed(turn);
          const steps = yield* vespinPostTurnSteps(agentOf).pipe(Effect.provideContext(reach));
          yield* turnSettledStarted(turn, postTurnStepNames(steps, true));
        });

      const ranAfterResponse = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        Effect.all(
          [
            reported(turn, agent),
            posted(turn, agent),
            postedOnGitHub(turn, agent),
            pushed(turn, agent),
            archived(turn, agent),
            archivedWithTask(turn, agent),
            outcomeRecorded(turn, agent),
            roundsPulledIn(turn, agent),
          ],
          { discard: true },
        );

      return {
        heard: (turn) =>
          Effect.all(
            [
              handedOnReadingAfterArchive(turn),
              afterResponse(
                "a settled turn's after-turn work",
                outsideTransaction(
                  Effect.gen(function* () {
                    const read = yield* Effect.result(agentOf(turn));
                    const agent = Option.flatten(Result.getSuccess(read));

                    if (Option.isSome(agent) && (yield* durableAfterTurnOn(agent.value))) {
                      return yield* ranDurably(turn);
                    }

                    yield* settledTurnChain.count(turn);
                    yield* refreshed(turn);
                    yield* ranAfterResponse(turn, yield* Effect.fromResult(read));
                  }),
                ),
              ),
            ],
            { discard: true },
          ),
      };
    }),
  );

export const settledTurnListener = settledTurnListenerReading(agentOfConversation);
