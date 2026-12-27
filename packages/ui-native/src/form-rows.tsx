import {
  Button,
  DatePicker,
  HStack,
  Image,
  LabeledContent,
  Menu,
  Picker,
  SecureField,
  type SecureFieldProps,
  TextField,
  Toggle,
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
  keyboardType,
  labelsHidden,
  lineLimit,
  listRowBackground,
  listRowInsets,
  menuIndicator,
  pickerStyle,
  tag,
  textInputAutocapitalization,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useEffect, useRef } from "react";
import { type AttachedPicture, AttachedPictures } from "./composer-head.js";
import { noteFieldFocus, useTrackedField, useTrackedSecret } from "./field-focus.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { LookIcon, PickOption as PickedOption, PickedValue } from "./glyph-label.js";
import { useHeldSelection } from "./held-selection.js";
import { dropPictures, type TakeDroppedPictures } from "./interactions.js";
import { replayPrivate } from "./replay-private.js";
import { type ChoiceLook, MENU_ICON, markLook } from "./row-menu-model.js";
import type { PickOption } from "./settings-form.js";
import { Text } from "./text.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import type { StatusTone } from "./tokens/status-tone.js";
import { TYPE_ROLE } from "./tokens/type.js";

const WORDS_LINES = { min: 4, max: 12 } as const;

export const WORDS_LOOK = {
  ROW: "row",
  LINE: "line",
  SECRET: "secret",
} as const;

type WordsLook = (typeof WORDS_LOOK)[keyof typeof WORDS_LOOK];

type WordsFieldProps = {
  readonly placeholder: string;
  readonly onWords: (words: string) => void;
  readonly initialWords?: string | undefined;
  readonly words?: string | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly testId?: string | undefined;
  readonly label?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly verbatim?: boolean | undefined;
  readonly email?: boolean | undefined;
  readonly url?: boolean | undefined;
  readonly look?: WordsLook | undefined;
  readonly maxLength?: number | undefined;
};

function SecretWordsField(props: Omit<SecureFieldProps, "ref" | "onFocusChange">) {
  const field = useTrackedSecret();

  return (
    <SecureField
      {...props}
      ref={field}
      onFocusChange={(holds) => {
        if (field.current !== null) noteFieldFocus(field.current, holds);
      }}
    />
  );
}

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
  email = false,
  url = false,
  look = WORDS_LOOK.ROW,
  maxLength,
}: WordsFieldProps) {
  const colors = useColors();
  const text = useNativeState(words ?? initialWords);
  const shown = useRef(words ?? initialWords);
  const field = useTrackedField();

  useEffect(() => {
    if (words === undefined || words === shown.current) return;
    shown.current = words;
    text.set(words);
  }, [words, text]);

  const type = (next: string) => {
    const words = maxLength === undefined ? next : next.slice(0, maxLength);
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

  if (look === WORDS_LOOK.SECRET) {
    return (
      <SecretWordsField
        text={text}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onTextChange={type}
        modifiers={[replayPrivate(), ...marks, listRowBackground(colors.RAISED)]}
      />
    );
  }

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
        replayPrivate(),
        ...marks,
        ...bounds,
        ...(verbatim ? [autocorrectionDisabled(), textInputAutocapitalization("never")] : []),
        ...(email ? [keyboardType("email-address")] : []),
        ...(url ? [keyboardType("url")] : []),
      ]}
    />
  );
}

type AttachRowProps = {
  readonly pictures: readonly AttachedPicture[];
  readonly onAdd: () => void;
  readonly onDetach: (id: string) => void;
  readonly testId?: string | undefined;
  readonly onDropPictures?: TakeDroppedPictures | undefined;
};

export function AttachRow({ pictures, onAdd, onDetach, testId, onDropPictures }: AttachRowProps) {
  const colors = useColors();

  return (
    <HStack
      spacing={SPACE.S2}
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
          size={MARK_SIZE.ACTION_GLYPH}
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

function optionLook(option: PickOption): ChoiceLook | undefined {
  if (option.lead !== undefined) return markLook(option.lead);

  return option.symbol === undefined ? undefined : { kind: MENU_ICON.GLYPH, glyph: option.symbol };
}

type PickRowProps = {
  readonly label: string;
  readonly options: readonly PickOption[];
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
  readonly disabled?: boolean | undefined;
};

function ActOption({
  option,
  on,
  toneInk,
  onPress,
}: {
  readonly option: PickOption;
  readonly on: boolean;
  readonly toneInk: (tone: StatusTone) => string;
  readonly onPress: () => void;
}) {
  const look = optionLook(option);

  return (
    <Toggle isOn={on} onIsOnChange={onPress}>
      <Text>{option.label}</Text>
      {option.act === undefined ? null : <Text>{option.act}</Text>}
      {look === undefined ? null : <LookIcon look={look} toneInk={toneInk} />}
    </Toggle>
  );
}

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
        {options.some((option) => option.act !== undefined) ? (
          options.map((option) => (
            <ActOption
              key={option.id}
              option={option}
              on={option.id === picked}
              toneInk={toneInk}
              onPress={() => onPick(option.id)}
            />
          ))
        ) : (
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
        )}
      </Menu>
    </LabeledContent>
  );
}

export function SegmentedRow({
  label,
  options,
  picked,
  onPick,
  disabled: off = false,
}: PickRowProps) {
  const picker = useHeldSelection<string | null>(picked ?? null, (id) => {
    if (id !== null) onPick(id);
  });

  return (
    <Picker<string | null>
      label={label}
      {...picker}
      modifiers={[
        pickerStyle("segmented"),
        labelsHidden(),
        disabled(off),
        listRowBackground("clear"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
      ]}
    >
      {options.map((option) => (
        <Text key={option.id} modifiers={[tag(option.id)]}>
          {option.label}
        </Text>
      ))}
    </Picker>
  );
}

export const DATE_PICK_PART = {
  DAY: "day",
  TIME: "time",
} as const;

type DatePickPart = (typeof DATE_PICK_PART)[keyof typeof DATE_PICK_PART];

const DATE_PICK_COMPONENT = {
  [DATE_PICK_PART.DAY]: "date",
  [DATE_PICK_PART.TIME]: "hourAndMinute",
} as const satisfies Record<DatePickPart, "date" | "hourAndMinute">;

type DatePickRowProps = {
  readonly label: string;
  readonly value: Date;
  readonly part: DatePickPart;
  readonly earliest?: Date | undefined;
  readonly onPick: (picked: Date) => void;
};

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
