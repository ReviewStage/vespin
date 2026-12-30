import { useState } from "react";
import {
  COMMENT_FIELD,
  COMMENT_MODE,
  CommentComposer,
  NO_REVIEW,
  overCommentBound,
} from "./comment-composer.js";

const EDIT_WORDS = {
  FIELD: "Pending comment",
  PLACEHOLDER: "Edit comment",
  SEND: "Save",
  SENDING: "Saving",
} as const;

export function ReplyForm({
  start,
  busy,
  sending,
  onWrite,
  onSend,
  onLeave,
  onDiscard,
}: {
  start: string;
  busy: boolean;
  sending: boolean;
  onWrite: (body: string) => void;
  onSend: (body: string) => void;
  onLeave: () => void;
  onDiscard: () => void;
}): React.JSX.Element {
  const [body, setBody] = useState(start);
  const blank = body.trim() === "" || overCommentBound(body);

  const send = () => {
    if (!blank && !busy) onSend(body);
  };

  return (
    <CommentComposer
      mode={COMMENT_MODE.EDIT}
      field={{
        kind: COMMENT_FIELD.MARKDOWN,
        label: EDIT_WORDS.FIELD,
        placeholder: EDIT_WORDS.PLACEHOLDER,
        value: body,
        onChange: (next) => {
          setBody(next);
          onWrite(next);
        },
        onSubmit: send,
        onLeave: () => {
          if (!busy) onLeave();
        },
        busy,
        focus: true,
      }}
      review={NO_REVIEW}
      onCancel={onDiscard}
      send={{
        label: EDIT_WORDS.SEND,
        empty: blank,
        held: busy && !sending,
        busy: sending,
        busyLabel: EDIT_WORDS.SENDING,
      }}
    />
  );
}
