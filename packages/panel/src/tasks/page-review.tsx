import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_BOUNDS,
  type DescriptionCommentStart,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { REVIEW_SUBMIT_WORDS } from "@repo/features/pull-request-model";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { countWords, IRREVERSIBLE_WORDS, TERM } from "@repo/features/words";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  ErrorState,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { commentsHome, type DescriptionCommentsControl } from "@repo/ui/description-comments";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { useSelector } from "@tanstack/react-store";
import { Schema } from "effect";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { type AccountLines, keptLines } from "../composer-drafts.js";
import { confirmFailure, failureShown } from "../failure-report.js";
import { type LocalWrite, pressLocal } from "../undo-stack.js";
import { REVIEW_PANEL_WORDS, ReviewPress, type ReviewWords } from "./review-panel.js";

export const PAGE_REVIEW_WORDS = {
  START: "Start a review",
  ADD: "Add to review",
  REMOVED: "Comment removed from your review",
  NOT_SENT: "Some comments could not be sent.",
  pin: (count: number) => `${countWords(count, TERM.COMMENT)} in your review`,
} as const;

export const PAGE_REVIEW_LEAD = "Sent as you to the agent that wrote the page.";

function reviewPressWords(lead: string): ReviewWords {
  return {
    open: "Review",
    openWith: (count) => `Review, ${REVIEW_PANEL_WORDS.pending(count)}`,
    title: REVIEW_PANEL_WORDS.TITLE,
    lead: (count) =>
      count === 0 ? lead : `${lead} ${REVIEW_PANEL_WORDS.pending(count)} will be sent together.`,
    body: REVIEW_PANEL_WORDS.BODY,
    placeholder: REVIEW_SUBMIT_WORDS.OPTIONAL_PLACEHOLDER,
    send: "Send review",
    sending: "Sending review",
  };
}

const DISCARD_QUESTION: DialogQuestion = {
  title: "Discard your review?",
  body: `This deletes every comment you held in it. ${IRREVERSIBLE_WORDS}`,
  verb: "Discard review",
  running: "Discarding",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
};

export interface PendingComment {
  readonly clientKey: string;
  readonly element:
    | {
        readonly path: string;
        readonly quote: string;
        readonly section: string;
        readonly words?: true;
      }
    | undefined;
  readonly reply?: { readonly threadId: string; readonly quote: string; readonly path?: string };
  readonly words: string;
  readonly attachments: readonly AgentAttachment[];
  readonly landed?: true;
}

export interface HeldComment extends PendingComment {
  readonly taskId: string;
  readonly pageId: string;
  readonly version: number;
}

const keptHeldSchema = Schema.Struct({
  taskId: Schema.String,
  pageId: Schema.String,
  clientKey: Schema.String,
  version: Schema.Number,
  element: Schema.optionalKey(
    Schema.Struct({
      path: Schema.String,
      quote: Schema.String,
      section: Schema.String,
      words: Schema.optionalKey(Schema.Literal(true)),
    }),
  ),
  reply: Schema.optionalKey(
    Schema.Struct({
      threadId: Schema.String,
      quote: Schema.String,
      path: Schema.optionalKey(Schema.String),
    }),
  ),
  words: Schema.String,
  landed: Schema.optionalKey(Schema.Literal(true)),
});

const reviewLines = keptLines<HeldComment, typeof keptHeldSchema.Type>({
  key: "app.pageReviews",
  kept: keptHeldSchema,
  toKept: ({ attachments: _files, element, reply, ...rest }) => ({
    ...rest,
    ...(element === undefined ? undefined : { element }),
    ...(reply === undefined ? undefined : { reply }),
  }),
  fromKept: (kept) => ({ ...kept, element: kept.element, attachments: [] }),
  idOf: (kept) => kept.clientKey,
});

interface RemovedComment<Held extends PendingComment> {
  readonly clientKey: string;
  readonly at: number;
  readonly gone: Held;
}

function commentRemoval<Held extends PendingComment>(): LocalWrite<
  AccountLines<Held>,
  RemovedComment<Held>
> {
  return {
    words: PAGE_REVIEW_WORDS.REMOVED,
    glyph: GLYPH.DELETE,
    unmasked: () => true,
    act: (lines, { clientKey }) =>
      lines.set((now) => now.filter((comment) => comment.clientKey !== clientKey)),
    undo: (lines, { at, gone }) =>
      lines.set((now) => [...now.slice(0, at), gone, ...now.slice(at)]),
    holds: (lines, { clientKey }) =>
      !lines.store.state.some((comment) => comment.clientKey === clientKey),
    undone: (lines, { gone }) => lines.store.state.includes(gone),
  };
}

export function removeHeld<Held extends PendingComment>(
  lines: AccountLines<Held>,
  clientKey: string,
): void {
  const all = lines.store.state;
  const at = all.findIndex((comment) => comment.clientKey === clientKey);
  const gone = all[at];

  if (gone === undefined || gone.landed === true) return;
  pressLocal(commentRemoval<Held>(), () => lines, { clientKey, at, gone });
}

export function editHeld<Held extends PendingComment>(
  lines: AccountLines<Held>,
  clientKey: string,
  words: string,
  attachments: readonly AgentAttachment[],
): void {
  lines.set((now) =>
    now.map((comment) =>
      comment.clientKey === clientKey && comment.landed !== true
        ? { ...comment, words, attachments }
        : comment,
    ),
  );
}

export function useHeldEdits(): Pick<ReviewControl, "editing" | "markEditing"> {
  const [edits, setEdits] = useState<ReadonlyMap<string, number>>(new Map());

  const markEditing = useCallback((clientKey: string, open: boolean) => {
    setEdits((was) => {
      const count = (was.get(clientKey) ?? 0) + (open ? 1 : -1);
      const next = new Map(was);

      if (count > 0) next.set(clientKey, count);
      else next.delete(clientKey);

      return next;
    });
  }, []);

  return { editing: edits.size > 0, markEditing };
}

function heldOn(comment: HeldComment, taskId: string | undefined, pageId: string): boolean {
  return comment.taskId === taskId && comment.pageId === pageId;
}

function startOf(comment: HeldComment): DescriptionCommentStart {
  return {
    id: comment.clientKey,
    clientKey: comment.clientKey,
    page: { id: comment.pageId, version: comment.version },
    ...(comment.element === undefined ? undefined : { element: comment.element }),
    words: comment.words,
    ...(comment.attachments.length === 0 ? undefined : { attachments: comment.attachments }),
  };
}

function threadOfHeld(comment: PendingComment): string {
  return comment.reply?.threadId ?? comment.clientKey;
}

async function sendHeld<Held extends PendingComment>(
  control: DescriptionCommentsControl,
  comment: Held,
  begin: (comment: Held) => DescriptionCommentStart,
  review: { readonly held: true } | { readonly along?: readonly string[] },
): Promise<boolean> {
  if (comment.reply === undefined) {
    const answer = await control.start({ ...begin(comment), ...review });

    return !("note" in answer);
  }

  return control.act(comment.reply.threadId, {
    action: DESCRIPTION_COMMENT_ACTION.REPLY,
    clientKey: comment.clientKey,
    words: comment.words,
    ...(comment.attachments.length === 0 ? undefined : { attachments: comment.attachments }),
    ...review,
  });
}

async function sendReview<Held extends PendingComment>(
  control: DescriptionCommentsControl,
  comments: readonly Held[],
  begin: (comment: Held) => DescriptionCommentStart,
  onLanded: (clientKey: string) => void,
): Promise<boolean> {
  const last = comments.at(-1);

  if (last === undefined) return true;
  const earlier = comments.slice(0, -1);

  for (const comment of earlier) {
    if (comment.landed === true) continue;

    if (!(await sendHeld(control, comment, begin, { held: true }))) return false;
    onLanded(comment.clientKey);
  }

  const along = [...new Set(earlier.map(threadOfHeld))].filter((id) => id !== threadOfHeld(last));

  return sendHeld(control, last, begin, along.length === 0 ? {} : { along });
}

export async function sendHeldLines<Held extends PendingComment>({
  control,
  held,
  summary,
  startOf: begin,
  setLines,
}: {
  readonly control: DescriptionCommentsControl;
  readonly held: readonly Held[];
  readonly summary: Held | undefined;
  readonly startOf: (comment: Held) => DescriptionCommentStart;
  readonly setLines: AccountLines<Held>["set"];
}): Promise<boolean> {
  const comments = summary === undefined ? held : [...held, summary];

  if (summary !== undefined) setLines((now) => [...now, summary]);

  const sent = await sendReview(control, comments, begin, (clientKey) =>
    setLines((now) =>
      now.map((comment) =>
        comment.clientKey === clientKey ? { ...comment, landed: true } : comment,
      ),
    ),
  );

  if (!sent) return false;
  const keys = new Set(comments.map((comment) => comment.clientKey));
  setLines((now) => now.filter((comment) => !keys.has(comment.clientKey)));

  return true;
}

export interface ReviewControl<Held extends PendingComment = PendingComment> {
  readonly held: readonly Held[];
  readonly landed: boolean;
  readonly sending: boolean;
  readonly failed: boolean;
  readonly edit: (
    clientKey: string,
    words: string,
    attachments: readonly AgentAttachment[],
  ) => void;
  readonly remove: (clientKey: string) => void;
  readonly discard: () => void;
  readonly send: (summary: string) => Promise<boolean>;
  readonly editing: boolean;
  readonly markEditing: (clientKey: string, open: boolean) => void;
}

export interface ThreadReview<Held extends PendingComment = PendingComment>
  extends ReviewControl<Held> {
  readonly holdReply: (
    thread: DescriptionCommentThread,
    words: string,
    attachments: readonly AgentAttachment[],
  ) => boolean;
}

export interface PageReviewControl extends ThreadReview<HeldComment> {
  readonly hold: (comment: Omit<HeldComment, "taskId" | "pageId">) => void;
}

export function usePageReview(
  control: DescriptionCommentsControl | undefined,
  pageId: string,
  version: number,
): PageReviewControl {
  const taskId = control === undefined ? undefined : commentsHome(control);
  const all = useSelector(reviewLines.store);
  const setAll = reviewLines.set;
  const sends = useAsyncAction<true>(() => true);
  const { editing, markEditing } = useHeldEdits();

  const held = useMemo(
    () => all.filter((comment) => heldOn(comment, taskId, pageId)),
    [all, taskId, pageId],
  );

  const send = async (summary: string): Promise<boolean> => {
    if (control === undefined || taskId === undefined || editing) return false;
    const words = summary.trim();

    const last: HeldComment | undefined =
      words === ""
        ? undefined
        : {
            taskId,
            pageId,
            clientKey: crypto.randomUUID(),
            version,
            element: undefined,
            words,
            attachments: [],
          };

    if (held.length === 0 && last === undefined) return false;

    return sends.run(async () => {
      const sent = await sendHeldLines({
        control,
        held,
        summary: last,
        startOf,
        setLines: setAll,
      });

      return sent ? undefined : true;
    });
  };

  const drop = (keep: (comment: HeldComment) => boolean) => setAll((now) => now.filter(keep));

  const hold = (comment: Omit<HeldComment, "taskId" | "pageId">) => {
    if (taskId !== undefined) setAll((now) => [...now, { ...comment, taskId, pageId }]);
  };

  return {
    held,
    landed: held.some((comment) => comment.landed === true),
    sending: sends.running,
    failed: sends.refusal === true,
    hold,
    holdReply: (thread, words, attachments) => {
      if (thread.page === undefined) return false;
      hold({
        clientKey: crypto.randomUUID(),
        version: thread.page.version,
        element: undefined,
        reply: {
          threadId: thread.id,
          quote: thread.quote,
          ...(thread.page.element === undefined ? undefined : { path: thread.page.element }),
        },
        words,
        attachments,
      });

      return true;
    },
    edit: (clientKey, words, attachments) => editHeld(reviewLines, clientKey, words, attachments),
    remove: (clientKey) => removeHeld(reviewLines, clientKey),
    discard: () => {
      sends.clear();
      drop((comment) => !heldOn(comment, taskId, pageId));
    },
    send,
    editing,
    markEditing,
  };
}

export function CommentReviewPress<Held extends PendingComment>({
  review,
  lead,
  pendingOf,
}: {
  review: ReviewControl<Held>;
  lead: string;
  pendingOf: (comment: Held, busy: boolean) => ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const count = review.held.length;

  const discarding = useConfirmDialog(
    neverBusyAct(() => {
      review.discard();
    }),
    confirmFailure(FAILURE_SURFACE.DESCRIPTION_COMMENT_DISCARD),
    { subject: count > 0, surfaceOpen: open },
  );

  const nothing = count === 0 && body.trim() === "";

  return (
    <>
      <ReviewPress
        className="page-review"
        words={reviewPressWords(lead)}
        count={count}
        open={open}
        onOpen={setOpen}
        draft={{
          body,
          setBody,
          over:
            nothing || review.editing || body.length > DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS,
          maxLength: DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS,
        }}
        sending={review.sending}
        pending={review.held.map((comment) => ({
          key: comment.clientKey,
          comment: pendingOf(comment, review.sending),
        }))}
        note={
          review.failed ? (
            <ErrorState
              onRetry={() =>
                void review.send("").then((sent) => {
                  if (sent) setOpen(false);
                })
              }
              failure={failureShown({
                surface: FAILURE_SURFACE.DESCRIPTION_COMMENT_SEND,
                cause: FAILURE_CONDITION.REFUSED,
              })}
            >
              <ReplayUnmask>{PAGE_REVIEW_WORDS.NOT_SENT}</ReplayUnmask>
            </ErrorState>
          ) : null
        }
        onDiscard={count === 0 || review.landed ? undefined : discarding.ask}
        onSent={(done) => {
          const summary = body;
          setBody("");
          void review.send(summary).then((sent) => {
            if (sent) done();
          });
        }}
      />
      <ConfirmDialog open confirm={discarding} question={DISCARD_QUESTION} />
    </>
  );
}
