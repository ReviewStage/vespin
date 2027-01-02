import { SURFACE_PLATFORM } from "@repo/features/surface-open";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { actPort, installActPort, installAppBridge } from "@repo/panel/app-bridge";
import { installAppPlatform } from "@repo/panel/app-platform";
import {
  BOOT_STAGE,
  hiddenSinceNavigation,
  installBootFunnel,
  noteBootStage,
} from "@repo/panel/boot-funnel";
import { installShownFailureReporter } from "@repo/panel/failure-report";
import { PanelRoot } from "@repo/panel/panel-root";
import {
  createPanelRouter,
  type LandingRoute,
  landRoute,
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
import { installSyncTelemetry } from "@repo/panel/sync-telemetry";
import { followAppState } from "@repo/panel/use-app-state";
import { liftBootFrameOnFirstDraw } from "@repo/ui/boot-frame";
import type { RouterHistory } from "@tanstack/react-router";
import { startTransition } from "react";
import { createRoot } from "react-dom/client";
import { withLoadLink } from "./load-link";
import { WebAppearance } from "./web-appearance";
import type { WebHost } from "./web-host";
import type { WebSentryReports } from "./web-sentry";
import { reloadTab, TAB_FAILED } from "./web-tab-failed";

function leaveWindowSpans(): void {
  leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_PAINT);
  leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_USABLE);
}

function reportCaught(cause: unknown): void {
  leaveWindowSpans();
  console.error("The tab's panel failed to render.", cause);
  reportError(cause);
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
  readonly drawn: (rootElement: HTMLElement, taskList: TaskListCollections) => void;
  readonly uninstall: () => void;
}

export function startWebPanel(
  history: RouterHistory,
  sentry: WebSentryReports,
  hiddenBeforePanel: boolean,
): WebPanel {
  const evaluatedAt = performance.now();
  const router = createPanelRouter(history, queryClient);
  let chunksIn = false;
  void loadRouteChunksAt(router, history.location.pathname).then(() => {
    chunksIn = true;
  });

  const installed: (() => void)[] = [
    timeTabFromNavigation(hiddenBeforePanel),
    installPanelSpanRecorder(sentry.recordSpan),
  ];

  const followed = async (web: WebHost): Promise<TaskListCollections> => {
    installed.push(installActPort(web.actPort, web.actPortClient));
    const bridge = await web.bridge(actPort());
    installed.push(installAppBridge(withLoadLink(bridge, history)));
    installed.push(installAppPlatform(web.platform));
    installed.push(
      installBootFunnel({ client: queryClient, evaluatedAt, hiddenBefore: hiddenBeforePanel }),
    );
    noteBootStage(BOOT_STAGE.STARTED);
    installed.push(installShownFailureReporter(sentry.reportShownFailure, queryClient));
    installed.push(installSendTracer(sentry.traceSend));
    installed.push(installSyncTelemetry(sentry.metrics));
    installed.push(installSurfaceOpenRecorder(sentry.recordSpan, SURFACE_PLATFORM.WEB));
    const following = followAppState(queryClient);
    installed.push(following.stop);
    await following.written;
    noteBootStage(BOOT_STAGE.STANDING);

    return following.taskList;
  };

  const drawn = (rootElement: HTMLElement, taskList: TaskListCollections): void => {
    liftBootFrameOnFirstDraw(rootElement);
    endWindowSpanOnFirstDraw(rootElement, PANEL_SPAN.WINDOW_FIRST_PAINT);
    const root = createRoot(rootElement, { onCaughtError: reportCaught });
    installed.push(() => root.unmount());
    const landing = chunksIn ? landRoute(router) : undefined;

    const render = (landed: LandingRoute | undefined) => {
      startTransition(() =>
        root.render(
          <PanelRoot failure={TAB_FAILED} onReload={reloadTab} taskList={taskList}>
            <WebAppearance />
            <PanelRouterProvider router={router} landing={landed} />
          </PanelRoot>,
        ),
      );
    };

    if (landing === undefined) render(undefined);
    else landing.loaded.finally(() => render(landing));
  };

  const uninstall = (): void => {
    for (const undo of installed.splice(0).reverse()) undo();
  };

  return { followed, drawn, uninstall };
}
