import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { APP_SETTING_SCHEMA, inWorkspaceOrder, workspaceOrderMoved } from "@repo/settings";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { pressMutation } from "../act-mutations.js";
import { appStateQuery, drawAhead, selectWorkspaceOrder } from "../use-app-state.js";

export interface WorkspaceOrder {
  readonly workspaces: readonly Workspace[];
  readonly move: (from: number, to: number) => void;
}

function withWorkspaceOrder(state: AppStateSnapshot, workspaceOrder: string): AppStateSnapshot {
  if (state.settings === undefined) return state;

  return {
    ...state,
    settings: { ...state.settings, stored: { ...state.settings.stored, workspaceOrder } },
  };
}

export function useWorkspaceOrder(workspaces: readonly Workspace[]): WorkspaceOrder {
  const client = useQueryClient();
  const stored = useQuery({ ...appStateQuery, select: selectWorkspaceOrder }).data;
  const { mutateAsync: updateSetting } = useMutation(pressMutation(ACT_KIND.SETTING_UPDATE));
  const ordered = useMemo(() => inWorkspaceOrder(workspaces, stored), [workspaces, stored]);

  return {
    workspaces: ordered,
    move: (from, to) => {
      const value = workspaceOrderMoved(ordered, from, to);

      if (value === undefined) return;
      drawAhead(
        client,
        (state) => withWorkspaceOrder(state, value),
        updateSetting({ field: APP_SETTING_SCHEMA.workspaceOrder.field, value }),
      );
    },
  };
}
