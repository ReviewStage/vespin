import { type HTMLAttributes, type ReactNode, useLayoutEffect, useRef } from "react";
import { CheckIcon, ChevronDownIcon } from "../../icons/icons.js";
import { drawsSomething } from "../../said.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar } from "../avatar/avatar.js";
import type { CommentAuthor } from "../comment/comment.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

type Attributes = Omit<HTMLAttributes<HTMLElement>, "children" | "className" | "style" | "title">;

function classes(...names: (string | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

export function CommentThread({
  title,
  count,
  messages = 0,
  actions,
  context,
  composer,
  whole = false,
  className,
  children,
  ...attributes
}: Attributes & {
  title: string;
  count?: string | undefined;
  messages?: number | undefined;
  actions?: ReactNode;
  context?: ReactNode;
  composer?: ReactNode;
  whole?: boolean | undefined;
  className?: string | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const listRef = useRef<HTMLDivElement>(null);
  const drawnRef = useRef(0);

  useLayoutEffect(() => {
    const list = listRef.current;

    if (list !== null && messages > drawnRef.current) {
      if (drawnRef.current === 0) list.style.scrollBehavior = "auto";
      list.scrollTop = list.scrollHeight;
      list.style.scrollBehavior = "";
    }

    drawnRef.current = messages;
  }, [messages]);

  return (
    <section
      {...attributes}
      className={classes("ui-ct", className)}
      aria-label={title}
      data-whole={whole}
    >
      <header className="ui-ct__head">
        <h3 className="ui-ct__title" dir="auto">
          {title}
        </h3>
        {count === undefined ? null : <span className="ui-ct__count">{count}</span>}
        {drawsSomething(actions) ? <span className="ui-ct__actions">{actions}</span> : null}
      </header>
      {drawsSomething(context) ? <div className="ui-ct__context">{context}</div> : null}
      {drawsSomething(children) ? (
        <div className="ui-ct__scroll" ref={listRef}>
          {children}
        </div>
      ) : null}
      {composer}
    </section>
  );
}

export function CommentThreadMessage({
  author,
  nameRef,
  status,
  time,
  edited,
  unread,
  trailing,
  trailingOpen = false,
  children,
  ...attributes
}: Attributes & {
  author: CommentAuthor;
  nameRef?: ReactNode;
  status?: ReactNode;
  time?: ReactNode;
  edited?: ReactNode;
  unread?: string | undefined;
  trailing?: ReactNode;
  trailingOpen?: boolean | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const glyph = drawsSomething(author.glyph) ? author.glyph : undefined;

  return (
    <article {...attributes} className="ui-ct__msg">
      <div className="ui-ct__meta">
        <span className="ui-ct__avatar">
          {author.face ?? (
            <Avatar
              name={author.name}
              {...(author.id === undefined ? {} : { id: author.id })}
              src={author.picture}
              outline={author.outline ?? AVATAR_OUTLINE.CIRCLE}
              glyph={glyph}
              tiled={glyph !== undefined}
              size={AVATAR_SIZE.ROW}
              decorative
            />
          )}
        </span>
        <span className="ui-ct__name">
          <Text variant={TEXT_VARIANT.INHERIT} as={TEXT_ELEMENT.SPAN} truncate>
            {nameRef ?? author.name}
          </Text>
        </span>
        {drawsSomething(status) ? <span className="ui-ct__note">{status}</span> : null}
        {drawsSomething(edited) ? <span className="ui-ct__note">{edited}</span> : null}
        {unread === undefined ? null : (
          <span className="ui-ct__note">
            <span className="size-status-dot rounded-disc bg-accent-ink" aria-hidden="true" />
            <VisuallyHidden>{unread}</VisuallyHidden>
          </span>
        )}
        <span className="ui-ct__end">
          {drawsSomething(time) ? <span className="ui-ct__time">{time}</span> : null}
          {drawsSomething(trailing) ? (
            <span className="ui-ct__trailing" data-open={trailingOpen}>
              {trailing}
            </span>
          ) : null}
        </span>
      </div>
      {drawsSomething(children) ? (
        <div className="ui-ct__text" dir="auto">
          {children}
        </div>
      ) : null}
    </article>
  );
}

export function CommentThreadStatus({
  icon,
  time,
  children,
}: {
  icon?: ReactNode;
  time: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <article className="ui-ct__msg">
      <div className="ui-ct__meta">
        <span className="ui-ct__status">
          <span
            className="ui-ct__check"
            data-tone={icon === undefined ? "ok" : undefined}
            aria-hidden="true"
          >
            {icon ?? <CheckIcon />}
          </span>
          <span className="ui-ct__status-text">{children}</span>
        </span>
        <span className="ui-ct__end">
          <span className="ui-ct__time">{time}</span>
        </span>
      </div>
    </article>
  );
}

export function CommentThreadFold({
  lit = false,
  className,
  children,
  ...attributes
}: Attributes & {
  lit?: boolean | undefined;
  className?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div {...attributes} className={classes("ui-ct__fold", className)} data-lit={lit}>
      {children}
    </div>
  );
}

export function CommentThreadReplies({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="ui-ct__replies">
      {children}
      <span className="ui-ct__chevron" aria-hidden="true">
        <ChevronDownIcon />
      </span>
    </span>
  );
}
