import {
  coldOpens,
  type SurfaceOpenStart,
  type SurfacePlatform,
  surfaceOpenAttributes,
  visitedOpens,
} from "@repo/features/surface-open";
import { listenRowPresses } from "@repo/ui/list-row-presses";
import { PANEL_SPAN, type PanelSpanRecorder } from "./panel-spans.js";

const PRESS_LEADS_WITHIN_MS = 1_000;

interface SurfaceOpenRecorder {
  readonly record: PanelSpanRecorder;
  readonly platform: SurfacePlatform;
}

export interface SurfaceOpening {
  readonly start: SurfaceOpenStart;
  readonly startedAt: number;
  readonly cold: boolean;
}

let installed: SurfaceOpenRecorder | undefined;

let lastPressAt: number | undefined;

let lastOpenAt = Number.NEGATIVE_INFINITY;

let ledThisTurn: number | undefined;

const isCold = coldOpens();

const wasVisited = visitedOpens();

function epochOf(pageTime: number): number {
  return Date.now() - performance.now() + pageTime;
}

function pressLeading(now: number): number | undefined {
  const pressed = lastPressAt;

  if (pressed === undefined || now - pressed > PRESS_LEADS_WITHIN_MS) return undefined;

  if (pressed === ledThisTurn) return pressed;

  if (pressed <= lastOpenAt) return undefined;
  ledThisTurn = pressed;
  queueMicrotask(() => {
    ledThisTurn = undefined;
  });

  return pressed;
}

export function installSurfaceOpenRecorder(
  record: PanelSpanRecorder,
  platform: SurfacePlatform,
): () => void {
  const standing: SurfaceOpenRecorder = { record, platform };
  installed = standing;

  const stopListening =
    typeof document === "undefined"
      ? () => undefined
      : listenRowPresses((timeStamp) => {
          lastPressAt = timeStamp;
        });

  return () => {
    stopListening();
    lastPressAt = undefined;

    if (installed === standing) installed = undefined;
  };
}

export function beginSurfaceOpen(
  start: Omit<SurfaceOpenStart, "visited">,
  subject: string,
): SurfaceOpening | undefined {
  if (installed === undefined) return undefined;
  const now = performance.now();
  const startedAt = pressLeading(now) ?? now;
  lastOpenAt = now;

  return {
    start: { ...start, visited: wasVisited(start.kind, subject) },
    startedAt,
    cold: isCold(start.kind),
  };
}

export function endSurfaceOpen(opening: SurfaceOpening, rows: number): void {
  const standing = installed;

  if (standing === undefined) return;
  requestAnimationFrame(() => {
    const endedAt = performance.now();
    standing.record({
      name: PANEL_SPAN.SURFACE_OPEN,
      startedAt: epochOf(opening.startedAt),
      endedAt: epochOf(endedAt),
      attributes: () =>
        surfaceOpenAttributes(opening.start, {
          rows,
          cold: opening.cold,
          platform: standing.platform,
        }),
    });
  });
}
