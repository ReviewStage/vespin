// form-rows.tsx -- the rows a sheet's Form holds: the words to send, the pictures attached to them, a choice among many in the system's menu picker, and a day or a time of day in the system's compact date picker.

import {
  Button,
  DatePicker,
  HStack,
  Image,
  LabeledContent,
  Menu,
  Picker,
  SecureField,
  TextField,
  type TextFieldRef,
  useNativeState,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  autocorrectionDisabled,
  buttonStyle,
  datePickerStyle,
  disabled,
  frame,
  lineLimit,
  listRowBackground,
  menuIndicator,
  pickerStyle,
  textInputAutocapitalization,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { longPasteIn } from "@repo/features/long-paste";
import { useEffect, useRef } from "react";
import { type AttachedPicture, AttachedPictures } from "./composer-head.js";
import { forgetField, noteFieldFocus } from "./field-focus.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { PickOption as PickedOption, PickedValue } from "./glyph-label.js";
import { useHeldSelection } from "./held-selection.js";
import { dropPictures } from "./interactions.js";
import { type ChoiceLook, MENU_ICON, markLook } from "./row-menu-model.js";
import type { PickOption } from "./settings-form.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import type { StatusTone } from "./tokens/status-tone.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** How many lines the words take before anything is typed, and the most they grow to before they scroll. */
const WORDS_LINES = { min: 4, max: 12 } as const;

/** Where a sheet's words stand: a row of a Form on the surface, a row holding one line such as a name, or a row holding one line kept from sight such as a key or a token, as a password field keeps it. */
export const WORDS_LOOK = {
  ROW: "row",
  LINE: "line",
  SECRET: "secret",
} as const;

type WordsLook = (typeof WORDS_LOOK)[keyof typeof WORDS_LOOK];

type WordsFieldProps = {
  /** What the field says before anything is typed: "Describe the task". */
  readonly placeholder: string;
  /** Called with the words as they are typed. */
  readonly onWords: (words: string) => void;
  /** The words it opens on, such as a draft kept elsewhere; none where it opens empty. */
  readonly initialWords?: string | undefined;
  /** The words its holder keeps, written into the field where they move apart from what was typed, as a skill picked writes its `/name`; the field keeps its own where none are given. */
  readonly words?: string | undefined;
  /** Whether the keyboard rises on it as the sheet opens. */
  readonly autoFocus?: boolean | undefined;
  /** The name a flow finds the field by. */
  readonly testId?: string | undefined;
  /** What VoiceOver hears the field as, where its placeholder alone would not say what it holds once words are typed. */
  readonly label?: string | undefined;
  /** Holds the words as they stand, such as while they are being sent. */
  readonly disabled?: boolean | undefined;
  /** Whether the words are taken as typed, such as a command or a name, with no correction, capital, or smart dash or quote. */
  readonly verbatim?: boolean | undefined;
  /** Where the words stand: a Form's row, a row of one line, or a row of one line kept from sight (`WORDS_LOOK`). */
  readonly look?: WordsLook | undefined;
  /** Takes words pasted long enough to come as a file (`@repo/features/long-paste`), answering whether it did, so the field takes them back out of its words; they paste as words where none is given. */
  readonly onLongPaste?: ((words: string) => boolean) | undefined;
  /** The most characters it holds, such as the words beside a survey's Other; no bound where none is given. */
  readonly maxLength?: number | undefined;
};

/**
 * The words a sheet sends, as a row of the system's own multi-line field on
 * the surface: a few lines tall before anything is typed, growing with its
 * words; or a row of one line, such as a name or a secret kept from sight.
 * The field keeps its
 * own words, as a composer's does, and hands each change to its holder,
 * taking the holder's back only where they moved apart from what was typed.
 */
export function WordsField({
  placeholder,
  onWords,
  initialWords = "",
  words,
  autoFocus = false,
  testId,
  label,
  disabled = false,
  verbatim = false,
  look = WORDS_LOOK.ROW,
  onLongPaste,
  maxLength,
}: WordsFieldProps) {
  const colors = useColors();
  const text = useNativeState(words ?? initialWords);
  const shown = useRef(words ?? initialWords);
  const field = useRef<TextFieldRef>(null);

  // Note that a field that leaves the screen is forgotten, so a later close never lowers a handle no longer drawn.
  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

  // Note that the field is handed the holder's words only where they moved apart from what was typed, so typing never fights its own echo.
  useEffect(() => {
    if (words === undefined || words === shown.current) return;
    shown.current = words;
    text.set(words);
  }, [words, text]);

  // Note that a long paste its holder took as a file is taken back out of the words at once, since the field hears no paste of its own, only its words as they change.
  const type = (next: string) => {
    const pasted = onLongPaste === undefined ? undefined : longPasteIn(shown.current, next);
    const taken = pasted !== undefined && onLongPaste?.(pasted.words) === true;
    const kept = taken ? pasted.kept : next;
    // Note that words past the most the field holds are cut back as they are typed or pasted, so the field stands still at its bound.
    const words = maxLength === undefined ? kept : kept.slice(0, maxLength);
    shown.current = words;

    if (words !== next) text.set(words);
    onWords(words);
  };

  const marks = [
    font({ textStyle: TYPE_ROLE.ROW_TITLE }),
    SwiftModifiers.disabled(disabled),
    ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
    ...(label === undefined ? [] : [accessibilityLabel(label)]),
  ];

  // Note that a secret stands in the system's secure field, which keeps its words from sight and from the screen's recording, as a password field does; it takes no long paste and no correction.
  if (look === WORDS_LOOK.SECRET) {
    return (
      <SecureField
        text={text}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onTextChange={type}
        modifiers={[...marks, listRowBackground(colors.RAISED)]}
      />
    );
  }

  // Note that a row of one line, such as a name, stands as one line, as Settings' name fields do, rather than in a box a few lines tall.
  const bounds = {
    [WORDS_LOOK.ROW]: [lineLimit(WORDS_LINES), listRowBackground(colors.RAISED)],
    [WORDS_LOOK.LINE]: [listRowBackground(colors.RAISED)],
  }[look];

  return (
    <TextField
      ref={field}
      text={text}
      onFocusChange={(holds) => {
        if (field.current !== null) noteFieldFocus(field.current, holds);
      }}
      placeholder={placeholder}
      axis={look === WORDS_LOOK.LINE ? "horizontal" : "vertical"}
      autoFocus={autoFocus}
      onTextChange={type}
      modifiers={[
        ...marks,
        ...bounds,
        // Note that turning correction off turns iOS's smart dashes and quotes off with it, so `--skill` stays two hyphens.
        ...(verbatim ? [autocorrectionDisabled(), textInputAutocapitalization("never")] : []),
      ]}
    />
  );
}

type AttachRowProps = {
  readonly pictures: readonly AttachedPicture[];
  /** Opens what the + adds: the system's photo picker. */
  readonly onAdd: () => void;
  readonly onDetach: (id: string) => void;
  /** The name a flow finds the + by. */
  readonly testId?: string | undefined;
  /** Called with the file addresses of pictures dropped on the row from Photos, Files, or another app, on an iPad; it takes no drop where none is given. */
  readonly onDropPictures?: ((uris: readonly string[], unreadable: number) => void) | undefined;
};

/**
 * The pictures a sheet sends with its words, as a row under them: the +, as
 * a composer's field leads with it, then each picture attached as the
 * composer's head draws it, a capsule taken off on a press. While nothing
 * is attached, the + takes a tap across the whole row, since the row is
 * heard as Add picture from edge to edge. Pictures dropped on the row, on
 * an iPad, are attached as the + attaches them.
 */
export function AttachRow({ pictures, onAdd, onDetach, testId, onDropPictures }: AttachRowProps) {
  const colors = useColors();

  return (
    <HStack
      spacing={SPACE.TIGHT * 2}
      modifiers={[
        listRowBackground(colors.RAISED),
        ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
      ]}
    >
      <Button
        onPress={onAdd}
        modifiers={[
          buttonStyle("borderless"),
          accessibilityLabel("Add picture"),
          ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
        ]}
      >
        <Image
          {...glyphImage(GLYPH.ADD)}
          size={MARK_SIZE.LEAD + 2}
          color={colors.TEXT_MUTED}
          modifiers={
            pictures.length === 0
              ? [
                  frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
                  SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
                ]
              : []
          }
        />
      </Button>
      <AttachedPictures pictures={pictures} onDetach={onDetach} />
    </HStack>
  );
}

/** What leads an option in a menu picker: the entity's own mark, the panel's glyph, or nothing. */
function optionLook(option: PickOption): ChoiceLook | undefined {
  if (option.lead !== undefined) return markLook(option.lead);

  return option.symbol === undefined ? undefined : { kind: MENU_ICON.GLYPH, glyph: option.symbol };
}

type PickRowProps = {
  /** The row's name, beside what is picked. */
  readonly label: string;
  readonly options: readonly PickOption[];
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
  /** Whether it stands dimmed and opens no menu. */
  readonly disabled?: boolean | undefined;
};

/**
 * A choice among many, such as a repository or a model, in a Form's row: its
 * name, and what is picked at its end in the muted ink beside the system's
 * up-and-down chevron, opening the system's menu of every option on a press,
 * each led by its glyph or its entity's mark where it has one, the picked one
 * checked, as the panel's picker leads a permission mode. Note that it stands
 * the system's `Menu` around an inline `Picker` rather than a menu-style
 * picker, because a menu picker reads its picked value into the system's
 * button, which stands a mark flush against its words, a harness's mark or a
 * repository's picture with no symbol's margins worst of all; the menu's own
 * label draws the value as `PickedValue`, its mark `GLYPH_GAP.ROW` from its
 * words.
 */
export function MenuPickRow({
  label,
  options,
  picked,
  onPick,
  disabled: off = false,
}: PickRowProps) {
  const colors = useColors();
  const toneInk = (tone: StatusTone) => toneColor(colors, tone);

  const picker = useHeldSelection<string | null>(picked ?? null, (id) => {
    if (id === null) return;

    onPick(id);
  });

  // Note that the closed value reads the held pick, so it stands as the menu just picked while the caller's value catches up.
  const chosen = options.find((option) => option.id === picker.selection);

  return (
    <LabeledContent label={label} modifiers={[listRowBackground(colors.RAISED)]}>
      <Menu
        label={
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {chosen === undefined ? null : (
              <PickedValue
                label={chosen.label}
                look={optionLook(chosen)}
                ink={colors.TEXT_MUTED}
                toneInk={toneInk}
              />
            )}
            <Image
              {...glyphImage(GLYPH.MENU_OPENS)}
              color={colors.TEXT_MUTED}
              modifiers={[font({ textStyle: "footnote", weight: "semibold" })]}
            />
          </HStack>
        }
        modifiers={[menuIndicator("hidden"), tint(colors.TEXT_MUTED), disabled(off)]}
      >
        <Picker<string | null> label={label} {...picker} modifiers={[pickerStyle("inline")]}>
          {options.map((option) => (
            <PickedOption
              key={option.id}
              label={option.label}
              value={option.id}
              look={optionLook(option)}
              toneInk={toneInk}
            />
          ))}
        </Picker>
      </Menu>
    </LabeledContent>
  );
}

/** What a date picker's row picks: a day, or a time of day. */
export const DATE_PICK_PART = {
  DAY: "day",
  TIME: "time",
} as const;

type DatePickPart = (typeof DATE_PICK_PART)[keyof typeof DATE_PICK_PART];

/** The system picker's component for each part. */
const DATE_PICK_COMPONENT = {
  [DATE_PICK_PART.DAY]: "date",
  [DATE_PICK_PART.TIME]: "hourAndMinute",
} as const satisfies Record<DatePickPart, "date" | "hourAndMinute">;

type DatePickRowProps = {
  /** The row's name, beside the value picked. */
  readonly label: string;
  /** The day or the time picked, read on this device's own clock: its day, or its hour and minute. */
  readonly value: Date;
  readonly part: DatePickPart;
  /** The first day it offers; every day where none is given. */
  readonly earliest?: Date | undefined;
  readonly onPick: (picked: Date) => void;
};

/**
 * A day or a time of day as a Form's row, as Calendar's and Clock's forms
 * ask for one: its name, and the system's compact picker at its end, the
 * value in a capsule that opens the calendar or the wheel on a press. Note
 * that the picker reads its value on this device's clock, so a holder that
 * keeps a day and a time in another zone hands it their wall clock as a
 * local date and reads the wall clock back.
 */
export function DatePickRow({ label, value, part, earliest, onPick }: DatePickRowProps) {
  const colors = useColors();

  return (
    <DatePicker
      title={label}
      selection={value}
      displayedComponents={[DATE_PICK_COMPONENT[part]]}
      {...(earliest === undefined ? {} : { range: { start: earliest } })}
      onDateChange={onPick}
      modifiers={[
        datePickerStyle("compact"),
        tint(colors.ACCENT),
        listRowBackground(colors.RAISED),
      ]}
    />
  );
}
