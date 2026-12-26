import type { TaskListCollections } from "@repo/host/task-list-following";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import { CloseKeysContext } from "@repo/ui";
import { ErrorBoundary, RELOAD_ROOM } from "@repo/ui/error-boundary";
import type { ReactNode } from "react";
import { LiveReadSubscription } from "./live-reads.js";
import { QueryProvider } from "./query-client.js";
import { TaskListCollectionsProvider } from "./task-list-collections.js";

export function PanelRoot({
  failure,
  onReload,
  taskList,
  children,
}: {
  failure: string;
  onReload: () => void;
  taskList: TaskListCollections;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary failure={failure} room={RELOAD_ROOM.WINDOW} onReload={onReload}>
      <QueryProvider>
        <TaskListCollectionsProvider collections={taskList}>
          <LiveReadSubscription />
          <CloseKeysContext value={commandKeys(APP_COMMAND.CLOSE_TAB)}>{children}</CloseKeysContext>
        </TaskListCollectionsProvider>
      </QueryProvider>
    </ErrorBoundary>
  );
}
