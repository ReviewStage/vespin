import { signedInAccountId } from "@repo/credentials/snapshot";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { logNamingAccount } from "@repo/features/sentry-account";
import {
  eventWithoutAccessTokens,
  SPANS_NAMING_ACCESS_TOKENS,
  spanWithoutAccessTokens,
  withoutAccessTokens,
} from "@repo/features/sentry-breadcrumbs";
import { nameInteractionLongFrames, observeLongFrames } from "@repo/features/sentry-long-frames";
import { profileWhileInUse, SENTRY_PROFILING } from "@repo/features/sentry-profiling";
import {
  apiTracePropagationTargets,
  sentryTracesRequest,
  sentryTracesSampler,
} from "@repo/features/sentry-tracing";
import { sendShownFailure } from "@repo/features/shown-failure";
import { observeScrollJank } from "@repo/panel/scroll-jank";
import { sentrySendTracer } from "@repo/panel/send-traces";
import { appStateQuery } from "@repo/panel/use-app-state";
import {
  browserApiErrorsIntegration,
  browserProfilingIntegration,
  browserTracingIntegration,
  captureException,
  getActiveSpan,
  getClient,
  getCurrentScope,
  getGlobalScope,
  getTraceData,
  init,
  logger,
  metrics,
  spanToJSON,
  startInactiveSpan,
  startNewTrace,
  startSpan,
  uiProfiler,
  withStreamedSpan,
} from "@sentry/electron/renderer";
import type { QueryClient } from "@tanstack/react-query";
import { BLANK_WINDOW, type BlankWindow, type DesktopSentry } from "./desktop-sentry";

const BLANK_WINDOW_MECHANISM = {
  [BLANK_WINDOW.FIRST_READ]: { type: "auto.electron.renderer.first_read", handled: false },
  [BLANK_WINDOW.RENDER]: { type: "auto.electron.renderer.render", handled: false },
} as const satisfies Record<BlankWindow, { readonly type: string; readonly handled: false }>;

const PANEL_SPAN_OP = "ui.panel";

const UNWRAPPED_CALLBACKS = {
  eventTarget: false,
  requestAnimationFrame: false,
  setInterval: false,
  setTimeout: false,
} as const;

export function initDesktopSentry(queryClient: QueryClient): DesktopSentry {
  init({
    integrations: [
      browserTracingIntegration({
        shouldCreateSpanForRequest: sentryTracesRequest,
        enableLongAnimationFrame: true,
      }),
      browserProfilingIntegration(),
      browserApiErrorsIntegration(UNWRAPPED_CALLBACKS),
    ],
    tracesSampler: sentryTracesSampler,
    tracePropagationTargets: apiTracePropagationTargets(LINK_ORIGIN),
    ...SENTRY_PROFILING,
    beforeBreadcrumb: withoutAccessTokens,
    beforeSend: eventWithoutAccessTokens,
    beforeSendLog: (log) =>
      logNamingAccount(
        log,
        signedInAccountId(queryClient.getQueryData(appStateQuery.queryKey)?.account),
      ),
    ignoreSpans: SPANS_NAMING_ACCESS_TOKENS,
    beforeSendSpan: withStreamedSpan(spanWithoutAccessTokens),
  });

  const longFrames = observeLongFrames({
    platform: "desktop",
    distribution: metrics.distribution,
  });

  observeScrollJank({ platform: "desktop", distribution: metrics.distribution });

  const nameProfiler = profileWhileInUse({ uiProfiler, getGlobalScope });

  getClient()?.on("spanEnd", (span) => {
    if (nameInteractionLongFrames(longFrames, span, spanToJSON(span))) nameProfiler(span);
  });

  return {
    metrics,
    reportBlankWindow: (error, why) => {
      captureException(error, { mechanism: BLANK_WINDOW_MECHANISM[why] });
    },
    recordSpan: (span) => {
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
              ...longFrames.of(span.startedAt, span.endedAt),
            });
          }

          recorded.end(new Date(span.endedAt));
        });
      });
    },
    traceSend: sentrySendTracer({ startNewTrace, startSpan, getTraceData }),
    reportShownFailure: (report) =>
      sendShownFailure({ captureException, logger, getActiveSpan, getCurrentScope }, report),
  };
}
