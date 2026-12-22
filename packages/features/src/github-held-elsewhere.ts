import { andList } from "./words.js";
import type { Workspace, WorkspaceGithubInstallation } from "./workspace-wire.js";

export const GITHUB_HELD_WORDS = {
  HELD: { ONE: " is already connected to ", MANY: " are already connected to " },
  HELD_LINE: {
    LEAD: "A GitHub account can be connected to only one workspace. To work in its repositories, use ",
    TAIL: ".",
  },
  STUCK:
    "Don't see your account? If GitHub shows it as already installed, it's connected to another workspace. Choose another account or organization on GitHub.",
} as const;

export const GITHUB_APPROVAL_WORDS = {
  WAITING: "Waiting for GitHub admin approval",
  REQUESTED: "GitHub approval requested",
  CONNECT: "Connect once approved.",
  CONNECT_OR_ANOTHER: "Connect once approved, or choose another account.",
  SKIP: "Continue for now",
} as const;

export interface GitHubHeldElsewhere {
  readonly workspaceId: string;
  readonly name: string;
  readonly logins: readonly string[];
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

export function githubHeldElsewhere(
  workspaces: readonly Workspace[],
  workspaceId: string,
): readonly GitHubHeldElsewhere[] {
  return workspaces.flatMap((workspace) => {
    const logins = activeGitHubAccounts(workspace).map(({ login }) => login);

    if (workspace.id === workspaceId || logins.length === 0) return [];

    return [{ workspaceId: workspace.id, name: workspace.name, logins }];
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
