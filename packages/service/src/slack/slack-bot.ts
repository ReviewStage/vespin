import {
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import { openSlackBot } from "@repo/database/models/slack-installation-store";
import { slackManagerAppByAgentId } from "@repo/database/models/slack-manager-app-store";
import { SLACK_MANAGER_APP_STATE } from "@repo/database/storage-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { Config, Effect, Layer, Option, type Redacted, Result } from "effect";
import { HttpClient } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { IntegrationConnect } from "../integrations/integration-connect.js";
import { SlackApp } from "./slack-app.js";
import {
  SlackBot,
  type SlackBotService,
  type SlackFileTransfer,
  type SlackMemberCalls,
  type SlackOwnFace,
  type SlackWebApi,
} from "./slack-bot-contract.js";
import { sendSlackFile, slackFileTransfer, slackWebApi } from "./slack-bot-transport.js";
import { memberVoiceOf, voiceBorrowableOf } from "./slack-member-voice.js";
import { managerSlackFace } from "./slack-sender.js";
import { slackWorkspaceBotOver } from "./slack-workspace-bot.js";

export const slackBotConfigured: Effect.Effect<boolean, never, SlackBot | SlackApp> = Effect.gen(
  function* () {
    if (!(yield* SlackBot).configured) return false;

    return Result.isSuccess(yield* Effect.result((yield* SlackApp).settings));
  },
);

export function slackBotOver(
  api: SlackWebApi | undefined,
  transfer?: SlackFileTransfer,
  members?: SlackMemberCalls,
): SlackBotService {
  const forWorkspace: SlackBotService["forWorkspace"] = (organizationId) =>
    Effect.succeed(slackWorkspaceBotOver(organizationId, api, transfer));

  return {
    configured: api !== undefined,
    memberVoice: memberVoiceOf(api === undefined ? undefined : members, api, transfer),
    voiceBorrowable: voiceBorrowableOf(api),
    forWorkspace,
    forAgent: (agent) => forWorkspace(agent.organizationId),
  };
}

const deploymentKeyRing = Effect.gen(function* () {
  const configured = yield* Config.option(
    Config.Redacted(PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS),
  );

  return Result.getSuccess(parseKeyRing(Option.getOrUndefined(configured)));
});

export const slackBotFromEnvironment: Layer.Layer<
  SlackBot,
  Config.ConfigError,
  HostedEnvironment | HttpClient.HttpClient | IntegrationConnect
> = Layer.effect(
  SlackBot,
  Effect.gen(function* () {
    const ring = yield* deploymentKeyRing;

    if (Option.isNone(ring)) return slackBotOver(undefined);
    const members = (yield* IntegrationConnect)[INTEGRATION_PROVIDER.SLACK];
    const client = yield* HttpClient.HttpClient;
    const { deploymentOrigin: origin } = yield* HostedEnvironment;

    const botOver = (
      organizationId: string,
      token: Redacted.Redacted<string>,
      ownFace?: SlackOwnFace,
    ) =>
      slackWorkspaceBotOver(
        organizationId,
        slackWebApi(token, members, client),
        slackFileTransfer(token, client),
        ownFace,
      );

    const forWorkspace: SlackBotService["forWorkspace"] = (organizationId) =>
      openSlackBot(ring.value, organizationId).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning("The Slack bot could not read a workspace's token", failure._tag),
            Option.none(),
          ),
        ),
        Effect.map((opened) =>
          Option.match(opened, {
            onNone: () => slackWorkspaceBotOver(organizationId, undefined),
            onSome: ({ token }) => botOver(organizationId, token),
          }),
        ),
      );

    const forAgent: SlackBotService["forAgent"] = (agent) =>
      Effect.gen(function* () {
        if (agent.kind !== AGENT_KIND.MANAGER) return yield* forWorkspace(agent.organizationId);

        const app = yield* slackManagerAppByAgentId(ring.value, agent.id).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning("The Slack bot could not read a Manager's app", failure._tag),
              Option.none(),
            ),
          ),
        );

        const installed = Option.flatMap(
          Option.filter(
            app,
            ({ organizationId, state }) =>
              organizationId === agent.organizationId &&
              state === SLACK_MANAGER_APP_STATE.INSTALLED,
          ),
          ({ bot }) => bot,
        );

        return Option.match(installed, {
          onNone: () => slackWorkspaceBotOver(agent.organizationId, undefined),
          onSome: ({ token }) =>
            botOver(agent.organizationId, token, managerSlackFace(agent, origin)),
        });
      });

    const borrowed = slackWebApi(undefined, members, client);

    const memberVoice = memberVoiceOf(
      { ring: ring.value, api: (token) => slackWebApi(token, members, client) },
      borrowed,
      { send: sendSlackFile },
    );

    const voiceBorrowable = voiceBorrowableOf(borrowed);

    return { configured: true, memberVoice, voiceBorrowable, forWorkspace, forAgent };
  }),
);

export {
  SLACK_MEMBER_REFUSAL,
  type SlackBlock,
  SlackBot,
  SlackBotFailure,
  type SlackBotService,
  type SlackChannel,
  type SlackFileBody,
  SlackFileFailure,
  type SlackFileTransfer,
  type SlackMemberCalls,
  SlackMemberRefusal,
  type SlackMessage,
  type SlackMessageContent,
  type SlackOwnFace,
  type SlackSendFailure,
  type SlackSpeaker,
  type SlackTeammate,
  type SlackThreadMessage,
  type SlackUpload,
  type SlackWebApi,
  type SlackWorkspaceBot,
  slackFailureWords,
} from "./slack-bot-contract.js";
