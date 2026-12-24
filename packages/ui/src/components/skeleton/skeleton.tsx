import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import type { AnimationEvent, ReactNode } from "react";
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
  [SKELETON_KIND.LINE]: "ui-skeleton w-full h-skeleton-line rounded-skeleton",
  [SKELETON_KIND.CONTROL]:
    "ui-skeleton w-[var(--ui-skeleton-width,100%)] h-control rounded-control",
  [SKELETON_KIND.CIRCLE]:
    "ui-skeleton w-[var(--ui-skeleton-width,var(--spacing-control))] aspect-square rounded-full",
  [SKELETON_KIND.BLOCK]: "ui-skeleton size-full rounded-skeleton",
};

interface SkeletonProps {
  kind?: SkeletonKind | undefined;
  width?: string | undefined;
}

const SWEEP_TRAVEL_IN_WINDOWS = 1.5;
const SWEEP_SLANT = Math.tan((10 * Math.PI) / 180);

function alignSweepToWindow({ currentTarget }: AnimationEvent<HTMLElement>): void {
  const { left, top } = currentTarget.getBoundingClientRect();
  const reach = left + top * SWEEP_SLANT;
  const turnsLate = reach / (window.innerWidth * SWEEP_TRAVEL_IN_WINDOWS) - 1;

  for (const sweep of currentTarget.getAnimations({ subtree: true })) {
    sweep.startTime = turnsLate * Number(sweep.effect?.getTiming().duration);
  }
}

export function Skeleton({ kind = SKELETON_KIND.LINE, width }: SkeletonProps): React.JSX.Element {
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SKELETON, true);

  const sized =
    width === undefined ? undefined : cssCustomProperties({ "--ui-skeleton-width": width });

  const block = (
    <SkeletonBlock
      className={KIND_CLASS[kind]}
      data-kind={kind}
      style={kind === SKELETON_KIND.LINE ? undefined : sized}
      onAnimationStart={alignSweepToWindow}
      aria-hidden="true"
    />
  );

  if (kind !== SKELETON_KIND.LINE) return block;

  return (
    <span className="ui-skeleton-line" style={sized} aria-hidden="true">
      {block}
    </span>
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
