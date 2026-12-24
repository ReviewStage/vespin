import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type KeyRing,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import { openSlackBot } from "@repo/database/models/slack-installation-store";
import { slackManagerAppOfAgent } from "@repo/database/models/slack-manager-app-store";
import { SLACK_MANAGER_APP_STATE } from "@repo/database/storage-vocabulary";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { Config, Effect, Layer, Option, type Redacted, Result } from "effect";
import { HttpClient } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { IntegrationConnect } from "../integrations/integration-connect.js";
import { SlackApp } from "./slack-app.js";
import {
  type SlackAgentBot,
  SlackBot,
  type SlackBotService,
  type SlackFileTransfer,
  type SlackMemberCalls,
  type SlackMessageContent,
  type SlackWebApi,
  type SlackWorkspaceBot,
} from "./slack-bot-contract.js";
import { slackFileTransfer, slackWebApi } from "./slack-bot-transport.js";
import { memberVoiceOf, voiceBorrowableOf } from "./slack-member-voice.js";
import { managerFaceUrl, type SlackSender, slackSenderOf } from "./slack-sender.js";
import { slackWorkspaceBotOver } from "./slack-workspace-bot.js";

const CUSTOMIZE_SCOPE = "chat:write.customize";

function voicedBy(bot: SlackWorkspaceBot, sender: SlackSender | undefined): SlackAgentBot {
  if (sender === undefined) return { ...bot, managerApp: false };

  const voiced = (content: SlackMessageContent) => ({
    ...content,
    sender: content.sender ?? sender,
  });

  return {
    ...bot,
    managerApp: false,
    dm: (userId, content, threadTs) => bot.dm(userId, voiced(content), threadTs),
    post: (channel, content) => bot.post(channel, voiced(content)),
    reply: (channel, threadTs, content) => bot.reply(channel, threadTs, voiced(content)),
  };
}

function sharedBotFor(
  forWorkspace: SlackBotService["forWorkspace"],
  agent: Agent,
  origin: string | undefined,
): Effect.Effect<SlackAgentBot, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const bot = yield* forWorkspace(agent.organizationId);

    return voicedBy(bot, yield* slackSenderOf(agent, origin));
  });
}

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
    memberVoice: memberVoiceOf(api === undefined ? undefined : members, api),
    voiceBorrowable: voiceBorrowableOf(api),
    forWorkspace,
    forAgent: (agent) => sharedBotFor(forWorkspace, agent, undefined),
  };
}

const deploymentKeyRing = Effect.gen(function* () {
  const configured = yield* Config.option(
    Config.Redacted(PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS),
  );

  if (Option.isNone(configured)) return Option.none<KeyRing>();
  const ring = parseKeyRing(configured.value);

  if (Result.isSuccess(ring)) return Option.some(ring.success);
  yield* Effect.logError(
    `The Slack bot cannot read the provider key encryption keys: ${ring.failure}`,
  );

  return Option.none<KeyRing>();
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
      customizes: boolean,
      ownFace?: string,
    ) =>
      slackWorkspaceBotOver(
        organizationId,
        slackWebApi(token, members, client),
        slackFileTransfer(token, client),
        customizes,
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
            onSome: ({ token, scopes }) =>
              botOver(organizationId, token, scopes.includes(CUSTOMIZE_SCOPE)),
          }),
        ),
      );

    const forAgent: SlackBotService["forAgent"] = (agent) =>
      Effect.gen(function* () {
        const app = yield* slackManagerAppOfAgent(ring.value, agent.organizationId, agent.id).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning("The Slack bot could not read a Manager's app", failure._tag),
              Option.none(),
            ),
          ),
        );

        const installed = Option.flatMap(
          Option.filter(app, ({ state }) => state === SLACK_MANAGER_APP_STATE.INSTALLED),
          ({ bot }) => bot,
        );

        if (Option.isNone(installed)) return yield* sharedBotFor(forWorkspace, agent, origin);

        const token = installed.value.token;

        return {
          ...botOver(agent.organizationId, token, false, managerFaceUrl(agent, origin)),
          managerApp: true,
        };
      });

    const borrowed = slackWebApi(undefined, members, client);

    const memberVoice = memberVoiceOf(
      { ring: ring.value, api: (token) => slackWebApi(token, members, client) },
      borrowed,
    );

    const voiceBorrowable = voiceBorrowableOf(borrowed);

    return { configured: true, memberVoice, voiceBorrowable, forWorkspace, forAgent };
  }),
);

export {
  SLACK_MEMBER_REFUSAL,
  type SlackAgentBot,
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
  type SlackSendFailure,
  type SlackTeammate,
  type SlackThreadMessage,
  type SlackUpload,
  type SlackWebApi,
  type SlackWorkspaceBot,
  slackFailureWords,
} from "./slack-bot-contract.js";
