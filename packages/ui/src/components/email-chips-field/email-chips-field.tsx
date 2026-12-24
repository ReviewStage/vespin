import { identityLetter } from "@repo/features/workspace-tile";
import { type ClipboardEvent, type KeyboardEvent, type Ref, useRef } from "react";
import { isComposingKey } from "../../composing-key.js";
import { AlertIcon, CheckIcon, RemoveIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { ANNOUNCE, announce } from "../announcer/announcer.js";
import { ChipName } from "../chip/chip.js";
import type { FieldControl } from "../form-field/form-field.js";
import { LANDED, land } from "../landed/landed.js";
import { Tooltip } from "../tooltip/hint.js";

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

function pastedList(pasted: string): boolean {
  const kept = pasted.trim();

  return [" ", "\t", "\n", ",", ";"].some((mark) => kept.includes(mark));
}

const WELL =
  "ui-email-chips box-border flex w-full min-w-0 min-h-email-chips max-h-text-area-grow-max flex-wrap items-center gap-chip-tight overflow-y-auto overscroll-contain rounded-ui-10 border border-border bg-field px-ui-6 py-email-chips-block shadow-email-chips cursor-text transition-[border-color,background-color] duration-(--ui-duration-quick) ease-plain hover:border-border-strong focus-within:border-email-chips-focus focus-within:bg-field-focus data-invalid:border-destructive data-invalid:bg-email-chips-invalid aria-disabled:cursor-default aria-disabled:border-border aria-disabled:opacity-disabled";

const NOT_AUTOFILLED = {
  autoComplete: "invitees",
  "data-1p-ignore": true,
  "data-lpignore": "true",
  "data-bwignore": true,
  "data-form-type": "other",
} as const;

const TYPING =
  "ui-email-chips-typing m-0 h-email-chip min-w-email-chips-typing flex-[1_0_var(--spacing-email-chips-typing)] border-0 bg-transparent px-ui-6 py-0 font-body text-caption font-text text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-default pointer-coarse:h-email-chip-touch pointer-coarse:text-caption-touch";

const CHIP =
  "ui-email-chip relative isolate m-0 box-border inline-flex h-email-chip min-w-0 max-w-full items-center gap-email-chips-block rounded-email-chip border border-muted bg-muted px-ui-2 font-body text-caption font-caption leading-caption text-foreground whitespace-nowrap cursor-default pointer-coarse:h-email-chip-touch";

const FACE =
  "m-0 inline-flex min-w-0 items-center gap-email-chips-block border-0 bg-transparent p-0 text-inherit font-[inherit] leading-caption last:pe-ui-6";

const MARK =
  "flex size-email-chip-mark flex-none items-center justify-center rounded-full [&>svg]:size-ui-12";

const LETTER = "bg-muted text-muted-foreground text-email-chip-letter font-label leading-none";

const REMOVE =
  "ui-email-chip-remove relative m-0 flex size-email-chip-mark flex-none items-center justify-center rounded-email-chip-remove border-0 bg-transparent p-0 text-soft-foreground cursor-press transition-[background-color,color] duration-(--ui-duration-quick) ease-plain before:absolute before:-inset-ui-4 before:content-[''] hover:bg-fill-selected hover:text-foreground pointer-coarse:size-ui-24 [&>svg]:size-chip-remove-glyph";

function ChipMark({ chip }: { chip: EmailChip }): React.JSX.Element {
  switch (chip.state) {
    case EMAIL_CHIP_STATE.DRAFT:
      return (
        <span className={`${MARK} ${LETTER}`} aria-hidden="true">
          <ReplayPrivate>{identityLetter(chip.words)}</ReplayPrivate>
        </span>
      );
    case EMAIL_CHIP_STATE.SENDING:
      return (
        <span className={MARK} aria-hidden="true">
          <span className="size-ui-6 rounded-full bg-working" />
        </span>
      );
    case EMAIL_CHIP_STATE.SENT:
      return (
        <span className={`${MARK} text-complete`}>
          <CheckIcon />
        </span>
      );
    case EMAIL_CHIP_STATE.BAD:
    case EMAIL_CHIP_STATE.REFUSED:
      return (
        <span className={`${MARK} text-destructive`}>
          <AlertIcon />
        </span>
      );
  }
}

function AddressChip({
  chip,
  onRemove,
  onEdit,
  disabled,
}: {
  chip: EmailChip;
  onRemove: () => void;
  onEdit: () => void;
  disabled: boolean;
}): React.JSX.Element {
  const settled = chip.state === EMAIL_CHIP_STATE.SENDING || chip.state === EMAIL_CHIP_STATE.SENT;

  const words = (
    <>
      <ChipMark chip={chip} />
      <ChipName>
        <ReplayPrivate>{chip.words}</ReplayPrivate>
      </ChipName>
    </>
  );

  if (disabled || settled) {
    return (
      <span className={CHIP} aria-busy={chip.state === EMAIL_CHIP_STATE.SENDING ? true : undefined}>
        <span className={FACE}>{words}</span>
      </span>
    );
  }

  const face = (
    <button type="button" className={`${FACE} cursor-press`} onClick={onEdit}>
      {words}
      <span
        className="pointer-events-none absolute -inset-px rounded-email-chip"
        data-focus-ring=""
        aria-hidden="true"
      />
    </button>
  );

  return (
    <span className={CHIP}>
      {chip.reason === undefined ? face : <Tooltip label={chip.reason}>{face}</Tooltip>}
      <button
        type="button"
        className={REMOVE}
        aria-label={`Remove ${chip.words}`}
        onClick={onRemove}
      >
        <RemoveIcon />
      </button>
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
  const well = useRef<HTMLDivElement | null>(null);
  const words = useRef<HTMLInputElement | null>(null);

  const drawn = () =>
    chips.flatMap((chip, at) => {
      const element = well.current?.children[at];

      return element instanceof HTMLElement ? [{ chip, element }] : [];
    });

  const take = (words: string) => {
    onTyped("");

    if (words.trim() === "") return;
    const repeated = onAdd(words);
    const held = drawn().filter(({ chip }) => repeated.includes(chip.id));

    if (held.length === 0) return;
    held[0]?.element.scrollIntoView({ block: "nearest" });

    for (const { element } of held) land(element, LANDED.HELD);

    announce(ANNOUNCE.POLITE, "Already added");
  };

  const lift = (chip: EmailChip) => {
    onRemove(chip.id);
    words.current?.focus();
  };

  const edit = (chip: EmailChip) => {
    lift(chip);
    onTyped(chip.typed);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(event)) return;
    const blank = typed.trim() === "";

    if (event.key === "Enter") {
      event.preventDefault();
      take(typed);

      if (blank || event.metaKey || event.ctrlKey) onSubmit?.();
    } else if (event.key === "Tab" && !blank) {
      event.preventDefault();
      take(typed);
    } else if (event.key === "Backspace" && typed === "") {
      const last = chips.at(-1);

      const locked =
        last?.state === EMAIL_CHIP_STATE.SENDING || last?.state === EMAIL_CHIP_STATE.SENT;

      if (last === undefined || locked) return;
      event.preventDefault();
      edit(last);
    }
  };

  const onWalk = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;

    const stops = drawn().flatMap(({ chip, element }) => {
      const face = element.querySelector("button");

      return face === null ? [] : [{ chip, element, face }];
    });

    const { target } = event;

    if (target === words.current) {
      const last = stops.at(-1);

      if (event.key !== "ArrowLeft" || typed !== "" || last === undefined) return;
      event.preventDefault();
      last.face.focus();

      return;
    }

    const at = stops.findIndex(({ element }) => target instanceof Node && element.contains(target));

    const stop = stops[at];

    if (stop === undefined) return;
    const after = stops[at + 1]?.face ?? words.current;

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      stops[at - 1]?.face.focus();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      after?.focus();
    } else if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      onRemove(stop.chip.id);
      after?.focus();
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text");

    if (!pastedList(pasted)) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    const before = typed.slice(0, selectionStart ?? typed.length);
    const after = typed.slice(selectionEnd ?? typed.length);
    take(`${before} ${pasted} ${after}`);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the well's bare ground lands the caret in its words for the pointer alone, as a press inside a field's box does; its keys are those that bubble from the words and the chips' own buttons.
    <div
      ref={well}
      className={WELL}
      aria-disabled={disabled ? true : undefined}
      data-invalid={field?.["aria-invalid"] ? "" : undefined}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget || disabled) return;
        event.preventDefault();
        words.current?.focus();
      }}
      onKeyDown={onWalk}
    >
      {chips.map((chip) => (
        <AddressChip
          key={chip.id}
          chip={chip}
          disabled={disabled}
          onRemove={() => lift(chip)}
          onEdit={() => edit(chip)}
        />
      ))}
      <input
        ref={joinRefs(words, ref)}
        id={field?.id}
        className={TYPING}
        type="text"
        inputMode="email"
        {...NOT_AUTOFILLED}
        autoCapitalize="off"
        spellCheck={false}
        value={typed}
        disabled={disabled}
        placeholder={chips.length === 0 ? placeholder : disabled ? undefined : "Add more"}
        aria-label={field === undefined ? label : undefined}
        aria-describedby={field?.["aria-describedby"]}
        aria-required={field?.["aria-required"]}
        aria-invalid={field?.["aria-invalid"]}
        onChange={(event) => {
          const words = event.target.value;

          if (endsAddress(words)) take(words);
          else onTyped(words.trimStart());
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={() => take(typed)}
      />
    </div>
  );
}
