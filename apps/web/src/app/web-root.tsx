import { CLIENT_PLATFORM, layerNamedOnService } from "@repo/features/client-identity";
import type { DuplicateGatewayMethod, DuplicateHostAct } from "@repo/host/effect";
import { tabStorage } from "@repo/host/web-store";
import { startMarkdownForLanding } from "@repo/panel/markdown-landing";
import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { createBrowserHistory, type RouterHistory } from "@tanstack/react-router";
import { Effect, Layer, ManagedRuntime } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import { browserLinkPlatform } from "../link-platform";
import { BOOT_MARK } from "./boot-marks";
import { fetchTakingEarlySession } from "./early-session";
import { hostRunsInWorker } from "./host-choice";
import { browserLoadedFresh, handOffToMacApp } from "./mac-app-handoff";
import { reloadWhenRestored } from "./restored-page";
import { developmentFixture, type WebFixture } from "./web-fixture";
import { composeWeb, WebHostTag } from "./web-host";
import type { WebPanel } from "./web-panel";
import {
  startWebSentry,
  type WebSentryBuild,
  type WebSentryReports,
  webDeploymentCommit,
  webSentryBuild,
} from "./web-sentry";

export interface WebAppOptions {
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
  readonly sentry?: WebSentryBuild;
  readonly history?: RouterHistory;
  readonly fixture?: WebFixture;
}

const TAB_HTTP_CLIENT = Layer.provide(
  FetchHttpClient.layer,
  Layer.succeed(FetchHttpClient.Fetch, fetchTakingEarlySession),
);

function panelAfterHost(history: RouterHistory, sentry: WebSentryReports): Promise<WebPanel> {
  let hiddenBeforePanel = document.visibilityState !== "visible";

  const noteHidden = () => {
    if (document.visibilityState === "hidden") hiddenBeforePanel = true;
  };

  document.addEventListener("visibilitychange", noteHidden);
  startMarkdownForLanding(history.location.pathname);

  return new Promise<WebPanel>((resolve, reject) => {
    setTimeout(() => {
      import("./web-panel")
        .then(({ startWebPanel }) => {
          performance.mark(BOOT_MARK.PANEL_LOADED);
          resolve(startWebPanel(history, sentry, hiddenBeforePanel));
        })
        .catch(reject);
    }, 0);
  }).finally(() => document.removeEventListener("visibilitychange", noteHidden));
}

export async function mountWebApp(
  rootElement: HTMLElement,
  options: WebAppOptions = {},
): Promise<void> {
  reloadWhenRestored(() => location.reload());
  const loadedAt = location.href;
  const tabHistory = options.history ?? createBrowserHistory();
  const fixture = options.fixture ?? developmentFixture(location.search);
  const loadedFresh = browserLoadedFresh(tabHistory.location);
  const linkPlatform = browserLinkPlatform();
  const sentry = startWebSentry(options.sentry ?? webSentryBuild());
  const httpClient = options.httpClient ?? TAB_HTTP_CLIENT;

  let runtime: ManagedRuntime.ManagedRuntime<WebHostTag, DuplicateGatewayMethod | DuplicateHostAct>;

  const fork = (effect: Effect.Effect<void>): void => {
    runtime.runFork(Effect.withErrorReporting(effect, { defectsOnly: true }));
  };

  const host = { httpClient, fork, linkPlatform, history: tabHistory, fixture };

  const composed =
    fixture === undefined && hostRunsInWorker(tabStorage())
      ? Layer.unwrap(
          Effect.tryPromise(() => import("./worker-host")).pipe(
            Effect.map(({ composeWebInWorker }) =>
              composeWebInWorker({
                ...host,
                captureException: sentry.captureException,
                metrics: sentry.metrics,
              }),
            ),
            Effect.catch((unloaded) =>
              Effect.as(
                reportUnexpected("the tab's worker host did not load", {
                  cause: failureKind(unloaded),
                }),
                composeWeb(host),
              ),
            ),
          ),
        )
      : composeWeb(host);

  runtime = ManagedRuntime.make(Layer.provideMerge(composed, sentry.errorReporting));

  const hostStanding = runtime.runPromise(WebHostTag).then(
    (web) => ({ web }),
    (error: Error) => ({ error }),
  );

  let panel: WebPanel | undefined;

  try {
    panel = await panelAfterHost(tabHistory, sentry);

    const standing = await hostStanding;

    if ("error" in standing) throw standing.error;
    panel.drawn(rootElement, await panel.followed(standing.web));
  } catch (error) {
    console.error(
      "The tab's panel could not load, or its host could not stand or its state be read; its panel is not drawn.",
      error,
    );
    sentry.reportBlankTab(error instanceof Error ? error : new Error(String(error)));
    panel?.uninstall();
    tabHistory.destroy();
    await runtime.dispose();
    await import("./web-tab-failed").then(
      ({ drawTabFailed }) => drawTabFailed(rootElement),
      (cause: Error) => console.error("The tab's reload state could not load either.", cause),
    );

    return;
  }

  if (fixture === undefined) {
    runtime.runFork(
      Effect.provide(
        handOffToMacApp(
          {
            address: loadedAt,
            fresh: loadedFresh,
            platform: linkPlatform,
            open: (appLink) => location.assign(appLink),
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
  }
}
