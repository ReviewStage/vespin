import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { GITHUB_INSTALLATION_STATUS } from "@repo/database/github-installation-vocabulary";
import { SERVED_EXPERIMENT_ROWS } from "@repo/database/models/workspace-experiment-store";
import {
  FORMER_SLUGS,
  INVITED_BY_NAME,
  LIVE_PHOTO_VERSION,
  WORKSPACE_NAME,
  WORKSPACE_OWNER_IMAGE,
} from "@repo/database/models/workspace-store";
import { member, organization, user } from "@repo/database/schemas/auth";
import { githubApprovalRequest } from "@repo/database/schemas/github-approval-request";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import {
  githubApprovalRequestSync,
  githubInstallationSync,
  invitationSync,
  memberSync,
  organizationSync,
  personalWorkspaceSync,
  userSync,
  workspaceExperimentSync,
  workspaceFormerSlugSync,
} from "@repo/database/sync/tables";
import { WORKSPACES_READ } from "@repo/features/workspace-live";
import { and, eq, sql } from "drizzle-orm";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { bindLiveRead, liveRowsStatement, outerJoined, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const workspacesRead = bindLiveRead(WORKSPACES_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [
    memberSync,
    organizationSync,
    personalWorkspaceSync,
    userSync,
    githubApprovalRequestSync,
    githubInstallationSync,
    workspaceFormerSlugSync,
    workspaceExperimentSync,
    invitationSync,
  ],
  look: QUIET_LOOK,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId }, viewer) => ({
    workspaces: liveRowsStatement(
      WORKSPACES_READ.parts.workspaces,
      {
        ordered: false,
        columns: {
          id: organization.id,
          name: WORKSPACE_NAME,
          slug: organization.slug,
          own: sql<boolean>`${personalWorkspace.userId} is not null`,
          personal: sql<boolean>`exists(select 1 from ${personalWorkspace} as "first" where "first"."organization_id" = ${organization.id})`,
          role: member.role,
          memberCount: sql<number>`(select count(*)::int from ${member} as "members" where "members"."organization_id" = ${organization.id})`,
          photoVersion: LIVE_PHOTO_VERSION,
          ownerImage: WORKSPACE_OWNER_IMAGE,
          formerSlugs: FORMER_SLUGS,
          inviterName: INVITED_BY_NAME,
          pullRequestFooter: sql<boolean>`true`,
        },
        instants: { githubApprovalRequestedAt: outerJoined(githubApprovalRequest.requestedAt) },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(member)
          .innerJoin(organization, eq(organization.id, member.organizationId))
          .leftJoin(
            personalWorkspace,
            and(
              eq(personalWorkspace.organizationId, organization.id),
              eq(personalWorkspace.userId, userId),
            ),
          )
          .leftJoin(
            githubApprovalRequest,
            eq(githubApprovalRequest.organizationId, organization.id),
          )
          .where(selfScope(viewer, member.userId)),
    ),
    installations: liveRowsStatement(
      WORKSPACES_READ.parts.installations,
      {
        ordered: false,
        columns: {
          workspaceId: githubInstallation.organizationId,
          installationId: sql<number>`${githubInstallation.installationId}::float8`,
          accountId: sql<
            number | null
          >`case when ${githubInstallation.status} <> ${GITHUB_INSTALLATION_STATUS.DELETED} then ${githubInstallation.accountId}::float8 end`,
          login: githubInstallation.accountLogin,
          active: sql<boolean>`${githubInstallation.status} = ${GITHUB_INSTALLATION_STATUS.ACTIVE}`,
        },
        instants: { linkedAt: githubInstallation.createdAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(githubInstallation)
          .innerJoin(member, eq(member.organizationId, githubInstallation.organizationId))
          .where(selfScope(viewer, member.userId)),
    ),
    experiments: liveRowsStatement(
      WORKSPACES_READ.parts.experiments,
      {
        ordered: false,
        columns: {
          workspaceId: SERVED_EXPERIMENT_ROWS.organizationId,
          experiment: SERVED_EXPERIMENT_ROWS.experiment,
          on: SERVED_EXPERIMENT_ROWS.on,
          changedById: SERVED_EXPERIMENT_ROWS.changedBy,
          changedByName: sql<string | null>`${user.name}`,
        },
        instants: { changedAt: SERVED_EXPERIMENT_ROWS.changedAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(SERVED_EXPERIMENT_ROWS)
          .innerJoin(member, eq(member.organizationId, SERVED_EXPERIMENT_ROWS.organizationId))
          .leftJoin(user, eq(user.id, SERVED_EXPERIMENT_ROWS.changedBy))
          .where(selfScope(viewer, member.userId)),
    ),
  }),
});
