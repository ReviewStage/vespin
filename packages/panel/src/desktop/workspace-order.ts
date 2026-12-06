import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_SETTING_SCHEMA, inWorkspaceOrder, workspaceOrderMoved } from "@repo/settings";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { pressMutation } from "../act-mutations.js";
import { appStateQuery, selectWorkspaceOrder } from "../use-app-state.js";

const ORDER_FIELD = APP_SETTING_SCHEMA.workspaceOrder.field;

export interface WorkspaceOrder {
  readonly workspaces: readonly Workspace[];
  readonly move: (from: number, to: number) => void;
}

export function useWorkspaceOrder(workspaces: readonly Workspace[]): WorkspaceOrder {
  const stored = useQuery({ ...appStateQuery, select: selectWorkspaceOrder }).data;
  const reordering = useMutation(pressMutation(ACT_KIND.SETTING_UPDATE));
  const sent = reordering.isPending ? reordering.variables : undefined;
  const shown = sent?.field === ORDER_FIELD ? sent.value : stored;
  const ordered = useMemo(() => inWorkspaceOrder(workspaces, shown), [workspaces, shown]);

  return {
    workspaces: ordered,
    move: (from, to) => {
      const value = workspaceOrderMoved(ordered, from, to);

      if (value !== undefined) reordering.mutate({ field: ORDER_FIELD, value });
    },
  };
}
