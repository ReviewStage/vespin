import { PerformanceObserver, constants as perfConstants, performance } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { Worker } from "node:worker_threads";
import { LOOP_TICK_MS } from "@repo/host";
import {
  type CollectedWithin,
  MainCollections,
  type MainSleeps,
  type MainStall,
  type NativeStack,
  STALL_HELD_BY,
  STALL_WATCH_MESSAGE,
  type StallWatchMessage,
  stallClockMs,
  stallHeldBy,
  stallSendsEvent,
} from "@repo/host/main-stall";
import type * as Sentry from "@sentry/electron/main";
import { Effect, Predicate, type Scope } from "effect";
import { mainLoopTick, mainTicks } from "./main/services/main-loop-stalls";

declare const STALL_WATCH_WORKER: string;

const STALL_GC_SETTLE_MS = 250;

const STALL_NATIVE_SETTLE_MS = 30_000;

const NATIVE_CALL_GRAPH_FILE = "main-thread.sample.txt";

export const STALLED_PROCESS = {
  MAIN: {
    name: "main process",
    metric: "desktop.main.stall",
    type: "MainProcessStall",
    mechanism: "auto.electron.main.stall",
    fingerprint: "main-process-stall",
  },
  HOST: {
    name: "host process",
    metric: "desktop.host.stall",
    type: "HostProcessStall",
    mechanism: "auto.electron.utility.stall",
    fingerprint: "host-process-stall",
  },
} as const;

type StalledProcess = (typeof STALLED_PROCESS)[keyof typeof STALLED_PROCESS];

export type StallSdk = Pick<typeof Sentry, "captureEvent"> & {
  readonly metrics: Pick<typeof Sentry.metrics, "distribution">;
};

interface StallAttributes {
  readonly "app.version": string;
  readonly "agents.working"?: number;
}

interface StallWatch {
  readonly sleeps: MainSleeps;
  readonly seen?: () => void;
  readonly report: (stall: MainStall, collected: CollectedWithin) => void;
}

export function reportStall(
  sentry: StallSdk,
  stalled: StalledProcess,
  stall: MainStall,
  collected: CollectedWithin,
  attributes: StallAttributes,
): void {
  const heldBy = stallHeldBy(stall, collected);

  sentry.metrics.distribution(stalled.metric, stall.durationMs, {
    unit: "millisecond",
    attributes: {
      ...attributes,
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
          type: stalled.type,
          value: `The ${stalled.name} stopped answering, held by ${heldBy}`,
          stacktrace: { frames: native === undefined ? [...frames] : [...native.frames] },
          mechanism: { type: stalled.mechanism, handled: true, synthetic: true },
        },
      ],
    },
    fingerprint:
      heldBy === STALL_HELD_BY.SCRIPT || native !== undefined
        ? ["{{ default }}"]
        : [stalled.fingerprint, heldBy],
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
    sentry.captureEvent(event);

    return;
  }

  event.debug_meta = { images: [...native.images] };
  sentry.captureEvent(event, {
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

export const watchStalls = ({
  sleeps,
  seen = () => undefined,
  report,
}: StallWatch): Effect.Effect<void, never, Scope.Scope> =>
  Effect.suspend(() => {
    const worker = new Worker(STALL_WATCH_WORKER, {
      eval: true,
      workerData: { ticks: mainTicks.buffer, tickMs: LOOP_TICK_MS },
    });

    const collections = new MainCollections();
    const observer = watchCollections(collections);
    worker.unref();
    const settling = new Map<MainStall, NodeJS.Timeout>();

    const settled = (stall: MainStall) => {
      settling.delete(stall);

      if (sleeps.sleptWithin(stall)) return;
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
      seen();
      settleIn(message.stall, message.sampling ? STALL_NATIVE_SETTLE_MS : STALL_GC_SETTLE_MS);
    });
    worker.on("error", () => undefined);

    return Effect.addFinalizer(() =>
      Effect.promise(async () => {
        await worker.terminate();

        for (const [stall, timer] of settling) {
          clearTimeout(timer);
          settled(stall);
        }

        observer.disconnect();
      }),
    );
  });
