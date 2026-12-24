import type { GitHubPerson, PendingReviewComment, ReviewThread } from "@repo/features/agent-wire";
import { PENDING_WORD } from "@repo/features/pending-review";
import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { IRREVERSIBLE_WORDS } from "@repo/features/words";
import {
  CONFIRM_LOSS,
  Comment,
  ConfirmDialog,
  type DialogQuestion,
  nextRowOrHead,
  QuietWords,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { createContext, type ReactNode, useContext, useState } from "react";
import { ActorRef, commentAuthor } from "../actor-ref.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { confirmFailure } from "../failure-report.js";
import { CommentMenu, CommentTools } from "./comment-menu.js";
import { MESSAGE_MENU_CHORD } from "./message-menu-chords.js";
import { useNamer } from "./pull-request-people.js";
import { noop, useThreadWriting } from "./pull-request-thread-actions.js";
import { PullRequestWriteNote, usePullRequestWrites } from "./pull-request-writes.js";
import { ReplyForm, type ReplyFormWords } from "./reply-form.js";

export const PENDING_WORDS = {
  PENDING: PENDING_WORD,
  EDIT: "Edit",
  DELETE: "Delete",
} as const;

const EDIT_WORDS: ReplyFormWords = {
  field: "Pending comment",
  placeholder: "Edit comment",
  cancel: "Cancel",
  send: "Save",
  sending: "Saving",
};

const DELETE_QUESTION: DialogQuestion = {
  title: "Delete this pending comment?",
  body: IRREVERSIBLE_WORDS,
  verb: "Delete comment",
  running: "Deleting",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
};

export type PendingComments = ReadonlyMap<string, PendingReviewComment>;

const PendingCommentsContext = createContext<PendingComments>(new Map());

export const PendingCommentsProvider = PendingCommentsContext.Provider;

export function usePendingComment(key: string | undefined): PendingReviewComment | undefined {
  const pending = useContext(PendingCommentsContext);

  return key === undefined ? undefined : pending.get(key);
}

const PendingSurfaceContext = createContext(true);

export const PendingSurfaceProvider = PendingSurfaceContext.Provider;

export function usePendingThread(thread: ReviewThread): boolean {
  return usePendingComment(thread.comments[0]?.url) !== undefined;
}

export function PendingWords(): React.JSX.Element {
  return (
    <QuietWords>
      <ReplayUnmask>{PENDING_WORDS.PENDING}</ReplayUnmask>
    </QuietWords>
  );
}

export interface PendingActs {
  readonly menu: ReactNode;
  readonly body: (words: ReactNode) => ReactNode;
}

export function usePendingActs(
  draft: PendingReviewComment | undefined,
  onAct?: (() => void) | undefined,
): PendingActs {
  const writing = useThreadWriting();
  const writes = usePullRequestWrites(writing?.onWritten ?? noop);
  const [editing, setEditing] = useState(false);
  const surfaceOpen = useContext(PendingSurfaceContext);

  const deleting = useConfirmDialog(
    writes.confirmAct({
      action: PULL_REQUEST_ACTION.DELETE_REVIEW_COMMENT,
      commentId: draft?.id ?? "",
    }),
    confirmFailure(FAILURE_SURFACE.PULL_REQUEST_COMMENT_DELETE),
    { subject: draft !== undefined, surfaceOpen },
  );

  const out = writes.pending;

  const groups: MenuAction[][] =
    draft === undefined || writing === undefined || editing || out !== undefined
      ? []
      : [
          [
            {
              label: PENDING_WORDS.EDIT,
              icon: <GLYPH.RENAME />,
              onSelect: () => {
                onAct?.();
                setEditing(true);
              },
              chord: MESSAGE_MENU_CHORD.EDIT,
            },
          ],
          [
            {
              label: PENDING_WORDS.DELETE,
              icon: <GLYPH.DELETE />,
              danger: true,
              onSelect: () => {
                onAct?.();
                deleting.ask();
              },
              chord: MESSAGE_MENU_CHORD.DELETE,
            },
          ],
        ];

  const body = (words: ReactNode): ReactNode =>
    draft === undefined ? (
      words
    ) : (
      <div className="flex min-w-0 flex-col gap-item-gap">
        {editing && writing !== undefined ? (
          <ReplyForm
            words={EDIT_WORDS}
            start={writing.edits.of(draft.id) ?? draft.body}
            busy={out !== undefined}
            sending={out === PULL_REQUEST_ACTION.EDIT_REVIEW_COMMENT}
            onWrite={(next) => writing.edits.keep(draft.id, next === draft.body ? undefined : next)}
            onSend={(next) =>
              writes.write(
                {
                  action: PULL_REQUEST_ACTION.EDIT_REVIEW_COMMENT,
                  commentId: draft.id,
                  body: next,
                },
                () => {
                  writing.edits.keep(draft.id, undefined);
                  setEditing(false);
                },
              )
            }
            onLeave={() => setEditing(false)}
            onDiscard={() => {
              writing.edits.keep(draft.id, undefined);
              setEditing(false);
            }}
          />
        ) : (
          words
        )}
        <PullRequestWriteNote writes={writes} className="pull-request-thread-note" />
        <ConfirmDialog
          open
          confirm={deleting}
          question={DELETE_QUESTION}
          restoreTo={nextRowOrHead}
        />
      </div>
    );

  return { menu: <CommentMenu groups={groups} />, body };
}

export function PendingComment({
  draft,
  head,
  words,
}: {
  draft: PendingReviewComment;
  head: { readonly person: GitHubPerson; readonly at: number; readonly now: number };
  words: ReactNode;
}): React.JSX.Element {
  const acts = usePendingActs(draft);
  const writer = useNamer()(head.person);

  return (
    <Comment
      author={commentAuthor(writer)}
      nameRef={<ActorRef actor={writer} nameOnly />}
      at={head.at}
      now={head.now}
      status={<PendingWords />}
      trailing={<CommentTools>{acts.menu}</CommentTools>}
    >
      {acts.body(words)}
    </Comment>
  );
}
