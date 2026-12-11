import type { DatabaseServices } from "@repo/database/core/query";
import { type SettledAgentTurn, SettledTurnListener } from "@repo/database/models/writer";
import type { Sandbox } from "@repo/sandbox";
import { Context, Effect, Layer, Option } from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { reconsiderRunArchiveAfterTurn } from "../../automations/run-archive.js";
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
import { type AgentOfSettledTurn, agentOfSettledTurn } from "./agent-of-settled-turn.js";
import { queueAfterSettle } from "./agent-queue.js";
import { routedSessions } from "./runtime-sessions.js";
import { reportToStarter } from "./starter-report.js";
import { agentAfterPendingSwitch } from "./switch.js";

export const outsideTransaction = <A, E>(
  work: Effect.Effect<A, E, DatabaseServices>,
): Effect.Effect<A, E, DatabaseServices> =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.updateContext(work, (context: Context.Context<DatabaseServices>) =>
      Context.omit(client.transactionService)(context),
    ),
  );

export const settledTurnListener: Layer.Layer<
  SettledTurnListener,
  never,
  HttpClient.HttpClient | GitHubApp | HostedEnvironment | SlackBot | Sandbox
> = Layer.effect(
  SettledTurnListener,
  Effect.gen(function* () {
    const reach = yield* Effect.context<
      HttpClient.HttpClient | GitHubApp | HostedEnvironment | SlackBot | Sandbox
    >();

    const apns = yield* Effect.serviceOption(ApnsSender);

    const reported = (turn: SettledAgentTurn, agent: AgentOfSettledTurn) =>
      afterResponse(
        "a started agent's final message",
        reportToStarter(routedSessions, turn, agent).pipe(
          Effect.provideContext(reach),
          outsideTransaction,
        ),
      );

    const posted = (turn: SettledAgentTurn, agent: AgentOfSettledTurn) =>
      afterResponse(
        "an agent's turn on Slack",
        postTurnToSlack(turn, agent).pipe(Effect.provideContext(reach), outsideTransaction),
      );

    const postedOnGitHub = (turn: SettledAgentTurn, agent: AgentOfSettledTurn) =>
      afterResponse(
        "an agent's turn on GitHub",
        postTurnToGitHub(turn, agent).pipe(Effect.provideContext(reach), outsideTransaction),
      );

    const pushed = (turn: SettledAgentTurn, agent: AgentOfSettledTurn) =>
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

    const archived = (turn: SettledAgentTurn, agent: AgentOfSettledTurn) =>
      afterResponse(
        "a finished automation run's archive",
        outsideTransaction(reconsiderRunArchiveAfterTurn(turn, agent)),
      );

    const handedOn = (turn: SettledAgentTurn) =>
      afterResponse(
        "a coding agent's queue",
        queueAfterSettle(turn, agentAfterPendingSwitch).pipe(
          Effect.provideContext(reach),
          outsideTransaction,
        ),
      );

    return {
      heard: (turn) =>
        Effect.flatMap(Effect.cached(agentOfSettledTurn(turn)), (shared) => {
          const agent = Effect.catch(shared, () => agentOfSettledTurn(turn));

          return Effect.all(
            [
              turnEndCounted(turn),
              reported(turn, agent),
              posted(turn, agent),
              postedOnGitHub(turn, agent),
              pushed(turn, agent),
              refreshed(turn),
              archived(turn, agent),
              handedOn(turn),
            ],
            { discard: true },
          );
        }),
    };
  }),
);
