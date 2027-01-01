import { fileURLToPath } from "node:url";
import { MAIN_STALL, stallClockMs } from "@repo/host/main-stall";
import { Effect, Exit, Layer, Scope } from "effect";
import { build } from "esbuild";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mainSleeps, startMainLoopStalls } from "../main/services/main-loop-stalls";
import { reportStall, STALLED_PROCESS } from "../process-stalls";
import { hostStallReports } from "./host-stalls";

const SHORT_BLOCK_MS = 50;

const LONG_BLOCK_MS = 600;

const SETTLED_MS = 600;

const LATE_WORD_MS = 150;

const APP_VERSION = "1.2.3";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function blockTheLoop(ms: number): void {
  const until = performance.now() + ms;

  while (performance.now() < until);
}

const sentry = {
  metrics: { distribution: vi.fn() },
  captureEvent: vi.fn(() => "event"),
  flush: vi.fn(async () => true),
};

let scope: Scope.Closeable;

const stop = () => Effect.runPromise(Scope.close(scope, Exit.void));

beforeAll(async () => {
  const worker = await build({
    entryPoints: [fileURLToPath(new URL("./stall-watch.ts", import.meta.url))],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
  });

  vi.stubGlobal("STALL_WATCH_WORKER", worker.outputFiles[0]?.text);
  startMainLoopStalls();
});

beforeEach(() => vi.clearAllMocks());

describe("hostStallReports", () => {
  beforeEach(async () => {
    scope = Scope.makeUnsafe();
    await Effect.runPromise(Layer.buildWithScope(hostStallReports(sentry, APP_VERSION), scope));
    await wait(SETTLED_MS);
  });

  afterEach(stop);

  it("sends the metric for a loop held past the bound", async () => {
    blockTheLoop(LONG_BLOCK_MS);
    await wait(SETTLED_MS);

    expect(sentry.metrics.distribution).toHaveBeenCalledWith(
      "desktop.host.stall",
      expect.any(Number),
      {
        unit: "millisecond",
        attributes: {
          "app.version": APP_VERSION,
          "os.arch": process.arch,
          "stall.held_by": expect.any(String),
        },
      },
    );
    expect(sentry.metrics.distribution.mock.calls[0]?.[1]).toBeGreaterThan(MAIN_STALL.STALL_MS);
  });

  it("sends nothing for a loop held within the bound", async () => {
    blockTheLoop(SHORT_BLOCK_MS);
    await wait(SETTLED_MS);

    expect(sentry.metrics.distribution).not.toHaveBeenCalled();
    expect(sentry.captureEvent).not.toHaveBeenCalled();
  });

  it("sends nothing for a stall the Mac slept through", async () => {
    mainSleeps.suspended(stallClockMs());
    blockTheLoop(LONG_BLOCK_MS);
    await wait(SETTLED_MS);
    mainSleeps.resumed(stallClockMs());

    expect(sentry.metrics.distribution).not.toHaveBeenCalled();
  });

  it("sends nothing for a slept-through stall when word of the sleep arrives after it", async () => {
    const suspendedAt = stallClockMs();
    blockTheLoop(LONG_BLOCK_MS);
    await wait(LATE_WORD_MS);
    mainSleeps.suspended(suspendedAt);
    mainSleeps.resumed(stallClockMs());
    await wait(SETTLED_MS);

    expect(sentry.metrics.distribution).not.toHaveBeenCalled();
  });

  it("flushes as it stops, and watches no longer", async () => {
    await stop();
    expect(sentry.flush).toHaveBeenCalledOnce();

    blockTheLoop(LONG_BLOCK_MS);
    await wait(SETTLED_MS);

    expect(sentry.metrics.distribution).not.toHaveBeenCalled();
  });
});

describe("reportStall", () => {
  it("sends the host's stack, collections, and memory, and nothing else", () => {
    const frames = [
      { filename: "/app/desktop-host.js", function: "sync", lineno: 1, colno: 2, in_app: true },
    ];

    reportStall(
      sentry,
      STALLED_PROCESS.HOST,
      {
        startedAt: 0,
        endedAt: 400,
        durationMs: 300,
        frames,
        pauseWaitMs: 1,
        native: undefined,
      },
      { gcMs: 20, majorGcMs: 10 },
      { "app.version": APP_VERSION },
    );

    expect(sentry.captureEvent).toHaveBeenCalledExactlyOnceWith({
      level: "warning",
      exception: {
        values: [
          {
            type: "HostProcessStall",
            value: "The host process stopped answering, held by script",
            stacktrace: { frames },
            mechanism: { type: "auto.electron.utility.stall", handled: true, synthetic: true },
          },
        ],
      },
      fingerprint: ["{{ default }}"],
      tags: { "stall.held_by": "script", "stall.native_sampled": false },
      contexts: {
        stall: {
          duration_ms: 300,
          held_by: "script",
          pause_wait_ms: 1,
          frame_count: 1,
          native_samples: undefined,
          native_busy_samples: undefined,
          gc_ms: 20,
          major_gc_ms: 10,
          heap_used_bytes: expect.any(Number),
          heap_total_bytes: expect.any(Number),
          heap_limit_bytes: expect.any(Number),
          rss_bytes: expect.any(Number),
          external_bytes: expect.any(Number),
          array_buffers_bytes: expect.any(Number),
        },
      },
    });
  });
});
