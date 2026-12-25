import {
  WORKSPACE_BOUNDS,
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceRole,
} from "@repo/wire/workspaces";
import { Schema as EffectSchema } from "effect";
import { githubRepositoryFullNameSchema } from "./github-repositories-wire.js";
import { RESERVED_WORKSPACE_SLUGS } from "./link-home.js";
import { PICTURE_TYPE, type PictureType, pictureTypeSchema } from "./picture-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export {
  ASSIGNABLE_ROLE,
  type FormerMember,
  formerMemberSchema,
  WORKSPACE_BOUNDS,
  WORKSPACE_MEMBERS_QUERY,
  WORKSPACE_PHOTO_BOUNDS,
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceExperimentChoice,
  type WorkspaceGithubInstallation,
  type WorkspaceMachine,
  type WorkspaceMachinesAnswer,
  type WorkspaceMember,
  type WorkspaceMembersAnswer,
  type WorkspacePhoto,
  type WorkspaceRole,
  workspaceAnswerSchema,
  workspaceCreateRequestSchema,
  workspaceDeleteRequestSchema,
  workspaceExperimentSetRequestSchema,
  workspaceLeaveRequestSchema,
  workspaceMachinesAnswerSchema,
  workspaceMachinesRequestSchema,
  workspaceMemberRemovalSchema,
  workspaceMemberRoleSchema,
  workspaceMemberSchema,
  workspaceMembersAnswerSchema,
  workspacePhotoOfDataUrl,
  workspacePhotoSetRequestSchema,
  workspacePullRequestFooterSetRequestSchema,
  workspaceRenameRequestSchema,
  workspaceSchema,
  workspaceSlugSetRequestSchema,
  workspacesAnswerSchema,
  workspaceTransferSchema,
} from "@repo/wire/workspaces";

export const ROLE_ORDER: readonly WorkspaceRole[] = [
  WORKSPACE_ROLE.OWNER,
  WORKSPACE_ROLE.ADMIN,
  WORKSPACE_ROLE.MEMBER,
];

const WORKSPACE_ROLES: readonly WorkspaceRole[] = Object.values(WORKSPACE_ROLE);

export function roleOf(text: string): WorkspaceRole {
  const named = text.split(",").map((part) => part.trim());

  return WORKSPACE_ROLES.find((role) => named.includes(role)) ?? WORKSPACE_ROLE.MEMBER;
}

export { RESERVED_WORKSPACE_SLUGS };

export const PERSONAL_WORKSPACE_SLUG_PREFIX = "personal-";

const WORKSPACE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export const WORKSPACE_SLUG_PROBLEM = {
  MALFORMED: "malformed",
  RESERVED: "reserved",
  TAKEN: "taken",
} as const;

export type WorkspaceSlugProblem =
  (typeof WORKSPACE_SLUG_PROBLEM)[keyof typeof WORKSPACE_SLUG_PROBLEM];

export function workspaceSlugProblemOf(slug: string): WorkspaceSlugProblem | undefined {
  if (slug.length > WORKSPACE_BOUNDS.MAX_SLUG_CHARS || !WORKSPACE_SLUG_PATTERN.test(slug)) {
    return WORKSPACE_SLUG_PROBLEM.MALFORMED;
  }

  const reserved =
    RESERVED_WORKSPACE_SLUGS.has(slug) || slug.startsWith(PERSONAL_WORKSPACE_SLUG_PREFIX);

  return reserved ? WORKSPACE_SLUG_PROBLEM.RESERVED : undefined;
}

export const WORKSPACE_PHOTO_TYPE = PICTURE_TYPE;

export type WorkspacePhotoType = PictureType;

export const workspacePhotoTypeSchema = pictureTypeSchema;

export function workspaceOfSlug<Listed extends Pick<Workspace, "id" | "slug" | "formerSlugs">>(
  workspaces: readonly Listed[],
  step: string,
): Listed | undefined {
  const asked = step.toLowerCase();

  return (
    workspaces.find((one) => one.id === step) ??
    workspaces.find((one) => one.slug?.toLowerCase() === asked) ??
    workspaces.find((one) => one.formerSlugs?.some((former) => former.toLowerCase() === asked))
  );
}

export function formerSlugsOf(spelled: string): Pick<Workspace, "formerSlugs"> {
  const formerSlugs = spelled.split(" ").filter((slug) => slug !== "");

  return formerSlugs.length === 0 ? {} : { formerSlugs };
}

export const workspaceGithubRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

export const workspaceGithubMoveRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  sourceWorkspaceId: workspaceIdSchema,
});

export const workspaceGithubMoveAnswerSchema = workspaceGithubRequestSchema;

export const workspaceGithubConnectAnswerSchema = EffectSchema.Struct({
  url: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});

export const WORKSPACE_MACHINES_BOUNDS = { MAX_RUNNING_PER_MACHINE: 25 } as const;

export const workspaceTokenRepositoryRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
  added: EffectSchema.Boolean,
});

export const TOKEN_REPOSITORIES_MAX = 500;

const APP_REPOSITORIES_MAX = 5_000;

function repositoryNamesSchema(max: number) {
  return EffectSchema.Array(githubRepositoryFullNameSchema).check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(max),
  );
}

const tokenRepositoryNamesSchema = repositoryNamesSchema(TOKEN_REPOSITORIES_MAX);

const appRepositoryNamesSchema = repositoryNamesSchema(APP_REPOSITORIES_MAX);

export const workspaceTokenRepositoriesRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repositories: tokenRepositoryNamesSchema,
  added: EffectSchema.Boolean,
  alsoRemoved: EffectSchema.optionalKey(tokenRepositoryNamesSchema),
});

export type WorkspaceTokenRepositoriesRequest = typeof workspaceTokenRepositoriesRequestSchema.Type;

export const workspaceAppRepositoryRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
  checked: EffectSchema.Boolean,
});

export const workspaceAppRepositoriesRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repositories: appRepositoryNamesSchema,
  checked: EffectSchema.Boolean,
  alsoUnchecked: EffectSchema.optionalKey(appRepositoryNamesSchema),
});

export type WorkspaceAppRepositoriesRequest = typeof workspaceAppRepositoriesRequestSchema.Type;
