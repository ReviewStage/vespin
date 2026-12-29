import { PRODUCT_NAME } from "./product-name.js";
import { andList } from "./words.js";
import { managesWorkspace } from "./workspace-role.js";
import type { Workspace, WorkspaceGithubInstallation } from "./workspace-wire.js";

export const GITHUB_HELD_WORDS = {
  HELD: { ONE: " is already connected to ", MANY: " are already connected to " },
  HELD_LINE: {
    LEAD: "A GitHub account can be connected to only one workspace. To work in its repositories, use ",
    TAIL: ".",
  },
  MOVE_LINE: "Repositories and webhooks will move to this workspace.",
  MOVE_PREFIX: "Move from ",
  MOVING: "Moving",
} as const;

export const GITHUB_APPROVAL_WORDS = {
  WAITING: "Pending admin approval",
  EXPLANATION: `A GitHub organization owner needs to approve the ${PRODUCT_NAME} app before repositories appear.`,
  CHECK: "Check approval",
  CHOOSE_ANOTHER: "Choose another account",
  REQUESTED: "GitHub approval requested",
  CONNECT: "Connect once approved.",
  CONNECT_OR_ANOTHER: "Connect once approved, or choose another account.",
  SKIP: "Continue for now",
} as const;

export interface GitHubHeldElsewhere {
  readonly workspaceId: string;
  readonly name: string;
  readonly logins: readonly string[];
  readonly canMove: boolean;
}

export function activeGitHubAccounts(
  workspace: Pick<Workspace, "github" | "githubInstallations">,
): readonly Pick<WorkspaceGithubInstallation, "login" | "active">[] {
  const listed =
    workspace.githubInstallations ?? (workspace.github === null ? [] : [workspace.github]);

  return listed.filter((one) => one.active);
}

export function githubApprovalPending(
  workspace: Pick<Workspace, "github" | "githubInstallations" | "githubApprovalRequestedAt">,
): boolean {
  return (
    workspace.githubApprovalRequestedAt !== undefined &&
    activeGitHubAccounts(workspace).length === 0
  );
}

export function githubApprovalLine(workspace: Workspace): string | undefined {
  if (!githubApprovalPending(workspace)) return undefined;
  const { REQUESTED, CONNECT } = GITHUB_APPROVAL_WORDS;

  return managesWorkspace(workspace) ? `${REQUESTED}. ${CONNECT}` : REQUESTED;
}

export function githubHeldElsewhere(
  workspaces: readonly Workspace[],
  workspaceId: string,
): readonly GitHubHeldElsewhere[] {
  const target = workspaces.find(({ id }) => id === workspaceId);
  const managesTarget = target !== undefined && managesWorkspace(target);

  return workspaces.flatMap((workspace) => {
    const logins = activeGitHubAccounts(workspace).map(({ login }) => login);

    if (workspace.id === workspaceId || logins.length === 0) return [];

    return [
      {
        workspaceId: workspace.id,
        name: workspace.name,
        logins,
        canMove: managesTarget && managesWorkspace(workspace),
      },
    ];
  });
}

export function githubHeldVerb(held: GitHubHeldElsewhere): string {
  const { HELD } = GITHUB_HELD_WORDS;

  return held.logins.length === 1 ? HELD.ONE : HELD.MANY;
}

export function githubHeldWords(held: GitHubHeldElsewhere) {
  const { HELD_LINE } = GITHUB_HELD_WORDS;

  return {
    title: `${andList(held.logins)}${githubHeldVerb(held)}${held.name}`,
    line: `${HELD_LINE.LEAD}${held.name}${HELD_LINE.TAIL}`,
  };
}

export const GITHUB_CONNECT_ANOTHER = "Connect another account";

export function githubMoveHere({ logins, name }: GitHubHeldElsewhere) {
  return { label: `Move ${andList(logins)} here`, detail: `From ${name}` } as const;
}

export function githubMoveQuestion(held: GitHubHeldElsewhere, workspaceName: string) {
  return {
    title: `Move ${andList(held.logins)} to ${workspaceName}?`,
    body: `Its repositories and webhooks move from ${held.name}.`,
    verb: "Move",
  } as const;
}
