import type { BillingStatusAnswer } from "@repo/features/billing-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { useCallback } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";

export function useHeldBilling(workspace: Workspace | undefined): HeldRead<BillingStatusAnswer> {
  const acts = useHostActs();

  const workspaceId =
    workspace !== undefined && managesWorkspace(workspace) ? workspace.id : undefined;

  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.WORKSPACE_BILLING_FOLLOW]({ workspaceId: id }));

  return useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        workspaceId === undefined ? undefined : state[LIVE_READ.WORKSPACE_BILLING][workspaceId],
      [workspaceId],
    ),
  );
}

export function billingShown(held: HeldRead<BillingStatusAnswer>): boolean {
  return held.standing === HELD_STANDING.NEVER_FAILED || heldValue(held)?.live === true;
}
