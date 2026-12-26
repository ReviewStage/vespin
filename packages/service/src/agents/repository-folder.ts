import { type AgentFolders, sessionFoldersOf } from "@repo/database/models/agent-sandbox-placement";
import { SandboxUnavailable } from "@repo/sandbox";
import { Effect, Option } from "effect";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { workspaceFolderOf } from "./workspace-drive.js";

const { CHECKOUT, CHECKOUT_FAILED, COPIES_FAILED, WORKSPACE } = REPOSITORY_SANDBOX_CONTRACT.PATH;

export function startingCwd(
  repository: string,
  workspaceRepositories: number,
  root: string = WORKSPACE,
): string {
  return workspaceRepositories > 1 ? root : `${root}/${workspaceFolderOf(repository)}`;
}

export function agentCwdOf(agent: Pick<AgentFolders, "cwd">): string {
  return agent.cwd ?? CHECKOUT;
}

export function repositoryFolderOf(agent: AgentFolders, repository: string): string {
  const folder = workspaceFolderOf(repository);

  const inOldLayout =
    agent.cwd === null &&
    agent.repository !== null &&
    workspaceFolderOf(agent.repository) === folder;

  return inOldLayout ? CHECKOUT : `${WORKSPACE}/${folder}`;
}

export function copyFailedMarkOf(folder: string): string {
  return folder === CHECKOUT
    ? `${WORKSPACE}/${CHECKOUT_FAILED}`
    : `${WORKSPACE}/${COPIES_FAILED}/${folder.slice(WORKSPACE.length + 1)}`;
}

export function ownFolderOf(agent: AgentFolders): string {
  return agent.repository === null
    ? agentCwdOf(agent)
    : repositoryFolderOf(agent, agent.repository);
}

const UNRECORDED: AgentFolders = { cwd: null, repository: null };

export const foldersOfSession = (sessionId: string) =>
  sessionFoldersOf(sessionId).pipe(
    Effect.map(Option.getOrElse(() => UNRECORDED)),
    Effect.mapError(
      () => new SandboxUnavailable({ retryable: true, detail: "the agent's folder was not read" }),
    ),
  );
