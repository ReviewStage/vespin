import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import type { ReactNode } from "react";
import { cssCustomProperties } from "../../css.js";
import { SkeletonBlock } from "../../shadcn/skeleton.js";
import { usePlaceholderDrawn } from "../placeholder-scope/placeholder-scope.js";
import { useSettled } from "../spinner/settle-wait.js";

export const SKELETON_KIND = {
  LINE: "line",
  CONTROL: "control",
  CIRCLE: "circle",
  BLOCK: "block",
} as const;

export type SkeletonKind = (typeof SKELETON_KIND)[keyof typeof SKELETON_KIND];

const KIND_CLASS: Record<SkeletonKind, string> = {
  [SKELETON_KIND.LINE]:
    "ui-skeleton w-[var(--ui-skeleton-width,100%)] h-skeleton-line my-skeleton-line-gap rounded-skeleton",
  [SKELETON_KIND.CONTROL]:
    "ui-skeleton w-[var(--ui-skeleton-width,100%)] h-control rounded-control",
  [SKELETON_KIND.CIRCLE]:
    "ui-skeleton w-[var(--ui-skeleton-width,var(--spacing-control))] aspect-square rounded-full",
  [SKELETON_KIND.BLOCK]: "ui-skeleton size-full rounded-control",
};

interface SkeletonProps {
  kind?: SkeletonKind | undefined;
  width?: string | undefined;
}

export function Skeleton({ kind = SKELETON_KIND.LINE, width }: SkeletonProps): React.JSX.Element {
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SKELETON, true);

  return (
    <SkeletonBlock
      className={KIND_CLASS[kind]}
      data-kind={kind}
      style={
        width === undefined ? undefined : cssCustomProperties({ "--ui-skeleton-width": width })
      }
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
