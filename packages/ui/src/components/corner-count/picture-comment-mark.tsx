import type { MouseEvent } from "react";
import { CommentsIcon } from "../../icons/lucide-glyphs.js";
import { cappedCount } from "../count-figure/count-figure.js";

function openCommentsLabel(count: number): string {
  return count === 1 ? "1 open comment" : `${count} open comments`;
}

function markLabel(count: number, unread: boolean): string {
  return unread ? `${openCommentsLabel(count)}, unread` : openCommentsLabel(count);
}

const UNREAD_DOT =
  "ui-picture-comment-unread pointer-events-none absolute -right-ui-4 size-corner-badge-glyph rounded-disc border-2 border-ground bg-accent-ink";

export const PICTURE_COMMENT_MARK_PLACE = {
  CORNER: "corner",
  EDGE: "edge",
  OVERHANG: "overhang",
  INLINE: "inline",
} as const;

export type PictureCommentMarkPlace =
  (typeof PICTURE_COMMENT_MARK_PLACE)[keyof typeof PICTURE_COMMENT_MARK_PLACE];

const MARK_PLACE_CLASS = {
  [PICTURE_COMMENT_MARK_PLACE.CORNER]: "absolute top-ui-6 right-ui-6",
  [PICTURE_COMMENT_MARK_PLACE.EDGE]: "absolute -top-ui-8 -right-ui-8",
  [PICTURE_COMMENT_MARK_PLACE.OVERHANG]: "relative -top-ui-8 -ms-ui-8 shrink-0 self-start",
  [PICTURE_COMMENT_MARK_PLACE.INLINE]: "relative ms-ui-4 shrink-0 self-center",
} as const satisfies Record<PictureCommentMarkPlace, string>;

const UNREAD_DOT_TOP = {
  [PICTURE_COMMENT_MARK_PLACE.CORNER]: "-top-ui-4",
  [PICTURE_COMMENT_MARK_PLACE.EDGE]: "-top-ui-4",
  [PICTURE_COMMENT_MARK_PLACE.OVERHANG]: "-top-ui-4",
  [PICTURE_COMMENT_MARK_PLACE.INLINE]: "top-0",
} as const satisfies Record<PictureCommentMarkPlace, string>;

const MARK =
  "ui-picture-comment-mark inline-flex whitespace-nowrap items-center gap-ui-4 rounded-ui-full border border-border-strong bg-ground px-ui-6 font-emphasis text-caption-inline text-foreground tabular-nums [&>svg]:size-caption-glyph";

const MARK_PRESS =
  "m-0 cursor-press py-0 transition-[background-color] duration-(--ui-duration-hover) ease-motion-exit hover:not-active:bg-well active:bg-fill-pressed pointer-coarse:before:absolute pointer-coarse:before:top-1/2 pointer-coarse:before:left-1/2 pointer-coarse:before:size-touch pointer-coarse:before:[transform:translate(-50%,-50%)] pointer-coarse:before:content-['']";

export function PictureCommentMark({
  count,
  unread = false,
  place = PICTURE_COMMENT_MARK_PLACE.CORNER,
  onPress,
}: {
  count: number;
  unread?: boolean | undefined;
  place?: PictureCommentMarkPlace | undefined;
  onPress?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
}): React.JSX.Element | null {
  if (count <= 0) return null;

  const mark = `${MARK} ${MARK_PLACE_CLASS[place]}`;

  const words = (
    <>
      <CommentsIcon aria-hidden="true" />
      <span aria-hidden="true">{cappedCount(count)}</span>
      <span className="sr-only">{markLabel(count, unread)}</span>
      {unread ? (
        <span className={`${UNREAD_DOT} ${UNREAD_DOT_TOP[place]}`} aria-hidden="true" />
      ) : null}
    </>
  );

  if (onPress === undefined) {
    return (
      <span className={`${mark} pointer-events-none`} data-place={place}>
        {words}
      </span>
    );
  }

  return (
    <button type="button" className={`${mark} ${MARK_PRESS}`} data-place={place} onClick={onPress}>
      {words}
    </button>
  );
}
