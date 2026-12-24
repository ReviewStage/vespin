import { type ComponentPropsWithRef, type ReactNode, useRef } from "react";
import { ScrollBar, ScrollArea as ShadcnScrollArea } from "../../shadcn/scroll-area.js";
import { BAR_AXIS, type BarAxis, useOverlayBars } from "./use-overlay-bars.js";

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

export const SCROLL_FADE = {
  NONE: "none",
  EDGES: "edges",
} as const;

export type ScrollFade = (typeof SCROLL_FADE)[keyof typeof SCROLL_FADE];

export type ScrollAreaProps = {
  axis?: ScrollAxis | undefined;
  size?: ScrollSize | undefined;
  gutter?: ScrollGutter | undefined;
  overscroll?: ScrollOverscroll | undefined;
  fade?: ScrollFade | undefined;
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

const VIEW_CLASS = {
  [SCROLL_SIZE.FILL]: "flex-1",
  [SCROLL_SIZE.CONTENT]: "flex-initial",
  [SCROLL_SIZE.ROWS]: "flex-initial",
} as const satisfies Record<ScrollSize, string>;

const AXIS_BARS = {
  [SCROLL_AXIS.VERTICAL]: [BAR_AXIS.VERTICAL],
  [SCROLL_AXIS.HORIZONTAL]: [BAR_AXIS.HORIZONTAL],
  [SCROLL_AXIS.BOTH]: [BAR_AXIS.VERTICAL, BAR_AXIS.HORIZONTAL],
} as const satisfies Record<ScrollAxis, readonly BarAxis[]>;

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
  fade = SCROLL_FADE.NONE,
  children,
  ...div
}: ScrollAreaProps): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  useOverlayBars(frame);

  return (
    <div
      ref={frame}
      className={`ui-scroll-frame relative box-border flex min-h-0 min-w-0 flex-col ${SIZE_CLASS[size]}`}
      data-axis={axis}
      data-fade={fade}
    >
      <ShadcnScrollArea
        {...div}
        className={`ui-scroll-area isolate ${VIEW_CLASS[size]} ${OVERSCROLL_CLASS[overscroll]} ${GUTTER_CLASS[gutter]}`}
        data-axis={axis}
        data-size={size}
        data-gutter={gutter}
        data-overscroll={overscroll}
      >
        {children}
      </ShadcnScrollArea>
      {AXIS_BARS[axis].map((bar) => (
        <ScrollBar key={bar} className="ui-scroll-bar" data-axis={bar} />
      ))}
    </div>
  );
}
