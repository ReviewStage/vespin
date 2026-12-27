import {
  Divider,
  HStack,
  Image,
  Button as SwiftUIButton,
  TextField,
  type TextFieldRef,
  Toolbar,
  ToolbarItem,
  useNativeState,
  ViewThatFits,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  hidden,
  keyboardType,
  onGeometryChange,
  padding,
  textFieldStyle,
} from "@expo/ui/swift-ui/modifiers";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import {
  answerOfBoolean,
  BOOLEAN_ANSWER,
  INBOX_ASK,
  type InboxAsk,
} from "@repo/features/inbox-wire";
import { FIELD_WORDS } from "@repo/features/words";
import { Predicate } from "effect";
import { Fragment, type ReactNode, useRef, useState } from "react";
import { ASK_ACTS_LAYOUT, askActsLayout } from "./ask-acts-fit-model.js";
import { AskNote } from "./ask-note.js";
import { RecommendedTag } from "./ask-recommended-tag.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { Card } from "./card.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { replayPrivate } from "./replay-private.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LEAD_COLUMN, MARK_SIZE, PRESS_SIZE, ROW_INSET, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const ROW_VERTICAL = ROW_INSET.VERTICAL;

const ROW_PADDING = { horizontal: 0, vertical: ROW_VERTICAL } as const;

const OPEN_ASK_CARD_ID = "open-ask-card";

const OPENS_THREAD_HINT = "Opens the thread";

export const ASK_GLYPH = {
  [INBOX_ASK.DECIDE]: GLYPH.DECIDE,
  [INBOX_ASK.DO]: GLYPH.DO,
  [INBOX_ASK.ANSWER]: GLYPH.ANSWER,
  [INBOX_ASK.SETUP]: GLYPH.PLUG,
} as const satisfies Record<InboxAsk["type"], Glyph>;

const KEYBOARD_DONE = "Done";

export const ANSWER_FIELD = {
  TEXT: "text",
  NUMBER: "number",
  SELECT: "select",
  BOOLEAN: "boolean",
} as const;

export type AnswerFieldKind = (typeof ANSWER_FIELD)[keyof typeof ANSWER_FIELD];

export type AnswerField = {
  readonly kind: AnswerFieldKind;
  readonly label: string;
  readonly required: boolean;
  readonly value: string | boolean;
  readonly options?: readonly string[] | undefined;
  readonly recommended?: string | undefined;
  readonly maxLength?: number | undefined;
};

export type AskAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly quiet?: boolean | undefined;
  readonly pressed?: boolean | undefined;
  readonly recommended?: boolean | undefined;
  readonly onPress?: (() => void) | undefined;
};

function FieldRows({ children }: { readonly children: readonly ReactNode[] }) {
  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S5}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        padding({ bottom: -ROW_VERTICAL }),
      ]}
    >
      {children}
    </VStack>
  );
}

export function AskActs({ acts }: { readonly acts: readonly AskAct[] }) {
  const [line, setLine] = useState<number | undefined>(undefined);
  const [room, setRoom] = useState<number | undefined>(undefined);
  const layout = askActsLayout({ line, room });

  const buttons = acts.map((act) => {
    const look =
      act.pressed === true
        ? BUTTON_LOOK.PROMINENT
        : act.quiet === true
          ? BUTTON_LOOK.PLAIN
          : BUTTON_LOOK.OUTLINED;

    const button = (
      <Button
        key={act.label}
        label={act.label}
        symbol={act.symbol}
        look={look}
        selected={act.pressed === true}
        disabled={act.onPress === undefined}
        onPress={act.onPress}
      />
    );

    return act.recommended === true ? (
      <HStack key={act.label} spacing={SPACE.S2}>
        {button}
        <RecommendedTag />
      </HStack>
    ) : (
      button
    );
  });

  const shown =
    layout === ASK_ACTS_LAYOUT.LINE ? (
      <HStack spacing={SPACE.S2} modifiers={[fixedSize()]}>
        {buttons}
      </HStack>
    ) : (
      <VStack alignment="leading" spacing={SPACE.S2}>
        {buttons}
      </VStack>
    );

  return (
    <ZStack
      alignment="topLeading"
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        onGeometryChange(({ width }) => setRoom(width)),
      ]}
    >
      {shown}
      <HStack modifiers={[frame({ width: 0, height: 0 }), hidden(), accessibilityHidden(true)]}>
        <HStack
          spacing={SPACE.S2}
          modifiers={[fixedSize(), onGeometryChange(({ width }) => setLine(width))]}
        >
          {buttons}
        </HStack>
      </HStack>
    </ZStack>
  );
}

function AskHeadWords({ glyph, words }: { readonly glyph: Glyph; readonly words: string }) {
  const colors = useColors();

  return (
    <HStack spacing={GLYPH_GAP.ROW} alignment="firstTextBaseline">
      <Image {...glyphImage(glyph)} size={MARK_SIZE.GLYPH} color={colors.ACCENT} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LEAD }),
          foregroundStyle(colors.TEXT),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        {words}
      </Text>
    </HStack>
  );
}

export function OpenAskCard({
  glyph,
  title,
  onOpen,
  note,
  replies,
  children,
}: {
  readonly glyph: Glyph;
  readonly title: string;
  readonly onOpen: () => void;
  readonly note: string | undefined;
  readonly replies?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Card modifiers={[accessibilityIdentifier(OPEN_ASK_CARD_ID)]}>
      <SwiftUIButton
        onPress={onOpen}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(title),
          accessibilityAddTraits(["isHeader"]),
          SwiftModifiers.accessibilityHint(OPENS_THREAD_HINT),
        ]}
      >
        <AskHeadWords glyph={glyph} words={title} />
      </SwiftUIButton>
      {children}
      {note === undefined ? null : <AskNote words={note} />}
      {replies}
    </Card>
  );
}

export type AskHead = {
  readonly glyph: Glyph;
  readonly words: string;
};

export function GlyphPress({
  glyph,
  label,
  testId,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly label: string;
  readonly testId: string;
  readonly onPress: () => void;
}) {
  const colors = useColors();

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[buttonStyle("plain"), accessibilityLabel(label), accessibilityIdentifier(testId)]}
    >
      <Image
        {...glyphImage(glyph)}
        size={MARK_SIZE.GLYPH}
        color={colors.TEXT_MUTED}
        modifiers={[
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE, alignment: "trailing" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      />
    </SwiftUIButton>
  );
}

export function HeadedAsk({
  head,
  children,
}: {
  readonly head: AskHead;
  readonly children: ReactNode;
}) {
  return (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      <VStack
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          SwiftModifiers.accessibilityElement("combine"),
          accessibilityLabel(head.words),
          accessibilityAddTraits(["isHeader"]),
        ]}
      >
        <AskHeadWords glyph={head.glyph} words={head.words} />
      </VStack>
      {children}
    </VStack>
  );
}

function FieldWords({
  label,
  optional,
  textStyle,
  ink,
}: {
  readonly label: string;
  readonly optional: boolean;
  readonly textStyle: (typeof TYPE_ROLE)[keyof typeof TYPE_ROLE];
  readonly ink: string;
}) {
  const colors = useColors();

  return (
    <Text modifiers={[font({ textStyle, weight: "medium" }), foregroundStyle(ink)]}>
      <Text>{label}</Text>
      {optional ? (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {`  ${FIELD_WORDS.OPTIONAL}`}
        </Text>
      ) : null}
    </Text>
  );
}

function TypedFieldRow({
  field,
  onChange,
  onFocused,
}: {
  readonly field: AnswerField;
  readonly onChange: (value: string) => void;
  readonly onFocused: (field: TextFieldRef | null, focused: boolean) => void;
}) {
  const colors = useColors();
  const text = useNativeState(Predicate.isString(field.value) ? field.value : "");
  const fieldRef = useRef<TextFieldRef>(null);

  const change = (typed: string) => {
    const most = field.maxLength;

    if (most === undefined || typed.length <= most) {
      onChange(typed);

      return;
    }

    const kept = typed.slice(0, most);
    text.value = kept;
    onChange(kept);
  };

  return (
    <VStack alignment="leading" spacing={SPACE.S1} modifiers={[padding(ROW_PADDING)]}>
      <FieldWords
        label={field.label}
        optional={false}
        textStyle={TYPE_ROLE.ROW_LINE}
        ink={colors.TEXT_MUTED}
      />
      <TextField
        ref={fieldRef}
        text={text}
        placeholder={field.required ? FIELD_WORDS.REQUIRED : FIELD_WORDS.OPTIONAL}
        onTextChange={change}
        onFocusChange={(focused) => onFocused(fieldRef.current, focused)}
        modifiers={[
          replayPrivate(),
          textFieldStyle("plain"),
          font({ textStyle: TYPE_ROLE.ROW_TITLE }),
          foregroundStyle(colors.TEXT),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          accessibilityLabel(field.label),
          accessibilityIdentifier(`answer-field-${field.label}`),
          ...(field.kind === ANSWER_FIELD.NUMBER ? [keyboardType("decimal-pad")] : []),
        ]}
      />
    </VStack>
  );
}

function SelectOptionRow({
  option,
  recommended,
  picked,
  onPress,
}: {
  readonly option: string;
  readonly recommended: boolean;
  readonly picked: boolean;
  readonly onPress: () => void;
}) {
  const colors = useColors();

  const words = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE }),
        foregroundStyle(colors.TEXT),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      {option}
    </Text>
  );

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(recommended ? `${option}, ${RECOMMENDED}` : option),
        ...(picked ? [accessibilityAddTraits(["isSelected"])] : []),
      ]}
    >
      <HStack
        spacing={GLYPH_GAP.ROW}
        alignment="firstTextBaseline"
        modifiers={[
          padding(ROW_PADDING),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Image
          {...glyphImage(picked ? GLYPH.ROUND_BOX_TICKED : GLYPH.ROUND_BOX)}
          size={MARK_SIZE.LEAD}
          color={picked ? colors.ACCENT : colors.TEXT_MUTED}
          modifiers={[frame({ width: MARK_SIZE.LEAD })]}
        />
        {recommended ? (
          <ViewThatFits axes="horizontal">
            <HStack spacing={SPACE.S2} alignment="firstTextBaseline">
              {words}
              <RecommendedTag />
            </HStack>
            <VStack alignment="leading" spacing={SPACE.S1}>
              {words}
              <RecommendedTag />
            </VStack>
          </ViewThatFits>
        ) : (
          words
        )}
      </HStack>
    </SwiftUIButton>
  );
}

function OptionRows({
  field,
  options,
  picked,
  onPick,
}: {
  readonly field: AnswerField;
  readonly options: readonly string[];
  readonly picked: string | undefined;
  readonly onPick: (option: string | undefined) => void;
}) {
  const colors = useColors();

  return (
    <VStack alignment="leading" spacing={0}>
      <VStack alignment="leading" modifiers={[padding({ ...ROW_PADDING, bottom: 0 })]}>
        <FieldWords
          label={field.label}
          optional={!field.required}
          textStyle={TYPE_ROLE.ROW_LINE}
          ink={colors.TEXT_MUTED}
        />
      </VStack>
      {options.map((option, index) => (
        <Fragment key={option}>
          {index === 0 ? null : (
            <Divider modifiers={[padding({ leading: LEAD_COLUMN.ROW.span })]} />
          )}
          <SelectOptionRow
            option={option}
            recommended={option === field.recommended}
            picked={option === picked}
            onPress={() => onPick(option === picked ? undefined : option)}
          />
        </Fragment>
      ))}
    </VStack>
  );
}

function SelectRows({
  field,
  onChange,
}: {
  readonly field: AnswerField;
  readonly onChange: (value: string) => void;
}) {
  return (
    <OptionRows
      field={field}
      options={field.options ?? []}
      picked={Predicate.isString(field.value) ? field.value : undefined}
      onPick={(option) => onChange(option ?? "")}
    />
  );
}

function BooleanRows({
  field,
  onChange,
}: {
  readonly field: AnswerField;
  readonly onChange: (value: string | boolean) => void;
}) {
  return (
    <OptionRows
      field={field}
      options={Object.values(BOOLEAN_ANSWER)}
      picked={Predicate.isBoolean(field.value) ? answerOfBoolean(field.value) : undefined}
      onPick={(option) => onChange(option === undefined ? "" : option === BOOLEAN_ANSWER.YES)}
    />
  );
}

export function AnswerFields({
  fields,
  onChange,
}: {
  readonly fields: readonly AnswerField[];
  readonly onChange: (label: string, value: string | boolean) => void;
}) {
  const focused = useRef<TextFieldRef | null>(null);

  const onFocused = (field: TextFieldRef | null, now: boolean) => {
    if (now) focused.current = field;
    else if (focused.current === field) focused.current = null;
  };

  const card = (
    <FieldRows>
      {fields.map((field) => {
        const change = (value: string | boolean) => onChange(field.label, value);

        if (field.kind === ANSWER_FIELD.BOOLEAN) {
          return <BooleanRows key={field.label} field={field} onChange={change} />;
        }

        if (field.kind === ANSWER_FIELD.SELECT) {
          return <SelectRows key={field.label} field={field} onChange={change} />;
        }

        return (
          <TypedFieldRow key={field.label} field={field} onChange={change} onFocused={onFocused} />
        );
      })}
    </FieldRows>
  );

  return fields.some((field) => field.kind === ANSWER_FIELD.NUMBER) ? (
    <Toolbar>
      {card}
      <Toolbar.Content>
        <ToolbarItem placement="keyboard" spacerBefore>
          <SwiftUIButton label={KEYBOARD_DONE} onPress={() => void focused.current?.blur()} />
        </ToolbarItem>
      </Toolbar.Content>
    </Toolbar>
  ) : (
    card
  );
}
