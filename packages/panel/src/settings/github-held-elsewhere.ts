import type { Workspace } from "@repo/features/workspace-wire";
import type { ShownConnection } from "./workspace-github-accounts.js";

export interface GitHubHeldElsewhere {
  readonly workspaceId: string;
  readonly name: string;
  readonly logins: readonly string[];
}

export function activeGitHubAccounts(
  workspace: Pick<Workspace, "github" | "githubInstallations">,
): readonly ShownConnection[] {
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
