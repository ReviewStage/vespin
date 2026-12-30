import type { BillingStatusAnswer } from "@repo/features/billing-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { useHeld, workspaceBillingQuery } from "@repo/host/react";

export function useHeldBilling(workspace: Workspace | undefined): HeldRead<BillingStatusAnswer> {
  const workspaceId =
    workspace !== undefined && managesWorkspace(workspace) ? workspace.id : undefined;

  return useHeld(workspaceBillingQuery(workspaceId));
}

export function billingShown(held: HeldRead<BillingStatusAnswer>): boolean {
  return held.standing === HELD_STANDING.NEVER_FAILED || heldValue(held)?.live === true;
}
