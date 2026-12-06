import { Session } from "node:inspector";
import { parentPort, workerData } from "node:worker_threads";
import {
  MAIN_STALL,
  type MainStall,
  type StallFrame,
  stallClockMs,
  stallFrames,
} from "@repo/host/main-stall";

export interface StallWatchData {
  readonly ticks: SharedArrayBuffer;
  readonly tickMs: number;
}

// SAFETY: main starts this worker only through `watchMainStalls`, which hands it exactly this shape.
const { ticks: tickMemory, tickMs } = workerData as StallWatchData;

const STALLED_AFTER_MS = tickMs + MAIN_STALL.STALL_MS;
const ticks = new Int32Array(tickMemory);
const session = new Session();

const scripts = new Map<string, string>();

let stalled: { readonly since: number; readonly count: number } | undefined;

let caught: readonly StallFrame[] | undefined;

let pauseAskedAt: number | undefined;

let pauseWaitMs: number | undefined;

let stackedAt = Number.NEGATIVE_INFINITY;

function waitForStall(): void {
  let ticked = stallClockMs();

  for (;;) {
    const seen = Atomics.load(ticks, 0);

    if (Atomics.wait(ticks, 0, seen, STALLED_AFTER_MS) === "timed-out") break;

    ticked = stallClockMs();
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
    setTimeout(waitForTick, MAIN_STALL.POLL_MS);

    return;
  }

  const endedAt = stallClockMs();

  const stall: MainStall = {
    startedAt: stalled.since,
    endedAt,
    durationMs: endedAt - stalled.since - tickMs,
    frames: caught,
    pauseWaitMs,
  };

  stalled = undefined;
  pauseAskedAt = undefined;
  parentPort?.postMessage(stall);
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
