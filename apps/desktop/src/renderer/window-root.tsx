import { SURFACE_PLATFORM } from "@repo/features/surface-open";
import { checkedBridge, type UncheckedBridge } from "@repo/host/bridge";
import { ACT_PORT } from "@repo/host/bridge-channels";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { actPort, installActPort, installAppBridge, openPushStream } from "@repo/panel/app-bridge";
import { installAppPlatform } from "@repo/panel/app-platform";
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
import { followAppState } from "@repo/panel/use-app-state";
import { liftBootFrame } from "@repo/ui/boot-frame";
import { RELOAD_ROOM, ReloadState } from "@repo/ui/error-boundary";
import type { ReactNode } from "react";
import type { RendererClient } from "../renderer-client";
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

  const preloadWindow: Window & {
    readonly appBridge?: UncheckedBridge;
    readonly rendererClient?: RendererClient;
  } = window;

  const { rendererClient } = preloadWindow;

  if (preloadWindow.appBridge === undefined) throw new Error("The preload's bridge is missing");
  const actPortChannel = new MessageChannel();
  window.postMessage(ACT_PORT.REQUEST, "*", [actPortChannel.port2]);
  installActPort(actPortChannel.port1);
  const pushes = openPushStream(actPort());
  const bridge = { ...checkedBridge(preloadWindow.appBridge), ...pushes.listeners };
  installAppBridge(bridge);
  installAppPlatform(DESKTOP_PLATFORM);

  const sentry = startDesktopSentry();
  installPanelSpanRecorder(sentry.recordSpan);
  installSurfaceOpenRecorder(sentry.recordSpan, SURFACE_PLATFORM.DESKTOP);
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

      if (rendererClient !== undefined) {
        const { openRendererClient } = await import("./renderer-client");
        await openRendererClient(rendererClient, bridge);
      }

      const following = followAppState(queryClient);
      stopFollowing = following.stop;
      taskList = following.taskList;
      await following.written;

      if (rendererClient === undefined) forgetRendererClientSignedOut(queryClient);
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
