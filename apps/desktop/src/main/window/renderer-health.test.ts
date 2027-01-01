import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { AppProcesses, reportMemoryReading, sampleProcessMemory } from "./renderer-health";

const KILOBYTES_PER_MEGABYTE = 1e6 / 1024;

test("every five minutes each kind of process reports its memory, and main its heap", async (t) => {
  vi.useFakeTimers();
  const distribution = vi.fn();

  const running = (pid: number, type: Electron.ProcessMetric["type"], megabytes: number) => ({
    pid,
    type,
    memory: { workingSetSize: megabytes * KILOBYTES_PER_MEGABYTE },
    cpu: {},
  });

  const sampling = Effect.runFork(
    sampleProcessMemory(Effect.succeed(3), (reading) =>
      reportMemoryReading({ distribution }, reading, "1.2.3"),
    ).pipe(
      Effect.provideService(AppProcesses, {
        metrics: () => [
          running(1, "Browser", 200),
          running(2, "Tab", 300),
          running(3, "Tab", 100),
          running(4, "GPU", 150),
          running(5, "Utility", 250),
          running(6, "Zygote", 999),
        ],
        windows: () => [],
        heapUsedBytes: () => 80e6,
      }),
    ),
  );

  t.onTestFinished(() => {
    sampling.interruptUnsafe();
    vi.useRealTimers();
  });

  await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
  expect(distribution).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);

  const reported = (name: string, kind: string, megabytes: number) => [
    name,
    megabytes,
    {
      unit: "megabyte",
      attributes: {
        "process.type": kind,
        "window.state": "hidden",
        "agents.working": "2-4",
        "app.version": "1.2.3",
        "os.arch": process.arch,
      },
    },
  ];

  expect(distribution.mock.calls).toEqual([
    reported("desktop.memory.working_set_mb", "main", 200),
    reported("desktop.memory.working_set_mb", "renderer", 400),
    reported("desktop.memory.working_set_mb", "gpu", 150),
    reported("desktop.memory.working_set_mb", "utility", 250),
    reported("desktop.memory.heap_used_mb", "main", 80),
  ]);

  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(distribution).toHaveBeenCalledTimes(10);
});
