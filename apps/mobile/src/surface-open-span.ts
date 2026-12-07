import {
  coldOpens,
  SURFACE_PLATFORM,
  type SurfaceOpenStart,
  surfaceOpenAttributes,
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

function epochOf(pageTime: number): number {
  return Date.now() - performance.now() + pageTime;
}

function pressedAt(renderedAt: number): number {
  const from = Math.max(lastOpenAt, renderedAt - LED_WITHIN_MS);
  const pickedAt = picksBetween(from, renderedAt).at(-1)?.at;

  if (pickedAt === undefined) return renderedAt;

  return lastPressInBetween(from, pickedAt) ?? lastTouchBetween(from, pickedAt) ?? pickedAt;
}

function beganOpening(start: SurfaceOpenStart | undefined): SurfaceOpening | undefined {
  if (start === undefined) return undefined;
  const renderedAt = performance.now();

  return { start, startedAt: pressedAt(renderedAt), cold: isCold(start.kind) };
}

export function useSurfaceOpenSpan(
  of: string,
  start: SurfaceOpenStart | undefined,
  draw: SurfaceOpenDraw | undefined,
): () => void {
  const [opened, setOpened] = useState(() => ({ of, opening: beganOpening(start) }));

  const [drawn, setDrawn] = useState<FirstDraw | undefined>(undefined);

  if (opened.of !== of) {
    setOpened({ of, opening: beganOpening(start) });
    setDrawn(undefined);
  }

  const drawNow = useRef(draw);
  const ended = useRef<SurfaceOpening | undefined>(undefined);

  useLayoutEffect(() => {
    lastOpenAt = Math.max(lastOpenAt, performance.now());
  }, [opened]);

  useLayoutEffect(() => {
    drawNow.current = draw;
  }, [draw]);

  useEffect(() => {
    const { opening } = opened;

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
        }),
      );

    if (drawn.newest && drawn.at >= opening.startedAt) {
      end(drawn.at);

      return;
    }

    requestAnimationFrame(() => end(performance.now()));
  }, [opened, drawn, draw]);

  return useCallback(() => {
    setDrawn((was) => was ?? { at: performance.now(), newest: drawNow.current?.newest === true });
  }, []);
}
