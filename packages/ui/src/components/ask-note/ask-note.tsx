import { useState } from "react";
import { DENY_NOTE_WORDS } from "../approval-actions/approval-actions.js";
import { TextField } from "../text-field/text-field.js";

const DENY_WITH_NOTE = "Deny with note";

export interface AskNote {
  readonly note: string | undefined;
  readonly denyLabel: string;
  readonly setWords: (words: string) => void;
  readonly words: string;
}

export function useAskNote(): AskNote {
  const [words, setWords] = useState("");
  const trimmed = words.trim();
  const note = trimmed === "" ? undefined : trimmed;

  return {
    note,
    denyLabel: note === undefined ? DENY_NOTE_WORDS.DENY : DENY_WITH_NOTE,
    setWords,
    words,
  };
}

export function AskNoteField({
  note,
  maxLength,
  onDeny,
}: {
  note: AskNote;
  maxLength: number;
  onDeny: () => void;
}): React.JSX.Element {
  return (
    <TextField
      label={DENY_NOTE_WORDS.LABEL}
      placeholder={DENY_NOTE_WORDS.PLACEHOLDER}
      value={note.words}
      onChange={note.setWords}
      maxLength={maxLength}
      onEnter={onDeny}
    />
  );
}
