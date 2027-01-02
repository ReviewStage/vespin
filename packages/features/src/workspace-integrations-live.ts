import type { WorkspaceLinear } from "@repo/wire/workspace-linear";
import type { WorkspaceSentry } from "@repo/wire/workspace-sentry";
import { Schema } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import type { WorkspaceSlackBot } from "./slack-bot-wire.js";

export const WORKSPACE_INTEGRATIONS_READ = liveRead({
  name: LIVE_READ.WORKSPACE_INTEGRATIONS,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_INTEGRATIONS,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    linearOrganizations: liveRows({
      row: Schema.Struct({
        organizationId: Schema.String,
        name: Schema.NullOr(Schema.String),
        createdAt: countedNumber,
      }),
      key: "organizationId",
      order: [
        ["createdAt", ORDER.ASC],
        ["organizationId", ORDER.ASC],
      ],
    }),
    sentryInstallations: liveRows({
      row: Schema.Struct({
        installationId: Schema.String,
        account: Schema.NullOr(Schema.String),
        createdAt: countedNumber,
      }),
      key: "installationId",
      order: [
        ["createdAt", ORDER.ASC],
        ["installationId", ORDER.ASC],
      ],
    }),
    slackInstallation: liveRows({
      row: Schema.Struct({
        workspaceId: Schema.String,
        teamId: Schema.String,
        teamName: Schema.String,
        defaultRepository: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
      key: "workspaceId",
      order: [["teamId", ORDER.ASC]],
    }),
    slackChannelRepositories: liveRows({
      row: Schema.Struct({ channelId: Schema.String, repository: Schema.String }),
      key: "channelId",
      order: [["channelId", ORDER.ASC]],
      optional: true,
    }),
  },
  beside: {
    linearConfigured: Schema.Boolean,
    sentryConfigured: Schema.Boolean,
    slackConfigured: Schema.Boolean,
    discordConnected: Schema.optionalKey(Schema.Boolean),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type WorkspaceIntegrationsLiveAnswer = LiveReadAnswer<typeof WORKSPACE_INTEGRATIONS_READ>;

export type LinearOrganizationLiveRow = LiveRowOf<
  typeof WORKSPACE_INTEGRATIONS_READ.parts.linearOrganizations
>;

export type SentryInstallationLiveRow = LiveRowOf<
  typeof WORKSPACE_INTEGRATIONS_READ.parts.sentryInstallations
>;

export type SlackInstallationLiveRow = LiveRowOf<
  typeof WORKSPACE_INTEGRATIONS_READ.parts.slackInstallation
>;

export type WorkspaceIntegrationsLiveRows = typeof WORKSPACE_INTEGRATIONS_READ.rows.Type;

export interface WorkspaceSlack {
  readonly configured: boolean;
  readonly team?: NonNullable<WorkspaceSlackBot["team"]>;
}

export interface WorkspaceIntegrations {
  readonly linear: WorkspaceLinear;
  readonly sentry: WorkspaceSentry;
  readonly slack: WorkspaceSlack;
  readonly discordConnected?: boolean;
}

export function linearReachable(linear: WorkspaceLinear): boolean {
  return linear.configured || linear.organizations.length > 0;
}

export interface IntegrationsConfigured {
  readonly linearConfigured: boolean;
  readonly sentryConfigured: boolean;
  readonly slackConfigured: boolean;
  readonly discordConnected?: boolean;
}

function linearOfLiveRows(
  configured: boolean,
  rows: readonly LinearOrganizationLiveRow[],
): WorkspaceLinear {
  return {
    configured,
    organizations: orderedLiveRows(WORKSPACE_INTEGRATIONS_READ.parts.linearOrganizations, rows).map(
      (row) =>
        row.name === null
          ? { organizationId: row.organizationId }
          : { organizationId: row.organizationId, name: row.name },
    ),
  };
}

function sentryOfLiveRows(
  configured: boolean,
  rows: readonly SentryInstallationLiveRow[],
): WorkspaceSentry {
  return {
    configured,
    installations: orderedLiveRows(WORKSPACE_INTEGRATIONS_READ.parts.sentryInstallations, rows).map(
      (row) =>
        row.account === null
          ? { installationId: row.installationId }
          : { installationId: row.installationId, account: row.account },
    ),
  };
}

function slackOfLiveRows(
  configured: boolean,
  installation: SlackInstallationLiveRow | undefined,
): WorkspaceSlack {
  if (installation === undefined) return { configured };

  return {
    configured,
    team: { id: installation.teamId, name: installation.teamName },
  };
}

export function workspaceIntegrationsOfLive(
  configured: IntegrationsConfigured,
  rows: WorkspaceIntegrationsLiveRows,
): WorkspaceIntegrations {
  return {
    linear: linearOfLiveRows(configured.linearConfigured, rows.linearOrganizations),
    sentry: sentryOfLiveRows(configured.sentryConfigured, rows.sentryInstallations),
    slack: slackOfLiveRows(configured.slackConfigured, rows.slackInstallation[0]),
    ...(configured.discordConnected === true ? { discordConnected: true } : undefined),
  };
}
