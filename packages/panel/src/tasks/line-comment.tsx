import {
  PULL_REQUEST_ACTION,
  REVIEW_COMMENT_MODE,
  type ReviewCommentMode,
} from "@repo/features/pull-request-write-wire";
import { Button } from "@repo/ui";
import { isComposingKey } from "@repo/ui/composing-key";
import { useState } from "react";
import { type CommentLines, commentLinesLabel } from "./changes-model.js";
import { CommentCard } from "./comment-card.js";
import {
  COMMENT_FIELD,
  COMMENT_MODE,
  COMMENT_REVIEW,
  CommentComposer,
  overCommentBound,
} from "./comment-composer.js";
import {
  PullRequestWriteNote,
  type ReadAgain,
  usePullRequestWrites,
  WRITE_NOTE,
} from "./pull-request-writes.js";

const NOTE_CLASS = "line-comment-note m-0 text-caption-inline text-muted-foreground";

const LINE_WORDS = {
  FIELD: "Comment",
  PLACEHOLDER: "Add a comment",
  SINGLE: "Add single comment",
  ADD: "Add review comment",
  SENDING: "Commenting",
  REFRESH: "Refresh changes",
  NO_HEAD: "Refresh changes to comment on these lines.",
} as const;

export type PendingReview = { readonly comments: number } | null | undefined;

export function LineComment({
  path,
  lines,
  headSha,
  pending,
  body,
  onBody,
  suggestion,
  onActive,
  onClose,
  onWritten,
  onRefresh,
}: {
  path: string;
  lines: CommentLines;
  headSha: string | undefined;
  pending: PendingReview;
  body: string;
  onBody: (body: string) => void;
  suggestion: string | undefined;
  onActive?: (() => void) | undefined;
  onClose: () => void;
  onWritten: ReadAgain;
  onRefresh: () => void;
}): React.JSX.Element {
  const writes = usePullRequestWrites(onWritten);
  const [sentAs, setSentAs] = useState<ReviewCommentMode | undefined>(undefined);
  const sending = writes.pending !== undefined;
  const blank = body.trim() === "" || overCommentBound(body);
  const holding = pending != null;

  const send = (mode: ReviewCommentMode) => {
    if (blank || sending || headSha === undefined) return;
    setSentAs(mode);
    writes.write(
      { action: PULL_REQUEST_ACTION.ADD_REVIEW_COMMENT, mode, path, ...lines, body, headSha },
      () => {
        onBody("");
        onClose();
      },
    );
  };

  const first = holding ? REVIEW_COMMENT_MODE.REVIEW : REVIEW_COMMENT_MODE.SINGLE;

  return (
    <CommentCard
      className="line-comment max-w-line-comment"
      count={commentLinesLabel(lines)}
      onClose={onClose}
      held={sending}
      onFocus={onActive}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isComposingKey(event)) return;
        event.preventDefault();
        event.stopPropagation();

        if (!sending) onClose();
      }}
      composer={
        <div className="ui-ct__composer flex flex-col gap-control-gap">
          <CommentComposer
            mode={COMMENT_MODE.NEW}
            field={{
              kind: COMMENT_FIELD.MARKDOWN,
              label: LINE_WORDS.FIELD,
              placeholder: LINE_WORDS.PLACEHOLDER,
              value: body,
              onChange: onBody,
              onSubmit: () => send(first),
              onLeave: () => {
                if (!sending) onClose();
              },
              busy: sending,
              focus: true,
              suggestion,
            }}
            review={
              holding
                ? { kind: COMMENT_REVIEW.OPEN, addLabel: LINE_WORDS.ADD }
                : {
                    kind: COMMENT_REVIEW.CAN_START,
                    onStart: () => send(REVIEW_COMMENT_MODE.REVIEW),
                    busy: sending && sentAs === REVIEW_COMMENT_MODE.REVIEW,
                    busyLabel: LINE_WORDS.SENDING,
                  }
            }
            send={{
              label: LINE_WORDS.SINGLE,
              empty: blank,
              held: headSha === undefined || (sending && sentAs !== first),
              busy: sending && sentAs === first,
              busyLabel: LINE_WORDS.SENDING,
            }}
          />
          {headSha === undefined ? <p className={NOTE_CLASS}>{LINE_WORDS.NO_HEAD}</p> : null}
          <PullRequestWriteNote writes={writes} className={NOTE_CLASS} />
          {headSha === undefined || writes.note?.kind === WRITE_NOTE.WORDS ? (
            <div className="flex">
              <Button onClick={onRefresh}>{LINE_WORDS.REFRESH}</Button>
            </div>
          ) : null}
        </div>
      }
    />
  );
}
