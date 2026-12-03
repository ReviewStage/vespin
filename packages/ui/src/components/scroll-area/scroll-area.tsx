import type { ComponentPropsWithRef, ReactNode } from "react";
import { ScrollArea as ShadcnScrollArea } from "../../shadcn/scroll-area.js";

/**
 * scroll-area.tsx -- the one box that scrolls: a pane's body, a list's column, a page under its bar, each scrolling the axis it names and no other.
 *
 * A screen gets its scrolling here rather than from an `overflow` of its
 * own, because a scroller written by hand scrolls sideways too unless it
 * says otherwise. The area owns:
 *
 * - its axis (`axis`): up and down by default, with nothing scrolling
 *   sideways; sideways alone; or both;
 * - its overscroll (`overscroll`): held inside it by default, so a swipe
 *   that reaches its end never scrolls the page or the pane around it; or
 *   handed on, for a short box inside something that scrolls (a tool
 *   call's block in a transcript, a grid on a page), so a swipe past its
 *   end, or up and down over a box that scrolls only sideways, moves what
 *   is around it as it would if the box were not there;
 * - how it fills the room its parent gives it (`size`): the rest of a flex
 *   column; as tall as what it holds, shrinking to the room where that
 *   runs short; or as tall as what it holds up to about six one-line rows
 *   of a list, the next one cut by the edge so it reads as more; and
 * - its gutter (`gutter`): where the system draws a scroll bar that takes
 *   room, a stable gutter keeps that room while nothing scrolls yet, so what
 *   the area holds does not shift sideways the moment it first overflows.
 *
 * Note that it draws no padding and no inner layout of its own: the caller's
 * goes on one element of its own inside the area, as Radix's and shadcn's
 * do, so the scroll bar stays at the area's edge rather than standing in
 * from it by the caller's inset. It takes no class or style; the rest of a
 * div's attributes pass through (a ref, an id, a role and its names, a tab
 * index, key and scroll handlers, `data-*`), so a caller's scroll logic and
 * its accessibility reach the scroller itself.
 *
 * It is drawn by shadcn/ui's scroll area (`../../shadcn/scroll-area.tsx`),
 * kept to the one native scroller, so the system's scroll bar and momentum
 * are what it scrolls with; its size, overscroll, and gutter are utilities,
 * and its axis stays in `scroll-area.css`.
 */

/** The axes an area scrolls: up and down, with nothing sideways; sideways alone; or both. */
export const SCROLL_AXIS = {
  VERTICAL: "vertical",
  HORIZONTAL: "horizontal",
  BOTH: "both",
} as const;

export type ScrollAxis = (typeof SCROLL_AXIS)[keyof typeof SCROLL_AXIS];

/**
 * How an area fills the room its parent gives it: all of it, the rest of a
 * flex column or row, or the whole of a box; as tall as what it holds,
 * shrinking to the room where that runs short; or as tall as what it holds
 * up to six and a half one-line rows (a compact `ChoiceList`'s, a menu's),
 * for a list inside a surface that hugs its content rather than filling a
 * pane.
 */
export const SCROLL_SIZE = {
  FILL: "fill",
  CONTENT: "content",
  ROWS: "rows",
} as const;

export type ScrollSize = (typeof SCROLL_SIZE)[keyof typeof SCROLL_SIZE];

/**
 * What a swipe that reaches the area's end does: stops there, or carries on
 * into whatever scrolls around the area, as it does past a box that does
 * not scroll.
 */
export const SCROLL_OVERSCROLL = {
  CONTAIN: "contain",
  CHAIN: "chain",
} as const;

export type ScrollOverscroll = (typeof SCROLL_OVERSCROLL)[keyof typeof SCROLL_OVERSCROLL];

/** Whether the room a scroll bar takes is kept while nothing scrolls: only once it does, or always. */
export const SCROLL_GUTTER = {
  AUTO: "auto",
  STABLE: "stable",
} as const;

export type ScrollGutter = (typeof SCROLL_GUTTER)[keyof typeof SCROLL_GUTTER];

export type ScrollAreaProps = {
  /** The axis it scrolls; up and down where none is named. */
  axis?: ScrollAxis | undefined;
  /** How it fills its parent's room; all of it where none is named. */
  size?: ScrollSize | undefined;
  /** Whether the scroll bar's room is kept while nothing scrolls; only once it does where none is named. */
  gutter?: ScrollGutter | undefined;
  /** What a swipe past its end does; stops there where none is named. */
  overscroll?: ScrollOverscroll | undefined;
  /** The caller's one element, which holds its padding and its layout. */
  children: ReactNode;
} & Omit<
  ComponentPropsWithRef<"div">,
  "className" | "style" | "children" | "dangerouslySetInnerHTML"
>;

/**
 * Filling, it takes the rest of a flex column or row, and the whole of a box
 * or a grid cell that is no flex container; note that its basis is a
 * percentage, so in a column of no fixed height, where that resolves to what
 * it holds, it stands as tall as that rather than collapsing. As tall as
 * what it holds, it gives way where its parent runs short of room, a flex
 * column's or a box's, and scrolls the rest.
 */
const SIZE_CLASS = {
  [SCROLL_SIZE.FILL]: "flex-1 block-full",
  [SCROLL_SIZE.CONTENT]: "flex-initial max-block-full",
  [SCROLL_SIZE.ROWS]: "flex-initial max-h-scroll-rows",
} as const satisfies Record<ScrollSize, string>;

/**
 * Held, a swipe that reaches an end stops there. Handed on, the browser's
 * own chaining is left alone; note that a contained axis an area does not
 * scroll still swallows a swipe along it, which is why a short box inside a
 * scroller hands on.
 */
const OVERSCROLL_CLASS = {
  [SCROLL_OVERSCROLL.CONTAIN]: "overscroll-contain",
  [SCROLL_OVERSCROLL.CHAIN]: "",
} as const satisfies Record<ScrollOverscroll, string>;

const GUTTER_CLASS = {
  [SCROLL_GUTTER.AUTO]: "",
  [SCROLL_GUTTER.STABLE]: "scrollbar-gutter-stable",
} as const satisfies Record<ScrollGutter, string>;

/** A box scrolling `axis`, filling its parent's room as `size` says, a swipe past its end stopping or handed on as `overscroll` says. */
export function ScrollArea({
  axis = SCROLL_AXIS.VERTICAL,
  size = SCROLL_SIZE.FILL,
  gutter = SCROLL_GUTTER.AUTO,
  overscroll = SCROLL_OVERSCROLL.CONTAIN,
  children,
  ...div
}: ScrollAreaProps): React.JSX.Element {
  return (
    <ShadcnScrollArea
      {...div}
      className={`ui-scroll-area ${SIZE_CLASS[size]} ${OVERSCROLL_CLASS[overscroll]} ${GUTTER_CLASS[gutter]}`}
      data-axis={axis}
      data-size={size}
      data-gutter={gutter}
      data-overscroll={overscroll}
    >
      {children}
    </ShadcnScrollArea>
  );
}
