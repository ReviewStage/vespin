import { SURFACE_PLATFORM } from "@repo/features/surface-open";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { installActPort, installAppBridge } from "@repo/panel/app-bridge";
import { installAppPlatform } from "@repo/panel/app-platform";
import { installShownFailureReporter } from "@repo/panel/failure-report";
import { PanelRoot } from "@repo/panel/panel-root";
import {
  createPanelRouter,
  loadRouteChunksAt,
  PanelRouterProvider,
} from "@repo/panel/panel-router";
import {
  endWindowSpanOnFirstDraw,
  installPanelSpanRecorder,
  leaveWindowSpan,
  markWindowStart,
  PANEL_SPAN,
} from "@repo/panel/panel-spans";
import { queryClient } from "@repo/panel/query-client";
import { installSendTracer } from "@repo/panel/send-traces";
import { installSurfaceOpenRecorder } from "@repo/panel/surface-open-span";
import { followAppState } from "@repo/panel/use-app-state";
import { liftBootFrame } from "@repo/ui/boot-frame";
import { RELOAD_ROOM, ReloadState } from "@repo/ui/error-boundary";
import type { RouterHistory } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { withLoadLink } from "./load-link";
import { WebAppearance } from "./web-appearance";
import type { WebHost } from "./web-host";
import type { WebSentryReports } from "./web-sentry";

const TAB_FAILED = "This page could not be shown.";

function reloadTab(): void {
  location.reload();
}

function leaveWindowSpans(): void {
  leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_PAINT);
  leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_USABLE);
}

function reportCaught(cause: unknown): void {
  leaveWindowSpans();
  console.error("The tab's panel failed to render.", cause);
  reportError(cause);
}

function hiddenSinceNavigation(): boolean {
  return (
    document.visibilityState !== "visible" ||
    performance.getEntriesByType("visibility-state").some((entry) => entry.name === "hidden")
  );
}

function timeTabFromNavigation(hiddenBeforePanel: boolean): () => void {
  if (hiddenBeforePanel || hiddenSinceNavigation()) {
    leaveWindowSpans();

    return () => undefined;
  }

  markWindowStart(Date.now() - performance.now());

  const leftWhenHidden = () => {
    if (document.visibilityState === "hidden") leaveWindowSpans();
  };

  document.addEventListener("visibilitychange", leftWhenHidden);

  return () => {
    document.removeEventListener("visibilitychange", leftWhenHidden);
    leaveWindowSpans();
  };
}

export interface WebPanel {
  readonly followed: (web: WebHost) => Promise<TaskListCollections>;
  readonly drawn: (rootElement: HTMLElement, taskList: TaskListCollections) => () => void;
  readonly failed: (rootElement: HTMLElement) => void;
  readonly uninstall: () => void;
}

export function startWebPanel(
  history: RouterHistory,
  sentry: WebSentryReports,
  hiddenBeforePanel: boolean,
): WebPanel {
  const router = createPanelRouter(history, queryClient);
  void loadRouteChunksAt(router, history.location.pathname);

  const installed: (() => void)[] = [
    timeTabFromNavigation(hiddenBeforePanel),
    installPanelSpanRecorder(sentry.recordSpan),
  ];

  const followed = async (web: WebHost): Promise<TaskListCollections> => {
    installed.push(installAppBridge(withLoadLink(web.bridge, history)));
    installed.push(installActPort(web.actPort, web.actPortClient));
    installed.push(installAppPlatform(web.platform));
    installed.push(installShownFailureReporter(sentry.reportShownFailure, queryClient));
    installed.push(installSendTracer(sentry.traceSend));
    installed.push(installSurfaceOpenRecorder(sentry.recordSpan, SURFACE_PLATFORM.WEB));
    const following = followAppState(queryClient);
    installed.push(following.stop);
    await following.written;

    return following.taskList;
  };

  const drawn = (rootElement: HTMLElement, taskList: TaskListCollections): (() => void) => {
    liftBootFrame(rootElement);
    endWindowSpanOnFirstDraw(rootElement, PANEL_SPAN.WINDOW_FIRST_PAINT);
    const root = createRoot(rootElement, { onCaughtError: reportCaught });
    root.render(
      <PanelRoot failure={TAB_FAILED} onReload={reloadTab} taskList={taskList}>
        <WebAppearance />
        <PanelRouterProvider router={router} />
      </PanelRoot>,
    );

    return () => root.unmount();
  };

  const failed = (rootElement: HTMLElement): void => {
    rootElement.replaceChildren();
    createRoot(rootElement).render(
      <ReloadState failure={TAB_FAILED} room={RELOAD_ROOM.WINDOW} onReload={reloadTab} />,
    );
  };

  const uninstall = (): void => {
    for (const undo of installed.splice(0).reverse()) undo();
  };

  return { followed, drawn, failed, uninstall };
}
