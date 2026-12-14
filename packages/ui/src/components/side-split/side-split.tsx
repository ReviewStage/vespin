import { type ReactNode, useCallback, useState } from "react";
import {
  RESIZE_EDGE_SIDE,
  ResizeEdge,
  type ResizeEdgeHandle,
  useResizeEdge,
} from "../resize-edge/resize-edge.js";

export interface SideSplitBounds {
  readonly MIN: number;
  readonly MAX?: number;
  readonly DEFAULT: number;
  readonly DEFAULT_SHARE?: number;
  readonly DEFAULT_MAX?: number;
}

export const SIDE_SPLIT_AT = {
  START: "start",
  END: "end",
} as const;

export type SideSplitAt = (typeof SIDE_SPLIT_AT)[keyof typeof SIDE_SPLIT_AT];

export interface SideSplitOptions {
  at?: SideSplitAt | undefined;
  open: boolean;
  expanded?: boolean;
  width: number | undefined;
  bounds: SideSplitBounds;
  mainMin: number;
  label: string;
  onResize: (width: number | undefined) => void;
}

const PANE = "ui-side-split-pane";

export interface SideSplitHandle {
  readonly ref: (element: HTMLElement | null) => (() => void) | undefined;
  readonly at: SideSplitAt;
  readonly open: boolean;
  readonly alone: boolean;
  readonly crowded: boolean;
  readonly sideHeld: boolean;
  readonly drawn: number;
  readonly edge: ResizeEdgeHandle;
}

export function sideSplitDefault(room: number, bounds: SideSplitBounds): number {
  const { DEFAULT, DEFAULT_SHARE, DEFAULT_MAX } = bounds;

  if (DEFAULT_SHARE === undefined || room <= 0) return DEFAULT;

  return Math.max(DEFAULT, Math.min(DEFAULT_MAX ?? DEFAULT, Math.round(room * DEFAULT_SHARE)));
}

export function sideSplitDrawn(options: {
  room: number;
  width: number | undefined;
  bounds: SideSplitBounds;
  mainMin: number;
}): number {
  const { room, width, bounds, mainMin } = options;
  const wanted = width ?? sideSplitDefault(room, bounds);

  if (room <= 0) return wanted;

  return Math.max(bounds.MIN, Math.min(wanted, room - mainMin));
}

export function useSideSplit(options: SideSplitOptions): SideSplitHandle {
  const {
    at = SIDE_SPLIT_AT.END,
    open,
    expanded = false,
    width,
    bounds,
    mainMin,
    label,
    onResize,
  } = options;

  const [room, setRoom] = useState(0);
  const [held, setHeld] = useState(false);

  const ref = useCallback((element: HTMLElement | null) => {
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => setRoom(element.getBoundingClientRect().width));
    observer.observe(element);

    const hear = (event: Event) => {
      const pane = event.target instanceof Element ? event.target.closest(`.${PANE}`) : null;
      setHeld(pane !== null && pane.parentElement === element);
    };

    element.addEventListener("pointerdown", hear);
    element.addEventListener("focusin", hear);

    return () => {
      observer.disconnect();
      element.removeEventListener("pointerdown", hear);
      element.removeEventListener("focusin", hear);
    };
  }, []);

  const drawn = sideSplitDrawn({ room, width, bounds, mainMin });

  const edge = useResizeEdge({
    side: at === SIDE_SPLIT_AT.START ? RESIZE_EDGE_SIDE.RIGHT : RESIZE_EDGE_SIDE.LEFT,
    width: width ?? drawn,
    bounds,
    reserve: () => mainMin,
    label,
    onResize,
    onReset: () => onResize(undefined),
  });

  const crowded = open && room > 0 && room < mainMin + bounds.MIN;
  const alone = crowded || (open && expanded);

  return { ref, at, open, alone, crowded, sideHeld: alone || (open && held), drawn, edge };
}

export function SideSplit({
  split,
  main,
  side,
}: {
  split: SideSplitHandle;
  main: ReactNode;
  side: ReactNode;
}): React.JSX.Element {
  const { alone } = split;
  const before = split.at === SIDE_SPLIT_AT.START;

  const view = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" hidden={alone}>
      {main}
    </div>
  );

  return (
    <div
      ref={split.ref}
      className="ui-side-split relative flex min-h-0 min-w-0 flex-1 [&>[hidden]]:hidden"
      data-alone={alone ? "" : undefined}
    >
      {before ? null : view}
      {split.open ? (
        <div
          className="ui-side-split-pane relative flex min-h-0 min-w-0 flex-col border-border data-[alone]:flex-1 not-data-[alone]:flex-none data-[at=end]:not-data-[alone]:border-l data-[at=start]:not-data-[alone]:border-r"
          data-alone={alone ? "" : undefined}
          data-at={split.at}
          style={alone ? undefined : { width: split.drawn }}
        >
          {alone ? null : <ResizeEdge edge={split.edge} />}
          {side}
        </div>
      ) : null}
      {before ? view : null}
    </div>
  );
}
