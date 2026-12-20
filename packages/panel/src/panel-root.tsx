import type { TaskListCollections } from "@repo/host/task-list-following";
import { ErrorBoundary, RELOAD_ROOM } from "@repo/ui/error-boundary";
import { domMax, LazyMotion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { LiveReadSubscription } from "./live-reads.js";
import { QueryProvider } from "./query-client.js";
import { TaskListCollectionsProvider } from "./task-list-collections.js";

const SETTLE = { duration: 0.18, ease: "easeOut" } as const;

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
          <LazyMotion features={domMax}>
            <MotionConfig reducedMotion="user" transition={SETTLE}>
              {children}
            </MotionConfig>
          </LazyMotion>
        </TaskListCollectionsProvider>
      </QueryProvider>
    </ErrorBoundary>
  );
}
