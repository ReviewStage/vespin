import {
  coldOpens,
  placeholderDrawnWithin,
  SURFACE_PLATFORM,
  type SurfaceOpenAttributes,
  type SurfaceOpenStart,
  surfaceOpenAttributes,
  visitedOpens,
} from "@repo/features/surface-open";
import type { SyncSwitch } from "@repo/features/sync-families";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { picksBetween } from "./row-picks.js";
import { lastPressInBetween, lastTouchBetween } from "./taps.js";

const LED_WITHIN_MS = 10_000;

interface SurfaceOpening {
  readonly start: Omit<SurfaceOpenStart, "switched">;
  readonly sync: SyncSwitch;
  readonly startedAt: number;
  readonly cold: boolean;
}

type SurfaceHeld = Pick<SurfaceOpenStart, "heldSome" | "heldNewest">;

interface SurfaceTimed extends Pick<SurfaceOpenStart, "family" | "kind"> {
  readonly sync: SyncSwitch;
}

interface OpenSnapshot {
  readonly of: string;
  readonly held: SurfaceHeld;
  readonly startedAt: number;
}

interface FirstDraw {
  readonly at: number;
  readonly newest: boolean;
}

export type RecordSurfaceOpen = (
  startedAt: number,
  endedAt: number,
  attributes: SurfaceOpenAttributes,
) => void;

export interface SurfaceOpenDraw {
  readonly newest: boolean;
  readonly rows: number;
}

const NO_SWITCHES: readonly SyncSwitch[] = [];

const selectApplied = (state: AppStateSnapshot) => state.syncApplied;

let lastOpenAt = Number.NEGATIVE_INFINITY;

const isCold = coldOpens();

const wasVisited = visitedOpens();

function epochOf(pageTime: number): number {
  return Date.now() - performance.now() + pageTime;
}

function pressedAt(renderedAt: number): number {
  const from = Math.max(lastOpenAt, renderedAt - LED_WITHIN_MS);
  const pickedAt = picksBetween(from, renderedAt).at(-1)?.at;

  if (pickedAt === undefined) return renderedAt;

  return lastPressInBetween(from, pickedAt) ?? lastTouchBetween(from, pickedAt) ?? pickedAt;
}

function snapshotOf(of: string, held: SurfaceHeld): OpenSnapshot {
  return { of, held, startedAt: pressedAt(performance.now()) };
}

export function useSurfaceOpenSpan(
  of: string,
  held: SurfaceHeld,
  timed: SurfaceTimed | undefined,
  draw: SurfaceOpenDraw | undefined,
  record: RecordSurfaceOpen,
): () => void {
  const { data: applied = NO_SWITCHES } = useQuery({ ...appStateQuery, select: selectApplied });
  const [snapshot, setSnapshot] = useState(() => snapshotOf(of, held));
  const [drawn, setDrawn] = useState<FirstDraw | undefined>(undefined);
  const [opening, setOpening] = useState<SurfaceOpening | undefined>(undefined);

  if (snapshot.of !== of) {
    setSnapshot(snapshotOf(of, held));
    setDrawn(undefined);
    setOpening(undefined);
  }

  const drawNow = useRef(draw);
  const ended = useRef<SurfaceOpening | undefined>(undefined);

  useLayoutEffect(() => {
    drawNow.current = draw;
  }, [draw]);

  useEffect(() => {
    if (timed === undefined || opening !== undefined) return;
    lastOpenAt = Math.max(lastOpenAt, performance.now());
    const { family, kind, sync } = timed;

    setOpening({
      start: {
        family,
        kind,
        ...snapshot.held,
        visited: wasVisited(kind, snapshot.of),
      },
      sync,
      startedAt: snapshot.startedAt,
      cold: isCold(kind),
    });
  }, [timed, opening, snapshot]);

  useEffect(() => {
    if (opening === undefined || ended.current === opening || drawn === undefined) return;

    if (draw === undefined || !draw.newest) return;
    ended.current = opening;
    const start = { ...opening.start, switched: applied.includes(opening.sync) };

    const end = (endedAt: number) =>
      record(
        epochOf(opening.startedAt),
        epochOf(endedAt),
        surfaceOpenAttributes(start, {
          rows: draw.rows,
          cold: opening.cold,
          platform: SURFACE_PLATFORM.IOS,
          placeholder: placeholderDrawnWithin(start.kind, opening.startedAt, endedAt),
        }),
      );

    if (drawn.newest && drawn.at >= opening.startedAt) {
      end(drawn.at);

      return;
    }

    requestAnimationFrame(() => end(performance.now()));
  }, [opening, drawn, draw, record, applied]);

  return useCallback(() => {
    setDrawn((was) => was ?? { at: performance.now(), newest: drawNow.current?.newest === true });
  }, []);
}
