// column-width-model.ts -- how wide a split view's list column, an iPad's sidebar among them, stands at the reader's text size: as drawn up to the accessibility sizes, and past them growing with its words, so a head or a row's title wraps between words rather than inside one, while the page beside it keeps a phone's width.

import { ACCESSIBILITY_SCALE } from "./tokens/type.js";

/** A column's widths in points: the narrowest a person drags it to, the width it opens at, and the widest. */
export type ColumnWidth = {
  readonly min: number;
  readonly ideal: number;
  readonly max: number;
};

/**
 * The narrowest the page beside a widened list is left, in points: a
 * phone's width, the narrowest any of the app's pages is laid out for, so
 * the page reads as it reads on an iPhone at the same text size.
 */
const PAGE_ROOM = 375;

/** The points short of `PAGE_ROOM` the page's least width leaves for the columns' dividers and rounding, so a list grown to its room still stands beside the page rather than the system folding it away for a point or two. */
const DIVIDER_SLACK = 15;

/**
 * The least width the split view holds the page at once the list grows, in
 * points: `PAGE_ROOM` less `DIVIDER_SLACK`. Note that where the sidebar, the
 * list and this no longer fit, the system folds the sidebar over the list,
 * as it does in an upright window.
 */
export const PAGE_LEAST_WIDTH = PAGE_ROOM - DIVIDER_SLACK;

/** A screen's or a window's size in points, as React Native's `Dimensions` gives it. */
export type Size = {
  readonly width: number;
  readonly height: number;
};

/**
 * The list column's widths at a text scale (`fontScale`) in a window this
 * wide: `base` up to the accessibility sizes; past them, the width it opens
 * at grows as its words do from the largest standard size, as Apple's own
 * sidebars widen with Dynamic Type, no wider than leaves the page
 * `PAGE_ROOM` in the window, or in the `screen` held upright where one is
 * handed, whichever is narrower, and held there, since a narrower list
 * breaks its words again.
 * A window with no room past `base`'s own width beside such a page, as a
 * half-width iPad window, keeps `base` whole, so its list still stands
 * beside the page rather than past what the window holds.
 * Note that the iPad's root split view hands its screen, so a turn of a
 * full-screen iPad leaves every width as it stands: the widths a turn
 * changed reached the split view only after UIKit had laid the turned
 * window out, and its page kept the width it stood at before, running past
 * the window's edge at AX5 (the iPad audit's ax5-tasks-landscape). The
 * unfolded Duo's SwiftUI split hands none, since its screen held upright
 * leaves no room past `base` beside a phone's page, which would keep its
 * list at `base` at every size.
 */
export function listColumnWidth(
  base: ColumnWidth,
  textScale: number,
  windowWidth: number,
  screen?: Size,
): ColumnWidth {
  const growth = textScale / ACCESSIBILITY_SCALE;
  const upright = screen === undefined ? windowWidth : Math.min(screen.width, screen.height);
  const room = Math.min(windowWidth, upright) - PAGE_ROOM;

  if (growth <= 1 || room <= base.ideal) return base;

  const ideal = Math.min(room, Math.round(base.ideal * growth));

  return { min: ideal, ideal, max: Math.max(ideal, Math.min(room, base.max * growth)) };
}
