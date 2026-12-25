import type { MouseEvent, ReactNode } from "react";
import { cappedCount } from "../count-figure/count-figure.js";
import {
  PICTURE_COMMENT_MARK_PLACE,
  PictureCommentMark,
  type PictureCommentMarkPlace,
} from "./picture-comment-mark.js";

export { PICTURE_COMMENT_MARK_PLACE, type PictureCommentMarkPlace };

export const CORNER_DOT_TONE = {
  ACCENT: "accent",
  ATTENTION: "attention",
} as const;

export type CornerDotTone = (typeof CORNER_DOT_TONE)[keyof typeof CORNER_DOT_TONE];

export const CORNER_DOT_PLACE = {
  INSIDE: "inside",
  CUTOUT: "cutout",
} as const;

export type CornerDotPlace = (typeof CORNER_DOT_PLACE)[keyof typeof CORNER_DOT_PLACE];

const CORNER_DOT_PLACE_CLASS = {
  [CORNER_DOT_PLACE.INSIDE]: "top-ui-4 right-ui-4 size-corner-dot",
  [CORNER_DOT_PLACE.CUTOUT]: "top-0 right-0 size-corner-dot-cutout",
} as const satisfies Record<CornerDotPlace, string>;

const CORNER_DOT_INK = {
  [CORNER_DOT_TONE.ACCENT]: "bg-accent-ink",
  [CORNER_DOT_TONE.ATTENTION]: "bg-attention",
} as const satisfies Record<CornerDotTone, string>;

export const CORNER_COUNT_PLACE = {
  CORNER: "corner",
  INLINE: "inline",
} as const;

export type CornerCountPlace = (typeof CORNER_COUNT_PLACE)[keyof typeof CORNER_COUNT_PLACE];

export function CornerCount({
  count,
  place = CORNER_COUNT_PLACE.CORNER,
  children,
}: {
  count: number;
  place?: CornerCountPlace | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-corner-count" data-place={place}>
      {children}
      {count > 0 ? (
        <span className="ui-corner-count-mark" aria-hidden="true">
          {cappedCount(count)}
        </span>
      ) : null}
    </span>
  );
}

export function CornerDot({
  shown,
  tone = CORNER_DOT_TONE.ACCENT,
  place = CORNER_DOT_PLACE.INSIDE,
  children,
}: {
  shown: boolean;
  tone?: CornerDotTone | undefined;
  place?: CornerDotPlace | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className="ui-corner-dot relative inline-flex"
      data-dot={shown ? "true" : undefined}
      data-place={place}
    >
      {children}
      {shown ? (
        <span
          className={`ui-corner-dot-mark pointer-events-none absolute ${CORNER_DOT_PLACE_CLASS[place]} rounded-disc ${CORNER_DOT_INK[tone]}`}
          aria-hidden="true"
        />
      ) : null}
    </span>
  );
}

export function CornerBadge({
  mark,
  children,
}: {
  mark: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-corner-badge relative inline-flex min-w-0">
      {children}
      <span
        className="ui-corner-badge-mark pointer-events-none absolute -top-ui-6 -right-ui-6 inline-grid size-corner-badge place-items-center rounded-disc border border-border-strong bg-ground text-muted-foreground [&>svg]:size-corner-badge-glyph"
        aria-hidden="true"
      >
        {mark}
      </span>
    </span>
  );
}

export function PictureCommentCount({
  count,
  unread,
  place,
  onPress,
  children,
}: {
  count: number;
  unread?: boolean | undefined;
  place?: PictureCommentMarkPlace | undefined;
  onPress?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const align = place === PICTURE_COMMENT_MARK_PLACE.OVERHANG ? "" : " align-top";

  return (
    <span className={`ui-picture-comment-count relative inline-flex max-w-full${align}`}>
      {children}
      <PictureCommentMark count={count} unread={unread} place={place} onPress={onPress} />
    </span>
  );
}
