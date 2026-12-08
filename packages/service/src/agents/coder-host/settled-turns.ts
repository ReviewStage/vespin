import type { DatabaseServices } from "@repo/database/core/query";
import { type SettledAgentTurn, SettledTurnListener } from "@repo/database/models/writer";
import type { Sandbox, SandboxRegistry } from "@repo/sandbox";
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
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "../../push/live-activities.js";
import { postTurnToSlack } from "../../slack/slack-agent-starts.js";
import type { SlackBot } from "../../slack/slack-bot.js";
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
  HttpClient.HttpClient | GitHubApp | HostedEnvironment | SlackBot | Sandbox | SandboxRegistry
> = Layer.effect(
  SettledTurnListener,
  Effect.gen(function* () {
    const reach = yield* Effect.context<
      HttpClient.HttpClient | GitHubApp | HostedEnvironment | SlackBot | Sandbox | SandboxRegistry
    >();

    const apns = yield* Effect.serviceOption(ApnsSender);

    const reported = (turn: SettledAgentTurn) =>
      afterResponse(
        "a started agent's final message",
        reportToStarter(routedSessions, turn).pipe(
          Effect.provideContext(reach),
          outsideTransaction,
        ),
      );

    const posted = (turn: SettledAgentTurn) =>
      afterResponse(
        "an agent's turn on Slack",
        postTurnToSlack(turn).pipe(Effect.provideContext(reach), outsideTransaction),
      );

    const postedOnGitHub = (turn: SettledAgentTurn) =>
      afterResponse(
        "an agent's turn on GitHub",
        postTurnToGitHub(turn).pipe(Effect.provideContext(reach), outsideTransaction),
      );

    const pushed = (turn: SettledAgentTurn) =>
      afterResponse(
        "a settled turn's push",
        Option.match(apns, {
          onNone: () => Effect.void,
          onSome: (sender) =>
            outsideTransaction(
              pushSettledTurn(turn).pipe(Effect.provideService(ApnsSender, sender)),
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
              refreshLiveActivity(turn.userId, LIVE_ACTIVITY_CAUSE.ROUTINE).pipe(
                Effect.provideService(ApnsSender, sender),
              ),
            ),
        }),
      );

    const archived = (turn: SettledAgentTurn) =>
      afterResponse(
        "a finished automation run's archive",
        outsideTransaction(reconsiderRunArchiveAfterTurn(turn)),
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
        Effect.all(
          [
            turnEndCounted(turn),
            reported(turn),
            posted(turn),
            postedOnGitHub(turn),
            pushed(turn),
            refreshed(turn),
            archived(turn),
            handedOn(turn),
          ],
          { discard: true },
        ),
    };
  }),
);
