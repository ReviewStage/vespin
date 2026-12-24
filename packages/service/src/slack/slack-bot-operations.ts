import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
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
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Data, Effect, Option } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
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

export const readSlackBot = Effect.fn("web/readSlackBot")(function* (
  db: MemberDatabase,
  workspaceId: string,
) {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

  return yield* workspaceSlackBot(workspace);
});

export const listWorkspaceSlackChannels = Effect.fn("web/listWorkspaceSlackChannels")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSlackBotChannels, HostedRefusal, DatabaseServices | SlackBot> {
  const {
    workspace: { id },
  } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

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
  db: MemberDatabase,
  workspaceId: string,
  origin: string,
) {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);

  const settings = yield* (yield* SlackApp).settings.pipe(
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

  const state = yield* hostedStoreOrUnavailable(
    openIntegrationInstallIntent(INSTALL_INTENT_PROVIDER.SLACK, db.userId, workspace.id),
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
  db: MemberDatabase,
  workspaceId: string,
) {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const txid = yield* hostedStoreOrUnavailable(deleteSlackInstallation(workspace.id));

  return withTxid(yield* workspaceSlackBot(workspace), txid);
});

export const setSlackNotifications = Effect.fn("web/setSlackNotifications")(function* (
  db: MemberDatabase,
  workspaceId: string,
  notifications: boolean,
) {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const txid = yield* hostedStoreOrUnavailable(writeSlackNotifications(db.userId, notifications));

  return { ...(yield* workspaceSlackBot(workspace)), txid };
});

export const connectedSlackBot = Effect.fn("web/connectedSlackBot")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSlackBot, HostedRefusal, SlackBotServices> {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const installation = yield* hostedStoreOrUnavailable(workspaceSlackInstallation(workspace.id));

  if (Option.isNone(installation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (!(yield* SlackBot).configured) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  return yield* workspaceSlackBot(workspace);
});

export const updateSlackBot = Effect.fn("web/updateSlackBot")(function* (
  db: MemberDatabase,
  workspaceId: string,
  update: SlackBotUpdate,
): Effect.fn.Return<
  WorkspaceSlackBot,
  HostedRefusal | SlackBotUpdateUnconfirmed,
  SlackBotServices
> {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const { notifications } = update;

  const txid =
    notifications === undefined
      ? Option.none<string>()
      : Option.some(
          yield* hostedStoreOrUnavailable(writeSlackNotifications(db.userId, notifications)),
        );

  const answered = yield* workspaceSlackBot(workspace).pipe(
    Effect.mapError(() => new SlackBotUpdateUnconfirmed()),
  );

  return withTxid(answered, txid);
});
