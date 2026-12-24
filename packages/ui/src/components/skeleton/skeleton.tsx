import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import type { CSSProperties, ReactNode } from "react";
import { usePlaceholderDrawn } from "../placeholder-scope/placeholder-scope.js";
import { useSettled } from "../spinner/settle-wait.js";

export const SKELETON_KIND = {
  LINE: "line",
  CONTROL: "control",
  CIRCLE: "circle",
  BLOCK: "block",
} as const;

export type SkeletonKind = (typeof SKELETON_KIND)[keyof typeof SKELETON_KIND];

const KIND_STYLE: Record<SkeletonKind, CSSProperties> = {
  [SKELETON_KIND.LINE]: { width: "100%" },
  [SKELETON_KIND.CONTROL]: {
    width: "100%",
    height: "var(--ui-control-height)",
    borderRadius: "var(--ui-control-radius)",
  },
  [SKELETON_KIND.CIRCLE]: {
    width: "var(--ui-control-height)",
    aspectRatio: 1,
    height: "auto",
    borderRadius: "50%",
  },
  [SKELETON_KIND.BLOCK]: { width: "100%", height: "100%" },
};

interface SkeletonProps {
  kind?: SkeletonKind | undefined;
  width?: string | undefined;
}

export function Skeleton({ kind = SKELETON_KIND.LINE, width }: SkeletonProps): React.JSX.Element {
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SKELETON, true);

  const base = KIND_STYLE[kind];

  if (kind === SKELETON_KIND.LINE) {
    return (
      <span className="ui-skeleton-line" style={{ width: width ?? base.width }} aria-hidden="true">
        <span className="ui-skeleton" data-kind={kind} />
      </span>
    );
  }

  return (
    <span
      className="ui-skeleton"
      data-kind={kind}
      style={{ ...base, width: width ?? base.width }}
      aria-hidden="true"
    />
  );
}

export function SkeletonRegion({
  label,
  delay = false,
  children,
}: {
  label: string;
  delay?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const settled = useSettled(delay);
  const drawn = !delay || settled;
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SKELETON, drawn && children != null);

  return (
    <div className="ui-skeleton-region" role="status" aria-busy="true">
      <span className="ui-visually-hidden">{label}</span>
      {drawn ? children : null}
    </div>
  );
}
