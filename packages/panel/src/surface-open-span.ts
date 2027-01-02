import {
  coldOpens,
  placeholderDrawnWithin,
  type SurfaceOpenStart,
  type SurfacePlatform,
  surfaceOpenAttributes,
  visitedOpens,
} from "@repo/features/surface-open";
import { listenRowPresses } from "@repo/ui/list-row-presses";
import { PANEL_SPAN, type PanelSpanRecorder } from "./panel-spans.js";

const PRESS_LEADS_WITHIN_MS = 1_000;

const UNLED_PLACEHOLDERS_LEAD_MS = 250;

const INPUTS_THAT_NAVIGATE = ["click", "keydown"] as const;

interface SurfaceOpenRecorder {
  readonly record: PanelSpanRecorder;
  readonly platform: SurfacePlatform;
}

export const FIRST_DRAW = {
  STORED: "stored",
  KEPT: "kept",
  LIVE: "live",
} as const;

export type FirstDraw = (typeof FIRST_DRAW)[keyof typeof FIRST_DRAW];

function drawnStart(start: SurfaceOpenStart, first: FirstDraw | undefined): SurfaceOpenStart {
  if (start.heldSome || first === undefined) return start;

  return {
    ...start,
    heldSome: first !== FIRST_DRAW.LIVE,
    heldNewest: first === FIRST_DRAW.STORED,
  };
}

export interface SurfaceOpening {
  readonly start: SurfaceOpenStart;
  readonly startedAt: number;
  readonly placeholdersFrom: number;
  readonly cold: boolean;
}

let installed: SurfaceOpenRecorder | undefined;

let lastPressAt: number | undefined;

let lastInputAt: number | undefined;

let navigatedAt: number | undefined;

let lastOpenAt = Number.NEGATIVE_INFINITY;

let ledThisTurn: number | undefined;

const isCold = coldOpens();

const wasVisited = visitedOpens();

function epochOf(pageTime: number): number {
  return Date.now() - performance.now() + pageTime;
}

function latestPress(): number | undefined {
  if (lastPressAt === undefined) return navigatedAt;

  return navigatedAt === undefined ? lastPressAt : Math.max(lastPressAt, navigatedAt);
}

function pressLeading(now: number): number | undefined {
  const pressed = latestPress();

  if (pressed === undefined || now - pressed > PRESS_LEADS_WITHIN_MS) return undefined;

  if (pressed === ledThisTurn) return pressed;

  if (pressed <= lastOpenAt) return undefined;
  ledThisTurn = pressed;
  queueMicrotask(() => {
    ledThisTurn = undefined;
  });

  return pressed;
}

function listenInputs(): () => void {
  const heard = (event: Event) => {
    if (event instanceof MouseEvent && event.detail === 0) return;
    const input = event.timeStamp;
    lastInputAt = input;
    setTimeout(() => {
      if (lastInputAt === input) lastInputAt = undefined;
    }, 0);
  };

  for (const kind of INPUTS_THAT_NAVIGATE) {
    document.addEventListener(kind, heard, { capture: true, passive: true });
  }

  return () => {
    for (const kind of INPUTS_THAT_NAVIGATE) {
      document.removeEventListener(kind, heard, { capture: true });
    }
  };
}

export function noteSurfaceNavigation(moved: { readonly hrefChanged: boolean }): void {
  if (moved.hrefChanged) navigatedAt = lastInputAt;
}

export function noteSurfaceOpenedInPlace(): void {
  if (lastInputAt !== undefined) navigatedAt = lastInputAt;
}

export function installSurfaceOpenRecorder(
  record: PanelSpanRecorder,
  platform: SurfacePlatform,
): () => void {
  const standing: SurfaceOpenRecorder = { record, platform };
  installed = standing;

  const stopListening = listenRowPresses((timeStamp) => {
    lastPressAt = timeStamp;
  });

  const stopInputs = listenInputs();

  return () => {
    stopListening();
    stopInputs();
    lastPressAt = undefined;
    lastInputAt = undefined;
    navigatedAt = undefined;
    lastOpenAt = Number.NEGATIVE_INFINITY;
    ledThisTurn = undefined;

    if (installed === standing) installed = undefined;
  };
}

export function beginSurfaceOpen(
  start: Omit<SurfaceOpenStart, "visited">,
  subject: string,
): SurfaceOpening | undefined {
  if (installed === undefined) return undefined;
  const now = performance.now();
  const led = pressLeading(now);
  lastOpenAt = now;

  return {
    start: { ...start, visited: wasVisited(start.kind, subject) },
    startedAt: led ?? now,
    placeholdersFrom: led ?? now - UNLED_PLACEHOLDERS_LEAD_MS,
    cold: isCold(start.kind),
  };
}

export function endSurfaceOpen(opening: SurfaceOpening, rows: number, first?: FirstDraw): void {
  const standing = installed;

  if (standing === undefined) return;
  requestAnimationFrame(() => {
    const endedAt = performance.now();

    const placeholder = placeholderDrawnWithin(
      opening.start.kind,
      opening.placeholdersFrom,
      endedAt,
    );

    const attributes = surfaceOpenAttributes(drawnStart(opening.start, first), {
      rows,
      cold: opening.cold,
      platform: standing.platform,
      placeholder,
    });

    performance.measure(PANEL_SPAN.SURFACE_OPEN, {
      start: opening.startedAt,
      end: endedAt,
      detail: attributes,
    });
    performance.clearMeasures(PANEL_SPAN.SURFACE_OPEN);

    standing.record({
      name: PANEL_SPAN.SURFACE_OPEN,
      startedAt: epochOf(opening.startedAt),
      endedAt: epochOf(endedAt),
      attributes: () => attributes,
    });
  });
}
