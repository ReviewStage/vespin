import { type RowSwipe, swipesInFull } from "./row-menu-model.js";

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

interface SwipeRelease {
  readonly from: number;
  readonly offset: number;
  readonly velocity: number;
}

function pane(actions: readonly RowSwipe[], width: number): SwipePane {
  const open = Math.min(actions.length * SWIPE_ACTION_WIDTH, width);
  const full = swipesInFull(actions) && open < width;

  return { open, full, width: full ? width : open };
}

export function swipePanes(
  { leading, trailing }: Record<SwipeEdge, readonly RowSwipe[]>,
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
  const { open } = panes[edge];
  const half = width * FULL_SHARE;
  const reach = open < half ? half : (open + width) / 2;

  return Math.abs(offset - panes.rest) >= reach ? edge : undefined;
}

function stillDragSettlesAt(
  { snaps }: SwipePanes,
  from: number,
  offset: number,
): number | undefined {
  const start = snaps.reduce((near, snap) =>
    Math.abs(snap - from) < Math.abs(near - from) ? snap : near,
  );

  const moved = offset - start;

  if ((offset - from) * moved < 0) return undefined;
  const ahead = snaps.filter((snap) => (snap - start) * moved > 0);

  if (ahead.length === 0) return undefined;
  const next = moved > 0 ? Math.min(...ahead) : Math.max(...ahead);
  const half = Math.abs(next - start) / 2;
  const past = Math.abs(moved);

  return past >= SWIPE_ACTION_WIDTH && past < half ? next : undefined;
}

export function swipeSettlesAt(
  panes: SwipePanes,
  { from, offset, velocity }: SwipeRelease,
): number | undefined {
  const least = Math.min(...panes.snaps);
  const most = Math.max(...panes.snaps);

  if (offset < least) return least;

  if (offset > most) return most;

  return velocity === 0 ? stillDragSettlesAt(panes, from, offset) : undefined;
}
