import type { DatabaseServices } from "@repo/database/core/query";
import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import {
  deleteSlackInstallation,
  slackDefaultRepository,
  slackNotificationsOn,
  workspaceSlackInstallation,
  writeSlackDefaultRepository,
  writeSlackNotifications,
} from "@repo/database/models/slack-installation-store";
import type { Workspace } from "@repo/database/models/workspace-store";
import type { WorkspaceSlackBot } from "@repo/features/slack-bot-wire";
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
import { SlackBot, slackBotConfigured } from "./slack-bot.js";
import { slackAuthorizeUrl, slackInstallCallback } from "./slack-install-app.js";

export class SlackBotUpdateUnconfirmed extends Data.TaggedError("SlackBotUpdateUnconfirmed") {}

export interface SlackBotUpdate {
  readonly notifications?: boolean;
  readonly defaultRepository?: string | null;
}

type SlackBotWriteServices =
  | DatabaseServices
  | SlackBot
  | SlackApp
  | GitHubApp
  | HttpClient.HttpClient;

const workspaceSlackBot = Effect.fn("web/workspaceSlackBot")(function* (
  workspace: Workspace,
  userId: string,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, DatabaseServices | SlackBot | SlackApp> {
  const configured = yield* slackBotConfigured;
  const installation = yield* hostedStoreOrUnavailable(workspaceSlackInstallation(workspace.id));

  if (Option.isNone(installation)) return { configured };
  const { teamId, teamName } = installation.value;
  const notifications = yield* hostedStoreOrUnavailable(slackNotificationsOn(userId));

  const defaultRepository = yield* hostedStoreOrUnavailable(slackDefaultRepository(workspace.id));

  return {
    configured,
    team: { id: teamId, name: teamName },
    notifications,
    ...(defaultRepository === null ? undefined : { defaultRepository }),
    ...(managesWorkspace(workspace) ? { channels: [] } : undefined),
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
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, SlackBotWriteServices> {
  const { workspace } = yield* connectedWorkspace(userId, workspaceId);

  return yield* workspaceSlackBot(workspace, userId);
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
  const { notifications, defaultRepository } = update;

  const workspace =
    defaultRepository === undefined
      ? yield* answeredWorkspace(userId, workspaceId)
      : (yield* connectedWorkspace(userId, workspaceId)).workspace;

  const reachedDefault =
    defaultRepository === undefined
      ? undefined
      : yield* reachedRepository(workspace.id, userId, defaultRepository);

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

    return txid;
  });

  const client = yield* SqlClient.SqlClient;
  const txid = yield* hostedStoreOrUnavailable(client.withTransaction(written));

  const answered = yield* workspaceSlackBot(workspace, userId).pipe(
    Effect.mapError(() => new SlackBotUpdateUnconfirmed()),
  );

  return withTxid(answered, txid);
});
