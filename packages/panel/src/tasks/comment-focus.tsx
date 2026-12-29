import { unreadOpenThreads } from "@repo/features/description-comment-model";
import {
  DESCRIPTION_COMMENT_BOUNDS,
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type { FrameBox } from "@repo/features/page-pick";
import { MESSAGE_BLOCK, messageBlocks, messageText, replyOf } from "@repo/features/reply-quote";
import { countWords, TERM } from "@repo/features/words";
import {
  COMMENT_PIN_STANDS,
  CORNER_COUNT_PLACE,
  type CommentPinStands,
  CornerCount,
  TextButton,
  Tooltip,
  VisuallyHidden,
} from "@repo/ui";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type DescriptionCommentPlace, DRAFT_PLACE } from "../composer-drafts.js";
import type { DescriptionEditorHandle, EditorSpan } from "../description-editor/contract.js";
import {
  openThread,
  PENDING_THREAD,
  type PendingThread,
  useDescriptionCommentsControl as useDescriptionCommentsControlOrUndefined,
} from "./description-comments-control.js";

export const COMMENTS_FILTER = { OPEN: "open", UNREAD: "unread", RESOLVED: "resolved" } as const;

export type CommentsFilter = (typeof COMMENTS_FILTER)[keyof typeof COMMENTS_FILTER];

interface CommentFocus {
  readonly active: string | undefined;
  readonly onActive: (thread: string | undefined) => void;
  readonly pending: PendingThread | undefined;
  readonly reveal: (thread: string) => void;
  readonly revealed: { readonly thread: string; readonly ask: number } | undefined;
  readonly listing: CommentsFilter | undefined;
  readonly onListing: (listing: CommentsFilter | undefined) => void;
}

const FOCUS_KIND = { NONE: "none", THREAD: "thread", STARTING: "starting" } as const;

type Focused =
  | { readonly kind: typeof FOCUS_KIND.NONE }
  | { readonly kind: typeof FOCUS_KIND.THREAD; readonly id: string }
  | { readonly kind: typeof FOCUS_KIND.STARTING; readonly pending: PendingThread };

const UNFOCUSED: Focused = { kind: FOCUS_KIND.NONE };

const CommentFocusContext = createContext<CommentFocus>({
  active: undefined,
  onActive: () => undefined,
  pending: undefined,
  reveal: () => undefined,
  revealed: undefined,
  listing: undefined,
  onListing: () => undefined,
});

export const PendingSetter = createContext<(pending: PendingThread | undefined) => void>(
  () => undefined,
);

export const COMMENTS_TOGGLE_CLASS = "comments-toggle";

const TOGGLE_WORDS = {
  LIST: "List all comments",
  MARGIN: "Show comments beside the description",
} as const;

export interface PageCommentOn {
  readonly element:
    | {
        readonly path: string;
        readonly quote: string;
        readonly section: string;
        readonly words?: true;
      }
    | undefined;
  readonly box: FrameBox | undefined;
  readonly crop?: string;
}

export const PAGE_COMMENT_WORDS = {
  COMMENT: "Comment on the page",
  PICKING: "Press an element of the page to comment on it",
  WHOLE_PAGE: "Whole page",
  DRAFT: "Draft comment",
} as const;

const PIN_ROOM = 48;

export const COMMENT_CARD_LEAST = 240;

function activeOf(focused: Focused): string | undefined {
  if (focused.kind === FOCUS_KIND.THREAD) return focused.id;

  return focused.kind === FOCUS_KIND.STARTING ? PENDING_THREAD : undefined;
}

function commentCount(threads: number): string {
  return countWords(threads, TERM.COMMENT);
}

export function useCommentFocus(): CommentFocus {
  return useContext(CommentFocusContext);
}

export function editorPending(span: EditorSpan, scope: PendingThread["scope"]): PendingThread {
  return { ...span, scope, quote: span.quote.slice(0, DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS) };
}

export function useEditorComment(
  editor: RefObject<DescriptionEditorHandle | undefined>,
): () => void {
  const setPending = useContext(PendingSetter);

  return () => {
    const span = editor.current?.selectionSpan();

    if (span !== undefined) setPending(editorPending(span, DESCRIPTION_COMMENT_SCOPE.WORDS));
  };
}

export function CommentFocusScope({
  taskId,
  children,
  reveal,
}: {
  taskId?: string | undefined;
  children: ReactNode;
  reveal?: { readonly thread: string; readonly ask: number } | undefined;
}): React.JSX.Element {
  const [focused, setFocused] = useState<Focused>(UNFOCUSED);
  const [revealed, setRevealed] = useState<CommentFocus["revealed"]>(undefined);
  const [listing, setListing] = useState<CommentsFilter | undefined>(undefined);
  const [focusedOn, setFocusedOn] = useState(taskId);

  if (focusedOn !== taskId) {
    setFocusedOn(taskId);
    setFocused(UNFOCUSED);
    setRevealed(undefined);
  }

  const onActive = useCallback((thread: string | undefined) => {
    setFocused((was) => {
      if (was.kind === FOCUS_KIND.STARTING) return was;

      return thread === undefined ? UNFOCUSED : { kind: FOCUS_KIND.THREAD, id: thread };
    });
  }, []);

  const setPending = useCallback((pending: PendingThread | undefined) => {
    setFocused((was) => {
      if (pending !== undefined) return { kind: FOCUS_KIND.STARTING, pending };

      return was.kind === FOCUS_KIND.STARTING ? UNFOCUSED : was;
    });
  }, []);

  const asked = useRef<number | undefined>(undefined);

  const onReveal = useCallback((thread: string) => {
    setFocused({ kind: FOCUS_KIND.THREAD, id: thread });
    setRevealed((was) => ({ thread, ask: (was?.ask ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (reveal === undefined || asked.current === reveal.ask) return;
    asked.current = reveal.ask;
    onReveal(reveal.thread);
  }, [reveal, onReveal]);

  const focus = useMemo(() => {
    const now = focusedOn === taskId ? focused : UNFOCUSED;

    return {
      active: activeOf(now),
      onActive,
      pending: now.kind === FOCUS_KIND.STARTING ? now.pending : undefined,
      reveal: onReveal,
      revealed,
      listing,
      onListing: setListing,
    };
  }, [focused, onActive, onReveal, revealed, listing, focusedOn, taskId]);

  return (
    <CommentFocusContext value={focus}>
      <PendingSetter value={setPending}>{children}</PendingSetter>
    </CommentFocusContext>
  );
}

export function unreadComments(
  threads: readonly DescriptionCommentThread[],
  readerId: string | undefined,
): number {
  return readerId === undefined ? 0 : (unreadOpenThreads(threads, readerId) ?? 0);
}

export function unreadLabel(label: string, unread: number): string {
  return unread === 0 ? label : `${label}, ${unread} unread`;
}

export function CommentsToggle({
  readerId,
}: {
  readerId: string | undefined;
}): React.JSX.Element | null {
  const control = useDescriptionCommentsControlOrUndefined();
  const { listing, onListing } = useCommentFocus();

  if (control === undefined || control.threads.length === 0) return null;
  const listed = listing !== undefined;
  const unread = unreadComments(control.threads, readerId);

  return (
    <span className={`${COMMENTS_TOGGLE_CLASS} actor-line`}>
      <Tooltip
        label={unreadLabel(listed ? TOGGLE_WORDS.MARGIN : TOGGLE_WORDS.LIST, unread)}
        fixedCopy
      >
        <TextButton
          aria-expanded={listed}
          onClick={() => onListing(listed ? undefined : COMMENTS_FILTER.OPEN)}
        >
          <CornerCount count={unread} place={CORNER_COUNT_PLACE.INLINE}>
            {commentCount(control.threads.length)}
          </CornerCount>
          {unread === 0 ? null : <VisuallyHidden>{unreadLabel("", unread)}</VisuallyHidden>}
        </TextButton>
      </Tooltip>
    </span>
  );
}

export const COMMENT_MARK_CLASS = "description-comment-mark";

export const KEEPS_THREAD_OPEN = [
  ".comment-card",
  `.${COMMENT_MARK_CLASS}`,
  ".comment-count",
  ".comment-bubble",
  ".comment-block-button",
  '[role="menu"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
].join(", ");

const KEEPS_PAGE_CARD_OPEN = `${KEEPS_THREAD_OPEN}, .page-comment-pin`;

export function keepsPageCardOpen(target: Node): boolean {
  return target instanceof Element && target.closest(KEEPS_PAGE_CARD_OPEN) !== null;
}

export function holdsFiles(starting: RefObject<HTMLElement | null>): boolean {
  return starting.current?.querySelector('[data-held="true"]') != null;
}

export function pageDraftOn(pageId: string) {
  return { quote: pageId, scope: DESCRIPTION_COMMENT_SCOPE.PAGE } as const;
}

export function pageDraftPlace(taskId: string, pageId: string): DescriptionCommentPlace {
  return { kind: DRAFT_PLACE.DESCRIPTION_COMMENT, taskId, on: pageDraftOn(pageId) };
}

export function withQuote(text: string, words: string): string {
  const kept = messageBlocks(text).filter(
    (block) => block.kind === MESSAGE_BLOCK.QUOTE || block.lines.some((line) => line.trim() !== ""),
  );

  return messageText([
    ...kept,
    { kind: MESSAGE_BLOCK.QUOTE, words: replyOf(words) },
    { kind: MESSAGE_BLOCK.WORDS, lines: [""] },
  ]);
}

export function ownWordsIn(text: string): boolean {
  return messageBlocks(text).some(
    (block) => block.kind === MESSAGE_BLOCK.WORDS && block.lines.some((line) => line.trim() !== ""),
  );
}

export function pinStands(box: FrameBox): CommentPinStands {
  return box.left < PIN_ROOM ? COMMENT_PIN_STANDS.INSIDE : COMMENT_PIN_STANDS.BESIDE;
}

export interface PinPlace {
  readonly stands: CommentPinStands;
  readonly left: number;
  readonly top: number;
}

export function pinPlace(box: FrameBox, step: number): PinPlace {
  return {
    stands: box.left > 0 ? COMMENT_PIN_STANDS.BESIDE : COMMENT_PIN_STANDS.INSIDE,
    left: Math.max(box.left, 0),
    top: Math.max(box.top, 0) + step,
  };
}

export function threadsByElement(
  threads: readonly DescriptionCommentThread[],
): ReadonlyMap<string, readonly DescriptionCommentThread[]> {
  const by = new Map<string, DescriptionCommentThread[]>();

  for (const thread of threads) {
    const path = thread.page?.element;

    if (path === undefined || !openThread(thread)) continue;
    by.set(path, [...(by.get(path) ?? []), thread]);
  }

  return by;
}
