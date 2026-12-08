import { ACT_KIND } from "@repo/host/acts";
import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";
import { pressMutation } from "./act-mutations.js";
import { selectWorkspacesFailed, useAppStateSlice } from "./use-app-state.js";

export interface WorkspacesRead {
  readonly failed: boolean;
  readonly onRetry: () => void;
}

export function useWorkspacesRead(): WorkspacesRead {
  const failed = useAppStateSlice(selectWorkspacesFailed) === true;
  const { mutate: refreshTasks } = useMutation(pressMutation(ACT_KIND.TASKS_REFRESH));
  const onRetry = useCallback(() => refreshTasks(), [refreshTasks]);

  return { failed, onRetry };
}
