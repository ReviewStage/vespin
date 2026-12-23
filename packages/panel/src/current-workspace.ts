import type { Workspace } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { createContext, useContext } from "react";
import { useKeptChoice } from "./desktop/chosen-workspace.js";
import { selectListedTasks, useAppStateSlice } from "./use-app-state.js";

const NO_WORKSPACES: readonly Workspace[] = [];

const ShownWorkspaceContext = createContext<string | undefined>(undefined);

export const ShownWorkspaceProvider = ShownWorkspaceContext.Provider;

const selectWorkspaces = (state: AppStateSnapshot): readonly Workspace[] =>
  selectListedTasks(state).workspaces;

export function useCurrentWorkspaceId(): string | undefined {
  const shown = useContext(ShownWorkspaceContext);
  const kept = useKeptChoice(useAppStateSlice(selectWorkspaces) ?? NO_WORKSPACES)?.id;

  return shown ?? kept;
}
