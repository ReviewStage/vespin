import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_SETTING_SCHEMA, inWorkspaceOrder, workspaceOrderMoved } from "@repo/settings";
import { useMutation } from "@tanstack/react-query";
import { useMemo } from "react";
import { pressMutation } from "../act-mutations.js";
import { selectWorkspaceOrder, useAppStateSlice } from "../use-app-state.js";

export interface WorkspaceOrder {
  readonly workspaces: readonly Workspace[];
  readonly move: (from: number, to: number) => Promise<void> | undefined;
}

export function useWorkspaceOrder(workspaces: readonly Workspace[]): WorkspaceOrder {
  const stored = useAppStateSlice(selectWorkspaceOrder);
  const { mutateAsync: updateSetting } = useMutation(pressMutation(ACT_KIND.SETTING_UPDATE));
  const ordered = useMemo(() => inWorkspaceOrder(workspaces, stored), [workspaces, stored]);

  return {
    workspaces: ordered,
    move: (from, to) => {
      const value = workspaceOrderMoved(ordered, from, to);

      if (value === undefined) return undefined;

      return updateSetting({ field: APP_SETTING_SCHEMA.workspaceOrder.field, value }).then(
        () => undefined,
        () => undefined,
      );
    },
  };
}
