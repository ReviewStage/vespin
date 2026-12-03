import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_BOUNDS,
  type DescriptionCommentStart,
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
import type { DescriptionCommentsControl } from "@repo/ui/description-comments";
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

/**
 * page-review.tsx -- a member's review of a page: comments gathered on it and held in this window, unsent, until they send them together from the page's Review press, as a pull request's review is finished from its tab's.
 *
 * A comment on a page reaches the agent that wrote it the moment it is
 * posted, and each one wakes it again. A member with several things to say
 * instead starts a review (`PAGE_REVIEW_WORDS.START`), which holds the
 * comment here, a new thread's or a reply on a posted one, as a pull
 * request's review holds both; while one is held, every comment on the
 * page joins it until it is sent or discarded. Held comments are the reader's alone, kept
 * for the account signed in, in the renderer's storage as drafts are
 * (`keptLines`), so a reload or a relaunch finds them; their files stay in
 * the window that attached them, as a draft's do. Each stands where it was
 * written, pinned dashed to its element, and in the Review press's panel
 * (`review-panel.tsx`), never among the posted threads of the comments
 * column, as a pull request's pending comments stand on their lines and in
 * its Review panel; a held reply stands as the last comment of its thread,
 * wherever the thread is drawn. Each is edited in place, and deleted at
 * once with Undo, since it reaches no one but the reader. A send that stops
 * part way keeps what it posted held on the service; Retry sends the rest,
 * and Discard is no longer offered, since what is posted is not taken back.
 *
 * Sending the review starts each comment's thread, or replies on it, held
 * (`held`), which posts it for every member to read and hands it to no
 * agent, then sends the last naming the others' threads along (`along`),
 * which hands each agent in any of them every thread in one message, so the agent revises the page once
 * (the service's `reviewHandedOver`). The panel's summary, where one is
 * written, is held as a comment on the whole page and sent last. A start is
 * taken once under its key, so a send that stopped part way is simply sent
 * again.
 *
 * The held comment, its edit and its Undo'd delete, and the Review press
 * are a review's whatever it is of: a Browser tab's notes are held and
 * finished through the same (`cloud-browser-review.ts`), and only how a
 * review is sent is each one's own.
 */

/** What starting, holding, and deleting a comment of a review say. */
export const PAGE_REVIEW_WORDS = {
  START: "Start a review",
  ADD: "Add to review",
  REMOVED: "Comment removed from your review",
  NOT_SENT: "Some comments could not be sent.",
  /** A held pin's name. */
  pin: (count: number) => `${countWords(count, TERM.COMMENT)} in your review`,
} as const;

/** Where a page's review goes, said before what it holds. */
export const PAGE_REVIEW_LEAD = "Sent as you to the agent that wrote the page.";

/** A review's Review press's and panel's words, `lead` saying where it goes. */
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

/** What Discard asks before it lets every held comment go. */
const DISCARD_QUESTION: DialogQuestion = {
  title: "Discard your review?",
  body: `This deletes every comment you held in it. ${IRREVERSIBLE_WORDS}`,
  verb: "Discard review",
  running: "Discarding",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
};

/**
 * One comment held in a member's review, unsent, as its pin, its card, and
 * the Review panel draw it: one on a task's page (`HeldComment`), or a note
 * on an element picked in a cloud Browser tab (`cloud-browser-review.ts`).
 */
export interface PendingComment {
  /** Its own key, which a page's thread is started under too. */
  readonly clientKey: string;
  /** The element it is on, its words or name its quote line says; none for the whole page. */
  readonly element:
    | {
        readonly path: string;
        readonly quote: string;
        readonly section: string;
        readonly words?: true;
      }
    | undefined;
  /** The posted thread it answers, its quote, and the element it is on, where it is a reply rather than a thread of its own. */
  readonly reply?: { readonly threadId: string; readonly quote: string; readonly path?: string };
  readonly words: string;
  readonly attachments: readonly AgentAttachment[];
  /** Whether a send that stopped part way posted it held already, so it is sent no more, and neither edited nor deleted, since the service holds it as it stood. */
  readonly landed?: true;
}

/** One comment held in a member's review of a page, unsent. */
export interface HeldComment extends PendingComment {
  readonly taskId: string;
  readonly pageId: string;
  /** The version of the page it was written on. */
  readonly version: number;
}

/** A held comment as the renderer's storage keeps it: all of it but its files. */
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

/** Every comment held in a review, the account signed in's alone, in the order they were held, kept across a relaunch but for their files. */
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

/** A held comment a press removed: its key, where it stood among the rest, and the comment as it stood, its files with it. */
interface RemovedComment<Held extends PendingComment> {
  readonly clientKey: string;
  readonly at: number;
  readonly gone: Held;
}

/**
 * A held comment's removal, as ⌘Z and its toast's Undo take it back: put
 * back where it stood among the rest only while it is not back already, and
 * removed again by ⇧⌘Z only while it stands as Undo put it back, unedited
 * and unsent.
 */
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

/** Takes a held comment out of `lines` at once, saying so with Undo, which puts it back where it stood; one a send posted already stays. */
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

/** Writes a held comment's words and files anew in `lines`, unless a send posted it already. */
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

/** Which held comments' edits stand open, by key, as a review counts them: a held comment may be drawn, and edited, in two places at once. */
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

/** Whether a held comment is the page's, on the plan named. */
function heldOn(comment: HeldComment, taskId: string | undefined, pageId: string): boolean {
  return comment.taskId === taskId && comment.pageId === pageId;
}

/** The start of a held comment's thread, under its key, which names the thread. */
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

/** The thread a held comment stands in once sent: the one it answers, or the one it starts, under its key. */
function threadOfHeld(comment: HeldComment): string {
  return comment.reply?.threadId ?? comment.clientKey;
}

/** Sends one held comment, held or naming the threads `along`: a reply on its thread, or the start of its own; answers whether it landed. */
async function sendHeld(
  control: DescriptionCommentsControl,
  comment: HeldComment,
  review: { readonly held: true } | { readonly along?: readonly string[] },
): Promise<boolean> {
  if (comment.reply === undefined) {
    const answer = await control.start({ ...startOf(comment), ...review });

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

/**
 * Sends a review: each comment but the last held, in the order held, but
 * those a send before posted already, each told to `onLanded` as it lands,
 * then the last naming the threads of the others along, each once. Answers
 * whether every comment landed, stopping at the first that did not.
 */
async function sendReview(
  control: DescriptionCommentsControl,
  comments: readonly HeldComment[],
  onLanded: (clientKey: string) => void,
): Promise<boolean> {
  const last = comments.at(-1);

  if (last === undefined) return true;
  const earlier = comments.slice(0, -1);

  for (const comment of earlier) {
    if (comment.landed === true) continue;

    // Note that each waits on the one before, so the threads stand in the order they were held.
    if (!(await sendHeld(control, comment, { held: true }))) return false;
    onLanded(comment.clientKey);
  }

  // Note that a thread holding several of the review's replies, or the last comment's own, is named once or not at all.
  const along = [...new Set(earlier.map(threadOfHeld))].filter((id) => id !== threadOfHeld(last));

  return sendHeld(control, last, along.length === 0 ? {} : { along });
}

/** A review as its Review press, its pins, and its cards draw and press it, a page's or a Browser tab's. */
export interface ReviewControl<Held extends PendingComment = PendingComment> {
  /** The comments held, in the order they were held. */
  readonly held: readonly Held[];
  /** Whether a send that stopped part way posted any of them already, which Retry finishes and nothing takes back. */
  readonly landed: boolean;
  readonly sending: boolean;
  /** Whether the last send stopped part way, until the next. */
  readonly failed: boolean;
  /** Writes a held comment's words and files anew. */
  readonly edit: (
    clientKey: string,
    words: string,
    attachments: readonly AgentAttachment[],
  ) => void;
  /** Takes a held comment out of the review at once, saying so with Undo, which puts it back where it stood. */
  readonly remove: (clientKey: string) => void;
  /** Lets every held comment go; offered only while none is posted. */
  readonly discard: () => void;
  /** Sends every held comment, then `summary` on the whole page where it holds words; answers whether all of it landed. */
  readonly send: (summary: string) => Promise<boolean>;
  /** Whether a held comment's edit stands open, which holds the review back until it is saved or canceled. */
  readonly editing: boolean;
  /** Says an edit of a held comment opened or closed, each opening matched by its closing. The same function on every render. */
  readonly markEditing: (clientKey: string, open: boolean) => void;
}

/** A page's review as its pane draws and presses it. */
export interface PageReviewControl extends ReviewControl<HeldComment> {
  /** Holds a comment in the review, starting it where none was held. */
  readonly hold: (comment: Omit<HeldComment, "taskId" | "pageId">) => void;
}

/** The review of one page, at the version shown, of the plan the control holds, held in this window. */
export function usePageReview(
  control: DescriptionCommentsControl | undefined,
  pageId: string,
  version: number,
): PageReviewControl {
  const taskId = control?.taskId;
  const all = useSelector(reviewLines.store);
  const setAll = reviewLines.set;
  // Note that a refused send has no words of its own: the panel says the one line it always does.
  const sends = useAsyncAction<true>(() => true);
  // Note that a held reply is drawn in its thread and in the panel, and each may edit it.
  const { editing, markEditing } = useHeldEdits();

  const held = useMemo(
    () => all.filter((comment) => heldOn(comment, taskId, pageId)),
    [all, taskId, pageId],
  );

  const send = async (summary: string): Promise<boolean> => {
    // Note that an edit standing open would land after the words it changes went, so it is saved or canceled first.
    if (control === undefined || taskId === undefined || editing) return false;
    const words = summary.trim();

    // Note that the summary is held before it goes, so a send that stops part way keeps it, under its key, for the next.
    const last: HeldComment[] =
      words === ""
        ? []
        : [
            {
              taskId,
              pageId,
              clientKey: crypto.randomUUID(),
              version,
              element: undefined,
              words,
              attachments: [],
            },
          ];

    const comments = [...held, ...last];

    if (comments.length === 0) return false;

    return sends.run(async () => {
      if (last.length > 0) setAll((now) => [...now, ...last]);

      // Note that a comment posted held is marked so, so a send that stops after it neither sends it again nor lets it change under the service's copy.
      const sent = await sendReview(control, comments, (clientKey) =>
        setAll((now) =>
          now.map((comment) =>
            comment.clientKey === clientKey ? { ...comment, landed: true } : comment,
          ),
        ),
      );

      if (!sent) return true;
      const keys = new Set(comments.map((comment) => comment.clientKey));
      setAll((now) => now.filter((comment) => !keys.has(comment.clientKey)));

      return undefined;
    });
  };

  const drop = (keep: (comment: HeldComment) => boolean) => setAll((now) => now.filter(keep));

  return {
    held,
    landed: held.some((comment) => comment.landed === true),
    sending: sends.running,
    failed: sends.refusal === true,
    hold: (comment) => {
      if (taskId !== undefined) setAll((now) => [...now, { ...comment, taskId, pageId }]);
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

/**
 * A review's Review press and its Finish your review panel, a page's or a
 * Browser tab's, as a pull request's tab draws them: the count of held
 * comments at its corner; in the panel, where the review goes (`lead`),
 * each held comment (`pendingOf`), the summary, why the last send did not
 * land, then Discard, which asks first, Cancel, and Send review.
 */
export function CommentReviewPress<Held extends PendingComment>({
  review,
  lead,
  pendingOf,
}: {
  review: ReviewControl<Held>;
  /** Where the review goes and as whom, said before what it holds. */
  lead: string;
  /** A held comment as the panel lists it, with its Edit and Delete; none while the review is on its way, since a start out may still post it. */
  pendingOf: (comment: Held, busy: boolean) => ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const count = review.held.length;

  const discarding = useConfirmDialog(
    { subject: count > 0, surfaceOpen: open },
    neverBusyAct(() => {
      review.discard();
    }),
    confirmFailure(FAILURE_SURFACE.DESCRIPTION_COMMENT_DISCARD),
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
              // Note that a retry that lands closes the panel, as Send does.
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
        // Note that a review a stopped send posted part of is finished by Retry, never taken back, as a review submitted on GitHub is not.
        onDiscard={count === 0 || review.landed ? undefined : discarding.ask}
        onSent={(done) => {
          // Note that a summary goes into the review as it is sent, so it is let go of here whether or not the rest lands.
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
