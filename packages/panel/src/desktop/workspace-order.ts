import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_SETTING_SCHEMA, inWorkspaceOrder, workspaceOrderMoved } from "@repo/settings";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { actMutation } from "../act-mutations.js";
import { appStateQuery, selectWorkspaceOrder } from "../use-app-state.js";

export interface WorkspaceOrder {
  readonly workspaces: readonly Workspace[];
  readonly move: (from: number, to: number) => void;
}

export function useWorkspaceOrder(workspaces: readonly Workspace[]): WorkspaceOrder {
  const stored = useQuery({ ...appStateQuery, select: selectWorkspaceOrder }).data;
  const { mutate: updateSetting } = useMutation(actMutation(ACT_KIND.SETTING_UPDATE));
  const ordered = useMemo(() => inWorkspaceOrder(workspaces, stored), [workspaces, stored]);

  return {
    workspaces: ordered,
    move: (from, to) => {
      const value = workspaceOrderMoved(ordered, from, to);

      if (value !== undefined) {
        updateSetting({ field: APP_SETTING_SCHEMA.workspaceOrder.field, value });
      }
    },
  };
}
