import { type ClipboardEvent, type KeyboardEvent, type Ref, useId, useRef, useState } from "react";
import { isComposingKey } from "../../composing-key.js";
import { AlertIcon, CheckIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import type { FieldControl } from "../form-field/form-field.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";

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
  chips: tags,
  typed: draft,
  onTyped: setDraft,
  onAdd,
  onRemove,
  field,
  label,
  placeholder,
  disabled = false,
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
  const autoId = useId();
  const messageId = `${autoId}-message`;
  const liveId = `${autoId}-live`;

  const [armed, setArmed] = useState(false);
  const [flash, setFlash] = useState<RepeatedChipIds>([]);
  const [said, setSaid] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const skipBlurCommit = useRef(false);

  const message = tags.find((t) => isWrong(t) && t.reason !== undefined)?.reason;
  const invalid = field?.["aria-invalid"] === true || tags.some(isWrong);

  const commit = (text: string) => {
    setDraft("");
    const words = text.split(SPLIT).filter(Boolean).join(" ");

    if (words === "") return;
    const repeated = onAdd(text);
    setFlash(repeated);
    setSaid(repeated.length > 0 ? "Already added" : `${words} added`);
    const at = tags.findIndex((t) => repeated.includes(t.id));

    if (at !== -1) chips()[at]?.scrollIntoView({ block: "nearest" });
  };

  const remove = (tag: EmailChip, focusInput = true) => {
    onRemove(tag.id);
    setSaid(`${tag.words} removed`);

    if (focusInput) input.current?.focus();
  };

  const edit = (tag: EmailChip) => {
    remove(tag);
    setDraft(tag.typed);
  };

  const chips = () => [...(box.current?.querySelectorAll<HTMLElement>(".ui-tag__chip") ?? [])];

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(e)) return;
    const blank = draft.trim() === "";

    if (e.key === "Enter") {
      e.preventDefault();
      commit(draft);

      if (blank || e.metaKey || e.ctrlKey) onSubmit?.();

      return;
    }

    if (e.key === "Tab" && !blank) {
      skipBlurCommit.current = true;
      commit(draft);

      return;
    }

    const last = tags.at(-1);

    if (e.key === "Backspace" && !draft && last !== undefined && !isSettled(last)) {
      e.preventDefault();

      if (armed) remove(last);
      setArmed(!armed);

      return;
    }

    if (e.key === "ArrowLeft" && e.currentTarget.selectionStart === 0 && tags.length > 0) {
      e.preventDefault();
      chips().at(-1)?.focus();

      return;
    }

    if (e.key === "Escape" && draft) {
      e.preventDefault();
      e.stopPropagation();
      setDraft("");
    }

    setArmed(false);
  };

  const onChipKey = (e: KeyboardEvent<HTMLElement>, tag: EmailChip, i: number) => {
    const list = chips();

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      list[Math.max(0, i - 1)]?.focus();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      (list[i + 1] ?? input.current)?.focus();
    } else if (disabled || isSettled(tag)) {
      return;
    } else if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      remove(tag, false);
      (list[i + 1] ?? input.current)?.focus();
    } else if (e.key === "Enter" && isWrong(tag)) {
      e.preventDefault();
      edit(tag);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");

    if (!SPLIT.test(text.trim())) return;
    e.preventDefault();
    const { selectionStart, selectionEnd } = e.currentTarget;
    const before = draft.slice(0, selectionStart ?? draft.length);
    const after = draft.slice(selectionEnd ?? draft.length);
    commit(`${before} ${text} ${after}`);
  };

  return (
    <ReplayPrivate>
      <div
        className="ui-tag"
        data-invalid={invalid || undefined}
        data-disabled={disabled || undefined}
      >
        <div
          ref={box}
          className="ui-tag__box"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
              input.current?.focus();
            }
          }}
        >
          {tags.map((t, i) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: a chip takes focus from the arrow keys and answers its own keys; its remove button is the pointer's.
            <span
              key={t.id}
              className="ui-tag__chip"
              tabIndex={-1}
              title={t.reason === undefined ? t.words : `${t.words}: ${t.reason}`}
              aria-busy={t.state === EMAIL_CHIP_STATE.SENDING || undefined}
              data-state={t.state}
              data-wrong={isWrong(t) || undefined}
              data-armed={(armed && i === tags.length - 1) || undefined}
              data-flash={flash.includes(t.id) || undefined}
              onClick={() => {
                if (!disabled && isWrong(t)) edit(t);
              }}
              onKeyDown={(e) => onChipKey(e, t, i)}
              onAnimationEnd={(e) => {
                if (e.animationName === "ui-tag-flash") setFlash([]);
              }}
            >
              <ChipAvatar chip={t} />
              <Text
                as={TEXT_ELEMENT.SPAN}
                variant={TEXT_VARIANT.INHERIT}
                truncate
                className="ui-tag__text"
              >
                {t.words}
              </Text>
              {!disabled && !isSettled(t) && (
                <button
                  type="button"
                  className="ui-tag__remove"
                  tabIndex={-1}
                  aria-label={`Remove ${t.words}`}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    remove(t);
                  }}
                >
                  <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                    <path d="M3 3l6 6M9 3l-6 6" />
                  </svg>
                </button>
              )}
            </span>
          ))}
          <input
            ref={joinRefs(input, ref)}
            id={field?.id}
            className="ui-tag__input"
            type="text"
            inputMode="email"
            {...NOT_AUTOFILLED}
            autoCapitalize="off"
            value={draft}
            placeholder={tags.length > 0 ? "Add more" : placeholder}
            disabled={disabled}
            dir="auto"
            spellCheck={false}
            aria-label={field === undefined ? label : undefined}
            aria-required={field?.["aria-required"]}
            aria-invalid={invalid || undefined}
            aria-describedby={[field?.["aria-describedby"], message && messageId, liveId]
              .filter(Boolean)
              .join(" ")}
            onChange={(e) => {
              const v = e.target.value;
              skipBlurCommit.current = false;
              setArmed(false);

              if (endsAddress(v)) commit(v);
              else setDraft(v.trimStart());
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={() => {
              setArmed(false);

              if (skipBlurCommit.current) {
                skipBlurCommit.current = false;

                return;
              }

              commit(draft);
            }}
          />
        </div>
        {message !== undefined && (
          <div className="ui-tag__foot">
            <p className="ui-tag__message" id={messageId} aria-live="polite">
              {message}
            </p>
          </div>
        )}
        <span className="ui-tag__sr" id={liveId} role="status">
          {said}
        </span>
      </div>
    </ReplayPrivate>
  );
}
