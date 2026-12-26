import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "@repo/ui";
import { useState } from "react";
import { CommentEditor, overCommentBound } from "./comment-editor.js";
import { REPLY_VARIANT } from "./comment-variant.js";

const EDIT_WORDS = {
  FIELD: "Pending comment",
  PLACEHOLDER: "Edit comment",
  CANCEL: "Cancel",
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
    <CommentEditor
      variant={REPLY_VARIANT.EDIT}
      label={EDIT_WORDS.FIELD}
      placeholder={EDIT_WORDS.PLACEHOLDER}
      value={body}
      onChange={(next) => {
        setBody(next);
        onWrite(next);
      }}
      busy={busy}
      focus
      onSubmit={send}
      onCancel={() => {
        if (!busy) onLeave();
      }}
      actions={
        <Button
          variant={BUTTON_VARIANT.QUIET}
          size={BUTTON_SIZE.COMPACT}
          disabled={busy}
          onClick={onDiscard}
        >
          {EDIT_WORDS.CANCEL}
        </Button>
      }
      send={{
        label: EDIT_WORDS.SEND,
        empty: blank,
        held: busy && !sending,
        onSend: send,
        busy: sending,
        busyLabel: EDIT_WORDS.SENDING,
      }}
    />
  );
}
