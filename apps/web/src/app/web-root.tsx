import { CLIENT_PLATFORM, layerNamedOnService } from "@repo/features/client-identity";
import type { LinkPlatform } from "@repo/features/link-open";
import { SURFACE_PLATFORM } from "@repo/features/surface-open";
import type { DuplicateGatewayMethod, DuplicateHostAct, HostTag } from "@repo/host/effect";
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
import { createBrowserHistory } from "@tanstack/react-router";
import { Effect, Layer, ManagedRuntime } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import { createRoot } from "react-dom/client";
import { browserLinkPlatform } from "../link-platform";
import { fetchTakingEarlySession } from "./early-session";
import { withLoadLink } from "./load-link";
import { browserLoadedFresh, handOffToMacApp } from "./mac-app-handoff";
import { WebAppearance } from "./web-appearance";
import { composeWeb, WebHostTag } from "./web-host";
import {
  startWebSentry,
  type WebSentryBuild,
  webDeploymentCommit,
  webSentryBuild,
} from "./web-sentry";

export interface WebAppOptions {
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
  readonly linkPlatform?: LinkPlatform;
  readonly openMacApp?: (appLink: string) => void;
  readonly sentry?: WebSentryBuild;
}

const TAB_FAILED = "This page could not be shown.";

const TAB_HTTP_CLIENT = Layer.provide(
  FetchHttpClient.layer,
  Layer.succeed(FetchHttpClient.Fetch, fetchTakingEarlySession),
);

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

function timeTabFromNavigation(): () => void {
  if (hiddenSinceNavigation()) {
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

export interface WebApp {
  readonly close: () => Promise<void>;
}

export async function mountWebApp(
  rootElement: HTMLElement,
  options: WebAppOptions = {},
): Promise<WebApp | undefined> {
  const loadedAt = location.href;
  const tabHistory = createBrowserHistory();
  const router = createPanelRouter(tabHistory, queryClient);
  void loadRouteChunksAt(router, tabHistory.location.pathname);
  const loadedFresh = browserLoadedFresh(tabHistory.location);
  const linkPlatform = options.linkPlatform ?? browserLinkPlatform();
  const sentry = startWebSentry(options.sentry ?? webSentryBuild());
  const httpClient = options.httpClient ?? TAB_HTTP_CLIENT;

  let runtime: ManagedRuntime.ManagedRuntime<
    WebHostTag | HostTag,
    DuplicateGatewayMethod | DuplicateHostAct
  >;

  const fork = (effect: Effect.Effect<void>): void => {
    runtime.runFork(Effect.withErrorReporting(effect, { defectsOnly: true }));
  };

  runtime = ManagedRuntime.make(
    Layer.provideMerge(
      composeWeb({ httpClient, fork, linkPlatform, history: tabHistory }),
      sentry.errorReporting,
    ),
  );

  const installed: (() => void)[] = [
    () => tabHistory.destroy(),
    timeTabFromNavigation(),
    installPanelSpanRecorder(sentry.recordSpan),
  ];

  const uninstall = () => {
    for (const undo of installed.splice(0).reverse()) undo();
  };

  let taskList: TaskListCollections;

  try {
    const web = await runtime.runPromise(WebHostTag);
    installed.push(installAppBridge(withLoadLink(web.bridge, tabHistory)));
    installed.push(installActPort(web.actPort, web.actPortClient));
    installed.push(installAppPlatform(web.platform));
    installed.push(installShownFailureReporter(sentry.reportShownFailure, queryClient));
    installed.push(installSendTracer(sentry.traceSend));
    installed.push(installSurfaceOpenRecorder(sentry.recordSpan, SURFACE_PLATFORM.WEB));
    const following = followAppState(queryClient);
    installed.push(following.stop);
    taskList = following.taskList;
    await following.written;
  } catch (error) {
    console.error(
      "The tab's host could not stand or its state be read; its panel is not drawn.",
      error,
    );
    sentry.reportBlankTab(error instanceof Error ? error : new Error(String(error)));
    uninstall();
    rootElement.replaceChildren();
    await runtime.dispose();
    createRoot(rootElement).render(
      <ReloadState failure={TAB_FAILED} room={RELOAD_ROOM.WINDOW} onReload={reloadTab} />,
    );

    return undefined;
  }

  liftBootFrame(rootElement);
  endWindowSpanOnFirstDraw(rootElement, PANEL_SPAN.WINDOW_FIRST_PAINT);
  const root = createRoot(rootElement, { onCaughtError: reportCaught });
  root.render(
    <PanelRoot failure={TAB_FAILED} onReload={reloadTab} taskList={taskList}>
      <WebAppearance />
      <PanelRouterProvider router={router} />
    </PanelRoot>,
  );
  runtime.runFork(
    Effect.provide(
      handOffToMacApp(
        {
          address: loadedAt,
          fresh: loadedFresh,
          platform: linkPlatform,
          open: options.openMacApp ?? ((appLink) => location.assign(appLink)),
        },
        location.origin,
      ),
      layerNamedOnService(
        { platform: CLIENT_PLATFORM.WEB, version: webDeploymentCommit() },
        location.origin,
        httpClient,
      ),
    ),
  );

  return {
    close: async () => {
      root.unmount();
      uninstall();
      await runtime.dispose();
    },
  };
}
