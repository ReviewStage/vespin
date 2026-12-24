import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export const RESIZE_EDGE_SIDE = {
  LEFT: "left",
  RIGHT: "right",
  TOP: "top",
} as const;

export type ResizeEdgeSide = (typeof RESIZE_EDGE_SIDE)[keyof typeof RESIZE_EDGE_SIDE];

const EDGE_SNAP = {
  NONE: "none",
  COLLAPSE: "collapse",
  EXPAND: "expand",
} as const;

type EdgeSnap = (typeof EDGE_SNAP)[keyof typeof EDGE_SNAP];

const COLLAPSE_OVERSHOOT = 80;

const EXPAND_OVERSHOOT = 160;

const SNAP_HYSTERESIS = 24;

const EDGE_DRAG_ATTRIBUTE = "data-edge-drag";

const EDGE_DRAG = {
  COLUMN: "column",
  ROW: "row",
} as const;

const KEY_STEP = 16;

const KEY_STEP_LARGE = 2 * KEY_STEP;

const KEYS = {
  [RESIZE_EDGE_SIDE.LEFT]: { widens: "ArrowLeft", narrows: "ArrowRight" },
  [RESIZE_EDGE_SIDE.RIGHT]: { widens: "ArrowRight", narrows: "ArrowLeft" },
  [RESIZE_EDGE_SIDE.TOP]: { widens: "ArrowUp", narrows: "ArrowDown" },
} as const satisfies Record<ResizeEdgeSide, { widens: string; narrows: string }>;

interface EdgeBounds {
  readonly MIN: number;
  readonly MAX?: number;
  readonly DEFAULT: number;
}

export interface ResizeEdgeOptions {
  side: ResizeEdgeSide;
  width: number;
  bounds: EdgeBounds;
  reserve: (container: HTMLElement) => number;
  label: string;
  onResize: (width: number) => void;
  onReset?: (() => void) | undefined;
  onToggleCollapsed?: (() => void) | undefined;
  onToggleExpanded?: (() => void) | undefined;
}

export interface ResizeEdgeHandle {
  kept: number;
  greatest: number | undefined;
  roomOf: (edge: HTMLElement) => number | undefined;
  "data-side": ResizeEdgeSide;
  "data-dragging": true | undefined;
  role: "separator";
  "aria-orientation": "vertical" | "horizontal";
  "aria-label": string;
  "aria-valuemin": number;
  tabIndex: 0;
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  onDoubleClick: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
}

interface Drag {
  pointerId: number;
  at: number;
  from: number;
  kept: number;
  max: number;
  snap: EdgeSnap;
}

function across(side: ResizeEdgeSide): boolean {
  return side === RESIZE_EDGE_SIDE.TOP;
}

function pointerAt(event: { clientX: number; clientY: number }, side: ResizeEdgeSide): number {
  return across(side) ? event.clientY : event.clientX;
}

function extentOf(box: DOMRect, side: ResizeEdgeSide): number {
  return across(side) ? box.height : box.width;
}

function roomFor(edge: HTMLElement, options: ResizeEdgeOptions): number {
  const { bounds } = options;
  const own = bounds.MAX ?? Number.POSITIVE_INFINITY;
  const container = edge.parentElement?.parentElement;

  const room =
    container === null || container === undefined
      ? 0
      : extentOf(container.getBoundingClientRect(), options.side);

  if (container == null || room <= 0) return own;

  return Math.max(bounds.MIN, Math.min(own, Math.round(room - options.reserve(container))));
}

function snapFor(asked: number, drag: Drag, options: ResizeEdgeOptions): EdgeSnap {
  const give = (snap: EdgeSnap) => (drag.snap === snap ? SNAP_HYSTERESIS : 0);
  const shutBelow = options.bounds.MIN - COLLAPSE_OVERSHOOT + give(EDGE_SNAP.COLLAPSE);
  const growAbove = drag.max + EXPAND_OVERSHOOT - give(EDGE_SNAP.EXPAND);

  if (options.onToggleCollapsed !== undefined && asked < shutBelow) return EDGE_SNAP.COLLAPSE;

  if (options.onToggleExpanded !== undefined && asked > growAbove) return EDGE_SNAP.EXPAND;

  return EDGE_SNAP.NONE;
}

function askedWidth(drag: Drag, at: number, side: ResizeEdgeSide): number {
  const moved = side === RESIZE_EDGE_SIDE.RIGHT ? at - drag.at : drag.at - at;

  return drag.from + moved;
}

function toggleSnap(snap: EdgeSnap, options: ResizeEdgeOptions): void {
  if (snap === EDGE_SNAP.COLLAPSE) options.onToggleCollapsed?.();

  if (snap === EDGE_SNAP.EXPAND) options.onToggleExpanded?.();
}

function follow(drag: Drag, at: number, options: ResizeEdgeOptions): void {
  const asked = askedWidth(drag, at, options.side);
  const snap = snapFor(asked, drag, options);

  if (snap !== drag.snap) {
    toggleSnap(drag.snap, options);
    toggleSnap(snap, options);
    drag.snap = snap;
  }

  if (snap === EDGE_SNAP.NONE) {
    options.onResize(Math.min(drag.max, Math.max(options.bounds.MIN, asked)));
  }
}

function keyedWidth(
  { key, shiftKey }: { key: string; shiftKey: boolean },
  width: number,
  max: number,
  options: ResizeEdgeOptions,
): number | undefined {
  const { widens, narrows } = KEYS[options.side];
  const step = shiftKey ? KEY_STEP_LARGE : KEY_STEP;

  if (key === widens) return width + step;

  if (key === narrows) return width - step;

  if (key === "Home") return options.bounds.MIN;

  if (key === "End") return max;

  return undefined;
}

export function useResizeEdge(options: ResizeEdgeOptions): ResizeEdgeHandle {
  const { bounds, width, onResize } = options;
  const latest = useRef(options);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag | undefined>(undefined);
  const release = useRef<(() => void) | undefined>(undefined);

  useLayoutEffect(() => {
    latest.current = options;
  });
  useEffect(() => () => release.current?.(), []);

  const roomOf = useCallback((edge: HTMLElement) => {
    const max = roomFor(edge, latest.current);

    return Number.isFinite(max) ? max : undefined;
  }, []);

  const begin = (event: React.PointerEvent<HTMLElement>, max: number) => {
    const { pointerId } = event;

    const held: Drag = {
      pointerId,
      at: pointerAt(event, options.side),
      from: Math.min(width, max),
      kept: width,
      max,
      snap: EDGE_SNAP.NONE,
    };

    const move = (moved: PointerEvent) => {
      if (moved.pointerId === pointerId) {
        follow(held, pointerAt(moved, latest.current.side), latest.current);
      }
    };

    const end = (ended: PointerEvent) => {
      if (ended.pointerId !== pointerId) return;
      release.current?.();

      if (held.snap !== EDGE_SNAP.NONE) latest.current.onResize(held.kept);
    };

    drag.current = held;
    setDragging(true);
    document.documentElement.setAttribute(
      EDGE_DRAG_ATTRIBUTE,
      across(options.side) ? EDGE_DRAG.ROW : EDGE_DRAG.COLUMN,
    );
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    release.current = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      document.documentElement.removeAttribute(EDGE_DRAG_ATTRIBUTE);
      drag.current = undefined;
      setDragging(false);
      release.current = undefined;
    };
  };

  const reset = () => {
    if (options.onReset === undefined) onResize(bounds.DEFAULT);
    else options.onReset();
  };

  return {
    kept: width,
    greatest: bounds.MAX,
    roomOf,
    "data-side": options.side,
    "data-dragging": dragging || undefined,
    role: "separator",
    "aria-orientation": across(options.side) ? "horizontal" : "vertical",
    "aria-label": options.label,
    "aria-valuemin": bounds.MIN,
    tabIndex: 0,
    onPointerDown: (event) => {
      if (event.button !== 0 || drag.current !== undefined) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      begin(event, roomFor(event.currentTarget, options));
    },
    onDoubleClick: reset,
    onKeyDown: (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        reset();

        return;
      }

      const max = roomFor(event.currentTarget, options);
      const asked = keyedWidth(event, Math.min(width, max), max, options);

      if (asked === undefined) return;
      event.preventDefault();
      onResize(Math.min(max, Math.max(bounds.MIN, asked)));
    },
  };
}

export function ResizeEdge({ edge }: { edge: ResizeEdgeHandle }): React.JSX.Element {
  const { kept, greatest, roomOf, ...drawn } = edge;
  const [room, setRoom] = useState<number | undefined>(undefined);

  const measure = useCallback(
    (element: HTMLElement | null) => {
      const container = element?.parentElement?.parentElement;

      if (element == null || container == null) return undefined;
      const observer = new ResizeObserver(() => setRoom(roomOf(element)));
      observer.observe(container);

      return () => observer.disconnect();
    },
    [roomOf],
  );

  const valueMax = room ?? greatest;

  const range = {
    "aria-valuemax": valueMax,
    "aria-valuenow": Math.min(kept, valueMax ?? kept),
  };

  return (
    <div ref={measure} className="ui-resize-edge" {...drawn} {...range}>
      <span className="ui-resize-edge-grip" aria-hidden="true" />
    </div>
  );
}
