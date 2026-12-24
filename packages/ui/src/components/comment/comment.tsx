import { createElement, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { drawsSomething } from "../../said.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar, type AvatarOutline } from "../avatar/avatar.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export const COMMENT_ELEMENT = {
  DIV: "div",
  LI: "li",
} as const;

export type CommentElement = (typeof COMMENT_ELEMENT)[keyof typeof COMMENT_ELEMENT];

export interface CommentAuthor {
  readonly name: string;
  readonly id?: string | undefined;
  readonly picture?: string | undefined;
  readonly outline?: AvatarOutline | undefined;
  readonly glyph?: ReactNode;
  readonly face?: ReactNode;
}

const FRAME = "ui-comment grid grid-cols-[auto_minmax(0,1fr)] gap-x-icon-gap gap-y-control-gap";

const FACE = "ui-comment-face col-start-1 row-start-1 inline-flex self-center";

const HEAD =
  "ui-comment-head relative col-start-2 row-start-1 flex min-w-0 self-center items-baseline gap-icon-gap text-label";

const NAME = "ui-comment-name min-w-0";

const NAME_SAYING = "ui-comment-name flex min-w-0 items-baseline";
const WHO = "ui-comment-who";
const SAID = "ui-comment-said flex-none whitespace-pre font-ui-regular text-muted-foreground";
const STATUS = "ui-comment-status inline-flex flex-none items-baseline";
const TIME = "ui-comment-time ms-auto flex-none tabular-nums";
const EDITED = "ui-comment-edited flex-none";

const UNREAD = "ui-comment-unread size-status-dot flex-none self-center rounded-disc bg-accent-ink";

const TRAILING =
  "ui-comment-trailing ms-auto inline-flex h-lh flex-none items-center gap-control-gap self-start [.ui-comment-time~&]:ms-0";

const BODY = "ui-comment-body col-span-full row-start-2 min-w-0 text-body";

function Frame({
  as: Element,
  ref,
  children,
  ...attributes
}: {
  as: CommentElement;
  ref?: Ref<HTMLElement> | undefined;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "children" | "className" | "style">): React.JSX.Element {
  return createElement(Element, { ...attributes, ref, className: FRAME }, children);
}

function FaceCell({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={FACE}>{children}</span>;
}

function HeadLine({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className={HEAD}>{children}</div>;
}

function BodyCell({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className={BODY}>{children}</div>;
}

export function Comment({
  author,
  nameRef,
  said,
  status,
  at,
  now,
  edited,
  unread,
  trailing,
  as: Element = COMMENT_ELEMENT.DIV,
  ref,
  children,
  ...attributes
}: {
  author: CommentAuthor;
  nameRef?: ReactNode;
  said?: string | undefined;
  status?: ReactNode;
  at?: number | undefined;
  now?: number | undefined;
  edited?: ReactNode;
  unread?: string | undefined;
  trailing?: ReactNode;
  as?: CommentElement;
  ref?: Ref<HTMLElement> | undefined;
  children?: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "children" | "className" | "style">): React.JSX.Element {
  const glyph = drawsSomething(author.glyph) ? author.glyph : undefined;

  return (
    <Frame as={Element} ref={ref} {...attributes}>
      <FaceCell>
        {author.face ?? (
          <Avatar
            name={author.name}
            {...(author.id === undefined ? {} : { id: author.id })}
            src={author.picture}
            outline={author.outline ?? AVATAR_OUTLINE.CIRCLE}
            glyph={glyph}
            tiled={glyph !== undefined}
            size={AVATAR_SIZE.COMMENT}
            decorative
          />
        )}
      </FaceCell>
      <HeadLine>
        {said === undefined ? (
          <Text className={NAME} variant={TEXT_VARIANT.LABEL} as={TEXT_ELEMENT.SPAN} truncate>
            {nameRef ?? author.name}
          </Text>
        ) : (
          <Text className={NAME_SAYING} variant={TEXT_VARIANT.LABEL} as={TEXT_ELEMENT.SPAN}>
            <Text className={WHO} variant={TEXT_VARIANT.INHERIT} as={TEXT_ELEMENT.SPAN} truncate>
              {nameRef ?? author.name}
            </Text>
            <span className={SAID}>{` ${said}`}</span>
          </Text>
        )}
        {status === undefined ? null : <span className={STATUS}>{status}</span>}
        {edited === undefined || edited === null ? null : (
          <Text
            className={EDITED}
            variant={TEXT_VARIANT.CAPTION}
            tone={TEXT_TONE.MUTED}
            as={TEXT_ELEMENT.SPAN}
          >
            {edited}
          </Text>
        )}
        {unread === undefined ? null : (
          <>
            <span className={UNREAD} aria-hidden="true" />
            <VisuallyHidden>{unread}</VisuallyHidden>
          </>
        )}
        {at === undefined ? null : (
          <Text
            className={TIME}
            variant={TEXT_VARIANT.CAPTION}
            tone={TEXT_TONE.MUTED}
            as={TEXT_ELEMENT.SPAN}
          >
            <Time at={at} now={now} look={TIME_LOOK.SINCE} />
          </Text>
        )}
        {trailing === undefined ? null : <span className={TRAILING}>{trailing}</span>}
      </HeadLine>
      {children === undefined ? null : <BodyCell>{children}</BodyCell>}
    </Frame>
  );
}
