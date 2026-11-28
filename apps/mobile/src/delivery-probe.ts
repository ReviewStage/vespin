// delivery-probe.ts -- a rig-only probe, never merged: each stage of every delivery timed (the host's task-list draw and publish, the bridge's diff and hand-off, the client's document write and task-list take, React's commits), beside every long task, written for the rig under a busy-account launch.

import { File, Paths } from "expo-file-system";
import { hostStateRootIn } from "./host/expo-file-system.js";
import { launchBusyAccount } from "./host/launch-arguments.js";

/** Where the probe writes what it heard, beside the busy account's answers. */
const PROBE_FILE = `file://${hostStateRootIn(Paths.document.uri)}/busy-account/delivery-probe.json`;

/** How often the probe writes what it heard, and how long it listens. */
const PROBE = { WRITE_EVERY_MS: 10_000, LISTEN_MS: 200_000 } as const;

/** One timed stage: its name, when it began on the performance clock, and how long it took. */
type Mark = { readonly stage: string; readonly at: number; readonly ms: number };

/** One long task React Native reported: when it began, and how long it held the thread. */
type Held = { readonly at: number; readonly ms: number };

const marks: Mark[] = [];
const held: Held[] = [];
const totals = new Map<string, { count: number; ms: number; longest: number }>();

/** Times `stage`, begun at `at` (performance.now()), as ended now. */
function mark(stage: string, at: number): void {
  const ms = performance.now() - at;
  marks.push({ stage, at: Math.round(at), ms: Math.round(ms * 10) / 10 });
  const total = totals.get(stage) ?? { count: 0, ms: 0, longest: 0 };
  total.count += 1;
  total.ms += ms;
  total.longest = Math.max(total.longest, ms);
  totals.set(stage, total);
}

/** Writes what the probe heard so far. */
function write(): void {
  const summary = Object.fromEntries(
    [...totals].map(([stage, { count, ms, longest }]) => [
      stage,
      { count, ms: Math.round(ms), longest: Math.round(longest) },
    ]),
  );
  new File(PROBE_FILE).writeSync(JSON.stringify({ summary, held, marks }));
}

/**
 * Starts the probe on a busy-account launch: hands the host its mark through
 * a global (the host's packages import nothing of the app's), listens for
 * long tasks, and writes what it heard every ten seconds for the window.
 */
export function startDeliveryProbe(): void {
  if (!launchBusyAccount()) return;
  Reflect.set(globalThis, "__deliveryProbe", mark);
  const watch = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      held.push({ at: Math.round(entry.startTime), ms: Math.round(entry.duration) });
    }
  });
  watch.observe({ entryTypes: ["longtask"] });
  const every = setInterval(write, PROBE.WRITE_EVERY_MS);
  setTimeout(() => {
    clearInterval(every);
    watch.disconnect();
    write();
  }, PROBE.LISTEN_MS);
}

/** React's commit of the screens, timed by a `Profiler` at their root. */
export function onScreensCommit(_id: string, phase: string, actualDuration: number): void {
  if (!launchBusyAccount()) return;
  mark(`react:${phase}`, performance.now() - actualDuration);
}

/** Times `stage` from code in the app, as the host's own marks are. */
export function probeMark(stage: string, at: number): void {
  if (launchBusyAccount()) mark(stage, at);
}
