import {
  PRODUCT_CONTROL,
  PRODUCT_SURFACE_EVENT,
  PRODUCT_TASK_AFTER,
  type ProductKeySurface,
  type ProductLagMilliseconds,
  productLagMilliseconds,
  productLoadCount,
} from "@repo/features/analytics";
import type { KeyField } from "@repo/ui-native";
import { useEffect } from "react";
import { AppState } from "react-native";
import { type HostCount, useHostCount } from "./host/host-provider.js";
import { launchBusyAccount } from "./host/launch-arguments.js";
import { APP_BUILD, OTA_UPDATE_ID } from "./installed-build.js";
import { keyboardOpens } from "./keyboard-opens.js";
import { LAUNCH_PHASE, type LaunchPhase, launchPhaseMs, sinceLaunch } from "./launch-phases.js";
import { hearInputs } from "./native-interactions-module.js";
import { noteTapAnswered, repeatTaps, type TapPoint } from "./repeat-taps.js";
import { RIG_FILE, writeRigFile } from "./rig-files.js";
import { hearTypedKey, hearTypingHold, typingHold, typingHoldMs } from "./rig-typing-hold.js";
import { sessionContext } from "./session-context.js";
import { placeShownAt } from "./shown-screen.js";
import { tapControl } from "./tap-control.js";
import { keepTapEnd, touchPaints } from "./taps.js";
import { noteTaskStep } from "./task-steps.js";

const STRETCH_GAP_MS = 2000;

const HAND_AFTER_MS = 1000;

const ON_RIG = launchBusyAccount();

const RIG_WRITE_EVERY_MS = 5000;

const RIG_BEAT_MS = 100;

const RIG_BUSY_WINDOW_MS = 30_000;

const RIG_HOLDS_KEPT = 3;

const INPUT_MARK = { FIRST_TAP: "firstTap", FIRST_KEY: "firstKey" } as const;

type InputMark = (typeof INPUT_MARK)[keyof typeof INPUT_MARK];

interface RigHold {
  readonly ms: number;
  readonly at_ms: number | undefined;
  readonly after: LaunchPhase | InputMark | undefined;
}

interface HeldStretch {
  readonly ms: number;
  readonly freeAt: number;
  readonly seenAt: number;
}

interface EventTimingInit extends PerformanceObserverInit {
  readonly durationThreshold?: number;
}

type HeardCount =
  | {
      readonly name: typeof PRODUCT_SURFACE_EVENT.TAP_LAG;
      readonly at: number;
      readonly lag: number;
      readonly uptime: number | undefined;
    }
  | {
      readonly name: typeof PRODUCT_SURFACE_EVENT.TAP_PAINT;
      readonly at: number;
      readonly paint: number;
      readonly uptime: number | undefined;
    }
  | {
      readonly name: typeof PRODUCT_SURFACE_EVENT.TAP_REPEAT;
      readonly at: number;
      readonly taps: number;
      readonly uptime: number | undefined;
    }
  | {
      readonly name: typeof PRODUCT_SURFACE_EVENT.KEY_LAG;
      readonly keys: number;
      readonly p95: number;
      readonly longest: number;
      readonly surface: ProductKeySurface | undefined;
      readonly uptime: number | undefined;
    }
  | {
      readonly name: typeof PRODUCT_SURFACE_EVENT.MENU_SHOWN;
      readonly at: number;
      readonly ms: number;
    }
  | {
      readonly name: typeof PRODUCT_SURFACE_EVENT.KEYBOARD_SHOWN;
      readonly at: number;
      readonly ms: number;
      readonly surface: ProductKeySurface | undefined;
      readonly uptime: number | undefined;
    };

interface RigMarks {
  tap_lag: ProductLagMilliseconds[];
  tap_paint: ProductLagMilliseconds[];
  key_lag: ProductLagMilliseconds[];
  menu_shown: ProductLagMilliseconds[];
  longest_record_us: number;
  longest_js_hold_ms: number;
  longest_js_holds: RigHold[];
  longest_js_hold_typing_ms: number | undefined;
  js_busy_percent: number[];
}

const WAITING_LIMIT = 100;

const waiting: HeardCount[] = [];

let hostCount: HostCount | undefined;

let handing = false;

interface KeyStretch {
  readonly lags: number[];
  lastAt: number;
  field: KeyField | undefined;
}

const stretch: KeyStretch = { lags: [], lastAt: 0, field: undefined };

let screensMountedAt: number | undefined;

let endWatched = false;

const firstInputs = new Map<InputMark, number>();

let heldStretches: readonly HeldStretch[] = [];

const rig: RigMarks | undefined = ON_RIG
  ? {
      tap_lag: [],
      tap_paint: [],
      key_lag: [],
      menu_shown: [],
      longest_record_us: 0,
      longest_js_hold_ms: 0,
      longest_js_holds: [],
      longest_js_hold_typing_ms: undefined,
      js_busy_percent: [],
    }
  : undefined;

const typing = ON_RIG ? typingHold() : undefined;

function percentile95(lags: readonly number[]): number {
  const sorted = [...lags].sort((left, right) => left - right);

  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
}

function handToHost(): void {
  handing = false;
  const count = hostCount;

  if (count === undefined) return;

  for (const heard of waiting.splice(0)) {
    if (heard.name === PRODUCT_SURFACE_EVENT.TAP_LAG) {
      count(heard.name, {
        lag_ms: productLagMilliseconds(heard.lag),
        ...placeShownAt(heard.at),
        ...tapControl(heard.at),
        ...sessionContext(OTA_UPDATE_ID, heard.uptime),
        ...APP_BUILD,
      });
    } else if (heard.name === PRODUCT_SURFACE_EVENT.TAP_PAINT) {
      count(heard.name, {
        paint_ms: productLagMilliseconds(heard.paint),
        ...placeShownAt(heard.at),
        ...tapControl(heard.at),
        ...sessionContext(OTA_UPDATE_ID, heard.uptime),
        ...APP_BUILD,
      });
    } else if (heard.name === PRODUCT_SURFACE_EVENT.TAP_REPEAT) {
      count(heard.name, {
        taps: productLoadCount(heard.taps),
        ...placeShownAt(heard.at),
        ...tapControl(heard.at),
        ...sessionContext(OTA_UPDATE_ID, heard.uptime),
        ...APP_BUILD,
      });
    } else if (heard.name === PRODUCT_SURFACE_EVENT.KEY_LAG) {
      count(heard.name, {
        keys: productLoadCount(heard.keys),
        lag_ms: productLagMilliseconds(heard.p95),
        longest_lag_ms: productLagMilliseconds(heard.longest),
        ...(heard.surface === undefined ? undefined : { key_surface: heard.surface }),
        ...sessionContext(OTA_UPDATE_ID, heard.uptime),
        ...APP_BUILD,
      });
    } else if (heard.name === PRODUCT_SURFACE_EVENT.KEYBOARD_SHOWN) {
      count(heard.name, {
        keyboard_ms: productLagMilliseconds(heard.ms),
        ...(heard.surface === undefined ? undefined : { key_surface: heard.surface }),
        ...placeShownAt(heard.at),
        ...sessionContext(OTA_UPDATE_ID, heard.uptime),
        ...APP_BUILD,
      });
    } else {
      count(heard.name, {
        menu_ms: productLagMilliseconds(heard.ms),
        ...placeShownAt(heard.at),
        control: PRODUCT_CONTROL.MENU,
        ...APP_BUILD,
      });
    }
  }
}

function keep(heard: HeardCount): void {
  waiting.push(heard);

  if (waiting.length > WAITING_LIMIT) waiting.shift();

  if (handing || hostCount === undefined) return;
  handing = true;
  setTimeout(handToHost, HAND_AFTER_MS);
}

function noteFirstInput(mark: InputMark, at: number): void {
  if (rig === undefined || firstInputs.has(mark)) return;
  firstInputs.set(mark, at);
}

function stepBefore(atMs: number, offset: number): LaunchPhase | InputMark | undefined {
  const steps: (readonly [LaunchPhase | InputMark, number | undefined])[] = [
    ...Object.values(LAUNCH_PHASE).map((phase) => [phase, launchPhaseMs(phase)] as const),
    ...[...firstInputs].map(([mark, at]) => [mark, at - offset] as const),
  ];

  let latest: { readonly step: LaunchPhase | InputMark; readonly ms: number } | undefined;

  for (const [step, ms] of steps) {
    if (ms === undefined || ms > atMs || (latest !== undefined && ms < latest.ms)) continue;
    latest = { step, ms };
  }

  return latest?.step;
}

function keepHold(held: HeldStretch): void {
  const smallest = heldStretches.at(RIG_HOLDS_KEPT - 1);

  if (smallest !== undefined && smallest.ms >= held.ms) return;

  heldStretches = [...heldStretches, held]
    .sort((left, right) => right.ms - left.ms)
    .slice(0, RIG_HOLDS_KEPT);
}

function holdsPlaced(): RigHold[] {
  const since = sinceLaunch();

  if (since === undefined) {
    return heldStretches.map(({ ms }) => ({ ms, at_ms: undefined, after: undefined }));
  }

  const offset = performance.now() - since;

  return heldStretches.map(({ ms, freeAt, seenAt }) => ({
    ms,
    at_ms: Math.round(freeAt - offset),
    after: stepBefore(seenAt - offset, offset),
  }));
}

function noteRecordCost(startedAt: number): void {
  if (rig === undefined) return;
  rig.longest_record_us = Math.max(
    rig.longest_record_us,
    Math.round((performance.now() - startedAt) * 1000),
  );
}

function endStretch(): void {
  const lags = stretch.lags.splice(0);

  if (lags.length === 0) return;
  keep({
    name: PRODUCT_SURFACE_EVENT.KEY_LAG,
    keys: lags.length,
    p95: percentile95(lags),
    longest: Math.max(...lags),
    surface: stretch.field?.surface,
    uptime: sinceLaunch(),
  });
}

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

const noteRepeatTap = repeatTaps(({ at, taps }) =>
  keep({ name: PRODUCT_SURFACE_EVENT.TAP_REPEAT, at, taps, uptime: sinceLaunch() }),
);

function tapHeard(at: number, point: TapPoint): void {
  const heardAt = performance.now();
  const lag = heardAt - at;
  keepTapEnd(at);
  noteRepeatTap(at, point);
  noteTaskStep(PRODUCT_TASK_AFTER.TAP, heardAt);
  keep({ name: PRODUCT_SURFACE_EVENT.TAP_LAG, at, lag, uptime: sinceLaunch() });
  rig?.tap_lag.push(productLagMilliseconds(lag));
  noteFirstInput(INPUT_MARK.FIRST_TAP, at);
  noteRecordCost(heardAt);
}

function menuShown(ms: number): void {
  const heardAt = performance.now();
  noteTapAnswered();
  keep({ name: PRODUCT_SURFACE_EVENT.MENU_SHOWN, at: heardAt - ms, ms });
  rig?.menu_shown.push(productLagMilliseconds(ms));
  noteRecordCost(heardAt);
}

export function noteKey(typedAt: number, field: KeyField): void {
  const heardAt = performance.now();
  const lag = heardAt - typedAt;
  noteTaskStep(PRODUCT_TASK_AFTER.KEY, heardAt);
  noteTapAnswered();

  if (field !== stretch.field) {
    endStretch();
    stretch.field = field;
  }

  stretch.lags.push(lag);
  stretch.lastAt = heardAt;
  rig?.key_lag.push(productLagMilliseconds(lag));

  if (typing !== undefined) hearTypedKey(typing, typedAt, heardAt);
  noteFirstInput(INPUT_MARK.FIRST_KEY, typedAt);

  if (!endWatched) watchStretchEnd();
  noteRecordCost(heardAt);
}

export const noteFieldFocus = keyboardOpens(({ at, ms, field }) => {
  noteTapAnswered();
  keep({
    name: PRODUCT_SURFACE_EVENT.KEYBOARD_SHOWN,
    at,
    ms,
    surface: field.surface,
    uptime: sinceLaunch(),
  });
});

hearInputs(tapHeard, menuShown);

const paintWatch = new PerformanceObserver((list) => {
  for (const { startTime, duration } of touchPaints(list.getEntries())) {
    keep({
      name: PRODUCT_SURFACE_EVENT.TAP_PAINT,
      at: startTime,
      paint: duration,
      uptime: sinceLaunch(),
    });
    rig?.tap_paint.push(productLagMilliseconds(duration));
  }
});

const PAINT_WATCH: EventTimingInit = { type: "event", buffered: true, durationThreshold: 0 };

paintWatch.observe(PAINT_WATCH);

function startRig(marks: RigMarks): void {
  let lastBeat = performance.now();
  let windowStart = lastBeat;
  let windowHeld = 0;

  setInterval(() => {
    const now = performance.now();
    const held = Math.max(0, now - lastBeat - RIG_BEAT_MS);
    windowHeld += held;

    if (typing !== undefined) hearTypingHold(typing, lastBeat + RIG_BEAT_MS, now);

    if (screensMountedAt !== undefined) {
      const startedAt = Math.max(lastBeat + RIG_BEAT_MS, screensMountedAt);
      const since = Math.round(Math.max(0, now - startedAt));
      marks.longest_js_hold_ms = Math.max(marks.longest_js_hold_ms, since);

      if (since > 0) {
        keepHold({ ms: since, freeAt: Math.max(lastBeat, screensMountedAt), seenAt: startedAt });
      }
    }

    lastBeat = now;

    if (now - windowStart < RIG_BUSY_WINDOW_MS) return;
    marks.js_busy_percent.push(Math.round((windowHeld / (now - windowStart)) * 100));
    windowStart = now;
    windowHeld = 0;
  }, RIG_BEAT_MS);

  setInterval(() => {
    marks.longest_js_holds = holdsPlaced();
    marks.longest_js_hold_typing_ms = typing === undefined ? undefined : typingHoldMs(typing);
    writeRigFile(RIG_FILE.MARKS, JSON.stringify(marks));
  }, RIG_WRITE_EVERY_MS);
}

if (rig !== undefined) startRig(rig);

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
