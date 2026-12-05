import type { ComponentPropsWithRef, ReactNode } from "react";
import { ScrollArea as ShadcnScrollArea } from "../../shadcn/scroll-area.js";

export const SCROLL_AXIS = {
  VERTICAL: "vertical",
  HORIZONTAL: "horizontal",
  BOTH: "both",
} as const;

export type ScrollAxis = (typeof SCROLL_AXIS)[keyof typeof SCROLL_AXIS];

export const SCROLL_SIZE = {
  FILL: "fill",
  CONTENT: "content",
  ROWS: "rows",
} as const;

export type ScrollSize = (typeof SCROLL_SIZE)[keyof typeof SCROLL_SIZE];

export const SCROLL_OVERSCROLL = {
  CONTAIN: "contain",
  CHAIN: "chain",
} as const;

export type ScrollOverscroll = (typeof SCROLL_OVERSCROLL)[keyof typeof SCROLL_OVERSCROLL];

export const SCROLL_GUTTER = {
  AUTO: "auto",
  STABLE: "stable",
} as const;

export type ScrollGutter = (typeof SCROLL_GUTTER)[keyof typeof SCROLL_GUTTER];

export type ScrollAreaProps = {
  axis?: ScrollAxis | undefined;
  size?: ScrollSize | undefined;
  gutter?: ScrollGutter | undefined;
  overscroll?: ScrollOverscroll | undefined;
  children: ReactNode;
} & Omit<
  ComponentPropsWithRef<"div">,
  "className" | "style" | "children" | "dangerouslySetInnerHTML"
>;

const SIZE_CLASS = {
  [SCROLL_SIZE.FILL]: "flex-1 block-full",
  [SCROLL_SIZE.CONTENT]: "flex-initial max-block-full",
  [SCROLL_SIZE.ROWS]: "flex-initial max-h-scroll-rows",
} as const satisfies Record<ScrollSize, string>;

const OVERSCROLL_CLASS = {
  [SCROLL_OVERSCROLL.CONTAIN]: "overscroll-contain",
  [SCROLL_OVERSCROLL.CHAIN]: "",
} as const satisfies Record<ScrollOverscroll, string>;

const GUTTER_CLASS = {
  [SCROLL_GUTTER.AUTO]: "",
  [SCROLL_GUTTER.STABLE]: "scrollbar-gutter-stable",
} as const satisfies Record<ScrollGutter, string>;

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
