import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { workspaceFolderOf } from "./workspace-drive.js";

const { CHECKOUT, WORKSPACE } = REPOSITORY_SANDBOX_CONTRACT.PATH;

export function repositoryFolderOf(
  agent: { readonly repository: string | null },
  repository: string,
): string {
  const folder = workspaceFolderOf(repository);

  return agent.repository !== null && workspaceFolderOf(agent.repository) === folder
    ? CHECKOUT
    : `${WORKSPACE}/${folder}`;
}
