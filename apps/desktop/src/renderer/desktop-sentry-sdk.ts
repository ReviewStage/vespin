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
import {
  apiTracePropagationTargets,
  SENTRY_PROFILING,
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
import { Predicate } from "effect";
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

const PROFILE_IDLE_MS = 10_000;

const PROFILE_ROTATE_MS = 25_000;

const IN_USE_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

const PROFILED_THREAD = { "thread.id": "0", "thread.name": "main" } as const;

function profilerIdNow(): string | undefined {
  const profile = getGlobalScope().getScopeData().contexts.profile;
  const id = profile?.profiler_id;

  return Predicate.isString(id) ? id : undefined;
}

function profileWhileInUse(): () => string | undefined {
  let lastInput = 0;
  let startedAt = 0;
  let profiling = false;
  let profilerId: string | undefined;

  const check = () => {
    const now = performance.now();

    if (now - lastInput >= PROFILE_IDLE_MS) {
      profiling = false;
      uiProfiler.stopProfiler();

      return;
    }

    if (now - startedAt >= PROFILE_ROTATE_MS) {
      uiProfiler.stopProfiler();
      uiProfiler.startProfiler();
      startedAt = now;
    }

    const untilIdle = PROFILE_IDLE_MS - (now - lastInput);
    const untilRotate = PROFILE_ROTATE_MS - (now - startedAt);

    setTimeout(check, Math.min(untilIdle, untilRotate));
  };

  const inUse = () => {
    lastInput = performance.now();

    if (profiling) return;

    profiling = true;
    startedAt = lastInput;
    uiProfiler.startProfiler();
    profilerId ??= profilerIdNow();
    setTimeout(check, PROFILE_IDLE_MS);
  };

  for (const type of IN_USE_EVENTS) {
    window.addEventListener(type, inUse, { capture: true, passive: true });
  }

  inUse();

  return () => profilerId;
}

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

  const profilerId = profileWhileInUse();

  getClient()?.on("spanEnd", (span) => {
    if (!nameInteractionLongFrames(longFrames, span, spanToJSON(span))) return;

    const profiler = profilerId();

    if (profiler !== undefined) {
      span.setAttributes({ "sentry.profiler_id": profiler, ...PROFILED_THREAD });
    }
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
