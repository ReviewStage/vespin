import {
  WORKSPACE_BOUNDS,
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceRole,
} from "@repo/wire/workspaces";
import { RESERVED_WORKSPACE_SLUGS } from "./link-home.js";
import { PICTURE_TYPE, type PictureType, pictureTypeSchema } from "./picture-wire.js";

export {
  TOKEN_REPOSITORIES_MAX,
  type WorkspaceAppRepositoriesRequest,
  type WorkspaceTokenRepositoriesRequest,
  workspaceAppRepositoriesRequestSchema,
  workspaceTokenRepositoriesRequestSchema,
} from "@repo/wire/github";

export {
  workspaceGithubConnectAnswerSchema,
  workspaceGithubMoveAnswerSchema,
  workspaceGithubMoveRequestSchema,
  workspaceGithubRequestSchema,
} from "@repo/wire/workspace-github";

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

export const WORKSPACE_MACHINES_BOUNDS = { MAX_RUNNING_PER_MACHINE: 25 } as const;
