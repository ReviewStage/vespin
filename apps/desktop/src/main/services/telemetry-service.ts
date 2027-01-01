import {
  PRODUCT_EVENT,
  productSessionCountBucket,
  type RecordProductEvent,
} from "@repo/features/analytics";
import type { FeedbackResult, FeedbackSubmission } from "@repo/features/feedback";
import { feedbackDeliveryFromEnvironment } from "@repo/features/feedback";
import { followConnections, spanWithConnection } from "@repo/features/node";
import {
  eventWithoutAccessTokens,
  SPANS_NAMING_ACCESS_TOKENS,
  spanWithoutAccessTokens,
  withoutAccessTokens,
  withoutForeignMinidump,
} from "@repo/features/sentry-breadcrumbs";
import { type SentryCapture, sentryReporterLayer } from "@repo/features/sentry-reporting";
import { sentryTracesSampler, spanWithLoopStall } from "@repo/features/sentry-tracing";
import { usageDataTransportOptions } from "@repo/features/sentry-usage-data";
import { type RunMode, sentryReportingEnabled } from "@repo/host";
import { sharesUsageData } from "@repo/host/app-state";
import type { EffectDesktopService } from "@repo/host/desktop-service";
import type { ReportAttributes } from "@repo/host/effect";
import { stallClockMs } from "@repo/host/main-stall";
import type { SentryEnvironment } from "@repo/host/sentry-environment";
import { sendLineToSentry } from "@repo/host/sentry-line";
import { sentryTelemetryLayer } from "@repo/host/sentry-telemetry";
import * as Sentry from "@sentry/electron/main";
import { Effect, Exit, Layer, Schedule, Scope, Stream, type Tracer } from "effect";
import { powerMonitor } from "electron";
import { sentryTracer } from "../../process-sentry";
import { reportStall, STALLED_PROCESS, watchStalls } from "../../process-stalls";
import {
  CHILD_PROCESS_REPORTING,
  rendererGoneReporter,
  SDK_RENDERER_GONE,
} from "../window/renderer-gone";
import {
  type CpuSummary,
  reportMemoryReading,
  sampleProcessCpu,
  sampleProcessMemory,
  sampleWindowMemory,
  type UnresponsiveEpisode,
  type WorkingSetCrossing,
} from "../window/renderer-health";
import type { DesktopConfig } from "./desktop-config";
import { mainLoopStalls, mainSleeps, startMainLoopStalls } from "./main-loop-stalls";
import type { ShellStore } from "./shell-store";

const CRASH_REPORT_FLUSH_MS = 2_000;

const RENDERER_TELEMETRY_FLUSH_EVERY = "5 seconds";

declare const PACKAGED_SENTRY_DSN: string;

declare const PACKAGED_SENTRY_RELEASE: string;

let usageData: boolean | undefined;

export function initializeCrashReporting(runMode: RunMode, environment: SentryEnvironment): void {
  startMainLoopStalls();
  followConnections();
  Sentry.init({
    dsn: PACKAGED_SENTRY_DSN,
    enabled: sentryReportingEnabled(runMode.sendsNetwork, PACKAGED_SENTRY_DSN),
    release: PACKAGED_SENTRY_RELEASE,
    environment,
    tracesSampler: sentryTracesSampler,
    enableRendererProfiling: true,
    integrations: [
      Sentry.startupTracingIntegration(),
      Sentry.nativeNodeFetchIntegration({ responseHook: spanWithConnection }),
      Sentry.childProcessIntegration(CHILD_PROCESS_REPORTING),
    ],
    ignoreErrors: [SDK_RENDERER_GONE],
    beforeBreadcrumb: withoutAccessTokens,
    beforeSend: (event, hint) => withoutForeignMinidump(eventWithoutAccessTokens(event), hint),
    ignoreSpans: SPANS_NAMING_ACCESS_TOKENS,
    beforeSendSpan: Sentry.withStreamedSpan((span) =>
      spanWithoutAccessTokens(spanWithLoopStall(span, mainLoopStalls.worstWithin)),
    ),
    transportOptions: usageDataTransportOptions(() => usageData),
  });
}

const THIS_MAC_LINE = "this Mac's host";

export function reportThisMacToSentry(message: string, attributes?: ReportAttributes): void {
  if (!message.startsWith(THIS_MAC_LINE)) return;
  sendLineToSentry(Sentry, message, attributes);
}

export const mainSentryTracer: Tracer.Tracer = sentryTracer(Sentry);

export const mainSentry: SentryCapture = {
  captureException: Sentry.captureException,
  flush: Sentry.flush,
};

export const mainErrorReporting: Layer.Layer<never> = Layer.merge(
  sentryReporterLayer(mainSentry),
  sentryTelemetryLayer(Sentry.metrics),
);

export function followUsageDataInReports(
  state: ShellStore,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.asVoid(
    Effect.forkScoped(
      state.changes.pipe(
        Stream.runForEach((document) =>
          Effect.sync(() => {
            usageData = sharesUsageData(document);
          }),
        ),
      ),
    ),
  );
}

export function reportUnresponsivePanel(episode: UnresponsiveEpisode): Effect.Effect<void> {
  return Effect.sync(() => {
    Sentry.captureEvent({
      level: "warning",
      message: "A panel window stopped responding",
      fingerprint: ["panel-unresponsive"],
      tags: {
        "window.document": episode.document,
        "unresponsive.recovered": episode.recovered,
      },
      contexts: {
        unresponsive: {
          duration_ms: episode.unresponsiveMs,
          working_set_bytes: episode.workingSetBytes ?? null,
          recovered: episode.recovered,
        },
      },
    });
  });
}

export const reportRendererGone = rendererGoneReporter(Sentry.captureEvent);

function noteWorkingSetCrossing(crossing: WorkingSetCrossing): void {
  Sentry.addBreadcrumb({
    category: "memory",
    level: "warning",
    message: "A window's working set crossed its bound",
    data: { document: crossing.document, working_set_bytes: crossing.workingSetBytes },
  });
}

function reportCpuSummary(summary: CpuSummary, appVersion: string): void {
  const attributes = {
    "process.type": summary.process,
    "window.state": summary.windowState,
    "agents.working": summary.workingAgents,
    "app.version": appVersion,
    "os.arch": process.arch,
  };

  Sentry.metrics.distribution("desktop.cpu.mean", summary.meanPercent, {
    unit: "percent",
    attributes,
  });
  Sentry.metrics.distribution("desktop.cpu.max", summary.maxPercent, {
    unit: "percent",
    attributes,
  });
}

const followSleeps: Effect.Effect<void, never, Scope.Scope> = Effect.asVoid(
  Effect.acquireRelease(
    Effect.sync(() => {
      const suspended = () => mainSleeps.suspended(stallClockMs());
      const resumed = () => mainSleeps.resumed(stallClockMs());

      powerMonitor.on("suspend", suspended);
      powerMonitor.on("resume", resumed);

      return { suspended, resumed };
    }),
    ({ suspended, resumed }) =>
      Effect.sync(() => {
        powerMonitor.removeListener("suspend", suspended);
        powerMonitor.removeListener("resume", resumed);
      }),
  ),
);

const flushRendererTelemetry: Effect.Effect<void> = Effect.repeat(
  Effect.sync(() => Sentry.getClient()?.emit("flush")),
  Schedule.spaced(RENDERER_TELEMETRY_FLUSH_EVERY),
).pipe(Effect.asVoid);

export interface TelemetryService extends EffectDesktopService {
  readonly recordProductEvent: RecordProductEvent;
  deliverFeedback: (submission: FeedbackSubmission) => Effect.Effect<FeedbackResult>;
}

interface TelemetryServiceDependencies {
  config: DesktopConfig;
  recordEvent: RecordProductEvent;
  workingAgents: Effect.Effect<number>;
}

export function createTelemetryService(
  dependencies: TelemetryServiceDependencies,
): TelemetryService {
  const { config, recordEvent: recordProductEvent } = dependencies;
  const feedbackDelivery = feedbackDeliveryFromEnvironment();

  const sampling = Scope.makeUnsafe();
  let agentsWorking = 0;

  const workingAgents = Effect.tap(dependencies.workingAgents, (count) =>
    Effect.sync(() => {
      agentsWorking = count;
    }),
  );

  return {
    name: "telemetry",
    recordProductEvent,
    deliverFeedback: (submission) => {
      if (!config.runMode.sendsNetwork) {
        return Effect.succeed({ delivered: false, reason: "A fixture run sends nothing." });
      }

      return Effect.tap(feedbackDelivery.deliver(submission), (result) =>
        result.delivered
          ? Effect.sync(() => {
              recordProductEvent(PRODUCT_EVENT.FEEDBACK_SEND, {
                image_count: productSessionCountBucket(submission.images.length),
              });
            })
          : Effect.void,
      );
    },
    start: () =>
      Effect.andThen(
        Effect.andThen(
          Effect.forkIn(flushRendererTelemetry, sampling),
          Effect.forkIn(sampleWindowMemory(noteWorkingSetCrossing), sampling),
        ),
        Effect.forkIn(
          sampleProcessCpu(workingAgents, (summary) =>
            reportCpuSummary(summary, config.appVersion),
          ),
          sampling,
        ),
      ).pipe(
        Effect.andThen(
          Effect.forkIn(
            sampleProcessMemory(workingAgents, (reading) =>
              reportMemoryReading(Sentry.metrics, reading, config.appVersion),
            ),
            sampling,
          ),
        ),
        Effect.andThen(
          config.runMode.sendsNetwork
            ? Effect.andThen(
                followSleeps,
                watchStalls({
                  sleeps: mainSleeps,
                  seen: () => void Effect.runFork(workingAgents),
                  report: (stall, collected) =>
                    reportStall(Sentry, STALLED_PROCESS.MAIN, stall, collected, {
                      "agents.working": agentsWorking,
                      "app.version": config.appVersion,
                    }),
                }),
              ).pipe(Scope.provide(sampling))
            : Effect.void,
        ),
        Effect.asVoid,
      ),
    stop: () =>
      Effect.andThen(
        Scope.close(sampling, Exit.void),
        Effect.asVoid(Effect.promise(() => Sentry.flush(CRASH_REPORT_FLUSH_MS))),
      ),
  };
}
