import type { ReactNode } from "react";
import { PencilLineIcon } from "../../icons/icons.js";
import { drawsSomething } from "../../said.js";
import type { AnchorBox } from "../../shadcn/hover-card.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar } from "../avatar/avatar.js";
import { Tooltip } from "../tooltip/hint.js";
import type { CommentAuthor } from "./comment.js";

export const COMMENT_PIN_STANDS = {
  BESIDE: "beside",
  INSIDE: "inside",
} as const;

export type CommentPinStands = (typeof COMMENT_PIN_STANDS)[keyof typeof COMMENT_PIN_STANDS];

export const COMMENT_PIN_LOOK = {
  POSTED: "posted",
  HELD: "held",
  DRAFT: "draft",
} as const;

export type CommentPinLook = (typeof COMMENT_PIN_LOOK)[keyof typeof COMMENT_PIN_LOOK];

const EDGE = {
  [COMMENT_PIN_LOOK.POSTED]: "border-border",
  [COMMENT_PIN_LOOK.HELD]: "border-dashed border-accent-fill",
  [COMMENT_PIN_LOOK.DRAFT]: "border-dashed border-border-strong",
} as const satisfies Record<CommentPinLook, string>;

const POINT = {
  [COMMENT_PIN_STANDS.BESIDE]: "rounded-tr-none",
  [COMMENT_PIN_STANDS.INSIDE]: "rounded-tl-none",
} as const satisfies Record<CommentPinStands, string>;

const UNREAD_CORNER = {
  [COMMENT_PIN_STANDS.BESIDE]: "-left-ui-2",
  [COMMENT_PIN_STANDS.INSIDE]: "-right-ui-2",
} as const satisfies Record<CommentPinStands, string>;

type PinFace =
  | {
      author: CommentAuthor;
      count: number;
      look?: Exclude<CommentPinLook, typeof COMMENT_PIN_LOOK.DRAFT> | undefined;
    }
  | { look: typeof COMMENT_PIN_LOOK.DRAFT };

function PinFaceOf({ face }: { face: PinFace }): React.JSX.Element {
  if (face.look === COMMENT_PIN_LOOK.DRAFT) {
    return (
      <span className="inline-flex size-avatar-inline items-center justify-center text-muted-foreground [&>svg]:size-full">
        <PencilLineIcon aria-hidden="true" />
      </span>
    );
  }

  const { author, count } = face;
  const glyph = drawsSomething(author.glyph) ? author.glyph : undefined;

  return (
    <>
      <Avatar
        name={author.name}
        {...(author.id === undefined ? {} : { id: author.id })}
        src={author.picture}
        outline={author.outline ?? AVATAR_OUTLINE.CIRCLE}
        glyph={glyph}
        tiled={glyph !== undefined}
        size={AVATAR_SIZE.INLINE}
        decorative
      />
      {count > 1 ? (
        <span className="ui-comment-pin-count pe-ui-2 tabular-nums" aria-hidden="true">
          {count}
        </span>
      ) : null}
    </>
  );
}

export function CommentPin({
  label,
  preview,
  open,
  stands = COMMENT_PIN_STANDS.BESIDE,
  onPress,
  onHover,
  cardAt,
  unread = false,
  ...face
}: PinFace & {
  label: string;
  preview: ReactNode;
  open: boolean;
  stands?: CommentPinStands | undefined;
  onPress: () => void;
  onHover: (over: boolean) => void;
  cardAt?: (() => AnchorBox | undefined) | undefined;
  unread?: boolean | undefined;
}): React.JSX.Element {
  const look = face.look ?? COMMENT_PIN_LOOK.POSTED;

  return (
    <Tooltip label={open ? undefined : label} card={open ? undefined : preview} cardAt={cardAt}>
      <button
        type="button"
        className={`ui-comment-pin relative inline-flex cursor-press items-center gap-ui-2 rounded-ui-full ${POINT[stands]} border ${EDGE[look]} bg-popover p-ui-4 text-caption text-foreground shadow-menu aria-expanded:shadow-menu-open-edge pointer-coarse:before:absolute pointer-coarse:before:top-1/2 pointer-coarse:before:left-1/2 pointer-coarse:before:w-[max(100%,var(--ui-touch-target))] pointer-coarse:before:h-touch pointer-coarse:before:[transform:translate(-50%,-50%)] pointer-coarse:before:content-['']`}
        aria-label={label}
        aria-expanded={open}
        onClick={onPress}
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
        onFocus={() => onHover(true)}
        onBlur={() => onHover(false)}
      >
        <PinFaceOf face={face} />
        {unread ? (
          <span
            className={`ui-comment-pin-unread pointer-events-none absolute -top-ui-2 ${UNREAD_CORNER[stands]} box-content size-status-dot rounded-disc border-2 border-popover bg-accent-ink`}
            aria-hidden="true"
          />
        ) : null}
      </button>
    </Tooltip>
  );
}
