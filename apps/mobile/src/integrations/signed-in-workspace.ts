import { signedInAccountId } from "@repo/credentials/snapshot";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount, selectIntegrations } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";

export function useSignedInWorkspace() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const workspaceId = useTasksWorkspace()?.id;
  const accountId = signedInAccountId(account);

  return { accountId, workspaceId: accountId === undefined ? undefined : workspaceId };
}

export function useSignedInWorkspaceId(): string | undefined {
  return useSignedInWorkspace().workspaceId;
}

export function useIntegrationsRead(active = true) {
  const acts = useHostActs();
  const { accountId, workspaceId } = useSignedInWorkspace();
  useLiveFollow(active ? workspaceId : undefined, (id) =>
    acts[ACT_KIND.INTEGRATIONS_FOLLOW]({ workspaceId: id }),
  );
  const select = useMemo(() => selectIntegrations(workspaceId), [workspaceId]);
  const held = useQuery({ ...appStateQuery, select }).data;

  return { accountId, workspaceId, held };
}
