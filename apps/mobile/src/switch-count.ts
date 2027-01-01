import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { launchReadStates, selectAccountId } from "@repo/host/app-state-reads";
import { useEffect } from "react";
import { recordSwitch } from "./crash-reports.js";
import { useHostCount } from "./host/host-provider.js";
import { useAppState } from "./host/use-app-state.js";
import { APP_BUILD } from "./installed-build.js";
import { switches } from "./switch-watch.js";
import { useTasksWorkspace } from "./tasks/tasks-workspace.js";

const selectInboxRead = (state: AppStateSnapshot) => launchReadStates(state).inbox_read;

const selectTasksRead = (state: AppStateSnapshot) => launchReadStates(state).tasks_read;

const selectWorkspacesRead = (state: AppStateSnapshot) => launchReadStates(state).workspaces_read;

export function useSwitchCount(): void {
  const count = useHostCount();
  const accountId = useAppState(selectAccountId);
  const workspaceId = useTasksWorkspace()?.id;
  const inbox = useAppState(selectInboxRead);
  const tasks = useAppState(selectTasksRead);
  const workspaces = useAppState(selectWorkspacesRead);

  useEffect(
    () =>
      switches.watch((ended) => {
        const properties = { ...ended.properties, ...APP_BUILD };
        recordSwitch({ ...ended, properties });
        count(PRODUCT_SURFACE_EVENT.SWITCH_END, properties);
      }),
    [count],
  );

  useEffect(() => {
    if (accountId === undefined) return;

    if (inbox === undefined || tasks === undefined || workspaces === undefined) return;
    switches.drawn({ workspaceId, reads: [inbox, tasks, workspaces] });
  }, [accountId, workspaceId, inbox, tasks, workspaces]);
}
