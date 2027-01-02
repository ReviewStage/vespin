import { SURFACE_PLATFORM } from "@repo/features/surface-open";
import { checkedBridge, type MainBridge } from "@repo/host/bridge";
import { WINDOW_LINE } from "@repo/host/bridge-channels";
import { portTable, told } from "@repo/host/port-table";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { actPort, installActPort, installAppBridge, openPushStream } from "@repo/panel/app-bridge";
import { installAppPlatform } from "@repo/panel/app-platform";
import { BOOT_STAGE, installBootFunnel, noteBootStage } from "@repo/panel/boot-funnel";
import { installShownFailureReporter } from "@repo/panel/failure-report";
import { PanelRoot } from "@repo/panel/panel-root";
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
import { liftBootFrame } from "@repo/ui/boot-frame";
import { RELOAD_ROOM, ReloadState } from "@repo/ui/error-boundary";
import type { ReactNode } from "react";
import type { WindowLineAnswers } from "../window-line";
import { DESKTOP_PLATFORM } from "./desktop-platform";
import { BLANK_WINDOW, startDesktopSentry } from "./desktop-sentry";
import { createReportingRoot, reloadWindow, WINDOW_FAILED } from "./desktop-sentry-root";
import { forgetRendererClientSignedOut } from "./forget-renderer-client";

export interface WindowTiming {
  readonly timesStart: boolean;
}

export function mountWindow(
  surface: ReactNode,
  timing: WindowTiming = { timesStart: false },
): void {
  if (timing.timesStart) markWindowStart();

  const preloadWindow: Window & { readonly appBridge?: MainBridge } = window;

  if (preloadWindow.appBridge === undefined) throw new Error("The preload's bridge is missing");
  const actPortChannel = new MessageChannel();
  const lineChannel = new MessageChannel();
  window.postMessage(WINDOW_LINE, "*", [lineChannel.port2, actPortChannel.port2]);
  installActPort(actPortChannel.port1);
  const pushes = openPushStream(actPort());
  const line = portTable<WindowLineAnswers>(lineChannel.port1);

  const bridge = {
    ...checkedBridge({
      ...preloadWindow.appBridge,
      requestAppState: () => line.requestAppState([]),
      pageTaskList: (...args) => told(line.pageTaskList(args)),
      wantTaskListRows: (...args) => told(line.wantTaskListRows(args)),
    }),
    ...pushes.listeners,
  };

  installAppBridge(bridge);
  installAppPlatform(DESKTOP_PLATFORM);

  if (timing.timesStart) installBootFunnel({ client: queryClient });

  const sentry = startDesktopSentry();
  installPanelSpanRecorder(sentry.recordSpan);
  installSurfaceOpenRecorder(sentry.recordSpan, SURFACE_PLATFORM.DESKTOP);
  installSendTracer(sentry.traceSend);
  installSyncTelemetry(sentry.metrics);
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
      noteBootStage(BOOT_STAGE.STARTED);

      const following = followAppState(queryClient);
      stopFollowing = following.stop;
      taskList = following.taskList;
      await following.written;
      noteBootStage(BOOT_STAGE.STANDING);

      forgetRendererClientSignedOut(queryClient);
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

    liftBootFrame(rootElement);
    endWindowSpanOnFirstDraw(rootElement, PANEL_SPAN.WINDOW_FIRST_PAINT);
    draw(
      <PanelRoot failure={WINDOW_FAILED} onReload={reloadWindow} taskList={taskList}>
        {surface}
      </PanelRoot>,
    );
  })();
}
