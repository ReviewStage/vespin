import { ACT_KIND } from "@repo/host/acts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { pressMutation } from "./act-mutations.js";
import { appStateQuery, selectWorkspacesFailed } from "./use-app-state.js";

export interface WorkspacesRead {
  readonly failed: boolean;
  readonly onRetry: () => void;
}

export function useWorkspacesRead(): WorkspacesRead {
  const failed = useQuery({ ...appStateQuery, select: selectWorkspacesFailed }).data === true;
  const { mutate: refreshTasks } = useMutation(pressMutation(ACT_KIND.TASKS_REFRESH));
  const onRetry = useCallback(() => refreshTasks(), [refreshTasks]);

  return { failed, onRetry };
}
