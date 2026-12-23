import type { DatabaseServices } from "@repo/database/core/query";
import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import {
  deleteSlackInstallation,
  workspaceSlackInstallation,
  writeSlackNotifications,
} from "@repo/database/models/slack-installation-store";
import type { Workspace } from "@repo/database/models/workspace-store";
import type { WorkspaceSlackBot, WorkspaceSlackBotChannels } from "@repo/features/slack-bot-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Data, Effect, Option } from "effect";
import { answeredWorkspace, managedWorkspace } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { SLACK_BOT_SCOPES, SlackApp } from "./slack-app.js";
import { SlackBot, slackBotConfigured } from "./slack-bot.js";
import { reachedChannels } from "./slack-channels.js";
import { slackAuthorizeUrl, slackInstallCallback } from "./slack-install-app.js";

export class SlackBotUpdateUnconfirmed extends Data.TaggedError("SlackBotUpdateUnconfirmed") {}

export interface SlackBotUpdate {
  readonly notifications?: boolean;
}

type SlackBotServices = DatabaseServices | SlackBot | SlackApp;

const workspaceSlackBot = Effect.fn("web/workspaceSlackBot")(function* (
  workspace: Workspace,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, SlackBotServices> {
  const configured = yield* slackBotConfigured;
  const installation = yield* hostedStoreOrUnavailable(workspaceSlackInstallation(workspace.id));

  if (Option.isNone(installation)) return { configured };
  const { teamId, teamName } = installation.value;

  return {
    configured,
    team: { id: teamId, name: teamName },
    notifications: true,
    ...(managesWorkspace(workspace) ? { channels: [] } : undefined),
  };
});

function withTxid(slackBot: WorkspaceSlackBot, txid: Option.Option<string>): WorkspaceSlackBot {
  return Option.match(txid, {
    onNone: () => slackBot,
    onSome: (id) => ({ ...slackBot, txid: id }),
  });
}

const connectedWorkspace = Effect.fn("web/slackBotConnected")(function* (
  userId: string,
  workspaceId: string,
) {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const installation = yield* hostedStoreOrUnavailable(workspaceSlackInstallation(workspace.id));

  if (Option.isNone(installation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { configured, forWorkspace } = yield* SlackBot;

  if (!configured) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  return { workspace, bot: yield* forWorkspace(workspace.id) };
});

export const readSlackBot = Effect.fn("web/readSlackBot")(function* (
  userId: string,
  workspaceId: string,
) {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  return yield* workspaceSlackBot(workspace);
});

export const listWorkspaceSlackChannels = Effect.fn("web/listWorkspaceSlackChannels")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSlackBotChannels, HostedRefusal, DatabaseServices | SlackBot> {
  const { id } = yield* answeredWorkspace(userId, workspaceId);
  const bot = yield* (yield* SlackBot).forWorkspace(id);

  if (!bot.connected) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const listed = yield* reachedChannels(bot);

  if (Option.isNone(listed)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  return {
    channels: listed.value
      .filter((channel) => !channel.private)
      .map((channel) => ({
        id: channel.id,
        name: channel.name,
        private: channel.private,
        joined: channel.member,
      })),
  };
});

export const installSlackBot = Effect.fn("web/installSlackBot")(function* (
  userId: string,
  workspaceId: string,
  origin: string,
) {
  const workspace = yield* managedWorkspace(userId, workspaceId);

  const settings = yield* (yield* SlackApp).settings.pipe(
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

  const state = yield* hostedStoreOrUnavailable(
    openIntegrationInstallIntent(INSTALL_INTENT_PROVIDER.SLACK, userId, workspace.id),
  );

  return {
    url: slackAuthorizeUrl(
      settings.clientId,
      SLACK_BOT_SCOPES,
      state,
      slackInstallCallback(origin),
    ),
  };
});

export const disconnectSlackBot = Effect.fn("web/disconnectSlackBot")(function* (
  userId: string,
  workspaceId: string,
) {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const txid = yield* hostedStoreOrUnavailable(deleteSlackInstallation(workspace.id));

  return withTxid(yield* workspaceSlackBot(workspace), txid);
});

export const setSlackNotifications = Effect.fn("web/setSlackNotifications")(function* (
  userId: string,
  workspaceId: string,
  notifications: boolean,
) {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const txid = yield* hostedStoreOrUnavailable(writeSlackNotifications(userId, notifications));

  return { ...(yield* workspaceSlackBot(workspace)), txid };
});

export const setSlackDefaultRepository = Effect.fn("web/setSlackDefaultRepository")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, SlackBotServices> {
  const { workspace } = yield* connectedWorkspace(userId, workspaceId);

  return yield* workspaceSlackBot(workspace);
});

export const changeSlackChannel = Effect.fn("web/changeSlackChannel")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, SlackBotServices> {
  const { workspace } = yield* connectedWorkspace(userId, workspaceId);

  return yield* workspaceSlackBot(workspace);
});

export const updateSlackBot = Effect.fn("web/updateSlackBot")(function* (
  userId: string,
  workspaceId: string,
  update: SlackBotUpdate,
): Effect.fn.Return<
  WorkspaceSlackBot,
  HostedRefusal | SlackBotUpdateUnconfirmed,
  SlackBotServices
> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const { notifications } = update;

  const txid =
    notifications === undefined
      ? Option.none<string>()
      : Option.some(
          yield* hostedStoreOrUnavailable(writeSlackNotifications(userId, notifications)),
        );

  const answered = yield* workspaceSlackBot(workspace).pipe(
    Effect.mapError(() => new SlackBotUpdateUnconfirmed()),
  );

  return withTxid(answered, txid);
});
