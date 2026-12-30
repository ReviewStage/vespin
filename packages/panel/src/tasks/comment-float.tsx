import { POPOVER_SIDE, RectFloat, SCROLL_OVERSCROLL, SCROLL_SIZE, ScrollArea } from "@repo/ui";
import { type ComponentProps, type ReactNode, type RefObject, useRef } from "react";
import { holdsFiles, keepsPageCardOpen } from "./comment-focus.js";

export const COMMENT_FLOAT = { THREADS: "threads", NEW: "new" } as const;

const COMMENT_CARD_LEAST = 240;

const LOCKED_FLOAT = '.page-comment-float[data-locked="true"]';

export function holdsLockedFloat(within: RefObject<HTMLElement | null>): boolean {
  return within.current?.querySelector(LOCKED_FLOAT) != null;
}

type CommentFloatKind =
  | { readonly kind: typeof COMMENT_FLOAT.THREADS; readonly locked: boolean }
  | {
      readonly kind: typeof COMMENT_FLOAT.NEW;
      readonly card?: RefObject<HTMLDivElement | null> | undefined;
    };

export function CommentFloat({
  open,
  anchor,
  onClose,
  children,
  ...float
}: CommentFloatKind & {
  readonly open: boolean;
  readonly anchor: ComponentProps<typeof RectFloat>["anchor"];
  readonly onClose: () => void;
  readonly children: (close: () => void) => ReactNode;
}): React.JSX.Element {
  const own = useRef<HTMLDivElement>(null);
  const card = (float.kind === COMMENT_FLOAT.NEW ? float.card : undefined) ?? own;
  const locked = float.kind === COMMENT_FLOAT.THREADS && float.locked;

  const close = () => {
    if (!locked) onClose();
  };

  return (
    <RectFloat
      open={open}
      anchor={anchor}
      side={POPOVER_SIDE.BELOW}
      least={COMMENT_CARD_LEAST}
      onPressAway={() => {
        if (float.kind === COMMENT_FLOAT.THREADS || !holdsFiles(card)) close();
      }}
      holds={keepsPageCardOpen}
    >
      {float.kind === COMMENT_FLOAT.THREADS ? (
        <div
          ref={card}
          className="page-comment-float page-comment-threads"
          data-locked={locked ? "true" : undefined}
        >
          <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
            <div className="comment-float-cards">{children(close)}</div>
          </ScrollArea>
        </div>
      ) : (
        <div ref={card} className="page-comment-float">
          {children(close)}
        </div>
      )}
    </RectFloat>
  );
}
