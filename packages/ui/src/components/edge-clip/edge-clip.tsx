import type { ReactNode } from "react";

export const EDGE_CLIP_LAYOUT = {
  COLUMN: "column",
  BLOCK: "block",
  FILL: "fill",
} as const;

export type EdgeClipLayout = (typeof EDGE_CLIP_LAYOUT)[keyof typeof EDGE_CLIP_LAYOUT];

export const EDGE_CLIP_ELEMENT = {
  DIV: "div",
  SPAN: "span",
} as const;

export type EdgeClipElement = (typeof EDGE_CLIP_ELEMENT)[keyof typeof EDGE_CLIP_ELEMENT];

const CLIP = "ui-edge-clip min-h-0 min-w-0 overflow-clip rounded-inherit";

const LAYOUT_CLASS = {
  [EDGE_CLIP_LAYOUT.COLUMN]: "flex flex-auto flex-col",
  [EDGE_CLIP_LAYOUT.BLOCK]: "block",
  [EDGE_CLIP_LAYOUT.FILL]: "absolute inset-0 flex items-center justify-center",
} as const satisfies Record<EdgeClipLayout, string>;

export function EdgeClip({
  as: Element = EDGE_CLIP_ELEMENT.DIV,
  layout = EDGE_CLIP_LAYOUT.COLUMN,
  children,
}: {
  as?: EdgeClipElement | undefined;
  layout?: EdgeClipLayout | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return <Element className={`${CLIP} ${LAYOUT_CLASS[layout]}`}>{children}</Element>;
}
