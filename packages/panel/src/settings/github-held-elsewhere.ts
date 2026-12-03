/**
 * github-held-elsewhere.ts -- the GitHub accounts a workspace has the App on, and those the account's other workspaces hold, which setup says before an install GitHub would refuse.
 *
 * One installation, and so one GitHub account or organization, stands for
 * exactly one workspace (`workspace-wire.ts`). So where another workspace
 * the account is a member of already holds a GitHub account, GitHub shows
 * it as installed and never sends the browser back for the workspace being
 * set up; a client names that workspace and its accounts beforehand.
 */

import type { Workspace } from "@repo/features/workspace-wire";
import type { ShownConnection } from "./workspace-github-accounts.js";

/** A workspace other than the one set up, and the logins of the GitHub accounts it has the App on. */
export interface GitHubHeldElsewhere {
  readonly workspaceId: string;
  readonly name: string;
  readonly logins: readonly string[];
}

/**
 * The GitHub accounts a workspace has the App on still active: every
 * installation, or the one `github` names from a service before several.
 * Note that a suspended or removed installation counts as none, because
 * agents reach nothing through it.
 */
export function activeGitHubAccounts(
  workspace: Pick<Workspace, "github" | "githubInstallations">,
): readonly ShownConnection[] {
  const listed =
    workspace.githubInstallations ?? (workspace.github === null ? [] : [workspace.github]);

  return listed.filter((one) => one.active);
}

/** Every workspace but `workspaceId` holding a GitHub account, in the order they are listed. */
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
