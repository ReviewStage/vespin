import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { launchReadStates, selectAccountId } from "@repo/host/app-state-reads";
import { useEffect } from "react";
import { appPlatform } from "./app-platform.js";
import { switches } from "./switch-watch.js";
import { useAppStateSlice } from "./use-app-state.js";

const selectInboxRead = (state: AppStateSnapshot) => launchReadStates(state).inbox_read;

const selectTasksRead = (state: AppStateSnapshot) => launchReadStates(state).tasks_read;

const selectWorkspacesRead = (state: AppStateSnapshot) => launchReadStates(state).workspaces_read;

export function useSwitchCount(workspaceId: string | undefined): void {
  const accountId = useAppStateSlice(selectAccountId);
  const inbox = useAppStateSlice(selectInboxRead);
  const tasks = useAppStateSlice(selectTasksRead);
  const workspaces = useAppStateSlice(selectWorkspacesRead);

  useEffect(
    () =>
      switches.watch(({ properties }) => {
        appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.SWITCH_END, properties);
      }),
    [],
  );

  useEffect(() => {
    if (accountId === undefined) return;

    if (inbox === undefined || tasks === undefined || workspaces === undefined) return;
    switches.drawn({ workspaceId, reads: [inbox, tasks, workspaces] });
  }, [accountId, workspaceId, inbox, tasks, workspaces]);
}
