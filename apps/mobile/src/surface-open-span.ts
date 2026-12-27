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
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { noteOpen, picksBetween, picksLeadFrom } from "./row-picks.js";
import { lastPressInBetween, lastTouchBetween } from "./taps.js";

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

interface OpenSnapshot extends OpenLed {
  readonly of: string;
  readonly held: SurfaceHeld;
}

interface FirstDraw extends SurfaceOpenDraw {
  readonly at: number;
}

interface FirstContent {
  readonly at: number;
  readonly rows: number;
  readonly placeholder: SurfacePlaceholder;
}

interface OpenRun {
  readonly serial: number;
  readonly snapshot: OpenSnapshot;
  opening: SurfaceOpening | undefined;
  drawn: FirstDraw | undefined;
  pushedAt: number | undefined;
  contentAwaited: boolean;
  content: FirstContent | undefined;
  ended: boolean;
}

type RecordSurfaceOpen = (
  startedAt: number,
  endedAt: number,
  attributes: SurfaceOpenAttributes,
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

type ListenPush = (heard: () => void) => () => void;

interface SurfaceOpenDraw {
  readonly newest: boolean;
  readonly rows: number;
}

export interface SurfaceOpenTiming {
  readonly of: string;
  readonly held: SurfaceHeld;
  readonly timed: SurfaceTimed | undefined;
  readonly draw: SurfaceOpenDraw | undefined;
  readonly listenPush: ListenPush;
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

function openLed(renderedAt: number): OpenLed {
  const from = picksLeadFrom(renderedAt);
  const pickedAt = picksBetween(from, renderedAt).at(-1)?.at;

  if (pickedAt === undefined) return { startedAt: renderedAt, tappedAt: undefined };
  const touchedAt = lastTouchBetween(from, pickedAt);

  return {
    startedAt: lastPressInBetween(from, pickedAt) ?? touchedAt ?? pickedAt,
    tappedAt: touchedAt ?? pickedAt,
  };
}

function snapshotOf(of: string, held: SurfaceHeld): OpenSnapshot {
  return { of, held, ...openLed(performance.now()) };
}

function sinceTap({ snapshot }: OpenRun, at: number | undefined): number | undefined {
  return at === undefined || snapshot.tappedAt === undefined
    ? undefined
    : Math.round(at - snapshot.tappedAt);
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
  timed,
  draw,
  listenPush,
  record,
  mark,
}: SurfaceOpenTiming): () => void {
  const { data: applied = NO_SWITCHES } = useQuery({ ...appStateQuery, select: selectApplied });
  const [snapshot, setSnapshot] = useState(() => snapshotOf(of, held));

  if (snapshot.of !== of) setSnapshot(snapshotOf(of, held));

  const current = useRef<OpenRun | undefined>(undefined);
  const now = useRef({ timed, draw, applied, record, mark });

  useLayoutEffect(() => {
    now.current = { timed, draw, applied, record, mark };
  }, [timed, draw, applied, record, mark]);

  const tell = useCallback((run: OpenRun) => {
    if (run.opening === undefined || run.snapshot.tappedAt === undefined) return;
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

  const settle = useCallback(() => {
    const run = current.current;
    const { timed: timing, draw: drawing, applied: switches, record: recorded } = now.current;

    if (run === undefined || timing === undefined) return;

    if (run.opening === undefined) {
      run.opening = openingOf(run, timing);
      tell(run);
    }

    const { opening, drawn } = run;
    const { startedAt } = run.snapshot;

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

    if (rows > 0 && !run.contentAwaited && !run.ended) {
      run.contentAwaited = true;

      if (drawn.rows > 0) keepContent(drawn.at);
      else {
        requestAnimationFrame(() => {
          if (current.current === run) keepContent(performance.now());
        });
      }
    }

    if (run.ended || !newest) return;
    run.ended = true;
    const start = { ...opening.start, switched: switches.includes(opening.sync) };

    const end = (endedAt: number) =>
      recorded(
        epochOf(startedAt),
        epochOf(endedAt),
        surfaceOpenAttributes(start, {
          rows,
          cold: opening.cold,
          platform: SURFACE_PLATFORM.IOS,
          placeholder: placeholderDrawnWithin(start.kind, startedAt, endedAt),
          pushMs: sinceTap(run, run.pushedAt),
          contentMs: contentMs(run),
        }),
      );

    if (drawn.newest && drawn.at >= startedAt) end(drawn.at);
    else requestAnimationFrame(() => end(performance.now()));
  }, [tell]);

  useLayoutEffect(() => {
    serials += 1;

    const run: OpenRun = {
      serial: serials,
      snapshot,
      opening: undefined,
      drawn: undefined,
      pushedAt: undefined,
      contentAwaited: false,
      content: undefined,
      ended: false,
    };

    current.current = run;

    const { tappedAt } = snapshot;

    if (tappedAt !== undefined) {
      setTimeout(() => {
        const {
          writeBusyAccountFile,
        }: typeof import("./dev/busy-account-files.js") = require("./dev/busy-account-files.js");

        const trace = globalThis as unknown as {
          readonly __trDump: (from: number, extra: object) => string;
        };

        writeBusyAccountFile(
          `trace-${String(run.serial).padStart(3, "0")}.json`,
          trace.__trDump(tappedAt - 50, {
            serial: run.serial,
            kind: run.opening?.start.kind,
            tappedAt,
            pushedAt: run.pushedAt,
            contentAt: run.content?.at,
          }),
        );
      }, 1200);
    }

    const stop = listenPush(() => {
      if (run.pushedAt !== undefined) return;
      run.pushedAt = performance.now();
      tell(run);
    });

    return () => {
      stop();
      current.current = undefined;
    };
  }, [snapshot, listenPush, tell]);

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
