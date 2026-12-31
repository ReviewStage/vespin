import type { ActPortClient, PortActKind } from "@repo/host/contract";
import { HostDataProvider } from "@repo/host/react";
import type { TaskListCollections } from "@repo/host/task-list-following";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { type ActVariables, sendAct } from "./act.js";
import { streamFrom } from "./act-stream.js";
import { appStateReadsIn } from "./use-app-state.js";

// SAFETY: each property sends the act it names, so this answers as the port's client does.
export const PANEL_ACTS: ActPortClient = new Proxy({} as ActPortClient, {
  get: (_none, kind: PortActKind) => (variables: ActVariables<PortActKind>) =>
    sendAct(kind, variables),
});

export function PanelHostData({
  client,
  taskList,
  children,
}: {
  client: QueryClient;
  taskList: TaskListCollections;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <HostDataProvider
      client={client}
      acts={PANEL_ACTS}
      follows={streamFrom}
      appState={appStateReadsIn(client)}
      taskList={taskList}
    >
      {children}
    </HostDataProvider>
  );
}
