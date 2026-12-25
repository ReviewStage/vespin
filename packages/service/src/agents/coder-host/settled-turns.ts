import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgentOfConversation } from "@repo/database/models/agent-store";
import { type SettledAgentTurn, SettledTurnListener } from "@repo/database/models/writer";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Layer, Option } from "effect";
import type { HttpClient } from "effect/http";
import { reconsiderRunArchiveAfterTurn } from "../../automations/run-archive.js";
import { recordRunOutcomeAfterTurn } from "../../automations/run-failures.js";
import type { HostedEnvironment } from "../../environment.js";
import { turnEndCounted } from "../../events/server-events.js";
import type { GitHubApp } from "../../github/github-app.js";
import { postTurnToGitHub } from "../../github/github-mentions.js";
import { afterResponse } from "../../http/after-response.js";
import { ApnsSender } from "../../push/apns.js";
import { pushSettledTurn } from "../../push/inbox-pushes.js";
import { refreshLiveActivitiesOfTurn } from "../../push/live-activities.js";
import { postTurnToSlack } from "../../slack/slack-agent-starts.js";
import type { SlackBot } from "../../slack/slack-bot.js";
import { settleTaskAfterTurn } from "../../tasks/task-finish.js";
import { chiefOfStaffRoundsMoved } from "../chief-of-staff-round-clock.js";
import { queueAfterSettle } from "./agent-queue.js";
import { outsideTransaction } from "./outside-transaction.js";
import { routedSessions } from "./runtime-sessions.js";
import { reportToStarter } from "./starter-report.js";
import { waitedTurnsResumed } from "./steer.js";
import { agentAfterPendingSwitch } from "./switch.js";

export type SettledTurnAgentRead = (
  turn: SettledAgentTurn,
) => Effect.Effect<Option.Option<Agent>, StoreFailure, DatabaseServices>;

const agentOfConversation: SettledTurnAgentRead = (turn) =>
  readAgentOfConversation(turn.userId, turn.conversationId);

export const settledTurnListenerReading = (
  agentOf: SettledTurnAgentRead,
): Layer.Layer<
  SettledTurnListener,
  never,
  HttpClient.HttpClient | GitHubApp | HostedEnvironment | SlackBot | SandboxRegistry
> =>
  Layer.effect(
    SettledTurnListener,
    Effect.gen(function* () {
      const reach = yield* Effect.context<
        HttpClient.HttpClient | GitHubApp | HostedEnvironment | SlackBot | SandboxRegistry
      >();

      const apns = yield* Effect.serviceOption(ApnsSender);

      const reported = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "a started agent's final message",
          reportToStarter(routedSessions, turn, agent).pipe(
            Effect.provideContext(reach),
            outsideTransaction,
          ),
        );

      const posted = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "an agent's turn on Slack",
          postTurnToSlack(turn, agent).pipe(Effect.provideContext(reach), outsideTransaction),
        );

      const postedOnGitHub = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "an agent's turn on GitHub",
          postTurnToGitHub(turn, agent).pipe(Effect.provideContext(reach), outsideTransaction),
        );

      const pushed = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "a settled turn's push",
          Option.match(apns, {
            onNone: () => Effect.void,
            onSome: (sender) =>
              outsideTransaction(
                pushSettledTurn(turn, agent).pipe(Effect.provideService(ApnsSender, sender)),
              ),
          }),
        );

      const refreshed = (turn: SettledAgentTurn) =>
        afterResponse(
          "a settled turn's live activity",
          Option.match(apns, {
            onNone: () => Effect.void,
            onSome: (sender) =>
              outsideTransaction(
                refreshLiveActivitiesOfTurn(turn).pipe(Effect.provideService(ApnsSender, sender)),
              ),
          }),
        );

      const archived = (agent: Option.Option<Agent>) =>
        afterResponse(
          "a finished automation run's archive",
          outsideTransaction(reconsiderRunArchiveAfterTurn(agent)),
        );

      const archivedWithTask = (agent: Option.Option<Agent>) =>
        Option.isNone(agent) || agent.value.taskId === null
          ? Effect.void
          : afterResponse(
              "a done task's agent archive",
              settleTaskAfterTurn(agent.value.userId, agent.value.taskId, agent.value.id).pipe(
                Effect.provideContext(reach),
                outsideTransaction,
              ),
            );

      const outcomeRecorded = (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
        afterResponse(
          "an automation run's outcome",
          outsideTransaction(recordRunOutcomeAfterTurn(turn, agent)),
        );

      const roundsPulledIn = (agent: Option.Option<Agent>) =>
        Option.isNone(agent) || agent.value.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF
          ? Effect.void
          : afterResponse(
              "a Chief of Staff's rounds after a turn",
              outsideTransaction(chiefOfStaffRoundsMoved(agent.value.userId)),
            );

      const handedOnReadingAfterArchive = (turn: SettledAgentTurn) =>
        afterResponse(
          "a coding agent's queue",
          queueAfterSettle(turn, (ended) =>
            agentAfterPendingSwitch(ended, waitedTurnsResumed),
          ).pipe(Effect.provideContext(reach), outsideTransaction),
        );

      return {
        heard: (turn) =>
          Effect.all(
            [
              turnEndCounted(turn),
              refreshed(turn),
              afterResponse(
                "a settled turn's agent read",
                outsideTransaction(agentOf(turn)).pipe(
                  Effect.flatMap((agent) =>
                    Effect.all(
                      [
                        reported(turn, agent),
                        posted(turn, agent),
                        postedOnGitHub(turn, agent),
                        pushed(turn, agent),
                        archived(agent),
                        archivedWithTask(agent),
                        outcomeRecorded(turn, agent),
                        roundsPulledIn(agent),
                      ],
                      { discard: true },
                    ),
                  ),
                ),
              ),
              handedOnReadingAfterArchive(turn),
            ],
            { discard: true },
          ),
      };
    }),
  );

export const settledTurnListener = settledTurnListenerReading(agentOfConversation);
