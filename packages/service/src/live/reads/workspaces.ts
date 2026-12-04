import { queryBuilder } from "@repo/database/core/query";
import { GITHUB_INSTALLATION_STATUS } from "@repo/database/github-installation-vocabulary";
import {
  FORMER_SLUGS,
  INVITED_BY_NAME,
  LIVE_PHOTO_VERSION,
  WORKSPACE_NAME,
} from "@repo/database/models/workspace-store";
import { member, organization, user } from "@repo/database/schemas/auth";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import { workspaceExperiment } from "@repo/database/schemas/workspace-experiment";
import {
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
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";

export const workspacesRead = bindLiveRead(WORKSPACES_READ, {
  reads: [
    memberSync,
    organizationSync,
    personalWorkspaceSync,
    userSync,
    githubInstallationSync,
    workspaceFormerSlugSync,
    workspaceExperimentSync,
    invitationSync,
  ],
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId }) => ({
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
          ownerImage: sql<string | null>`${user.image}`,
          formerSlugs: FORMER_SLUGS,
          inviterName: INVITED_BY_NAME,
        },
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
          .leftJoin(user, eq(user.id, personalWorkspace.userId))
          .where(eq(member.userId, userId)),
    ),
    installations: liveRowsStatement(
      WORKSPACES_READ.parts.installations,
      {
        ordered: false,
        columns: {
          workspaceId: githubInstallation.organizationId,
          installationId: sql<number>`${githubInstallation.installationId}::float8`,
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
          .where(eq(member.userId, userId)),
    ),
    experiments: liveRowsStatement(
      WORKSPACES_READ.parts.experiments,
      {
        ordered: false,
        columns: {
          workspaceId: workspaceExperiment.organizationId,
          experiment: workspaceExperiment.experiment,
          on: workspaceExperiment.on,
          changedById: workspaceExperiment.changedBy,
          changedByName: sql<string | null>`${user.name}`,
        },
        instants: { changedAt: workspaceExperiment.changedAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(workspaceExperiment)
          .innerJoin(member, eq(member.organizationId, workspaceExperiment.organizationId))
          .leftJoin(user, eq(user.id, workspaceExperiment.changedBy))
          .where(eq(member.userId, userId)),
    ),
  }),
});
