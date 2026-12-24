import { Schema } from "effect";
import { pictureOf, pinnedPictureUrl, soleGitHubAccountAvatarUrl } from "./account-picture.js";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import {
  invitationAcceptUrl,
  invitationRoleOf,
  type WorkspaceInvitation,
} from "./workspace-invitation-wire.js";
import {
  formerSlugsOf,
  ROLE_ORDER,
  roleOf,
  type Workspace,
  type WorkspaceMembersAnswer,
} from "./workspace-wire.js";

export const WORKSPACES_READ = liveRead({
  name: "workspaces",
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACES,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    workspaces: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        slug: Schema.String,
        own: Schema.Boolean,
        personal: Schema.Boolean,
        role: Schema.String,
        memberCount: countedNumber,
        photoVersion: Schema.NullOr(Schema.String),
        ownerImage: Schema.NullOr(Schema.String),
        formerSlugs: Schema.optionalKey(Schema.String),
        inviterName: Schema.optionalKey(Schema.NullOr(Schema.String)),
        pullRequestFooter: Schema.optionalKey(Schema.Boolean),
        githubApprovalRequestedAt: Schema.optionalKey(Schema.NullOr(countedNumber)),
      }),
      key: "id",
      order: [
        ["own", ORDER.DESC],
        ["name", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
    installations: liveRows({
      row: Schema.Struct({
        workspaceId: Schema.String,
        installationId: countedNumber,
        accountId: Schema.optionalKey(Schema.NullOr(countedNumber)),
        login: Schema.String,
        active: Schema.Boolean,
        linkedAt: countedNumber,
      }),
      key: "installationId",
      order: [
        ["linkedAt", ORDER.ASC],
        ["installationId", ORDER.ASC],
      ],
    }),
    experiments: liveRows({
      row: Schema.Struct({
        workspaceId: Schema.String,
        experiment: Schema.String,
        on: Schema.Boolean,
        changedById: Schema.NullOr(Schema.String),
        changedByName: Schema.NullOr(Schema.String),
        changedAt: countedNumber,
      }),
      key: "workspaceId",
      order: [
        ["workspaceId", ORDER.ASC],
        ["experiment", ORDER.ASC],
      ],
    }),
  },
});

export type WorkspacesLiveAnswer = LiveReadAnswer<typeof WORKSPACES_READ>;

type WorkspacesLiveRows = typeof WORKSPACES_READ.rows.Type;

type WorkspaceInstallationLiveRow = LiveRowOf<typeof WORKSPACES_READ.parts.installations>;

type WorkspaceExperimentLiveRow = LiveRowOf<typeof WORKSPACES_READ.parts.experiments>;

function workspaceOfRow(
  row: LiveRowOf<typeof WORKSPACES_READ.parts.workspaces>,
  installations: readonly WorkspaceInstallationLiveRow[],
  experiments: readonly WorkspaceExperimentLiveRow[],
): Workspace {
  const githubInstallations = installations.map(({ installationId, login, active }) => ({
    installationId,
    login,
    active,
  }));

  const first = githubInstallations.find((one) => one.active) ?? githubInstallations[0];

  const inviterName = row.inviterName ?? null;
  const githubApprovalRequestedAt = row.githubApprovalRequestedAt ?? null;

  const pictureUrl =
    row.photoVersion === null
      ? (soleGitHubAccountAvatarUrl(installations.flatMap((one) => one.accountId ?? [])) ??
        pinnedPictureUrl(row.ownerImage))
      : undefined;

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: roleOf(row.role),
    github: first === undefined ? null : { login: first.login, active: first.active },
    githubInstallations,
    ...(githubApprovalRequestedAt === null ? undefined : { githubApprovalRequestedAt }),
    memberCount: row.memberCount,
    ...(row.photoVersion === null ? undefined : { photoVersion: row.photoVersion }),
    ...(pictureUrl === undefined ? undefined : { pictureUrl }),
    ...formerSlugsOf(row.formerSlugs ?? ""),
    ...(inviterName === null ? undefined : { invitedBy: { name: inviterName } }),
    ...(experiments.length === 0
      ? undefined
      : {
          experiments: experiments.map(
            ({ experiment, on, changedById, changedByName, changedAt }) => ({
              experiment,
              on,
              changedBy:
                changedById === null || changedByName === null
                  ? null
                  : { id: changedById, name: changedByName },
              changedAt,
            }),
          ),
        }),
    ...(row.pullRequestFooter === undefined
      ? undefined
      : { pullRequestFooter: row.pullRequestFooter }),
    ...(row.personal ? { personal: true } : undefined),
  };
}

export function workspacesOf(rows: WorkspacesLiveRows): readonly Workspace[] {
  const installations = new Map<string, WorkspaceInstallationLiveRow[]>();

  for (const row of rows.installations) {
    installations.set(row.workspaceId, [...(installations.get(row.workspaceId) ?? []), row]);
  }

  const experiments = new Map<string, WorkspaceExperimentLiveRow[]>();

  for (const row of rows.experiments) {
    experiments.set(row.workspaceId, [...(experiments.get(row.workspaceId) ?? []), row]);
  }

  return rows.workspaces.map((row) =>
    workspaceOfRow(row, installations.get(row.id) ?? [], experiments.get(row.id) ?? []),
  );
}

export const WORKSPACE_MEMBERS_READ = liveRead({
  name: LIVE_READ.WORKSPACE_MEMBERS,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_MEMBERS,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.DELTA,
  parts: {
    members: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        userId: Schema.String,
        name: Schema.String,
        email: Schema.String,
        role: Schema.String,
        image: Schema.NullOr(Schema.String),
      }),
      key: "id",
      order: [
        ["name", ORDER.ASC],
        ["userId", ORDER.ASC],
      ],
    }),
    former: liveRows({
      row: Schema.Struct({
        userId: Schema.String,
        name: Schema.String,
        image: Schema.NullOr(Schema.String),
      }),
      key: "userId",
      order: [
        ["name", ORDER.ASC],
        ["userId", ORDER.ASC],
      ],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type WorkspaceMembersLiveAnswer = LiveReadAnswer<typeof WORKSPACE_MEMBERS_READ>;

export function workspacePeopleOf(
  rows: typeof WORKSPACE_MEMBERS_READ.rows.Type,
): WorkspaceMembersAnswer {
  const members = rows.members.map(({ id: _membership, image, role, ...member }) => ({
    ...member,
    role: roleOf(role),
    ...pictureOf(image),
  }));

  const former = rows.former.map(({ image, ...person }) => ({ ...person, ...pictureOf(image) }));

  return {
    members: ROLE_ORDER.flatMap((role) => members.filter((one) => one.role === role)),
    ...(former.length === 0 ? undefined : { former }),
  };
}

export const WORKSPACE_INVITATIONS_READ = liveRead({
  name: LIVE_READ.WORKSPACE_INVITATIONS,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_INVITATIONS,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    invitations: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        email: Schema.String,
        role: Schema.NullOr(Schema.String),
        expiresAt: countedNumber,
      }),
      key: "id",
      order: [["expiresAt", ORDER.ASC]],
    }),
  },
  beside: { origin: Schema.String },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED),
});

export type WorkspaceInvitationsLiveAnswer = LiveReadAnswer<typeof WORKSPACE_INVITATIONS_READ>;

type WorkspaceInvitationsLiveRows = typeof WORKSPACE_INVITATIONS_READ.rows.Type;

export function pendingInvitationsOf(
  rows: WorkspaceInvitationsLiveRows,
  origin: string,
  now: number,
): readonly WorkspaceInvitation[] {
  return rows.invitations
    .filter((one) => one.expiresAt > now)
    .map((one) => ({
      id: one.id,
      email: one.email,
      role: invitationRoleOf(one.role),
      expiresAt: new Date(one.expiresAt).toISOString(),
      acceptUrl: invitationAcceptUrl(origin, one.id, one.email),
    }));
}

export function nextInvitationExpiry(
  rows: WorkspaceInvitationsLiveRows,
  now: number,
): number | undefined {
  const pending = rows.invitations.map((one) => one.expiresAt).filter((at) => at > now);

  return pending.length === 0 ? undefined : Math.min(...pending);
}
