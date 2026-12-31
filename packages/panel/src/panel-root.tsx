import type { TaskListCollections } from "@repo/host/task-list-following";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import { CloseKeysContext } from "@repo/ui";
import { ErrorBoundary, RELOAD_ROOM } from "@repo/ui/error-boundary";
import type { ReactNode } from "react";
import { PanelHostData } from "./host-data.js";
import { PanelHostRead } from "./host-read.js";
import { LiveReadSubscription } from "./live-reads.js";
import { queryClient } from "./query-client.js";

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
      <PanelHostData client={queryClient} taskList={taskList}>
        <PanelHostRead client={queryClient} taskList={taskList}>
          <LiveReadSubscription />
          <CloseKeysContext value={commandKeys(APP_COMMAND.CLOSE_TAB)}>{children}</CloseKeysContext>
        </PanelHostRead>
      </PanelHostData>
    </ErrorBoundary>
  );
}
