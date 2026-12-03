// input-lag.ts -- counts how far the JS thread stood behind the finger and the keyboard: each tap as `tap:lag`, each stretch of keys in a composer as `key:lag` with which composer it was, and each row's menu as `menu:shown`, on rungs; never what was tapped, typed, or held.

import {
  PRODUCT_SURFACE_EVENT,
  type ProductKeySurface,
  type ProductLagMilliseconds,
  productLagMilliseconds,
  productLoadCount,
} from "@repo/features/analytics";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { useEffect } from "react";
import { AppState } from "react-native";
import { hostStateRootIn } from "./host/expo-file-system.js";
import { type HostCount, useHostCount } from "./host/host-provider.js";
import { launchBusyAccount } from "./host/launch-arguments.js";
import { hearInputs } from "./native-interactions-module.js";
import { keepTapEnd, TOUCH_ENDS } from "./taps.js";

/** The build number this build was released as (`CFBundleVersion`), which a lag is read beside; none where the build names none. */
const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

/** How long after a stretch's last key it ends, in milliseconds: a pause in which a person has stopped to read or to think. */
const STRETCH_GAP_MS = 2000;

/** How long the counts heard wait before they are handed to the host, in milliseconds, so a burst of taps is handed in one pass off the path of the taps themselves. */
const HAND_AFTER_MS = 1000;

/** Whether this is the rig's busy-account run, which also writes what it counted for the rig to read. */
const ON_RIG = launchBusyAccount();

/** Where the rig's run writes what it counted, beside the answers it was served (`apps/mobile/scripts/busy-account.sh`), since the stub answers no count. */
const RIG_MARKS_FILE = `file://${hostStateRootIn(Paths.document.uri)}/busy-account/marks.json`;

/** How often the rig's run writes its marks, in milliseconds, so a lane read at any time finds them within a few seconds. */
const RIG_WRITE_EVERY_MS = 5000;

/** How often the rig's heartbeat looks at the JS thread, in milliseconds: a beat late by more than this was held. */
const RIG_BEAT_MS = 100;

/** How long each of the rig's busy windows is, in milliseconds. */
const RIG_BUSY_WINDOW_MS = 30_000;

/** The Event Timing spec's own option, which TypeScript's DOM lib leaves out. */
interface EventTimingInit extends PerformanceObserverInit {
  readonly durationThreshold?: number;
}

/** One count waiting to be handed to the host. */
type HeardCount =
  | { readonly name: typeof PRODUCT_SURFACE_EVENT.TAP_LAG; readonly lag: number }
  | {
      readonly name: typeof PRODUCT_SURFACE_EVENT.KEY_LAG;
      readonly keys: number;
      readonly p95: number;
      readonly longest: number;
      readonly surface: ProductKeySurface | undefined;
    }
  | { readonly name: typeof PRODUCT_SURFACE_EVENT.MENU_SHOWN; readonly ms: number };

/**
 * What the rig's run writes, each lag on its rung, as a phone sends it, so
 * what the rig measures is what a phone counts: every tap's and every key's
 * lag, each menu's time, how long the longest record took, in microseconds,
 * and the rig's own: each tap on a view React Native draws from its finger
 * lifting to the frame after it, as event timing tells it, and a heartbeat's
 * longest hold of the JS thread since the screens first mounted and how much
 * of each 30 s it was held for, in percent.
 */
interface RigMarks {
  tap_lag: ProductLagMilliseconds[];
  tap_paint: ProductLagMilliseconds[];
  key_lag: ProductLagMilliseconds[];
  menu_shown: ProductLagMilliseconds[];
  longest_record_us: number;
  longest_js_hold_ms: number;
  js_busy_percent: number[];
}

/** How many counts wait for the host at most, the oldest let go past it, as the sender's own queue keeps the newest. */
const WAITING_LIMIT = 100;

/** The counts heard and not yet handed to the host. */
const waiting: HeardCount[] = [];

/** The host's count, once a screen under it has mounted the counter; counts heard before then wait for it. */
let hostCount: HostCount | undefined;

/** Whether a hand-over to the host is set to run. */
let handing = false;

/** The keys of a stretch under way: each one's lag, in milliseconds, when the last was heard, on the performance clock, and the composer they were typed in. */
interface KeyStretch {
  readonly lags: number[];
  lastAt: number;
  surface: ProductKeySurface | undefined;
}

/** The stretch of keys under way. */
const stretch: KeyStretch = { lags: [], lastAt: 0, surface: undefined };

/** When the screens mounted, on the performance clock, after which the rig's heartbeat keeps its longest hold; none before. */
let screensMountedAt: number | undefined;

/** Whether the stretch's end is set to be looked for. */
let endWatched = false;

/** What the rig's run has counted so far; none outside it. */
const rig: RigMarks | undefined = ON_RIG
  ? {
      tap_lag: [],
      tap_paint: [],
      key_lag: [],
      menu_shown: [],
      longest_record_us: 0,
      longest_js_hold_ms: 0,
      js_busy_percent: [],
    }
  : undefined;

/** The lag at the 95th percentile of `lags`, the nearest rank's, where it holds any. */
function percentile95(lags: readonly number[]): number {
  const sorted = [...lags].sort((left, right) => left - right);

  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
}

/** Hands every count waiting to the host, each on its rungs, with the build it came from. */
function handToHost(): void {
  handing = false;
  const count = hostCount;

  if (count === undefined) return;
  const build = BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER };

  for (const heard of waiting.splice(0)) {
    if (heard.name === PRODUCT_SURFACE_EVENT.TAP_LAG) {
      count(heard.name, { lag_ms: productLagMilliseconds(heard.lag), ...build });
    } else if (heard.name === PRODUCT_SURFACE_EVENT.KEY_LAG) {
      count(heard.name, {
        keys: productLoadCount(heard.keys),
        lag_ms: productLagMilliseconds(heard.p95),
        longest_lag_ms: productLagMilliseconds(heard.longest),
        ...(heard.surface === undefined ? undefined : { key_surface: heard.surface }),
        ...build,
      });
    } else {
      count(heard.name, { menu_ms: productLagMilliseconds(heard.ms), ...build });
    }
  }
}

/** Keeps a count to hand to the host, setting the hand-over to run once the burst it came in has passed. */
function keep(heard: HeardCount): void {
  waiting.push(heard);

  if (waiting.length > WAITING_LIMIT) waiting.shift();

  if (handing || hostCount === undefined) return;
  handing = true;
  setTimeout(handToHost, HAND_AFTER_MS);
}

/** Notes how long a record took on the rig, from `startedAt`, so the lane reads what recording costs. */
function noteRecordCost(startedAt: number): void {
  if (rig === undefined) return;
  rig.longest_record_us = Math.max(
    rig.longest_record_us,
    Math.round((performance.now() - startedAt) * 1000),
  );
}

/** Ends the stretch under way, counting it where it held a key. */
function endStretch(): void {
  const lags = stretch.lags.splice(0);

  if (lags.length === 0) return;
  keep({
    name: PRODUCT_SURFACE_EVENT.KEY_LAG,
    keys: lags.length,
    p95: percentile95(lags),
    longest: Math.max(...lags),
    surface: stretch.surface,
  });
}

/** Looks for the stretch's end a gap after its last key, again later where a key came since. */
function watchStretchEnd(): void {
  endWatched = true;

  setTimeout(
    () => {
      endWatched = false;
      const idle = performance.now() - stretch.lastAt;

      if (idle >= STRETCH_GAP_MS) endStretch();
      else watchStretchEnd();
    },
    Math.max(0, STRETCH_GAP_MS - (performance.now() - stretch.lastAt)),
  );
}

/** Counts a tap the touch watch saw lift at `at`, on the performance clock, by how long ago that was as JavaScript hears it. */
function tapHeard(at: number): void {
  const heardAt = performance.now();
  const lag = heardAt - at;
  keepTapEnd(at);
  keep({ name: PRODUCT_SURFACE_EVENT.TAP_LAG, lag });
  rig?.tap_lag.push(productLagMilliseconds(lag));
  noteRecordCost(heardAt);
}

/** Counts a row's menu built `ms` after its finger landed. */
function menuShown(ms: number): void {
  const heardAt = performance.now();
  keep({ name: PRODUCT_SURFACE_EVENT.MENU_SHOWN, ms });
  rig?.menu_shown.push(productLagMilliseconds(ms));
  noteRecordCost(heardAt);
}

/**
 * Notes a key typed in the composer `surface` at `typedAt`, on the
 * performance clock, as `KeyHeardContext` is told of it: its lag joins the
 * stretch under way, which is counted once the keys stop for a gap, or once
 * a key lands in another composer, so each stretch names the one it was
 * typed in. Note that recording is a subtraction and a push, so a key held
 * behind a busy thread pays nothing more for being counted.
 */
export function noteKey(typedAt: number, surface: ProductKeySurface | undefined): void {
  const heardAt = performance.now();
  const lag = heardAt - typedAt;

  if (surface !== stretch.surface) {
    endStretch();
    stretch.surface = surface;
  }

  stretch.lags.push(lag);
  stretch.lastAt = heardAt;
  rig?.key_lag.push(productLagMilliseconds(lag));

  if (!endWatched) watchStretchEnd();
  noteRecordCost(heardAt);
}

// Note that taps and menus are heard from the bundle's start, so a tap the launch kept waiting is counted once the counter mounts.
hearInputs(tapHeard, menuShown);

/** Starts the rig's heartbeat and the writing of its marks; nothing outside the rig. */
function startRig(marks: RigMarks): void {
  let lastBeat = performance.now();
  let windowStart = lastBeat;
  let windowHeld = 0;

  // Note that a beat late by more than its period means the JS thread was held for the difference, which no longtask entry reports for work outside React Native's scheduler.
  setInterval(() => {
    const now = performance.now();
    const held = Math.max(0, now - lastBeat - RIG_BEAT_MS);
    windowHeld += held;

    // Note that a hold straddling the screens' mount counts only its part after it, so the launch's own work never stands as the longest hold after it.
    if (screensMountedAt !== undefined) {
      const since = Math.max(0, now - Math.max(lastBeat + RIG_BEAT_MS, screensMountedAt));
      marks.longest_js_hold_ms = Math.max(marks.longest_js_hold_ms, Math.round(since));
    }

    lastBeat = now;

    if (now - windowStart < RIG_BUSY_WINDOW_MS) return;
    marks.js_busy_percent.push(Math.round((windowHeld / (now - windowStart)) * 100));
    windowStart = now;
    windowHeld = 0;
  }, RIG_BEAT_MS);

  // Note that every tap's entry is kept, however short, since the rig reads the whole spread of tap → paint.
  const taps = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (TOUCH_ENDS.has(entry.name)) marks.tap_paint.push(productLagMilliseconds(entry.duration));
    }
  });

  const watch: EventTimingInit = { type: "event", buffered: true, durationThreshold: 0 };

  taps.observe(watch);
  setInterval(() => new File(RIG_MARKS_FILE).writeSync(JSON.stringify(marks)), RIG_WRITE_EVERY_MS);
}

if (rig !== undefined) startRig(rig);

/**
 * Hands the host's count to the input lag counts, which wait for it from the
 * bundle's start, and counts a stretch of keys under way as the app leaves
 * the front, since its end would otherwise wait for the app's return.
 */
export function useInputLagCount(): void {
  const count = useHostCount();

  useEffect(() => {
    hostCount = count;
    screensMountedAt ??= performance.now();
    handToHost();

    const away = AppState.addEventListener("change", (next) => {
      if (next !== "background") return;
      endStretch();
      handToHost();
    });

    return () => {
      away.remove();

      if (hostCount === count) hostCount = undefined;
    };
  }, [count]);
}
