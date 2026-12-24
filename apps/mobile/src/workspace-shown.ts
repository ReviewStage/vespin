import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useTasksWorkspace } from "./tasks/tasks-workspace.js";

function refused(cause: Error): void {
  console.error("Telling the host the shown workspace failed.", cause);
}

export function useWorkspaceShownTold(signedIn: boolean): void {
  const acts = useHostActs();
  const shown = useTasksWorkspace()?.id;
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountKey = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined;

  useEffect(() => {
    if (!signedIn || accountKey === undefined || shown === undefined) return;
    acts[ACT_KIND.SETTINGS_WORKSPACE_SHOW]({ workspaceId: shown }).catch(refused);
  }, [acts, signedIn, accountKey, shown]);
}
