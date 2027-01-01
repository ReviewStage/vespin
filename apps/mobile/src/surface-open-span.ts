import {
  coldOpens,
  placeholderDrawnWithin,
  SURFACE_PLATFORM,
  type SurfaceKind,
  type SurfaceOpenAttributes,
  type SurfaceOpenStart,
  type SurfacePlaceholder,
  type SurfaceSource,
  surfaceOpenAttributes,
  surfaceSource,
  visitedOpens,
} from "@repo/features/surface-open";
import type { SyncSwitch } from "@repo/features/sync-families";
import type { AppStateSnapshot } from "@repo/host/app-state";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useAppState } from "./host/use-app-state.js";
import { noteOpen, picksBetween, picksLeadFrom } from "./row-picks.js";
import { lastPressInBetween, lastTouchBetween } from "./taps.js";

const OPEN_CAP_MS = 30_000;

const TOUCH_LEADS_WITHIN_MS = 1_000;

export const SURFACE_OPEN_STATUS = {
  OK: "ok",
  CANCELED: "cancelled",
  DEADLINE_EXCEEDED: "deadline_exceeded",
} as const;

export type SurfaceOpenStatus = (typeof SURFACE_OPEN_STATUS)[keyof typeof SURFACE_OPEN_STATUS];

interface SurfaceOpening {
  readonly start: Omit<SurfaceOpenStart, "switched">;
  readonly sync: SyncSwitch;
  readonly cold: boolean;
}

type SurfaceHeld = Pick<SurfaceOpenStart, "heldSome" | "heldNewest">;

interface SurfaceTimed extends Pick<SurfaceOpenStart, "family" | "kind"> {
  readonly sync: SyncSwitch;
}

interface OpenLed {
  readonly startedAt: number;
  readonly tappedAt: number | undefined;
}

interface OpenSnapshot {
  readonly of: string;
  readonly renderedAt: number;
  readonly ledFrom: number;
  readonly led: OpenLed;
  readonly held: SurfaceHeld;
  readonly focused: boolean;
}

interface FirstDraw extends SurfaceOpenDraw {
  readonly at: number;
}

interface FirstContent {
  readonly at: number;
  readonly rows: number;
  readonly placeholder: SurfacePlaceholder;
}

interface OpenEnd {
  readonly rows: number;
  readonly switched: boolean;
}

interface OpenRun {
  readonly serial: number;
  readonly snapshot: OpenSnapshot;
  readonly committedAt: number;
  led: OpenLed;
  opening: SurfaceOpening | undefined;
  drawn: FirstDraw | undefined;
  pushedAt: number | undefined;
  contentAwaited: boolean;
  content: FirstContent | undefined;
  ended: OpenEnd | undefined;
  closed: boolean;
  send: (() => void) | undefined;
}

type RecordSurfaceOpen = (
  startedAt: number,
  endedAt: number,
  attributes: SurfaceOpenAttributes,
  status: SurfaceOpenStatus,
) => void;

export interface SurfaceOpenMark {
  readonly kind: SurfaceKind;
  readonly source: SurfaceSource;
  readonly cold: boolean;
  readonly visited: boolean;
  readonly push_ms: number | undefined;
  readonly content_ms: number | undefined;
  readonly rows: number | undefined;
  readonly placeholder: SurfacePlaceholder | undefined;
}

type MarkSurfaceOpen = (serial: number, mark: SurfaceOpenMark) => void;

type ListenScreen = (heard: () => void) => () => void;

interface SurfaceOpenDraw {
  readonly newest: boolean;
  readonly rows: number;
}

export interface SurfaceOpenTiming {
  readonly of: string;
  readonly held: SurfaceHeld;
  readonly focused: boolean;
  readonly timed: SurfaceTimed | undefined;
  readonly draw: SurfaceOpenDraw | undefined;
  readonly listenPush: ListenScreen;
  readonly listenBlur: ListenScreen;
  readonly record: RecordSurfaceOpen;
  readonly mark: MarkSurfaceOpen;
}

const NO_SWITCHES: readonly SyncSwitch[] = [];

const selectApplied = (state: AppStateSnapshot) => state.syncApplied;

let serials = 0;

const isCold = coldOpens();

const wasVisited = visitedOpens();

function epochOf(pageTime: number): number {
  return Date.now() - performance.now() + pageTime;
}

function openLed(from: number, renderedAt: number): OpenLed {
  const pickedAt = picksBetween(from, renderedAt).at(-1)?.at;

  if (pickedAt === undefined) return { startedAt: renderedAt, tappedAt: undefined };
  const touchedAt = lastTouchBetween(from, pickedAt);

  return {
    startedAt: lastPressInBetween(from, pickedAt) ?? touchedAt ?? pickedAt,
    tappedAt: touchedAt ?? pickedAt,
  };
}

function snapshotOf(of: string, held: SurfaceHeld, focused: boolean): OpenSnapshot {
  const renderedAt = performance.now();
  const ledFrom = picksLeadFrom(renderedAt);

  return { of, renderedAt, ledFrom, led: openLed(ledFrom, renderedAt), held, focused };
}

function leadByTouchReportedSinceMount(run: OpenRun): void {
  if (run.led.tappedAt !== undefined) return;
  const { renderedAt, ledFrom } = run.snapshot;
  const from = Math.max(ledFrom, renderedAt - TOUCH_LEADS_WITHIN_MS);
  const touchedAt = lastTouchBetween(from, renderedAt);

  if (touchedAt === undefined) return;
  run.led = { startedAt: lastPressInBetween(from, touchedAt) ?? touchedAt, tappedAt: touchedAt };
}

function sinceTap({ led }: OpenRun, at: number | undefined): number | undefined {
  return at === undefined || led.tappedAt === undefined ? undefined : Math.round(at - led.tappedAt);
}

function contentMs(run: OpenRun): number | undefined {
  if (run.content === undefined || run.pushedAt === undefined) return undefined;

  return sinceTap(run, Math.max(run.content.at, run.pushedAt));
}

function openingOf({ snapshot }: OpenRun, { family, kind, sync }: SurfaceTimed): SurfaceOpening {
  noteOpen(performance.now());

  return {
    start: { family, kind, ...snapshot.held, visited: wasVisited(kind, snapshot.of) },
    sync,
    cold: isCold(kind),
  };
}

export function useSurfaceOpenSpan({
  of,
  held,
  focused,
  timed,
  draw,
  listenPush,
  listenBlur,
  record,
  mark,
}: SurfaceOpenTiming): () => void {
  const applied = useAppState(selectApplied) ?? NO_SWITCHES;
  const [snapshot, setSnapshot] = useState(() => snapshotOf(of, held, focused));

  if (snapshot.of !== of) setSnapshot(snapshotOf(of, held, focused));

  const current = useRef<OpenRun | undefined>(undefined);
  const now = useRef({ timed, draw, applied, record, mark });

  useLayoutEffect(() => {
    now.current = { timed, draw, applied, record, mark };
  }, [timed, draw, applied, record, mark]);

  const tell = useCallback((run: OpenRun) => {
    if (run.opening === undefined || run.led.tappedAt === undefined) return;
    const { start, cold } = run.opening;

    now.current.mark(run.serial, {
      kind: start.kind,
      source: surfaceSource(start),
      cold,
      visited: start.visited,
      push_ms: sinceTap(run, run.pushedAt),
      content_ms: contentMs(run),
      rows: run.content?.rows,
      placeholder: run.content?.placeholder,
    });
  }, []);

  const close = useCallback((run: OpenRun, at: number, status: SurfaceOpenStatus) => {
    if (run.closed) return;
    run.closed = true;
    leadByTouchReportedSinceMount(run);
    const { opening } = run;

    if (opening === undefined) return;
    const { draw: drawing, applied: switches, record: recorded } = now.current;
    const { startedAt } = run.led;
    const late = at - startedAt >= OPEN_CAP_MS;
    const endedAt = late ? startedAt + OPEN_CAP_MS : at;

    const { rows, switched } = run.ended ?? {
      rows: run.drawn === undefined ? 0 : (drawing?.rows ?? 0),
      switched: switches.includes(opening.sync),
    };

    const start = { ...opening.start, switched };

    const placeholder = placeholderDrawnWithin(start.kind, startedAt, endedAt);

    const send = () =>
      recorded(
        epochOf(run.led.startedAt),
        epochOf(endedAt),
        surfaceOpenAttributes(start, {
          rows,
          cold: opening.cold,
          platform: SURFACE_PLATFORM.IOS,
          placeholder,
          pushMs: sinceTap(run, run.pushedAt),
          contentMs: contentMs(run),
        }),
        late ? SURFACE_OPEN_STATUS.DEADLINE_EXCEEDED : status,
      );

    if (status === SURFACE_OPEN_STATUS.OK && run.pushedAt === undefined) run.send = send;
    else send();
  }, []);

  const stand = useCallback(
    (run: OpenRun, at: number) => {
      if (run.pushedAt !== undefined) return;
      run.pushedAt = at;
      leadByTouchReportedSinceMount(run);
      tell(run);
      run.send?.();
      run.send = undefined;
    },
    [tell],
  );

  const settle = useCallback(() => {
    const run = current.current;
    const { timed: timing, draw: drawing, applied: switches } = now.current;

    if (run === undefined || run.closed || timing === undefined) return;

    if (run.opening === undefined) {
      run.opening = openingOf(run, timing);
      tell(run);
    }

    const { opening, drawn } = run;
    const { startedAt } = run.led;

    if (drawn === undefined || drawing === undefined) return;
    const { rows, newest } = drawing;

    const keepContent = (at: number) => {
      run.content ??= {
        at,
        rows,
        placeholder: placeholderDrawnWithin(opening.start.kind, startedAt, at),
      };
      tell(run);
    };

    if (rows > 0 && !run.contentAwaited && run.ended === undefined) {
      run.contentAwaited = true;

      if (drawn.rows > 0) keepContent(drawn.at);
      else {
        requestAnimationFrame(() => {
          if (!run.closed) keepContent(performance.now());
        });
      }
    }

    if (run.ended !== undefined || !newest) return;
    run.ended = { rows, switched: switches.includes(opening.sync) };

    if (drawn.newest && drawn.at >= startedAt) close(run, drawn.at, SURFACE_OPEN_STATUS.OK);
    else requestAnimationFrame(() => close(run, performance.now(), SURFACE_OPEN_STATUS.OK));
  }, [tell, close]);

  useLayoutEffect(() => {
    if (!snapshot.focused || current.current?.snapshot === snapshot) return;
    serials += 1;

    const run: OpenRun = {
      serial: serials,
      snapshot,
      committedAt: performance.now(),
      led: snapshot.led,
      opening: undefined,
      drawn: undefined,
      pushedAt: undefined,
      contentAwaited: false,
      content: undefined,
      ended: undefined,
      closed: false,
      send: undefined,
    };

    current.current = run;

    const standUnpushed = () => {
      if (run.send !== undefined) stand(run, run.committedAt);
    };

    const cancel = () => {
      close(run, performance.now(), SURFACE_OPEN_STATUS.CANCELED);
      standUnpushed();
    };

    const stopPush = listenPush(() => stand(run, performance.now()));

    const stopBlur = listenBlur(cancel);

    const away = AppState.addEventListener("change", (next) => {
      if (next === "background") cancel();
    });

    const capAt = snapshot.led.startedAt + OPEN_CAP_MS;

    const cap = setTimeout(
      () => {
        if (run.closed) standUnpushed();
        else {
          stand(run, run.committedAt);
          close(run, capAt, SURFACE_OPEN_STATUS.DEADLINE_EXCEEDED);
        }
      },
      Math.max(0, capAt - performance.now()),
    );

    return () => {
      stopPush();
      stopBlur();
      away.remove();
      clearTimeout(cap);
      cancel();
    };
  }, [snapshot, listenPush, listenBlur, stand, close]);

  useEffect(settle, [settle, snapshot, timed, draw, applied]);

  return useCallback(() => {
    const run = current.current;

    if (run === undefined || run.drawn !== undefined) return;
    const { draw: drawing } = now.current;
    run.drawn = {
      at: performance.now(),
      newest: drawing?.newest === true,
      rows: drawing?.rows ?? 0,
    };
    settle();
  }, [settle]);
}
