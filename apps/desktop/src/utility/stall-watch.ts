import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { Session } from "node:inspector";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { parentPort, workerData } from "node:worker_threads";
import {
  MAIN_STALL,
  type MainStall,
  type NativeStack,
  nativeMainStack,
  STALL_WATCH_MESSAGE,
  type StallFrame,
  type StallWatchMessage,
  stallClockMs,
  stallFrames,
} from "@repo/host/main-stall";

export interface StallWatchData {
  readonly ticks: SharedArrayBuffer;
  readonly tickMs: number;
}

// SAFETY: the watched process starts this worker only through `watchStalls`, which hands it exactly this shape.
const { ticks: tickMemory, tickMs } = workerData as StallWatchData;

const STALLED_AFTER_MS = tickMs + MAIN_STALL.STALL_MS;
const ticks = new Int32Array(tickMemory);
const session = new Session();

const scripts = new Map<string, string>();

const SAMPLE_TOOL = "/usr/bin/sample";

const SAMPLE_TIMEOUT_MS = 20_000;

const SAMPLES_NATIVE = process.platform === "darwin";

const runFile = promisify(execFile);

let stalled: { readonly since: number; readonly count: number } | undefined;

let caught: readonly StallFrame[] | undefined;

let pauseAskedAt: number | undefined;

let pauseWaitMs: number | undefined;

let stackedAt = Number.NEGATIVE_INFINITY;

let sampleFor: number | undefined;

let sampled: { readonly since: number; readonly native: NativeStack | undefined } | undefined;

let sampledAt = Number.NEGATIVE_INFINITY;

function posted(message: StallWatchMessage): void {
  parentPort?.postMessage(message);
}

async function sampleMain(): Promise<NativeStack | undefined> {
  const folder = await mkdtemp(join(tmpdir(), "vespin-stall-"));
  const file = join(folder, "main.sample.txt");

  try {
    await runFile(
      SAMPLE_TOOL,
      [String(process.pid), String(MAIN_STALL.NATIVE_SAMPLE_SECONDS), "-mayDie", "-file", file],
      { timeout: SAMPLE_TIMEOUT_MS },
    );

    return nativeMainStack(await readFile(file, "utf8"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function sampleTaken(since: number, native: NativeStack | undefined): void {
  sampleFor = undefined;

  if (stalled?.since === since) {
    sampled = { since, native };

    return;
  }

  posted({ kind: STALL_WATCH_MESSAGE.NATIVE, startedAt: since, native });
}

function sampleWhileNative(since: number): void {
  const now = stallClockMs();

  if (!SAMPLES_NATIVE || sampleFor !== undefined || pauseAskedAt === undefined) return;

  if (now - since - tickMs < MAIN_STALL.NATIVE_SAMPLE_AFTER_MS) return;

  if (now - sampledAt < MAIN_STALL.NATIVE_SAMPLE_GAP_MS) return;
  sampledAt = now;
  sampleFor = since;
  void sampleMain()
    .catch(() => undefined)
    .then((native) => sampleTaken(since, native));
}

function waitForStall(from?: number): void {
  let ticked = from ?? stallClockMs();

  for (;;) {
    const seen = Atomics.load(ticks, 0);

    if (Atomics.wait(ticks, 0, seen, STALLED_AFTER_MS) === "timed-out") break;

    ticked = stallClockMs();

    if (sampleFor !== undefined) {
      setImmediate(waitForStall, ticked);

      return;
    }
  }

  stalled = { since: ticked, count: Atomics.load(ticks, 0) };
  caught = undefined;
  pauseWaitMs = undefined;
  pauseAskedAt = stallClockMs();
  session.post("Debugger.pause");

  waitForTick();
}

function waitForTick(): void {
  if (stalled === undefined) return;

  if (Atomics.load(ticks, 0) === stalled.count) {
    sampleWhileNative(stalled.since);
    setTimeout(waitForTick, MAIN_STALL.POLL_MS);

    return;
  }

  const endedAt = stallClockMs();
  const { since } = stalled;

  const stall: MainStall = {
    startedAt: since,
    endedAt,
    durationMs: endedAt - since - tickMs,
    frames: caught,
    pauseWaitMs,
    native: sampled?.since === since ? sampled.native : undefined,
  };

  stalled = undefined;
  pauseAskedAt = undefined;
  sampled = undefined;
  posted({ kind: STALL_WATCH_MESSAGE.STALL, stall, sampling: sampleFor === since });
  setImmediate(waitForStall);
}

session.connectToMainThread();

session.on("Debugger.scriptParsed", ({ params }) => {
  scripts.set(params.scriptId, params.url);
});

session.on("Debugger.paused", ({ params }) => {
  const pausedAt = stallClockMs();
  const stillStalled = stalled !== undefined && Atomics.load(ticks, 0) === stalled.count;

  if (stillStalled && pauseAskedAt !== undefined) {
    pauseWaitMs = pausedAt - pauseAskedAt;
    pauseAskedAt = undefined;

    if (pausedAt - stackedAt >= MAIN_STALL.STACK_GAP_MS) {
      stackedAt = pausedAt;
      caught = stallFrames(params.callFrames, scripts);
    }
  }

  session.post("Debugger.resume");
});

session.post("Debugger.enable");

setImmediate(waitForStall);
