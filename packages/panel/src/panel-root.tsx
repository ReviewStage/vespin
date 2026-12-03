/**
 * panel-root.tsx -- the tree every client draws its panel in: the failure boundary, the Query client, the task-list collections, and the live-read subscription.
 */
import type { TaskListCollections } from "@repo/host/task-list-following";
import { ErrorBoundary, RELOAD_ROOM } from "@repo/ui/error-boundary";
import type { ReactNode } from "react";
import { LiveReadSubscription } from "./live-reads.js";
import { QueryProvider } from "./query-client.js";
import { TaskListCollectionsProvider } from "./task-list-collections.js";

/** Draws what a client mounts beneath, which says its own failure words and how it reloads. */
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
          {children}
        </TaskListCollectionsProvider>
      </QueryProvider>
    </ErrorBoundary>
  );
}
