import type { Workspace } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useKeptChoice } from "./desktop/chosen-workspace.js";
import { selectListedTasks, useAppStateSlice } from "./use-app-state.js";

const NO_WORKSPACES: readonly Workspace[] = [];

const selectWorkspaces = (state: AppStateSnapshot): readonly Workspace[] =>
  selectListedTasks(state).workspaces;

export function useCurrentWorkspaceId(): string | undefined {
  return useKeptChoice(useAppStateSlice(selectWorkspaces) ?? NO_WORKSPACES)?.id;
}
