import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { useRef, useState } from "react";
import {
  COMMENT_FIELD,
  COMMENT_MODE,
  CommentComposer,
  NO_REVIEW,
  overCommentBound,
} from "./comment-composer.js";
import {
  PullRequestWriteNote,
  type PullRequestWrites,
  type ReadAgain,
  usePullRequestWrites,
} from "./pull-request-writes.js";

const COMMENT_WORDS = {
  TITLE: "Add a comment",
  FIELD: "Comment",
  PLACEHOLDER: "Add a comment",
  SEND: "Comment",
  SENDING: "Commenting",
} as const;

export interface PullRequestComment {
  readonly writes: PullRequestWrites;
  readonly body: string;
  readonly setBody: (body: string) => void;
}

export function usePullRequestComment(onWritten: ReadAgain): PullRequestComment {
  const writes = usePullRequestWrites(onWritten);
  const [body, setBody] = useState("");

  return { writes, body, setBody };
}

export function PullRequestCommentBox({
  comment,
}: {
  comment: PullRequestComment;
}): React.JSX.Element {
  const { writes, body, setBody } = comment;
  const sending = writes.pending !== undefined;
  const field = useRef<HTMLElement>(null);
  const blank = body.trim() === "" || overCommentBound(body);

  const send = () => {
    if (blank || sending) return;
    writes.write({ action: PULL_REQUEST_ACTION.COMMENT, body }, () => setBody(""));
  };

  return (
    <section
      className="pull-request-section pull-request-comment-box flex flex-col gap-control-gap"
      aria-label={COMMENT_WORDS.TITLE}
    >
      <CommentComposer
        mode={COMMENT_MODE.REPLY}
        field={{
          kind: COMMENT_FIELD.MARKDOWN,
          label: COMMENT_WORDS.FIELD,
          placeholder: COMMENT_WORDS.PLACEHOLDER,
          value: body,
          onChange: setBody,
          onSubmit: send,
          onLeave: () => field.current?.blur(),
          busy: sending,
          fieldRef: field,
        }}
        review={NO_REVIEW}
        send={{
          label: COMMENT_WORDS.SEND,
          empty: blank,
          held: false,
          busy: sending,
          busyLabel: COMMENT_WORDS.SENDING,
        }}
      />
      <PullRequestWriteNote writes={writes} className="pull-request-comment-note" />
    </section>
  );
}
