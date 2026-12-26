import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { workspaceFolderOf } from "./workspace-drive.js";

const { CHECKOUT, CHECKOUT_FAILED, COPIES_FAILED, WORKSPACE } = REPOSITORY_SANDBOX_CONTRACT.PATH;

export function repositoryFolderOf(
  agent: { readonly repository: string | null },
  repository: string,
): string {
  const folder = workspaceFolderOf(repository);

  return agent.repository !== null && workspaceFolderOf(agent.repository) === folder
    ? CHECKOUT
    : `${WORKSPACE}/${folder}`;
}

export function copyFailedMarkOf(folder: string): string {
  return folder === CHECKOUT
    ? `${WORKSPACE}/${CHECKOUT_FAILED}`
    : `${WORKSPACE}/${COPIES_FAILED}/${folder.slice(WORKSPACE.length + 1)}`;
}
