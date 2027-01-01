import { signedInAccountId } from "@repo/credentials/snapshot";
import { readLink } from "@repo/features/link-grammar";
import { LINK_ORIGIN, PANEL_PATH } from "@repo/features/link-home";
import { eventNamingAccount, logNamingAccount } from "@repo/features/sentry-account";
import {
  eventWithoutAccessTokens,
  SPANS_NAMING_ACCESS_TOKENS,
  spanWithoutAccessTokens,
  withoutAccessTokens,
} from "@repo/features/sentry-breadcrumbs";
import { nameInteractionLongFrames, observeLongFrames } from "@repo/features/sentry-long-frames";
import {
  profileWhileInUse,
  SENTRY_PROFILING,
  scrubInlineScriptPageUrls,
} from "@repo/features/sentry-profiling";
import { apiTracePropagationTargets, sentryTracesSampler } from "@repo/features/sentry-tracing";
import { SENTRY_TUNNEL } from "@repo/features/sentry-tunnel";
import { usageDataTransportOptions } from "@repo/features/sentry-usage-data";
import { sendShownFailure } from "@repo/features/shown-failure";
import { sharesUsageData } from "@repo/host/app-state";
import { PANEL_SPAN } from "@repo/panel/panel-spans";
import { observeScrollJank } from "@repo/panel/scroll-jank";
import { sentrySendTracer } from "@repo/panel/send-traces";
import { appStateQuery } from "@repo/panel/use-app-state";
import {
  browserProfilingIntegration,
  browserTracingIntegration,
  captureException,
  captureMessage,
  getActiveSpan,
  getClient,
  getCurrentScope,
  getGlobalScope,
  getTraceData,
  init,
  logger,
  makeBrowserOfflineTransport,
  makeFetchTransport,
  metrics,
  spanToJSON,
  startBrowserTracingPageLoadSpan,
  startInactiveSpan,
  startNewTrace,
  startSpan,
  uiProfiler,
  withStreamedSpan,
} from "@sentry/browser";
import type { QueryClient } from "@tanstack/react-query";
import { bootReadTimes } from "./boot-read-times";
import { sampleJsHeap } from "./js-heap";
import { EXTENSION_SCHEMES, type WebSentry, type WebSentryBuild } from "./web-sentry";
import { reportWebVitals } from "./web-vitals";

type Client = NonNullable<ReturnType<typeof getClient>>;

const BLANK_TAB_MECHANISM = { type: "auto.browser.web_root.first_read", handled: false } as const;

const ROUTE_SOURCE = "sentry.segment.name.source";
const SPAN_ORIGIN = "sentry.origin";
const ROUTE = "route";
const PAGELOAD_ORIGIN = "auto.pageload.browser";
const PANEL_SPAN_OP = "ui.panel";
const HYDRATION_METRIC = "web.hydration_ms";

function routeName(pathname: string): string {
  const link = readLink(`${LINK_ORIGIN}${pathname}`);

  return link === undefined ? PANEL_PATH : `${PANEL_PATH}/${link.place.kind}`;
}

function pathOf(address: string | undefined): string {
  try {
    return new URL(address ?? location.href, location.origin).pathname;
  } catch {
    return location.pathname;
  }
}

function landingRoute(): string {
  return routeName(pathOf(performance.getEntriesByType("navigation")[0]?.name));
}

function nameByRoute(client: Client): void {
  client.on("beforeStartNavigationSpan", (options, navigation) => {
    options.name = routeName(pathOf(navigation?.url));
    options.attributes = { ...options.attributes, [ROUTE_SOURCE]: ROUTE };
  });
  startBrowserTracingPageLoadSpan(client, {
    name: routeName(location.pathname),
    attributes: { [ROUTE_SOURCE]: ROUTE, [SPAN_ORIGIN]: PAGELOAD_ORIGIN },
  });
}

function accountId(queryClient: QueryClient): string | undefined {
  return signedInAccountId(queryClient.getQueryData(appStateQuery.queryKey)?.account);
}

function usageData(queryClient: QueryClient): boolean | undefined {
  const document = queryClient.getQueryData(appStateQuery.queryKey);

  return document === undefined ? undefined : sharesUsageData(document);
}

export function initWebSentry(build: WebSentryBuild, queryClient: QueryClient): WebSentry {
  init({
    dsn: build.dsn,
    tunnel: SENTRY_TUNNEL.PATH,
    transport: (options) =>
      makeBrowserOfflineTransport(makeFetchTransport)({
        ...options,
        ...usageDataTransportOptions(() => usageData(queryClient)),
      }),
    environment: build.environment,
    ...(build.release ? { release: build.release } : undefined),
    integrations: [
      browserTracingIntegration({ instrumentPageLoad: false, enableLongAnimationFrame: true }),
      browserProfilingIntegration(),
    ],
    denyUrls: Array.from(EXTENSION_SCHEMES, (scheme) => `${scheme}:`),
    tracesSampler: sentryTracesSampler,
    tracePropagationTargets: apiTracePropagationTargets(location.origin),
    ...SENTRY_PROFILING,
    beforeBreadcrumb: withoutAccessTokens,
    beforeSend: (event) =>
      eventWithoutAccessTokens(eventNamingAccount(event, accountId(queryClient))),
    beforeSendLog: (log) => logNamingAccount(log, accountId(queryClient)),
    ignoreSpans: SPANS_NAMING_ACCESS_TOKENS,
    beforeSendSpan: withStreamedSpan(spanWithoutAccessTokens),
  });
  const client = getClient();

  const longFrames = observeLongFrames({ platform: "web", distribution: metrics.distribution });

  if (client !== undefined) {
    nameByRoute(client);
    client.on("beforeEnvelope", scrubInlineScriptPageUrls);
    const nameProfiler = profileWhileInUse({ uiProfiler, getGlobalScope });
    client.on("spanEnd", (span) => {
      if (nameInteractionLongFrames(longFrames, span, spanToJSON(span))) nameProfiler(span);
    });
  }

  observeScrollJank({ platform: "web", distribution: metrics.distribution });
  sampleJsHeap();
  reportWebVitals(landingRoute());

  return {
    metrics,
    reportBlankTab: (error) => {
      captureException(error, { mechanism: BLANK_TAB_MECHANISM });
    },
    captureException: (error, hint) => captureException(error, hint),
    reportRefusal: (directive, origin) => {
      captureMessage(`Content-Security-Policy refused ${directive} to ${origin}`, "warning");
    },
    reportShownFailure: (report) =>
      sendShownFailure({ captureException, logger, getActiveSpan, getCurrentScope }, report),
    traceSend: sentrySendTracer({ startNewTrace, startSpan, getTraceData }),
    recordSpan: (span) => {
      if (span.name === PANEL_SPAN.WINDOW_FIRST_PAINT) {
        metrics.distribution(HYDRATION_METRIC, span.endedAt - span.startedAt, {
          unit: "millisecond",
        });
      }

      longFrames.afterReported(() => {
        startNewTrace(() => {
          const recorded = startInactiveSpan({
            name: span.name,
            op: PANEL_SPAN_OP,
            startTime: new Date(span.startedAt),
            parentSpan: null,
          });

          if (recorded.isRecording()) {
            recorded.setAttributes({
              ...span.attributes(),
              ...(span.name === PANEL_SPAN.WINDOW_FIRST_USABLE
                ? bootReadTimes(span.endedAt - Date.now() + performance.now())
                : undefined),
              ...longFrames.of(span.startedAt, span.endedAt),
            });
          }

          recorded.end(new Date(span.endedAt));
        });
      });
    },
  };
}
