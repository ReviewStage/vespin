import { PerformanceObserver, constants as perfConstants, performance } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { Worker } from "node:worker_threads";
import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  PRODUCT_EVENT,
  productSessionCountBucket,
  type RecordProductEvent,
} from "@repo/features/analytics";
import type { FeedbackResult, FeedbackSubmission } from "@repo/features/feedback";
import { feedbackDeliveryFromEnvironment } from "@repo/features/feedback";
import { followConnections, spanWithConnection } from "@repo/features/node";
import { sentryUser } from "@repo/features/sentry-account";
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
import { LOOP_TICK_MS, type RunMode, sentryReportingEnabled } from "@repo/host";
import { sharesUsageData } from "@repo/host/app-state";
import type { AppStateStore } from "@repo/host/client";
import type { EffectDesktopService } from "@repo/host/desktop-service";
import type { ReportAttributes } from "@repo/host/effect";
import {
  type CollectedWithin,
  MainCollections,
  MainSleeps,
  type MainStall,
  type NativeStack,
  STALL_HELD_BY,
  STALL_WATCH_MESSAGE,
  type StallWatchMessage,
  stallClockMs,
  stallHeldBy,
  stallSendsEvent,
} from "@repo/host/main-stall";
import type { SentryEnvironment } from "@repo/host/sentry-environment";
import { sendLineToSentry } from "@repo/host/sentry-line";
import * as Sentry from "@sentry/electron/main";
import {
  Data,
  Effect,
  Exit,
  type Layer,
  Option,
  Predicate,
  Schedule,
  Scope,
  Stream,
  Tracer,
} from "effect";
import { powerMonitor } from "electron";
import {
  type CpuSummary,
  sampleProcessCpu,
  sampleWindowMemory,
  type UnresponsiveEpisode,
  type WorkingSetCrossing,
} from "../window/renderer-health";
import type { DesktopConfig } from "./desktop-config";
import { mainLoopStalls, mainLoopTick, mainTicks, startMainLoopStalls } from "./main-loop-stalls";

const CRASH_REPORT_FLUSH_MS = 2_000;

const RENDERER_TELEMETRY_FLUSH_EVERY = "5 seconds";

const STALL_GC_SETTLE_MS = 250;

const STALL_NATIVE_SETTLE_MS = 30_000;

const NATIVE_CALL_GRAPH_FILE = "main-thread.sample.txt";

const SpanStatus = Data.taggedEnum<Tracer.SpanStatus>();

declare const PACKAGED_SENTRY_DSN: string;

declare const STALL_WATCH_WORKER: string;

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
    ],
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

const SPAN_STATUS_ERROR = 2;

const KEPT_ATTRIBUTE_PREFIXES = ["agent.", "mirror."] as const;

function isKeptKey(key: string): boolean {
  return KEPT_ATTRIBUTE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function isKeptValue(value: unknown): value is string | number | boolean {
  return Predicate.isString(value) || Predicate.isNumber(value) || Predicate.isBoolean(value);
}

class MainSentrySpan implements Tracer.Span {
  readonly _tag = "Span";
  readonly name: string;
  readonly parent: Option.Option<Tracer.AnySpan>;
  readonly annotations: Tracer.Span["annotations"];
  readonly links: Tracer.SpanLink[];
  readonly kind: Tracer.SpanKind;
  readonly sampled: boolean;
  readonly attributes = new Map<string, unknown>();
  status: Tracer.SpanStatus;

  constructor(
    readonly sentry: Sentry.Span,
    options: Parameters<Tracer.Tracer["span"]>[0],
  ) {
    this.name = options.name;
    this.parent = options.parent;
    this.annotations = options.annotations;
    this.links = options.links;
    this.kind = options.kind;
    this.sampled = sentry.isRecording();
    this.status = SpanStatus.Started({ startTime: options.startTime });
  }

  get spanId(): string {
    return this.sentry.spanContext().spanId;
  }

  get traceId(): string {
    return this.sentry.spanContext().traceId;
  }

  end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
    if (Exit.isFailure(exit)) this.sentry.setStatus({ code: SPAN_STATUS_ERROR });
    this.sentry.end(Number(endTime / 1_000_000n));
    this.status = SpanStatus.Ended({ startTime: this.status.startTime, endTime, exit });
  }

  readonly attribute: Tracer.Span["attribute"] = (key, value) => {
    this.attributes.set(key, value);

    if (isKeptKey(key) && isKeptValue(value)) this.sentry.setAttribute(key, value);
  };

  event(): void {}

  addLinks(links: readonly Tracer.SpanLink[]): void {
    for (const link of links) this.links.push(link);
  }
}

export const mainSentryTracer: Tracer.Tracer = Tracer.make({
  span: (options) => {
    const parent = Option.getOrUndefined(options.parent);

    const start = () =>
      Sentry.startInactiveSpan({
        name: options.name,
        startTime: Number(options.startTime / 1_000_000n),
        parentSpan: parent instanceof MainSentrySpan ? parent.sentry : null,
      });

    const sentry = parent instanceof MainSentrySpan ? start() : Sentry.startNewTrace(start);

    return new MainSentrySpan(sentry, options);
  },
});

export const mainSentry: SentryCapture = {
  captureException: Sentry.captureException,
  flush: Sentry.flush,
};

export const mainErrorReporting: Layer.Layer<never> = sentryReporterLayer(mainSentry);

export function followAccountInReports(
  state: AppStateStore,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.asVoid(
    Effect.forkScoped(
      state.changes.pipe(
        Stream.map((document) => signedInAccountId(document.account)),
        Stream.changes,
        Stream.runForEach((accountId) => Effect.sync(() => Sentry.setUser(sentryUser(accountId)))),
      ),
    ),
  );
}

export function followUsageDataInReports(
  state: AppStateStore,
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

function reportMainStall(
  stall: MainStall,
  collected: CollectedWithin,
  appVersion: string,
  workingAgents: number,
): void {
  const heldBy = stallHeldBy(stall, collected);

  Sentry.metrics.distribution("desktop.main.stall", stall.durationMs, {
    unit: "millisecond",
    attributes: {
      "agents.working": workingAgents,
      "app.version": appVersion,
      "os.arch": process.arch,
      "stall.held_by": heldBy,
    },
  });

  const native = stall.native;
  const frames = stall.frames ?? [];

  if (!stallSendsEvent(stall, heldBy)) return;

  if (
    native === undefined &&
    (frames.length === 0 || frames.some((frame) => frame.function === mainLoopTick.name))
  )
    return;
  const heap = getHeapStatistics();
  const memory = process.memoryUsage();

  const event: Sentry.Event = {
    level: "warning",
    exception: {
      values: [
        {
          type: "MainProcessStall",
          value: `The main process stopped answering, held by ${heldBy}`,
          stacktrace: { frames: native === undefined ? [...frames] : [...native.frames] },
          mechanism: { type: "auto.electron.main.stall", handled: true, synthetic: true },
        },
      ],
    },
    fingerprint:
      heldBy === STALL_HELD_BY.SCRIPT || native !== undefined
        ? ["{{ default }}"]
        : ["main-process-stall", heldBy],
    tags: { "stall.held_by": heldBy, "stall.native_sampled": native !== undefined },
    contexts: {
      stall: {
        duration_ms: stall.durationMs,
        held_by: heldBy,
        pause_wait_ms: stall.pauseWaitMs,
        frame_count: frames.length,
        native_samples: native?.samples,
        native_busy_samples: native?.busySamples,
        gc_ms: collected.gcMs,
        major_gc_ms: collected.majorGcMs,
        heap_used_bytes: heap.used_heap_size,
        heap_total_bytes: heap.total_heap_size,
        heap_limit_bytes: heap.heap_size_limit,
        rss_bytes: memory.rss,
        external_bytes: memory.external,
        array_buffers_bytes: memory.arrayBuffers,
      },
    },
  };

  if (native === undefined) {
    Sentry.captureEvent(event);

    return;
  }

  event.debug_meta = { images: [...native.images] };
  Sentry.captureEvent(event, {
    attachments: [
      { filename: NATIVE_CALL_GRAPH_FILE, data: native.callGraph, contentType: "text/plain" },
    ],
  });
}

function watchCollections(collections: MainCollections): PerformanceObserver {
  const observer = new PerformanceObserver((list) => {
    const offset = stallClockMs() - performance.now();

    for (const entry of list.getEntries()) {
      const detail: unknown = "detail" in entry ? entry.detail : undefined;

      collections.collected({
        startedAt: entry.startTime + offset,
        durationMs: entry.duration,
        major:
          Predicate.hasProperty(detail, "kind") &&
          detail.kind === perfConstants.NODE_PERFORMANCE_GC_MAJOR,
      });
    }
  });

  observer.observe({ entryTypes: ["gc"] });

  return observer;
}

function watchMainStalls(
  report: (stall: MainStall, collected: CollectedWithin) => void,
  scope: Scope.Scope,
): Effect.Effect<void> {
  return Effect.suspend(() => {
    const worker = new Worker(STALL_WATCH_WORKER, {
      eval: true,
      workerData: { ticks: mainTicks.buffer, tickMs: LOOP_TICK_MS },
    });

    const sleeps = new MainSleeps();
    const collections = new MainCollections();
    const observer = watchCollections(collections);
    const suspended = () => sleeps.suspended(stallClockMs());
    const resumed = () => sleeps.resumed(stallClockMs());

    powerMonitor.on("suspend", suspended);
    powerMonitor.on("resume", resumed);
    worker.unref();
    const settling = new Map<MainStall, NodeJS.Timeout>();

    const settled = (stall: MainStall) => {
      settling.delete(stall);
      report(stall, collections.within(stall));
    };

    const settleIn = (stall: MainStall, delayMs: number) => {
      settling.set(stall, setTimeout(() => settled(stall), delayMs).unref());
    };

    const nativeArrived = (startedAt: number, native: NativeStack | undefined) => {
      const waiting = [...settling].find(([stall]) => stall.startedAt === startedAt);

      if (waiting === undefined) return;
      const [stall, timer] = waiting;

      clearTimeout(timer);
      settling.delete(stall);
      settleIn({ ...stall, native }, STALL_GC_SETTLE_MS);
    };

    worker.on("message", (message: StallWatchMessage) => {
      if (message.kind === STALL_WATCH_MESSAGE.NATIVE) {
        nativeArrived(message.startedAt, message.native);

        return;
      }

      if (sleeps.sleptWithin(message.stall)) return;
      settleIn(message.stall, message.sampling ? STALL_NATIVE_SETTLE_MS : STALL_GC_SETTLE_MS);
    });
    worker.on("error", () => undefined);

    return Scope.addFinalizer(
      scope,
      Effect.promise(async () => {
        await worker.terminate();

        for (const [stall, timer] of settling) {
          clearTimeout(timer);
          settled(stall);
        }

        observer.disconnect();
        powerMonitor.removeListener("suspend", suspended);
        powerMonitor.removeListener("resume", resumed);
      }),
    );
  });
}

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
  workingAgents: () => number;
}

export function createTelemetryService(
  dependencies: TelemetryServiceDependencies,
): TelemetryService {
  const { config } = dependencies;
  const feedbackDelivery = feedbackDeliveryFromEnvironment();

  const recordProductEvent: RecordProductEvent = (name, properties) =>
    dependencies.recordEvent(name, properties);

  const sampling = Scope.makeUnsafe();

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
          sampleProcessCpu(dependencies.workingAgents, (summary) =>
            reportCpuSummary(summary, config.appVersion),
          ),
          sampling,
        ),
      ).pipe(
        Effect.andThen(
          config.runMode.sendsNetwork
            ? watchMainStalls(
                (stall, collected) =>
                  reportMainStall(
                    stall,
                    collected,
                    config.appVersion,
                    dependencies.workingAgents(),
                  ),
                sampling,
              )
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
