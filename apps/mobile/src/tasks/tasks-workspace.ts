import type { Workspace } from "@repo/features/workspace-wire";

import { useChosenWorkspace } from "../chosen-workspace.js";
import { useWorkspaces } from "../host/use-app-state.js";

export function useTasksWorkspace(): Workspace | undefined {
  const workspaces = useWorkspaces();

  return useChosenWorkspace(workspaces).chosen;
}
