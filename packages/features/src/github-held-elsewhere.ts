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

export function githubHeldWords(held: GitHubHeldElsewhere) {
  const { HELD, HELD_LINE } = GITHUB_HELD_WORDS;
  const verb = held.logins.length === 1 ? HELD.ONE : HELD.MANY;

  return {
    title: `${andList(held.logins)}${verb}${held.name}`,
    line: `${HELD_LINE.LEAD}${held.name}${HELD_LINE.TAIL}`,
  };
}
