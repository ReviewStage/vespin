import { signedInAccountId } from "@repo/credentials/snapshot";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { integrationsQuery, useRead } from "@repo/host/react";
import { useAppState } from "../host/use-app-state.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";

export function useSignedInAccountId(): string | undefined {
  return signedInAccountId(useAppState(selectAccount));
}

export function useSignedInWorkspace() {
  const workspaceId = useTasksWorkspace()?.id;
  const accountId = useSignedInAccountId();

  return { accountId, workspaceId: accountId === undefined ? undefined : workspaceId };
}

export function useSignedInWorkspaceId(): string | undefined {
  return useSignedInWorkspace().workspaceId;
}

export function useIntegrationsRead(active = true) {
  const { accountId, workspaceId } = useSignedInWorkspace();
  const read = useRead(integrationsQuery(workspaceId, active ? undefined : { rests: true }));

  return {
    accountId,
    workspaceId,
    held: { rows: heldValue(read), failed: read.standing === HELD_STANDING.NEVER_FAILED },
  };
}
