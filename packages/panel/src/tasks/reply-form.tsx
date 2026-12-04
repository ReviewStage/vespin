import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useState } from "react";
import { CommentEditor, overCommentBound } from "./comment-editor.js";
import { REPLY_VARIANT } from "./comment-variant.js";

export interface ReplyFormWords {
  readonly field: string;
  readonly placeholder: string;
  readonly cancel: string;
  readonly send: string;
  readonly sending: string;
}

export function ReplyForm({
  words,
  start,
  busy,
  sending,
  onWrite,
  onSend,
  onLeave,
  onDiscard,
}: {
  words: ReplyFormWords;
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
      label={words.field}
      placeholder={words.placeholder}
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
          <ReplayUnmask>{words.cancel}</ReplayUnmask>
        </Button>
      }
      send={{
        label: words.send,
        empty: blank,
        held: busy && !sending,
        onSend: send,
        busy: sending,
        busyLabel: words.sending,
      }}
    />
  );
}
