import type { DatabaseServices } from "@repo/database/core/query";
import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import {
  deleteSlackInstallation,
  type SlackChannelAnswerer,
  type SlackChannelRepository,
  slackNotificationsOn,
  slackStartRepositories,
  workspaceSlackInstallation,
  writeSlackChannelAnswerer,
  writeSlackDefaultRepository,
  writeSlackNotifications,
} from "@repo/database/models/slack-installation-store";
import type { Workspace } from "@repo/database/models/workspace-store";
import type {
  SlackBotChannel,
  WorkspaceSlackBot,
  workspaceSlackBotChannelRequestSchema,
} from "@repo/features/slack-bot-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Data, Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import * as SqlClient from "effect/sql/SqlClient";
import { answeredWorkspace, managedWorkspace } from "../accounts/workspace-access.js";
import type { GitHubApp } from "../github/github-app.js";
import { workspaceRepository } from "../github/workspace-repository.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { SLACK_BOT_SCOPES, SlackApp } from "./slack-app.js";
import { SlackBot, type SlackWorkspaceBot, slackBotConfigured } from "./slack-bot.js";
import { slackAuthorizeUrl, slackInstallCallback } from "./slack-install-app.js";
import { workspaceManager } from "./slack-manager-app-reach.js";

export type SlackChannelChange = Omit<
  typeof workspaceSlackBotChannelRequestSchema.Type,
  "workspaceId"
>;

export interface SlackBotUpdate {
  readonly notifications?: boolean;
  readonly defaultRepository?: string | null;
  readonly channel?: SlackChannelChange;
}

class SlackChannelRefused extends Data.TaggedError("SlackChannelRefused") {}

export class SlackBotUpdateUnconfirmed extends Data.TaggedError("SlackBotUpdateUnconfirmed") {}

type SlackBotWriteServices =
  | DatabaseServices
  | SlackBot
  | SlackApp
  | GitHubApp
  | HttpClient.HttpClient;

const listedChannels = Effect.fn("web/slackBotChannels")(function* (
  bot: SlackWorkspaceBot,
  channels: readonly SlackChannelRepository[],
) {
  const listed = yield* bot.channels;

  if (Option.isNone(listed)) return undefined;
  const named = new Map(channels.map((channel) => [channel.channelId, channel]));

  return listed.value.map(({ id, name, private: isPrivate, member }): SlackBotChannel => {
    const answerer = named.get(id);

    return {
      id,
      name,
      private: isPrivate,
      member,
      ...(answerer?.repository == null ? undefined : { repository: answerer.repository }),
      ...(answerer?.managerId == null ? undefined : { managerId: answerer.managerId }),
    };
  });
});

const workspaceSlackBot = Effect.fn("web/workspaceSlackBot")(function* (
  workspace: Workspace,
  userId: string,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, DatabaseServices | SlackBot | SlackApp> {
  const { forWorkspace } = yield* SlackBot;
  const configured = yield* slackBotConfigured;
  const installation = yield* hostedStoreOrUnavailable(workspaceSlackInstallation(workspace.id));

  if (Option.isNone(installation)) return { configured };
  const { teamId, teamName } = installation.value;
  const notifications = yield* hostedStoreOrUnavailable(slackNotificationsOn(userId));

  const { defaultRepository, channels } = yield* hostedStoreOrUnavailable(
    slackStartRepositories(workspace.id),
  );

  const listed = managesWorkspace(workspace)
    ? yield* listedChannels(yield* forWorkspace(workspace.id), channels)
    : undefined;

  return {
    configured,
    team: { id: teamId, name: teamName },
    notifications,
    ...(defaultRepository === null ? undefined : { defaultRepository }),
    ...(listed === undefined ? undefined : { channels: listed }),
  };
});

function withTxid(slackBot: WorkspaceSlackBot, txid: Option.Option<string>): WorkspaceSlackBot {
  return Option.match(txid, {
    onNone: () => slackBot,
    onSome: (id) => ({ ...slackBot, txid: id }),
  });
}

const reachedRepository = Effect.fn("web/slackBotRepository")(function* (
  workspaceId: string,
  userId: string,
  repository: string | null,
): Effect.fn.Return<
  string | null,
  HostedRefusal,
  DatabaseServices | GitHubApp | HttpClient.HttpClient
> {
  if (repository === null) return null;
  const reached = yield* workspaceRepository(workspaceId, repository, userId);

  return reached.repository.fullName;
});

const reachedManager = Effect.fn("web/slackBotManager")(function* (
  workspaceId: string,
  userId: string,
  managerId: string,
): Effect.fn.Return<string, HostedRefusal, DatabaseServices> {
  const manager = yield* workspaceManager(userId, workspaceId, managerId);

  if (manager.archivedAt !== null || isChiefOfStaff(manager)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return manager.id;
});

const reachedAnswerer = Effect.fn("web/slackBotChannelAnswerer")(function* (
  workspaceId: string,
  userId: string,
  change: SlackChannelChange,
): Effect.fn.Return<
  SlackChannelAnswerer | null | undefined,
  HostedRefusal,
  DatabaseServices | GitHubApp | HttpClient.HttpClient
> {
  const { member, repository, managerId } = change;

  if (member === false) return null;

  if (repository !== undefined && managerId !== undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (managerId !== undefined) {
    return managerId === null
      ? null
      : { managerId: yield* reachedManager(workspaceId, userId, managerId) };
  }

  if (repository === undefined) return undefined;
  const reached = yield* reachedRepository(workspaceId, userId, repository);

  return reached === null ? null : { repository: reached };
});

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

  return yield* workspaceSlackBot(workspace, userId);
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

  return withTxid(yield* workspaceSlackBot(workspace, userId), txid);
});

export const setSlackNotifications = Effect.fn("web/setSlackNotifications")(function* (
  userId: string,
  workspaceId: string,
  notifications: boolean,
) {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const txid = yield* hostedStoreOrUnavailable(writeSlackNotifications(userId, notifications));

  return { ...(yield* workspaceSlackBot(workspace, userId)), txid };
});

export const setSlackDefaultRepository = Effect.fn("web/setSlackDefaultRepository")(function* (
  userId: string,
  workspaceId: string,
  repository: string | null,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, SlackBotWriteServices> {
  const { workspace } = yield* connectedWorkspace(userId, workspaceId);
  const reached = yield* reachedRepository(workspace.id, userId, repository);
  const txid = yield* hostedStoreOrUnavailable(writeSlackDefaultRepository(workspace.id, reached));

  return withTxid(yield* workspaceSlackBot(workspace, userId), txid);
});

export const changeSlackChannel = Effect.fn("web/changeSlackChannel")(function* (
  userId: string,
  workspaceId: string,
  change: SlackChannelChange,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, SlackBotWriteServices> {
  const { workspace, bot } = yield* connectedWorkspace(userId, workspaceId);
  const { channelId } = change;

  const answerer = yield* reachedAnswerer(workspace.id, userId, change);

  if (change.member === false) {
    if (!(yield* bot.leave(channelId))) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  if (change.member === true && !(yield* bot.join(channelId))) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  const txid =
    answerer === undefined
      ? Option.none<string>()
      : yield* hostedStoreOrUnavailable(
          writeSlackChannelAnswerer(workspace.id, channelId, answerer),
        );

  return withTxid(yield* workspaceSlackBot(workspace, userId), txid);
});

export const updateSlackBot = Effect.fn("web/updateSlackBot")(function* (
  userId: string,
  workspaceId: string,
  update: SlackBotUpdate,
): Effect.fn.Return<
  WorkspaceSlackBot,
  HostedRefusal | SlackBotUpdateUnconfirmed,
  SlackBotWriteServices
> {
  const { notifications, defaultRepository, channel } = update;
  const manages = defaultRepository !== undefined || channel !== undefined;

  const { workspace, bot } = manages
    ? yield* connectedWorkspace(userId, workspaceId)
    : { workspace: yield* answeredWorkspace(userId, workspaceId), bot: undefined };

  const reachedDefault =
    defaultRepository === undefined
      ? undefined
      : yield* reachedRepository(workspace.id, userId, defaultRepository);

  const channelAnswerer =
    channel === undefined ? undefined : yield* reachedAnswerer(workspace.id, userId, channel);

  const written = Effect.gen(function* () {
    let txid = Option.none<string>();

    if (notifications !== undefined) {
      txid = Option.some(yield* writeSlackNotifications(userId, notifications));
    }

    if (reachedDefault !== undefined) {
      txid = Option.orElse(
        yield* writeSlackDefaultRepository(workspace.id, reachedDefault),
        () => txid,
      );
    }

    if (channel !== undefined && channelAnswerer !== undefined) {
      txid = Option.orElse(
        yield* writeSlackChannelAnswerer(workspace.id, channel.channelId, channelAnswerer),
        () => txid,
      );
    }

    return txid;
  });

  let slackMoved = false;

  const membership = (txid: Option.Option<string>) =>
    Effect.gen(function* () {
      if (channel?.member === undefined || bot === undefined) return txid;

      const done = channel.member
        ? yield* bot.join(channel.channelId)
        : yield* bot.leave(channel.channelId);

      if (!done) return yield* Effect.fail(new SlackChannelRefused());
      slackMoved = true;

      return txid;
    });

  const client = yield* SqlClient.SqlClient;

  const txid = yield* client.withTransaction(Effect.flatMap(written, membership)).pipe(
    Effect.catch((failure): Effect.Effect<never, HostedRefusal | SlackBotUpdateUnconfirmed> => {
      if (failure instanceof SlackChannelRefused) return Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      const refused = hostedStoreOrUnavailable(Effect.fail(failure));

      return slackMoved
        ? Effect.andThen(Effect.ignore(refused), Effect.fail(new SlackBotUpdateUnconfirmed()))
        : refused;
    }),
  );

  const answered = yield* workspaceSlackBot(workspace, userId).pipe(
    Effect.mapError(() => new SlackBotUpdateUnconfirmed()),
  );

  return withTxid(answered, txid);
});
