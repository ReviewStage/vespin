import { type RowAction, swipesInFull } from "./row-menu-model.js";

export const SWIPE_ACTION_WIDTH = 88;

const FULL_SHARE = 0.5;

export const SWIPE_EDGE = { LEADING: "leading", TRAILING: "trailing" } as const;

export type SwipeEdge = (typeof SWIPE_EDGE)[keyof typeof SWIPE_EDGE];

interface SwipePane {
  readonly width: number;
  readonly open: number;
  readonly full: boolean;
}

export interface SwipePanes {
  readonly leading: SwipePane;
  readonly trailing: SwipePane;
  readonly rest: number;
  readonly snaps: readonly number[];
}

function pane(actions: readonly RowAction[], width: number): SwipePane {
  const open = Math.min(actions.length * SWIPE_ACTION_WIDTH, width);
  const full = swipesInFull(actions);

  return { open, full, width: full ? width : open };
}

export function swipePanes(
  { leading, trailing }: Record<SwipeEdge, readonly RowAction[]>,
  width: number,
): SwipePanes {
  const lead = pane(leading, width);
  const trail = pane(trailing, width);
  const rest = lead.width;

  return {
    leading: lead,
    trailing: trail,
    rest,
    snaps: [...new Set([rest - lead.open, rest, rest + trail.open])],
  };
}

export function swipeShown(panes: SwipePanes, offset: number): SwipeEdge | undefined {
  const moved = Math.round(offset - panes.rest);

  if (moved === 0) return undefined;

  return moved < 0 ? SWIPE_EDGE.LEADING : SWIPE_EDGE.TRAILING;
}

export function swipedInFull(
  panes: SwipePanes,
  offset: number,
  width: number,
): SwipeEdge | undefined {
  const edge = swipeShown(panes, offset);

  if (edge === undefined || !panes[edge].full) return undefined;

  return Math.abs(offset - panes.rest) >= width * FULL_SHARE ? edge : undefined;
}

export function swipeSettlesAt(panes: SwipePanes, offset: number): number | undefined {
  const least = Math.min(...panes.snaps);
  const most = Math.max(...panes.snaps);

  if (offset < least) return least;

  return offset > most ? most : undefined;
}
