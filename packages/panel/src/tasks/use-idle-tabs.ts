import { effectServices, forkEffect, streamInto } from "@repo/ui";
import {
  idleTabs,
  type StripTab,
  sameTab,
  type ViewedAt,
  viewedAtOf,
} from "@repo/ui/tab-strip-model";
import { useCreateStore, useSelector } from "@tanstack/react-store";
import { Clock, Context, Duration, Effect, Stream } from "effect";
import { useEffect, useRef } from "react";

const TAB_IDLE = Duration.hours(24);

const RESTAMP_EVERY = Duration.hours(1);

const NEVER_DUE = Number.POSITIVE_INFINITY;

const wokenAt = (due: number): Effect.Effect<number> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    yield* Effect.sleep(Duration.millis(Math.max(0, due - now)));

    return yield* Clock.currentTimeMillis;
  });

const wakes = (due: number): Stream.Stream<number> =>
  due === NEVER_DUE
    ? Stream.fromEffect(Clock.currentTimeMillis)
    : Stream.concat(Stream.fromEffect(Clock.currentTimeMillis), Stream.fromEffect(wokenAt(due)));

interface IdleStrip<T extends StripTab> {
  readonly tabs: readonly T[];
  readonly shown: T | undefined;
  readonly viewedAt: readonly ViewedAt<T>[];
  readonly onViewedAt: (
    taskId: string,
    viewed: readonly T[],
    standing: readonly T[],
    at: number,
  ) => void;
  readonly onIdle: (tab: T) => void;
  readonly keeps: (tab: T) => boolean;
}

export interface IdleTabsInput<Column extends StripTab, Panel extends StripTab> {
  readonly taskId: string | undefined;
  readonly column: IdleStrip<Column> | undefined;
  readonly panel: IdleStrip<Panel> | undefined;
  readonly awake: readonly string[];
  readonly onWake: (agents: readonly string[]) => void;
}

function useWokenAt(due: number): number | undefined {
  const woken = useCreateStore<number | undefined>(undefined);
  useEffect(() => forkEffect(streamInto(wakes(due), woken)), [due, woken]);

  return useSelector(woken);
}

function clockNow(): number {
  return Context.get(effectServices.state, Clock.Clock).currentTimeMillisUnsafe();
}

function nextDueOf<T extends StripTab>(strip: IdleStrip<T> | undefined): number {
  if (strip === undefined) return NEVER_DUE;
  const { shown } = strip;
  const restamp = shown === undefined ? undefined : viewedAtOf(strip.viewedAt, shown);
  let due = restamp === undefined ? NEVER_DUE : restamp + Duration.toMillis(RESTAMP_EVERY);

  for (const tab of strip.tabs) {
    if (sameTab(tab, shown) || strip.keeps(tab)) continue;
    const at = viewedAtOf(strip.viewedAt, tab);

    if (at !== undefined) due = Math.min(due, at + Duration.toMillis(TAB_IDLE));
  }

  return due;
}

interface ShownTab<T extends StripTab> {
  readonly tab: T;
  readonly onViewedAt: IdleStrip<T>["onViewedAt"];
}

interface Shown<Column extends StripTab, Panel extends StripTab> {
  readonly taskId: string;
  readonly column: ShownTab<Column> | undefined;
  readonly panel: ShownTab<Panel> | undefined;
}

function shownOf<T extends StripTab>(strip: IdleStrip<T> | undefined): ShownTab<T> | undefined {
  return strip?.shown === undefined
    ? undefined
    : { tab: strip.shown, onViewedAt: strip.onViewedAt };
}

function stampLeft<T extends StripTab>(
  strip: IdleStrip<T> | undefined,
  wasOn: string,
  was: ShownTab<T> | undefined,
  taskId: string | undefined,
  now: number,
): void {
  if (was === undefined) return;
  const here = wasOn === taskId && strip !== undefined;

  if (here && sameTab(was.tab, strip.shown)) return;

  if (here && !strip.tabs.some((tab) => sameTab(tab, was.tab))) return;
  was.onViewedAt(wasOn, [was.tab], here ? strip.tabs : [], now);
}

function stampStanding<T extends StripTab>(
  strip: IdleStrip<T> | undefined,
  taskId: string,
  now: number,
): void {
  if (strip === undefined) return;
  const { shown } = strip;
  const at = shown === undefined ? undefined : viewedAtOf(strip.viewedAt, shown);
  const stale = at === undefined || now - at >= Duration.toMillis(RESTAMP_EVERY);
  strip.onViewedAt(taskId, shown !== undefined && stale ? [shown] : [], strip.tabs, now);
}

function tidy<T extends StripTab>(strip: IdleStrip<T> | undefined, now: number): void {
  if (strip === undefined) return;
  const { shown } = strip;
  const keeps = (tab: T) => sameTab(tab, shown) || strip.keeps(tab);
  const idle = idleTabs(strip.tabs, strip.viewedAt, now, Duration.toMillis(TAB_IDLE), keeps);

  for (const tab of idle) strip.onIdle(tab);
}

export function useIdleTabs<Column extends StripTab, Panel extends StripTab>(
  input: IdleTabsInput<Column, Panel>,
): void {
  const woken = useWokenAt(Math.min(nextDueOf(input.column), nextDueOf(input.panel)));
  const latest = useRef(input);
  latest.current = input;
  const { taskId, column, panel, awake, onWake } = input;
  const columnShown = column?.shown;
  const panelShown = panel?.shown;
  const columnTabs = column?.tabs;
  const panelTabs = panel?.tabs;
  const shownBefore = useRef<Shown<Column, Panel> | undefined>(undefined);
  useEffect(() => {
    if (woken === undefined) return;
    const now = clockNow();
    const { column: strip, panel: side } = latest.current;
    const was = shownBefore.current;
    shownBefore.current =
      taskId === undefined ? undefined : { taskId, column: shownOf(strip), panel: shownOf(side) };

    if (was !== undefined) {
      stampLeft(strip, was.taskId, was.column, taskId, now);
      stampLeft(side, was.taskId, was.panel, taskId, now);
    }

    if (taskId === undefined) return;
    stampStanding(strip, taskId, now);
    stampStanding(side, taskId, now);
  }, [woken, taskId, columnShown, panelShown, columnTabs, panelTabs]);
  const columnRead = column !== undefined;
  const panelRead = panel !== undefined;
  useEffect(() => {
    if (woken === undefined || taskId === undefined) return;
    const now = clockNow();
    tidy(columnRead ? latest.current.column : undefined, now);
    tidy(panelRead ? latest.current.panel : undefined, now);
  }, [woken, taskId, columnRead, panelRead]);
  useEffect(() => {
    if (awake.length > 0) onWake(awake);
  }, [awake, onWake]);
}
