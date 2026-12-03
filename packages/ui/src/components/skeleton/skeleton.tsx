import type { ReactNode } from "react";
import { cssCustomProperties } from "../../css.js";
import { SkeletonBlock } from "../../shadcn/skeleton.js";
import { useSettled } from "../spinner/settle-wait.js";

/**
 * skeleton.tsx -- the loading placeholder: quiet blocks in the shape of what is on its way.
 *
 * A line stands one line of words in whatever type it is set in, so a
 * caller shapes a heading or a row by the type it puts the block in rather
 * than by sizes of its own, and only its width is the caller's. A control
 * stands one control's box, a circle a person's mark at the control's
 * glyph, and a block the whole box its container gives it, so a plot's
 * stand-in takes its size from the room the plot will stand in. Every block
 * breathes on one opacity loop, in step so a wait reads as one object, in
 * the strong fill, and holds still with every other endless loop on
 * `--ui-loop-motion` under reduced motion and a capture run. The blocks are
 * decoration: the region around them says what is being read, to a
 * reader and to nobody else.
 *
 * Only a component named `*Skeleton` draws these, through the components
 * the loaded surface draws with, so the blocks stand in the surface's own
 * boxes rather than a copy of them (`vespin/skeleton-through-components`,
 * root AGENTS.md's Layout). A block is shadcn/ui's skeleton
 * (`../../shadcn/skeleton.tsx`) drawn in Tailwind utilities over the theme,
 * each shape's box picked here; its breath alone is a rule of its own
 * (`skeleton.css`).
 */

/**
 * The shapes a placeholder stands in: a line of words, a control, a person's
 * circle, or a block that fills the box its container gives it, a plot's or
 * a card's, so the container sets its size.
 */
export const SKELETON_KIND = {
  LINE: "line",
  CONTROL: "control",
  CIRCLE: "circle",
  BLOCK: "block",
} as const;

export type SkeletonKind = (typeof SKELETON_KIND)[keyof typeof SKELETON_KIND];

/**
 * Each shape's box: a line the words' height centered in their line, so a
 * column of blocks sits where the lines will, as wide as the share it is
 * given; a control's box; a circle as wide as it is given, a control's
 * height where it is not; or the whole box its container gives it.
 */
const KIND_CLASS: Record<SkeletonKind, string> = {
  [SKELETON_KIND.LINE]:
    "ui-skeleton w-[var(--ui-skeleton-width,100%)] h-skeleton-line my-skeleton-line-gap rounded-skeleton",
  [SKELETON_KIND.CONTROL]:
    "ui-skeleton w-[var(--ui-skeleton-width,100%)] h-control rounded-control",
  [SKELETON_KIND.CIRCLE]:
    "ui-skeleton w-[var(--ui-skeleton-width,var(--spacing-control))] aspect-square rounded-full",
  [SKELETON_KIND.BLOCK]: "ui-skeleton size-full rounded-control",
};

/** A block's shape and width, the width a share of its line or a length. */
interface SkeletonProps {
  kind?: SkeletonKind | undefined;
  /** How wide it stands, as a share of its line ("60%") or a length; the whole line where none is given. A block takes its container's width instead. */
  width?: string | undefined;
}

/** One block of `kind`, as wide as the share of its line given, or the whole line. */
export function Skeleton({ kind = SKELETON_KIND.LINE, width }: SkeletonProps): React.JSX.Element {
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

/**
 * Blocks standing for something still being read, which `label` names to a
 * reader. A wait that is a draw rather than a read, a kept file's lines or a
 * page's frame, which most often lands at once, says `delay`: its blocks show
 * only once it has stood the settle delay a ring waits (`useSettled`), so a
 * draw that lands at once never flashes them over what was kept.
 */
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

  return (
    <div className="ui-skeleton-region" role="status" aria-busy="true">
      <span className="ui-visually-hidden">{label}</span>
      {delay && !settled ? null : children}
    </div>
  );
}
