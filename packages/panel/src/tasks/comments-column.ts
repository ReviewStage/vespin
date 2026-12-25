import { RESIZE_EDGE_SIDE, type ResizeEdgeHandle, useResizeEdge } from "@repo/ui";
import { Schema } from "effect";
import { useState } from "react";
import { usePhoneRoom } from "../stage-room.js";
import { keptFlag, keptKey, useKept } from "../use-kept.js";

export const COMMENTS_COLUMN = {
  PAGE: keptKey("app.pageCommentsColumnOpen", keptFlag),
  MEDIA: keptKey("app.mediaCommentsColumnOpen", keptFlag),
} as const;

const storedWidth = Schema.fromJsonString(Schema.Finite);

export const COMMENTS_WIDTH = {
  PAGE: keptKey("app.pageCommentsWidth", storedWidth),
  MEDIA: keptKey("app.mediaCommentsWidth", storedWidth),
} as const;

type CommentsWidthKey = (typeof COMMENTS_WIDTH)[keyof typeof COMMENTS_WIDTH];

const WIDTH_BOUNDS = {
  MIN: 280,
  MAX: 560,
  DEFAULT: 320,
} as const;

const COMMENTS_SHARE = 0.5;

function clampWidth(width: number): number {
  return Math.min(WIDTH_BOUNDS.MAX, Math.max(WIDTH_BOUNDS.MIN, Math.round(width)));
}

export type CommentsColumnKey = (typeof COMMENTS_COLUMN)[keyof typeof COMMENTS_COLUMN];

export function useCommentsColumn(
  key: CommentsColumnKey,
  asked = false,
): readonly [boolean, (change: (was: boolean) => boolean) => void] {
  const phone = usePhoneRoom();
  const [kept, keep] = useKept(key, false);
  const [shown, setShown] = useState<boolean | undefined>(asked ? true : undefined);
  const open = shown ?? (phone ? false : kept);

  const change = (changed: (was: boolean) => boolean) => {
    const next = changed(open);

    if (phone) {
      setShown(next);

      return;
    }

    keep(next);
    setShown(undefined);
  };

  return [open, change];
}

interface CommentsEdge {
  readonly width: number;
  readonly edge: ResizeEdgeHandle;
}

export function useCommentsEdge(
  key: CommentsWidthKey,
  onToggleCollapsed: () => void,
): CommentsEdge {
  const [kept, keep] = useKept(key, WIDTH_BOUNDS.DEFAULT);
  const width = clampWidth(kept);

  const edge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.LEFT,
    width,
    bounds: WIDTH_BOUNDS,
    reserve: (row) => row.getBoundingClientRect().width * (1 - COMMENTS_SHARE),
    label: "Resize comments",
    onResize: (asked) => keep(clampWidth(asked)),
    onToggleCollapsed,
  });

  return { width, edge };
}
