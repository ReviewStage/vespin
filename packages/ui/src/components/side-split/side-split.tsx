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
}

export interface SideSplitOptions {
  open: boolean;
  width: number;
  bounds: SideSplitBounds;
  mainMin: number;
  label: string;
  onResize: (width: number) => void;
}

const PANE = "ui-side-split-pane";

export interface SideSplitHandle {
  readonly ref: (element: HTMLElement | null) => (() => void) | undefined;
  readonly open: boolean;
  readonly alone: boolean;
  readonly sideHeld: boolean;
  readonly drawn: number;
  readonly edge: ResizeEdgeHandle;
}

export function useSideSplit(options: SideSplitOptions): SideSplitHandle {
  const { open, width, bounds, mainMin, label, onResize } = options;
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

  const edge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.LEFT,
    width,
    bounds,
    reserve: () => mainMin,
    label,
    onResize,
  });

  const alone = open && room > 0 && room < mainMin + bounds.MIN;
  const drawn = room > 0 ? Math.max(bounds.MIN, Math.min(width, room - mainMin)) : width;

  return { ref, open, alone, sideHeld: alone || (open && held), drawn, edge };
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

  return (
    <div
      ref={split.ref}
      className="ui-side-split relative flex min-h-0 min-w-0 flex-1 [&>[hidden]]:hidden"
      data-alone={alone ? "" : undefined}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" hidden={alone}>
        {main}
      </div>
      {split.open ? (
        <div
          className="ui-side-split-pane relative flex min-h-0 min-w-0 flex-col border-border data-[alone]:flex-1 not-data-[alone]:flex-none not-data-[alone]:border-l"
          data-alone={alone ? "" : undefined}
          style={alone ? undefined : { width: split.drawn }}
        >
          {alone ? null : <ResizeEdge edge={split.edge} />}
          {side}
        </div>
      ) : null}
    </div>
  );
}
