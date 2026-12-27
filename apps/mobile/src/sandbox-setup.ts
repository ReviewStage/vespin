import { LIVE_READ } from "@repo/features/live-wire";
import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useCallback } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";
import type { SectionRead } from "./variables-section.js";
import { heldSectionRead } from "./workspace-variables.js";

export function useSandboxSetup(workspaceId: string): SectionRead<WorkspaceSandboxSetupAnswer> {
  const acts = useHostActs();

  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_SANDBOX_SETUP_FOLLOW]({ workspaceId: id }),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_SANDBOX_SETUP][workspaceId],
      [workspaceId],
    ),
  );

  return heldSectionRead(
    held,
    () =>
      void acts[ACT_KIND.WORKSPACE_SANDBOX_SETUP_RETRY]({ workspaceId }).catch((cause: unknown) =>
        console.error("Failed to refetch the cloud environment's scripts.", cause),
      ),
  );
}
