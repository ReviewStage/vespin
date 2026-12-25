import { Schema as EffectSchema } from "effect";
import { DEVICE_PLATFORM } from "../agents/device.js";
import { machineCommandModeSchema, machineUsageSchema } from "../agents/machine-standing.js";
import { countedNumber } from "../counted-number.js";
import { literalsReadingUnknown, optionalReadingUnknown } from "../lenient-read.js";
import { isPlayedPicture, type Picture, pictureOfDataUrl } from "../task-files/picture-wire.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";

export const WORKSPACE_ROLE = {
  OWNER: "owner",
  ADMIN: "admin",
  MEMBER: "member",
} as const;

export type WorkspaceRole = (typeof WORKSPACE_ROLE)[keyof typeof WORKSPACE_ROLE];

export const ASSIGNABLE_ROLE = {
  ADMIN: WORKSPACE_ROLE.ADMIN,
  MEMBER: WORKSPACE_ROLE.MEMBER,
} as const;

export const WORKSPACE_BOUNDS = {
  MAX_NAME_CHARS: 64,
  MAX_SLUG_CHARS: 48,
} as const;

export const WORKSPACE_PHOTO_BOUNDS = {
  MAX_BYTES: 100_000,
} as const;

export type WorkspacePhoto = Picture;

export function workspacePhotoOfDataUrl(text: string): WorkspacePhoto | undefined {
  const picture = pictureOfDataUrl(text);

  return picture === undefined || isPlayedPicture(picture) ? undefined : picture;
}

const workspacePhotoUrlSchema = EffectSchema.String.check(
  EffectSchema.makeFilter((text: string) => {
    const photo = workspacePhotoOfDataUrl(text);

    return photo !== undefined && photo.bytes.length <= WORKSPACE_PHOTO_BOUNDS.MAX_BYTES;
  }),
);

const workspaceGithubSchema = EffectSchema.Struct({
  login: EffectSchema.String,
  active: EffectSchema.Boolean,
});

const workspaceGithubInstallationSchema = EffectSchema.Struct({
  installationId: EffectSchema.Number,
  login: EffectSchema.String,
  active: EffectSchema.Boolean,
});

export type WorkspaceGithubInstallation = typeof workspaceGithubInstallationSchema.Type;

const workspaceExperimentSchema = EffectSchema.Struct({
  experiment: EffectSchema.String,
  on: EffectSchema.Boolean,
  changedBy: EffectSchema.NullOr(
    EffectSchema.Struct({ id: EffectSchema.String, name: EffectSchema.String }),
  ),
  changedAt: countedNumber,
});

export type WorkspaceExperimentChoice = typeof workspaceExperimentSchema.Type;

export const workspaceSchema = EffectSchema.Struct({
  id: workspaceIdSchema,
  name: EffectSchema.String,
  slug: EffectSchema.optionalKey(EffectSchema.String),
  formerSlugs: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  role: literalsReadingUnknown(Object.values(WORKSPACE_ROLE), WORKSPACE_ROLE.MEMBER),
  github: EffectSchema.NullOr(workspaceGithubSchema),
  githubInstallations: EffectSchema.optionalKey(
    EffectSchema.Array(workspaceGithubInstallationSchema),
  ),
  githubApprovalRequestedAt: EffectSchema.optionalKey(countedNumber),
  memberCount: EffectSchema.optionalKey(countedNumber),
  photoVersion: EffectSchema.optionalKey(EffectSchema.String),
  pictureUrl: EffectSchema.optionalKey(EffectSchema.String),
  personal: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  invitedBy: EffectSchema.optionalKey(EffectSchema.Struct({ name: EffectSchema.String })),
  experiments: EffectSchema.optionalKey(EffectSchema.Array(workspaceExperimentSchema)),
  pullRequestFooter: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type Workspace = typeof workspaceSchema.Type;

export const workspacesAnswerSchema = EffectSchema.Struct({
  workspaces: EffectSchema.Array(workspaceSchema),
});

export const workspaceAnswerSchema = EffectSchema.Struct({ workspace: workspaceSchema });

export const workspaceCreateRequestSchema = EffectSchema.Struct({
  name: EffectSchema.Trim.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(WORKSPACE_BOUNDS.MAX_NAME_CHARS),
  ),
});

export const workspaceRenameRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  name: workspaceCreateRequestSchema.fields.name,
});

export const workspaceSlugSetRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  slug: EffectSchema.String,
});

export const workspaceExperimentSetRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  experiment: EffectSchema.String,
  on: EffectSchema.Boolean,
});

export const workspacePullRequestFooterSetRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  on: EffectSchema.Boolean,
});

export const workspacePhotoSetRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  photo: EffectSchema.NullOr(workspacePhotoUrlSchema),
});

export const workspaceMemberSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  name: EffectSchema.String,
  email: EffectSchema.String,
  role: workspaceSchema.fields.role,
  pictureUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type WorkspaceMember = typeof workspaceMemberSchema.Type;

export const formerMemberSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  name: EffectSchema.String,
  pictureUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type FormerMember = typeof formerMemberSchema.Type;

export const workspaceMembersAnswerSchema = EffectSchema.Struct({
  members: EffectSchema.Array(workspaceMemberSchema),
  former: EffectSchema.optionalKey(EffectSchema.Array(formerMemberSchema)),
});

export type WorkspaceMembersAnswer = typeof workspaceMembersAnswerSchema.Type;

export const WORKSPACE_MEMBERS_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const workspaceMachinesRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  userId: EffectSchema.optionalKey(EffectSchema.String.check(EffectSchema.isNonEmpty())),
});

const machineRunningAgentSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  name: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
});

export const workspaceMachinesAnswerSchema = EffectSchema.Struct({
  machines: EffectSchema.Array(
    EffectSchema.Struct({
      id: EffectSchema.String,
      name: EffectSchema.String,
      platform: literalsReadingUnknown(Object.values(DEVICE_PLATFORM), DEVICE_PLATFORM.LINUX),
      userId: EffectSchema.String,
      online: EffectSchema.Boolean,
      commandMode: optionalReadingUnknown(machineCommandModeSchema),
      computerUse: EffectSchema.optionalKey(EffectSchema.Boolean),
      running: EffectSchema.optionalKey(EffectSchema.Array(machineRunningAgentSchema)),
      runningCount: EffectSchema.optionalKey(EffectSchema.Number),
      usage: EffectSchema.optionalKey(machineUsageSchema),
    }),
  ),
});

export type WorkspaceMachinesAnswer = typeof workspaceMachinesAnswerSchema.Type;

export type WorkspaceMachine = WorkspaceMachinesAnswer["machines"][number];

export const workspaceMemberRemovalSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  userId: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});

export const workspaceMemberRoleSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  userId: workspaceMemberRemovalSchema.fields.userId,
  role: EffectSchema.Literals(Object.values(ASSIGNABLE_ROLE)),
});

export const workspaceTransferSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  userId: workspaceMemberRemovalSchema.fields.userId,
});

export const workspaceLeaveRequestSchema = EffectSchema.Struct({ workspaceId: workspaceIdSchema });

export const workspaceLeaveAnswerSchema = workspaceLeaveRequestSchema;

export const workspaceDeleteRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  ifAlone: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export const workspaceDeleteAnswerSchema = EffectSchema.Struct({ workspaceId: workspaceIdSchema });
