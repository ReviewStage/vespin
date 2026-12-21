import { ACT_KIND } from "@repo/host/acts";
import { useEffect } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useTasksWorkspace } from "./tasks/use-tasks.js";

function refused(cause: Error): void {
  console.error("Telling the host the shown workspace failed.", cause);
}

export function useWorkspaceShownTold(signedIn: boolean): void {
  const acts = useHostActs();
  const shown = useTasksWorkspace()?.id;

  useEffect(() => {
    if (!signedIn || shown === undefined) return;
    acts[ACT_KIND.SETTINGS_WORKSPACE_SHOW]({ workspaceId: shown }).catch(refused);
  }, [acts, signedIn, shown]);
}
