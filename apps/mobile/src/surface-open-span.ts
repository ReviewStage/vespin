import {
  coldOpens,
  placeholderDrawnWithin,
  SURFACE_PLATFORM,
  type SurfaceOpenStart,
  surfaceOpenAttributes,
  visitedOpens,
} from "@repo/features/surface-open";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { recordSurfaceOpen } from "./crash-reports.js";
import { picksBetween } from "./row-picks.js";
import { lastPressInBetween, lastTouchBetween } from "./taps.js";

const LED_WITHIN_MS = 10_000;

interface SurfaceOpening {
  readonly start: SurfaceOpenStart;
  readonly startedAt: number;
  readonly cold: boolean;
}

type SurfaceHeld = Pick<SurfaceOpenStart, "heldSome" | "heldNewest">;

type SurfaceTimed = Pick<SurfaceOpenStart, "family" | "kind" | "switched">;

interface OpenSnapshot {
  readonly of: string;
  readonly held: SurfaceHeld;
  readonly startedAt: number;
}

interface FirstDraw {
  readonly at: number;
  readonly newest: boolean;
}

export interface SurfaceOpenDraw {
  readonly newest: boolean;
  readonly rows: number;
}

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
): () => void {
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
    setOpening({
      start: { ...timed, ...snapshot.held, visited: wasVisited(timed.kind, snapshot.of) },
      startedAt: snapshot.startedAt,
      cold: isCold(timed.kind),
    });
  }, [timed, opening, snapshot]);

  useEffect(() => {
    if (opening === undefined || ended.current === opening || drawn === undefined) return;

    if (draw === undefined || !draw.newest) return;
    ended.current = opening;

    const end = (endedAt: number) =>
      recordSurfaceOpen(
        epochOf(opening.startedAt),
        epochOf(endedAt),
        surfaceOpenAttributes(opening.start, {
          rows: draw.rows,
          cold: opening.cold,
          platform: SURFACE_PLATFORM.IOS,
          placeholder: placeholderDrawnWithin(opening.start.kind, opening.startedAt, endedAt),
        }),
      );

    if (drawn.newest && drawn.at >= opening.startedAt) {
      end(drawn.at);

      return;
    }

    requestAnimationFrame(() => end(performance.now()));
  }, [opening, drawn, draw]);

  return useCallback(() => {
    setDrawn((was) => was ?? { at: performance.now(), newest: drawNow.current?.newest === true });
  }, []);
}
