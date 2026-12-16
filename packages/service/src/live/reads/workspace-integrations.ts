import { queryBuilder } from "@repo/database/core/query";
import { INTEGRATION_INSTALLATION_STATUS } from "@repo/database/integration-vocabulary";
import { workspaceReachableBy } from "@repo/database/models/workspace-store";
import { integrationInstallation } from "@repo/database/schemas/integration-installation";
import {
  slackChannelRepository,
  slackInstallation,
} from "@repo/database/schemas/slack-installation";
import { TOPIC } from "@repo/database/sync/notification";
import {
  integrationInstallationSync,
  memberSync,
  slackChannelRepositorySync,
  slackInstallationSync,
} from "@repo/database/sync/tables";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_INTEGRATIONS_READ } from "@repo/features/workspace-integrations-live";
import { and, eq, isNotNull } from "drizzle-orm";
import { Effect, Result } from "effect";
import { slackBotConfigured } from "../../slack/slack-bot.js";
import { LinearApp } from "../../triggers/linear/linear-app-config.js";
import { SentryApp } from "../../triggers/sentry/sentry-app-config.js";
import { bindLiveRead, columnAs, liveRowsStatement } from "../live-read-binding.js";
import { admitWorkspaceMember } from "./workspace-member.js";

export const workspaceIntegrationsRead = bindLiveRead(WORKSPACE_INTEGRATIONS_READ, {
  reads: [
    integrationInstallationSync,
    slackInstallationSync,
    slackChannelRepositorySync,
    memberSync,
  ],
  topics: ({ userId, workspaceId }) => [
    [TOPIC.WORKSPACE_INTEGRATIONS, workspaceId],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, workspaceId }) => {
    const reached = workspaceReachableBy(userId, workspaceId);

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
            defaultRepository: slackInstallation.defaultRepository,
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
            channelId: slackChannelRepository.channelId,
            repository: columnAs<string>(slackChannelRepository.repository),
          },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(slackChannelRepository)
            .where(
              and(
                eq(slackChannelRepository.organizationId, workspaceId),
                isNotNull(slackChannelRepository.repository),
                reached,
              ),
            ),
      ),
      slackChannelManagers: liveRowsStatement(
        WORKSPACE_INTEGRATIONS_READ.parts.slackChannelManagers,
        {
          ordered: false,
          columns: {
            channelId: slackChannelRepository.channelId,
            managerId: columnAs<string>(slackChannelRepository.managerId),
          },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(slackChannelRepository)
            .where(
              and(
                eq(slackChannelRepository.organizationId, workspaceId),
                isNotNull(slackChannelRepository.managerId),
                reached,
              ),
            ),
      ),
    };
  },
  admit: admitWorkspaceMember,
  beside: ({ params }) =>
    Effect.gen(function* () {
      const sentry = yield* SentryApp;
      const linear = yield* LinearApp;

      return {
        linearConfigured: Result.isSuccess(
          yield* Effect.result(linear.workspaceSettings(params.workspaceId)),
        ),
        sentryConfigured: Result.isSuccess(
          yield* Effect.result(sentry.workspaceSettings(params.workspaceId)),
        ),
        slackConfigured: yield* slackBotConfigured,
      };
    }),
});
