import { signedInAccountId } from "@repo/credentials/snapshot";
import { logNamingAccount } from "@repo/features/sentry-account";
import {
  eventWithoutAccessTokens,
  SPANS_NAMING_ACCESS_TOKENS,
  spanWithoutAccessTokens,
  withoutAccessTokens,
} from "@repo/features/sentry-breadcrumbs";
import {
  interactionLongFrames,
  type LongFrame,
  type LongFrameAttributes,
  longFrameHistory,
} from "@repo/features/sentry-long-frames";
import {
  SENTRY_PROFILING,
  sentryTracesRequest,
  sentryTracesSampler,
} from "@repo/features/sentry-tracing";
import { sendShownFailure } from "@repo/features/shown-failure";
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

const FRAME_REPORTED_MS = 50;

const UNWRAPPED_CALLBACKS = {
  eventTarget: false,
  requestAnimationFrame: false,
  setInterval: false,
  setTimeout: false,
} as const;

const INTERACTION_OP_PREFIX = "ui.interaction.";

const SENTRY_OP_ATTRIBUTE = "sentry.op";

const LONG_ANIMATION_FRAME = "long-animation-frame";

const SLOW_INTERACTIONS: PerformanceObserverInit & { readonly durationThreshold: number } = {
  type: "event",
  durationThreshold: 40,
  buffered: true,
};

const PROFILE_IDLE_MS = 10_000;

const PROFILE_ROTATE_MS = 25_000;

const IN_USE_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

const PROFILED_THREAD = { "thread.id": "0", "thread.name": "main" } as const;

interface LongFrames {
  readonly of: (startedAt: number, endedAt: number) => LongFrameAttributes;
  readonly ofInteraction: (startedAt: number, endedAt: number) => LongFrameAttributes;
  readonly afterReported: (then: () => void) => void;
}

function isLongFrame(entry: PerformanceEntry): entry is PerformanceEntry & LongFrame {
  return entry.entryType === LONG_ANIMATION_FRAME && "scripts" in entry;
}

function isInteraction(entry: PerformanceEntry): entry is PerformanceEventTiming {
  return (
    "interactionId" in entry && Predicate.isNumber(entry.interactionId) && entry.interactionId > 0
  );
}

function wallOrigin(): number {
  return Date.now() - performance.now();
}

function observeLongFrames(): LongFrames {
  if (!PerformanceObserver.supportedEntryTypes.includes(LONG_ANIMATION_FRAME)) {
    return { of: () => ({}), ofInteraction: () => ({}), afterReported: (then) => then() };
  }

  const history = longFrameHistory();
  const interactions = interactionLongFrames(history);

  const frames = new PerformanceObserver((list) =>
    history.add(list.getEntries().filter(isLongFrame)),
  );

  const caughtUp = () => history.add(frames.takeRecords().filter(isLongFrame));

  const events = new PerformanceObserver((list) => {
    const origin = wallOrigin();
    const slow = list.getEntries().filter(isInteraction);

    if (slow.length === 0) return;

    setTimeout(() => {
      caughtUp();

      for (const { interactionId, startTime, duration } of slow) {
        interactions.note({ interactionId, startTime, duration, origin });
      }
    }, FRAME_REPORTED_MS);
  });

  frames.observe({ type: LONG_ANIMATION_FRAME, buffered: true });
  events.observe(SLOW_INTERACTIONS);

  const of = (startedAt: number, endedAt: number) => {
    caughtUp();

    const origin = wallOrigin();

    return history.attributesFor(startedAt - origin, endedAt - origin);
  };

  return {
    of,
    ofInteraction: (startedAt, endedAt) => interactions.of(startedAt) ?? of(startedAt, endedAt),
    afterReported: (then) => {
      setTimeout(then, FRAME_REPORTED_MS);
    },
  };
}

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

function followInteractionsWithLongFrames(
  longFrames: LongFrames,
  profilerId: () => string | undefined,
): void {
  getClient()?.on("spanEnd", (span) => {
    const { attributes, start_timestamp, end_timestamp } = spanToJSON(span);
    const op = attributes[SENTRY_OP_ATTRIBUTE];

    if (!Predicate.isString(op) || !op.startsWith(INTERACTION_OP_PREFIX)) return;

    if (end_timestamp === undefined) return;

    span.setAttributes(longFrames.ofInteraction(start_timestamp * 1000, end_timestamp * 1000));

    const profiler = profilerId();

    if (profiler !== undefined) {
      span.setAttributes({ "sentry.profiler_id": profiler, ...PROFILED_THREAD });
    }
  });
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

  const longFrames = observeLongFrames();
  followInteractionsWithLongFrames(longFrames, profileWhileInUse());

  return {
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
