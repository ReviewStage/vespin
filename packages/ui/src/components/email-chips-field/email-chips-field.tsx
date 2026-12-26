import { type ClipboardEvent, type KeyboardEvent, type Ref, useRef, useState } from "react";
import { isComposingKey } from "../../composing-key.js";
import { AlertIcon, CheckIcon } from "../../icons/lucide-glyphs.js";
import { ChipsField } from "../chips-field/chips-field.js";
import type { FieldControl } from "../form-field/form-field.js";

export const EMAIL_CHIP_STATE = {
  DRAFT: "draft",
  BAD: "bad",
  SENDING: "sending",
  SENT: "sent",
  REFUSED: "refused",
} as const;

export type EmailChipState = (typeof EMAIL_CHIP_STATE)[keyof typeof EMAIL_CHIP_STATE];

export interface EmailChip {
  readonly id: string;
  readonly words: string;
  readonly typed: string;
  readonly state: EmailChipState;
  readonly reason?: string | undefined;
}

export type RepeatedChipIds = readonly EmailChip["id"][];

function endsAddress(words: string): boolean {
  if (words.lastIndexOf("<") > words.lastIndexOf(">")) return false;

  if ((words.split('"').length - 1) % 2 === 1) return false;
  const last = words.at(-1);

  if (last === "," || last === ";") return true;

  if (last === undefined || last.trim() !== "") return false;
  const kept = words.trimEnd();

  const lastWord = kept.slice(
    Math.max(kept.lastIndexOf(" "), kept.lastIndexOf("\t"), kept.lastIndexOf("\n")) + 1,
  );

  return lastWord.includes("@");
}

const SPLIT = /[\s,;]+/;

const NOT_AUTOFILLED = {
  autoComplete: "invitees",
  "data-1p-ignore": true,
  "data-lpignore": "true",
  "data-bwignore": true,
  "data-form-type": "other",
} as const;

function isWrong(chip: EmailChip): boolean {
  return chip.state === EMAIL_CHIP_STATE.BAD || chip.state === EMAIL_CHIP_STATE.REFUSED;
}

function isSettled(chip: EmailChip): boolean {
  return chip.state === EMAIL_CHIP_STATE.SENDING || chip.state === EMAIL_CHIP_STATE.SENT;
}

function ChipAvatar({ chip }: { chip: EmailChip }): React.JSX.Element {
  return (
    <span className="ui-tag__avatar" aria-hidden="true">
      {isWrong(chip) ? (
        <AlertIcon />
      ) : chip.state === EMAIL_CHIP_STATE.SENT ? (
        <CheckIcon />
      ) : (
        (Array.from(chip.words)[0] ?? "").toUpperCase()
      )}
    </span>
  );
}

export function EmailChipsField({
  chips,
  typed,
  onTyped,
  onAdd,
  onRemove,
  field,
  label,
  placeholder,
  disabled,
  onSubmit,
  ref,
}: {
  chips: readonly EmailChip[];
  typed: string;
  onTyped: (typed: string) => void;
  onAdd: (typed: string) => RepeatedChipIds;
  onRemove: (id: string) => void;
  field?: FieldControl | undefined;
  label?: string | undefined;
  placeholder: string;
  disabled?: boolean | undefined;
  onSubmit?: (() => void) | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
}): React.JSX.Element {
  const [flash, setFlash] = useState<RepeatedChipIds>([]);
  const [said, setSaid] = useState("");
  const skipBlurCommit = useRef(false);

  const commit = (text: string) => {
    onTyped("");
    const words = text.split(SPLIT).filter(Boolean).join(" ");

    if (words === "") return;
    const repeated = onAdd(text);
    setFlash(repeated);
    setSaid(repeated.length > 0 ? "Already added" : `${words} added`);
  };

  const remove = (id: string) => {
    onRemove(id);
    setSaid(`${chips.find((chip) => chip.id === id)?.words ?? ""} removed`);
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>): boolean => {
    if (isComposingKey(event)) return true;
    const blank = typed.trim() === "";

    if (event.key === "Enter") {
      event.preventDefault();
      commit(typed);

      if (blank || event.metaKey || event.ctrlKey) onSubmit?.();

      return true;
    }

    if (event.key === "Tab" && !blank) {
      skipBlurCommit.current = true;
      commit(typed);

      return true;
    }

    return false;
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");

    if (!SPLIT.test(text.trim())) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    const before = typed.slice(0, selectionStart ?? typed.length);
    const after = typed.slice(selectionEnd ?? typed.length);
    commit(`${before} ${text} ${after}`);
  };

  return (
    <ChipsField
      ref={ref}
      chips={chips.map((chip) => ({
        id: chip.id,
        words: chip.words,
        mark: <ChipAvatar chip={chip} />,
        hint: chip.reason === undefined ? undefined : `${chip.words}: ${chip.reason}`,
        state: chip.state,
        wrong: isWrong(chip),
        busy: chip.state === EMAIL_CHIP_STATE.SENDING,
        fixed: isSettled(chip),
      }))}
      typed={typed}
      onTyped={(next) => {
        skipBlurCommit.current = false;

        if (endsAddress(next)) commit(next);
        else onTyped(next.trimStart());
      }}
      onKey={onKey}
      onRemove={remove}
      onEdit={(id) => {
        const chip = chips.find((each) => each.id === id);

        if (chip === undefined) return;
        remove(id);
        onTyped(chip.typed);
      }}
      flash={flash}
      onFlashed={() => setFlash([])}
      message={chips.find((chip) => isWrong(chip) && chip.reason !== undefined)?.reason}
      said={said}
      field={field}
      label={label}
      placeholder={chips.length > 0 ? "Add more" : placeholder}
      disabled={disabled}
      input={{
        inputMode: "email",
        ...NOT_AUTOFILLED,
        onPaste,
        onBlur: () => {
          if (skipBlurCommit.current) {
            skipBlurCommit.current = false;

            return;
          }

          commit(typed);
        },
      }}
    />
  );
}
