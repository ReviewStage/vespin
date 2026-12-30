import { HostDataProvider } from "@repo/host/react";
import type { TaskListCollections } from "@repo/host/task-list-following";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { streamFrom } from "./act-stream.js";
import { INSTALLED_ACTS } from "./app-bridge.js";
import { appStateReadsIn } from "./use-app-state.js";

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
      acts={INSTALLED_ACTS}
      follows={streamFrom}
      appState={appStateReadsIn(client)}
      taskList={taskList}
    >
      {children}
    </HostDataProvider>
  );
}
