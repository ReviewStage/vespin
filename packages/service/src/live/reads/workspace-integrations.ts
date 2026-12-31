import { queryBuilder } from "@repo/database/core/query";
import { INTEGRATION_INSTALLATION_STATUS } from "@repo/database/integration-vocabulary";
import { integrationInstallation } from "@repo/database/schemas/integration-installation";
import { slackInstallation } from "@repo/database/schemas/slack-installation";
import { TOPIC } from "@repo/database/sync/notification";
import { integrationInstallationSync, slackInstallationSync } from "@repo/database/sync/tables";
import { LIVE_USER_QUERY } from "@repo/features/live-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_INTEGRATIONS_READ } from "@repo/features/workspace-integrations-live";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { DiscordServer, discordGuildOfWorkspace } from "../../discord/discord-server.js";
import { slackBotConfigured } from "../../slack/slack-bot.js";
import { LinearApp } from "../../triggers/linear/linear-app-config.js";
import { SentryApp } from "../../triggers/sentry/sentry-app-config.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const workspaceIntegrationsRead = bindLiveRead(WORKSPACE_INTEGRATIONS_READ, {
  scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
  reads: [integrationInstallationSync, slackInstallationSync],
  topics: ({ userId, workspaceId }) => [
    [TOPIC.WORKSPACE_INTEGRATIONS, workspaceId],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ workspaceId }, reached) => {
    return {
      linearOrganizations: liveRowsStatement(
        WORKSPACE_INTEGRATIONS_READ.parts.linearOrganizations,
        {
          ordered: false,
          columns: {
            organizationId: integrationInstallation.externalId,
            name: integrationInstallation.accountLabel,
          },
          instants: { createdAt: integrationInstallation.createdAt },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(integrationInstallation)
            .where(
              and(
                eq(integrationInstallation.organizationId, workspaceId),
                eq(integrationInstallation.provider, TRIGGER_PROVIDER.LINEAR),
                eq(integrationInstallation.status, INTEGRATION_INSTALLATION_STATUS.ACTIVE),
                reached,
              ),
            ),
      ),
      sentryInstallations: liveRowsStatement(
        WORKSPACE_INTEGRATIONS_READ.parts.sentryInstallations,
        {
          ordered: false,
          columns: {
            installationId: integrationInstallation.externalId,
            account: integrationInstallation.accountLabel,
          },
          instants: { createdAt: integrationInstallation.createdAt },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(integrationInstallation)
            .where(
              and(
                eq(integrationInstallation.organizationId, workspaceId),
                eq(integrationInstallation.provider, TRIGGER_PROVIDER.SENTRY),
                eq(integrationInstallation.status, INTEGRATION_INSTALLATION_STATUS.ACTIVE),
                reached,
              ),
            ),
      ),
      slackInstallation: liveRowsStatement(
        WORKSPACE_INTEGRATIONS_READ.parts.slackInstallation,
        {
          ordered: false,
          columns: {
            workspaceId: slackInstallation.organizationId,
            teamId: slackInstallation.teamId,
            teamName: slackInstallation.teamName,
            defaultRepository: sql<string | null>`null`,
          },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(slackInstallation)
            .where(and(eq(slackInstallation.organizationId, workspaceId), reached)),
      ),
      slackChannelRepositories: liveRowsStatement(
        WORKSPACE_INTEGRATIONS_READ.parts.slackChannelRepositories,
        {
          ordered: false,
          columns: {
            channelId: sql<string>`''`,
            repository: sql<string>`''`,
          },
        },
        (selection) => queryBuilder.select(selection).from(slackInstallation).where(sql`false`),
      ),
    };
  },
  beside: ({ params }) =>
    Effect.gen(function* () {
      const sentry = yield* SentryApp;
      const linear = yield* LinearApp;

      const discord = yield* discordGuildOfWorkspace(
        yield* DiscordServer,
        params[LIVE_USER_QUERY],
        params.workspaceId,
      );

      return {
        linearConfigured: yield* linear.configured(params.workspaceId),
        sentryConfigured: yield* sentry.configured(params.workspaceId),
        slackConfigured: yield* slackBotConfigured,
        ...(Option.isSome(discord) ? { discordConnected: true } : undefined),
      };
    }),
});
