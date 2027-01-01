import path from "node:path";
import { getHeapStatistics } from "node:v8";
import {
  PRODUCT_EVENT,
  productElapsedSeconds,
  type RecordProductEvent,
} from "@repo/features/analytics";
import type * as Sentry from "@sentry/electron/main";
import { Clock, Context, Duration, Effect, Queue, Schedule, Stream } from "effect";
import { app, BrowserWindow, type ProcessMetric } from "electron";

const MEMORY_SAMPLE_INTERVAL = Duration.seconds(60);

const WORKING_SET_BOUND_BYTES = 1.5 * 1024 ** 3;

const BYTES_PER_KILOBYTE = 1024;

const BYTES_PER_MEGABYTE = 1e6;

const MEMORY_REPORT_INTERVAL = Duration.minutes(5);

const CPU_SAMPLE_INTERVAL = Duration.seconds(15);

const CPU_SUMMARY_SPAN = Duration.minutes(5);

const PROCESS_KIND = {
  MAIN: "main",
  RENDERER: "renderer",
  GPU: "gpu",
  UTILITY: "utility",
} as const;

type ProcessKind = (typeof PROCESS_KIND)[keyof typeof PROCESS_KIND];

const KIND_OF_PROCESS_TYPE: Partial<Record<ProcessMetric["type"], ProcessKind>> = {
  Browser: PROCESS_KIND.MAIN,
  Tab: PROCESS_KIND.RENDERER,
  GPU: PROCESS_KIND.GPU,
  Utility: PROCESS_KIND.UTILITY,
};

const WINDOW_STATE = {
  FOCUSED: "focused",
  VISIBLE: "visible",
  HIDDEN: "hidden",
} as const;

type WindowState = (typeof WINDOW_STATE)[keyof typeof WINDOW_STATE];

const WORKING_AGENTS = {
  NONE: "0",
  ONE: "1",
  FEW: "2-4",
  MANY: "5+",
} as const;

type WorkingAgents = (typeof WORKING_AGENTS)[keyof typeof WORKING_AGENTS];

const WINDOW_EVENT = {
  UNRESPONSIVE: "unresponsive",
  RESPONSIVE: "responsive",
  CLOSED: "closed",
} as const;

type WindowEvent = (typeof WINDOW_EVENT)[keyof typeof WINDOW_EVENT];

interface FollowedPage {
  getOSProcessId(): number;
  getURL(): string;
}

interface MeasuredProcess {
  readonly pid: number;
  readonly type: ProcessMetric["type"];
  readonly memory: { readonly workingSetSize: number };
  readonly cpu: { readonly cumulativeCPUUsage?: number | undefined };
}

interface SampledWindow {
  isDestroyed(): boolean;
  isFocused(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  readonly webContents: FollowedPage & { readonly id: number };
}

interface AppProcessesService {
  readonly metrics: () => readonly MeasuredProcess[];
  readonly windows: () => readonly SampledWindow[];
  readonly heapUsedBytes: () => number;
}

export const AppProcesses = Context.Reference<AppProcessesService>("@repo/desktop/AppProcesses", {
  defaultValue: () => ({
    metrics: () => app.getAppMetrics(),
    windows: () => BrowserWindow.getAllWindows(),
    heapUsedBytes: () => getHeapStatistics().used_heap_size,
  }),
});

export interface FollowedWindow {
  on(event: WindowEvent, listener: () => void): void;
  removeListener(event: WindowEvent, listener: () => void): void;
  readonly webContents: FollowedPage;
}

export interface UnresponsiveEpisode {
  readonly document: string;
  readonly unresponsiveMs: number;
  readonly workingSetBytes: number | undefined;
  readonly recovered: boolean;
}

export interface WorkingSetCrossing {
  readonly document: string;
  readonly workingSetBytes: number;
}

export interface MemoryReading {
  readonly workingSetBytes: ReadonlyMap<ProcessKind, number>;
  readonly mainHeapUsedBytes: number;
  readonly windowState: WindowState;
  readonly workingAgents: WorkingAgents;
}

export interface MemoryMetrics {
  readonly distribution: typeof Sentry.metrics.distribution;
}

export interface CpuSummary {
  readonly process: ProcessKind;
  readonly meanPercent: number;
  readonly maxPercent: number;
  readonly windowState: WindowState;
  readonly workingAgents: WorkingAgents;
}

function documentOf(page: FollowedPage): string {
  const url = page.getURL();

  return URL.canParse(url) ? path.posix.basename(new URL(url).pathname) : "unknown";
}

function workingSetOf(processes: AppProcessesService, pid: number): number | undefined {
  const metric = processes.metrics().find((each) => each.pid === pid);

  return metric === undefined ? undefined : metric.memory.workingSetSize * BYTES_PER_KILOBYTE;
}

function windowEvents(window: FollowedWindow): Stream.Stream<WindowEvent> {
  return Stream.callback<WindowEvent>((queue) =>
    Effect.forEach(
      Object.values(WINDOW_EVENT),
      (event) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const heard = () => {
              Queue.offerUnsafe(queue, event);
            };

            window.on(event, heard);

            return heard;
          }),
          (heard) =>
            Effect.sync(() => {
              window.removeListener(event, heard);
            }),
        ),
      { discard: true },
    ),
  ).pipe(Stream.takeUntil((event) => event === WINDOW_EVENT.CLOSED));
}

function workingAgentsRung(count: number): WorkingAgents {
  if (count >= 5) return WORKING_AGENTS.MANY;

  if (count >= 2) return WORKING_AGENTS.FEW;

  if (count === 1) return WORKING_AGENTS.ONE;

  return WORKING_AGENTS.NONE;
}

function windowStateNow(processes: AppProcessesService): WindowState {
  const windows = processes.windows().filter((window) => !window.isDestroyed());

  if (windows.some((window) => window.isFocused())) return WINDOW_STATE.FOCUSED;

  if (windows.some((window) => window.isVisible() && !window.isMinimized())) {
    return WINDOW_STATE.VISIBLE;
  }

  return WINDOW_STATE.HIDDEN;
}

function mostCounted<T>(counts: ReadonlyMap<T, number>): T | undefined {
  let most: T | undefined;
  let mostCount = 0;

  for (const [value, count] of counts) {
    if (count > mostCount) [most, mostCount] = [value, count];
  }

  return most;
}

export function followResponsiveness(
  window: FollowedWindow,
  report: (episode: UnresponsiveEpisode) => Effect.Effect<void>,
): Effect.Effect<void> {
  return Effect.flatMap(AppProcesses, (processes) => {
    let since:
      | { readonly at: number; readonly document: string; readonly workingSetBytes?: number }
      | undefined;

    const ended = (recovered: boolean) =>
      Effect.gen(function* () {
        const began = since;

        if (began === undefined) return;
        since = undefined;
        const now = yield* Clock.currentTimeMillis;
        yield* report({
          document: began.document,
          unresponsiveMs: now - began.at,
          workingSetBytes: began.workingSetBytes,
          recovered,
        });
      });

    return Stream.runForEach(windowEvents(window), (event) => {
      if (event === WINDOW_EVENT.RESPONSIVE) return ended(true);

      if (event === WINDOW_EVENT.CLOSED) return ended(false);

      if (since !== undefined) return Effect.void;

      return Effect.map(Clock.currentTimeMillis, (at) => {
        const page = window.webContents;
        const workingSetBytes = workingSetOf(processes, page.getOSProcessId());
        since = {
          at,
          document: documentOf(page),
          ...(workingSetBytes === undefined ? undefined : { workingSetBytes }),
        };
      });
    });
  });
}

export function unresponsivePanelReporter(
  capture: (event: Sentry.Event) => void,
  recordProductEvent: RecordProductEvent,
): (episode: UnresponsiveEpisode) => Effect.Effect<void> {
  return (episode) =>
    Effect.sync(() => {
      capture({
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
      recordProductEvent(PRODUCT_EVENT.PANEL_UNRESPONSIVE, {
        recovered: episode.recovered,
        elapsed_seconds: productElapsedSeconds(episode.unresponsiveMs),
      });
    });
}

const lastWorkingSets = new WeakMap<FollowedPage, number>();

export function takeWorkingSet(page: FollowedPage): number | undefined {
  const workingSetBytes = lastWorkingSets.get(page);
  lastWorkingSets.delete(page);

  return workingSetBytes;
}

export function sampleWindowMemory(
  crossed: (crossing: WorkingSetCrossing) => void,
): Effect.Effect<void> {
  return Effect.flatMap(AppProcesses, (processes) => {
    let over = new Set<number>();

    const sample = Effect.sync(() => {
      const now = new Set<number>();

      for (const window of processes.windows()) {
        if (window.isDestroyed()) continue;
        const page = window.webContents;
        const workingSetBytes = workingSetOf(processes, page.getOSProcessId());

        if (workingSetBytes === undefined) continue;
        lastWorkingSets.set(page, workingSetBytes);

        if (workingSetBytes <= WORKING_SET_BOUND_BYTES) continue;
        now.add(page.id);

        if (!over.has(page.id)) crossed({ document: documentOf(page), workingSetBytes });
      }

      over = now;
    });

    return Effect.asVoid(Effect.repeat(sample, Schedule.spaced(MEMORY_SAMPLE_INTERVAL)));
  });
}

export function sampleProcessMemory(
  workingAgents: Effect.Effect<number>,
  read: (reading: MemoryReading) => void,
): Effect.Effect<void> {
  return Effect.flatMap(AppProcesses, (processes) => {
    const sample = Effect.map(workingAgents, (working) => {
      const workingSetBytes = new Map<ProcessKind, number>();

      for (const metric of processes.metrics()) {
        const kind = KIND_OF_PROCESS_TYPE[metric.type];

        if (kind === undefined) continue;
        const bytes = metric.memory.workingSetSize * BYTES_PER_KILOBYTE;
        workingSetBytes.set(kind, (workingSetBytes.get(kind) ?? 0) + bytes);
      }

      read({
        workingSetBytes,
        mainHeapUsedBytes: processes.heapUsedBytes(),
        windowState: windowStateNow(processes),
        workingAgents: workingAgentsRung(working),
      });
    });

    return Effect.repeat(sample, Schedule.spaced(MEMORY_REPORT_INTERVAL)).pipe(
      Effect.delay(MEMORY_REPORT_INTERVAL),
      Effect.asVoid,
    );
  });
}

export function reportMemoryReading(
  metrics: MemoryMetrics,
  reading: MemoryReading,
  appVersion: string,
): void {
  const record = (name: string, kind: ProcessKind, bytes: number) => {
    metrics.distribution(name, bytes / BYTES_PER_MEGABYTE, {
      unit: "megabyte",
      attributes: {
        "process.type": kind,
        "window.state": reading.windowState,
        "agents.working": reading.workingAgents,
        "app.version": appVersion,
        "os.arch": process.arch,
      },
    });
  };

  for (const [kind, bytes] of reading.workingSetBytes) {
    record("desktop.memory.working_set_mb", kind, bytes);
  }

  record("desktop.memory.heap_used_mb", PROCESS_KIND.MAIN, reading.mainHeapUsedBytes);
}

export function sampleProcessCpu(
  workingAgents: Effect.Effect<number>,
  summarized: (summary: CpuSummary) => void,
): Effect.Effect<void> {
  return Effect.flatMap(AppProcesses, (processes) => {
    let last: { readonly at: number; readonly cpuSeconds: ReadonlyMap<number, number> } | undefined;
    let spanStart: number | undefined;
    let percents = new Map<ProcessKind, number[]>();
    let windowStates = new Map<WindowState, number>();
    let agentRungs = new Map<WorkingAgents, number>();

    const count = <T>(counts: Map<T, number>, value: T) => {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    };

    const summarize = () => {
      const windowState = mostCounted(windowStates) ?? WINDOW_STATE.HIDDEN;
      const working = mostCounted(agentRungs) ?? WORKING_AGENTS.NONE;

      for (const [process, samples] of percents) {
        const total = samples.reduce((sum, each) => sum + each, 0);
        summarized({
          process,
          meanPercent: total / samples.length,
          maxPercent: Math.max(...samples),
          windowState,
          workingAgents: working,
        });
      }

      percents = new Map();
      windowStates = new Map();
      agentRungs = new Map();
    };

    const reading = Effect.all([Clock.currentTimeMillis, workingAgents]);

    const sample = Effect.flatMap(reading, ([at, working]) =>
      Effect.sync(() => {
        const cpuSeconds = new Map<number, number>();
        const byKind = new Map<ProcessKind, number>();

        for (const metric of processes.metrics()) {
          const kind = KIND_OF_PROCESS_TYPE[metric.type];
          const seconds = metric.cpu.cumulativeCPUUsage;

          if (kind === undefined || seconds === undefined) continue;
          cpuSeconds.set(metric.pid, seconds);
          const before = last?.cpuSeconds.get(metric.pid);

          if (last === undefined || before === undefined || at <= last.at) continue;
          const percent = (100 * Math.max(0, seconds - before) * 1000) / (at - last.at);
          byKind.set(kind, (byKind.get(kind) ?? 0) + percent);
        }

        if (last !== undefined) {
          for (const [kind, percent] of byKind) {
            const samples = percents.get(kind) ?? [];
            samples.push(percent);
            percents.set(kind, samples);
          }

          count(windowStates, windowStateNow(processes));
          count(agentRungs, workingAgentsRung(working));
        }

        last = { at, cpuSeconds };
        spanStart ??= at;

        if (at - spanStart < Duration.toMillis(CPU_SUMMARY_SPAN)) return;
        summarize();
        spanStart = at;
      }),
    );

    return Effect.asVoid(Effect.repeat(sample, Schedule.spaced(CPU_SAMPLE_INTERVAL)));
  });
}
