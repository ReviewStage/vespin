import { PRODUCT_SURFACE, PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import { CloseKeysContext } from "@repo/ui";
import { ErrorBoundary, RELOAD_ROOM } from "@repo/ui/error-boundary";
import type { ReactNode } from "react";
import { appPlatform } from "./app-platform.js";
import { PanelHostData } from "./host-data.js";
import { queryClient } from "./query-client.js";
import { appStateIn } from "./use-app-state.js";
import { applyStandingReplay } from "./use-startup-work.js";

function countFailure(): void {
  applyStandingReplay(appStateIn(queryClient));
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.APP_ERROR_BOUNDARY, {
    surface: PRODUCT_SURFACE.PANEL,
    recovered: false,
  });
}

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
    <ErrorBoundary
      failure={failure}
      room={RELOAD_ROOM.WINDOW}
      onReload={onReload}
      onFailed={countFailure}
    >
      <PanelHostData client={queryClient} taskList={taskList}>
        <CloseKeysContext value={commandKeys(APP_COMMAND.CLOSE_TAB)}>{children}</CloseKeysContext>
      </PanelHostData>
    </ErrorBoundary>
  );
}
