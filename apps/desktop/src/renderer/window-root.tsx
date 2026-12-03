import { ACT_PORT, type PreloadBridge } from "@repo/host/bridge";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { actPort, installActPort, installAppBridge, openPushStream } from "@repo/panel/app-bridge";
import { installAppPlatform } from "@repo/panel/app-platform";
import { installShownFailureReporter } from "@repo/panel/failure-report";
import { LiveReadSubscription } from "@repo/panel/live-reads";
import {
  endWindowSpanOnFirstDraw,
  installPanelSpanRecorder,
  leaveWindowSpan,
  markWindowStart,
  PANEL_SPAN,
} from "@repo/panel/panel-spans";
import { QueryProvider, queryClient } from "@repo/panel/query-client";
import { installSendTracer } from "@repo/panel/send-traces";
import { TaskListCollectionsProvider } from "@repo/panel/task-list-collections";
import { followAppState } from "@repo/panel/use-app-state";
import { liftBootFrame } from "@repo/ui/boot-frame";
import { RELOAD_ROOM, ReloadState } from "@repo/ui/error-boundary";
import type { ReactNode } from "react";
import { DESKTOP_PLATFORM } from "./desktop-platform";
import { BLANK_WINDOW, startDesktopSentry } from "./desktop-sentry";
import { createReportingRoot, reloadWindow, WINDOW_FAILED } from "./desktop-sentry-root";

export interface WindowTiming {
  readonly timesStart: boolean;
}

export function mountWindow(
  surface: ReactNode,
  timing: WindowTiming = { timesStart: false },
): void {
  if (timing.timesStart) markWindowStart();
  const preloadWindow: Window & { readonly appBridge?: PreloadBridge } = window;

  if (preloadWindow.appBridge === undefined) throw new Error("The preload's bridge is missing");
  const actPortChannel = new MessageChannel();
  window.postMessage(ACT_PORT.REQUEST, "*", [actPortChannel.port2]);
  installActPort(actPortChannel.port1);
  const pushes = openPushStream(actPort());
  installAppBridge({ ...preloadWindow.appBridge, ...pushes.listeners });
  installAppPlatform(DESKTOP_PLATFORM);

  const sentry = startDesktopSentry();
  installPanelSpanRecorder(sentry.recordSpan);
  installSendTracer(sentry.traceSend);
  installShownFailureReporter(sentry.reportShownFailure, queryClient);

  const rootElement = document.getElementById("root");

  if (!rootElement) throw new Error("Renderer root element is missing");

  const draw = createReportingRoot(rootElement, {
    ...sentry,
    reportBlankWindow: (error, why) => {
      leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_PAINT);
      sentry.reportBlankWindow(error, why);
    },
  });

  let stopFollowing = (): void => undefined;
  void (async () => {
    let taskList: TaskListCollections;

    try {
      await pushes.opened;
      const following = followAppState(queryClient);
      stopFollowing = following.stop;
      taskList = following.taskList;
      await following.written;
    } catch (error) {
      stopFollowing();
      console.error("The window's state could not be read; its surface is not drawn.", error);
      sentry.reportBlankWindow(
        error instanceof Error ? error : new Error(String(error)),
        BLANK_WINDOW.FIRST_READ,
      );
      sentry.load();
      draw(
        <ReloadState failure={WINDOW_FAILED} room={RELOAD_ROOM.WINDOW} onReload={reloadWindow} />,
      );

      return;
    }

    // Note that the loading frame is lifted before the first draw is watched for, because lifting it out of the root is itself a change there.
    liftBootFrame(rootElement);
    endWindowSpanOnFirstDraw(rootElement, PANEL_SPAN.WINDOW_FIRST_PAINT);
    draw(
      <QueryProvider>
        <TaskListCollectionsProvider collections={taskList}>
          <LiveReadSubscription />
          {surface}
        </TaskListCollectionsProvider>
      </QueryProvider>,
    );
  })();
}
