import {
  Divider,
  HStack,
  Image,
  Spacer,
  Button as SwiftUIButton,
  TextField,
  type TextFieldRef,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  animation,
  background,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  hidden,
  keyboardType,
  onGeometryChange,
  padding,
  textFieldStyle,
  textSelection,
} from "@expo/ui/swift-ui/modifiers";
import { stepsDoneWords } from "@repo/features/inbox-ask-words";
import { ALL_STEPS, type AllSteps } from "@repo/features/inbox-draft";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import {
  answerOfBoolean,
  BOOLEAN_ANSWER,
  INBOX_ASK,
  type InboxAsk,
} from "@repo/features/inbox-wire";
import { linkLabels } from "@repo/features/mention-link";
import { FIELD_WORDS, SELECTION_WORDS } from "@repo/features/words";
import { Predicate } from "effect";
import {
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable } from "react-native";
import { useReduceMotion } from "./accessibility.js";
import { ASK_ACTS_LAYOUT, askActsLayout } from "./ask-acts-fit-model.js";
import { AskNote } from "./ask-note.js";
import { RecommendedTag } from "./ask-recommended-tag.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { Card, useCardLook } from "./card.js";
import { useHighlightFill } from "./catch-up-highlight.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { heldValue, useHeldValue } from "./held-value.js";
import { HostedRoomInset, HostedViews } from "./hosted-views.js";
import { MARKDOWN_LOOK, Markdown } from "./markdown.js";
import { PickedCheck } from "./picked-check.js";
import { useSteppedBack } from "./stepped-back.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, GLYPH_GAP, MARK_SIZE, PRESS_SIZE, ROW_INSET, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const ROW_SIDE = { BARE: 0, CARDED: CARD_SIZE.PADDING } as const;

const ROW_VERTICAL = ROW_INSET.VERTICAL;

const OPEN_ASK_CARD_ID = "open-ask-card";

const OPENS_THREAD_HINT = "Opens the thread";

export const ASK_GLYPH = {
  [INBOX_ASK.DECIDE]: GLYPH.DECIDE,
  [INBOX_ASK.DO]: GLYPH.DO,
  [INBOX_ASK.ANSWER]: GLYPH.ANSWER,
  [INBOX_ASK.SETUP]: GLYPH.PLUG,
} as const satisfies Record<InboxAsk["type"], Glyph>;

export const ROW_MARK = {
  BARE: "bare",
  TAG: "tag",
  CHECK: "check",
  TAGGED_CHECK: "taggedCheck",
  TICK: "tick",
} as const;

export type RowMark = (typeof ROW_MARK)[keyof typeof ROW_MARK];

const rowMarkWidths = heldValue<Readonly<Partial<Record<RowMark, number>>>>({});

const AskRowSide = createContext<number>(ROW_SIDE.BARE);

export function useAskRowPadding() {
  return { horizontal: useContext(AskRowSide), vertical: ROW_VERTICAL };
}

export function useRowMarkWidth(mark: RowMark, fallback: number) {
  const width = useHeldValue(rowMarkWidths, (held) => held[mark]) ?? fallback;

  const measure = useMemo(
    () =>
      onGeometryChange(({ width: drawn }) => {
        const held = rowMarkWidths.read();

        if (held[mark] !== drawn) rowMarkWidths.set({ ...held, [mark]: drawn });
      }),
    [mark],
  );

  return { width, measure };
}

function useWordsInset() {
  const side = useContext(AskRowSide);

  return { BARE: side, MARKED: side + MARK_SIZE.LEAD + GLYPH_GAP.ROW };
}

function CardDivider({ inset }: { readonly inset: number }) {
  return <Divider modifiers={[padding({ leading: inset })]} />;
}

const TICKED = "ticked";

const ALL_STEPS_HEARD = {
  [ALL_STEPS.NONE]: undefined,
  [ALL_STEPS.SOME]: "mixed",
  [ALL_STEPS.ALL]: TICKED,
} as const satisfies Record<AllSteps, string | undefined>;

const ALL_STEPS_GLYPH = {
  [ALL_STEPS.NONE]: GLYPH.ROUND_BOX,
  [ALL_STEPS.SOME]: GLYPH.ROUND_BOX_MIXED,
  [ALL_STEPS.ALL]: GLYPH.ROUND_BOX_TICKED,
} as const satisfies Record<AllSteps, Glyph>;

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

export type AskStep = {
  readonly words: string;
  readonly code: readonly string[];
};

export function AskRows({
  marked,
  carded,
  header,
  children,
}: {
  readonly marked: boolean;
  readonly carded: boolean;
  readonly header?: ReactNode;
  readonly children: readonly ReactNode[];
}) {
  const look = useCardLook();
  const side = carded ? ROW_SIDE.CARDED : ROW_SIDE.BARE;
  const inset = marked ? side + MARK_SIZE.LEAD + GLYPH_GAP.ROW : side;

  return (
    <AskRowSide.Provider value={side}>
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          ...(carded ? look : []),
        ]}
      >
        {header === undefined ? null : (
          <>
            {header}
            <CardDivider inset={side} />
          </>
        )}
        {children.map((child, index) => (
          <Fragment key={index}>
            {index === 0 ? null : <CardDivider inset={inset} />}
            {child}
          </Fragment>
        ))}
      </VStack>
    </AskRowSide.Provider>
  );
}

export function AskActs({
  acts,
  rows,
}: {
  readonly acts: readonly AskAct[];
  readonly rows?: ReactNode;
}) {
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
      (rows ?? (
        <VStack alignment="leading" spacing={SPACE.S2}>
          {buttons}
        </VStack>
      ))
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

function StepCode({ code }: { readonly code: string }) {
  const rowPadding = useAskRowPadding();
  const wordsInset = useWordsInset();
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" }),
        foregroundStyle(colors.TEXT_BODY),
        textSelection(true),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        padding({ leading: wordsInset.MARKED, bottom: rowPadding.vertical }),
      ]}
    >
      {code}
    </Text>
  );
}

function TickMark({ all }: { readonly all: AllSteps }) {
  const colors = useColors();

  return (
    <Image
      {...glyphImage(ALL_STEPS_GLYPH[all])}
      size={MARK_SIZE.LEAD}
      color={all === ALL_STEPS.NONE ? colors.TEXT_MUTED : colors.ACCENT}
    />
  );
}

function tickOf(ticked: boolean): AllSteps {
  return ticked ? ALL_STEPS.ALL : ALL_STEPS.NONE;
}

function SelectAllHeader({
  all,
  done,
  onPress,
}: {
  readonly all: AllSteps;
  readonly done: string;
  readonly onPress: (() => void) | undefined;
}) {
  const rowPadding = useAskRowPadding();
  const colors = useColors();
  const heard = ALL_STEPS_HEARD[all];
  const words = all === ALL_STEPS.ALL ? SELECTION_WORDS.SELECT_NONE : SELECTION_WORDS.SELECT_ALL;

  const row = (
    <HStack
      spacing={GLYPH_GAP.ROW}
      alignment="center"
      modifiers={[
        padding(rowPadding),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      <TickMark all={all} />
      <Text modifiers={[font({ textStyle: TYPE_ROLE.COUNT }), foregroundStyle(colors.TEXT_MUTED)]}>
        {done}
      </Text>
    </HStack>
  );

  const heardAs = [
    accessibilityLabel(words),
    accessibilityValue(heard === undefined ? done : `${heard}, ${done}`),
  ];

  return onPress === undefined ? (
    <HStack modifiers={[SwiftModifiers.accessibilityElement("combine"), ...heardAs]}>{row}</HStack>
  ) : (
    <SwiftUIButton onPress={onPress} modifiers={[buttonStyle("plain"), ...heardAs]}>
      {row}
    </SwiftUIButton>
  );
}

function StepOutcome({ words }: { readonly words: string }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE }),
        foregroundStyle(colors.TEXT_MUTED),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      {words}
    </Text>
  );
}

function StepRow({
  step,
  ticked,
  onPress,
  repository,
  onOpenLink,
}: {
  readonly step: string;
  readonly ticked: boolean;
  readonly onPress: (() => void) | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const rowPadding = useAskRowPadding();
  const reduceMotion = useReduceMotion();
  const highlight = useHighlightFill(ticked);
  const heard = linkLabels(step);
  const stepped = useSteppedBack();
  const heardAs = accessibilityLabel(ticked ? `${heard}, ${TICKED}` : heard);
  const tick = useRowMarkWidth(ROW_MARK.TICK, MARK_SIZE.LEAD);

  return (
    <HStack
      spacing={GLYPH_GAP.ROW}
      alignment="top"
      modifiers={[
        padding(rowPadding),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ...(highlight.fill === undefined ? [] : [background(highlight.fill)]),
        ...(reduceMotion ? [] : [animation(Animation.default, highlight.level)]),
      ]}
    >
      {onPress === undefined ? (
        <HStack modifiers={[SwiftModifiers.accessibilityElement("combine"), heardAs, tick.measure]}>
          <TickMark all={tickOf(ticked)} />
        </HStack>
      ) : (
        <SwiftUIButton onPress={onPress} modifiers={[buttonStyle("plain"), heardAs, tick.measure]}>
          <TickMark all={tickOf(ticked)} />
        </SwiftUIButton>
      )}
      <HostedRoomInset inset={rowPadding.horizontal * 2 + GLYPH_GAP.ROW + tick.width}>
        <HostedViews matchContents={{ vertical: true }}>
          <Pressable accessible={false} onPress={onPress}>
            <Markdown
              words={step}
              look={stepped ? MARKDOWN_LOOK.STEPPED_BACK : MARKDOWN_LOOK.MESSAGE}
              repository={repository}
              onOpenLink={onOpenLink}
            />
          </Pressable>
        </HostedViews>
      </HostedRoomInset>
    </HStack>
  );
}

export function StepList({
  steps,
  ticked,
  all,
  onToggle,
  onAll,
  outcome,
  repository,
  onOpenLink,
}: {
  readonly steps: readonly AskStep[];
  readonly ticked: readonly number[];
  readonly all: AllSteps;
  readonly onToggle?: ((index: number) => void) | undefined;
  readonly onAll?: (() => void) | undefined;
  readonly outcome?: string | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const pressed = (press: (() => void) | undefined) =>
    press === undefined
      ? undefined
      : () => {
          buzz(BUZZ.SELECTION);
          press();
        };

  return (
    <VStack alignment="leading" spacing={CARD_SIZE.GAP}>
      {steps.length === 0 ? null : (
        <AskRows
          marked
          carded={onToggle === undefined}
          header={
            steps.length > 1 ? (
              <SelectAllHeader
                all={all}
                done={stepsDoneWords(ticked, steps.length)}
                onPress={pressed(onToggle === undefined ? undefined : onAll)}
              />
            ) : undefined
          }
        >
          {steps.map((step, index) => (
            <VStack key={index} alignment="leading" spacing={0}>
              <StepRow
                step={step.words}
                ticked={ticked.includes(index)}
                onPress={pressed(onToggle === undefined ? undefined : () => onToggle(index))}
                repository={repository}
                onOpenLink={onOpenLink}
              />
              {step.code.map((code, at) => (
                <StepCode key={at} code={code} />
              ))}
            </VStack>
          ))}
        </AskRows>
      )}
      {outcome === undefined ? null : <StepOutcome words={outcome} />}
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
  const rowPadding = useAskRowPadding();
  const reduceMotion = useReduceMotion();

  const highlight = useHighlightFill(
    Predicate.isString(field.value) ? field.value.trim() !== "" : field.value !== undefined,
  );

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
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[
        padding(rowPadding),
        ...(highlight.fill === undefined ? [] : [background(highlight.fill)]),
        ...(reduceMotion ? [] : [animation(Animation.default, highlight.level)]),
      ]}
    >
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
  const rowPadding = useAskRowPadding();
  const reduceMotion = useReduceMotion();
  const highlight = useHighlightFill(picked);
  const colors = useColors();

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
        spacing={SPACE.S2}
        modifiers={[
          padding(rowPadding),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ...(highlight.fill === undefined ? [] : [background(highlight.fill)]),
          ...(reduceMotion ? [] : [animation(Animation.default, highlight.level)]),
        ]}
      >
        <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(colors.TEXT)]}>
          {option}
        </Text>
        {recommended ? <RecommendedTag /> : null}
        <Spacer />
        {picked ? <PickedCheck /> : null}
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
  const wordsInset = useWordsInset();
  const rowPadding = useAskRowPadding();
  const colors = useColors();

  return (
    <VStack alignment="leading" spacing={0}>
      <VStack alignment="leading" modifiers={[padding({ ...rowPadding, bottom: 0 })]}>
        <FieldWords
          label={field.label}
          optional={!field.required}
          textStyle={TYPE_ROLE.ROW_LINE}
          ink={colors.TEXT_MUTED}
        />
      </VStack>
      {options.map((option, index) => (
        <Fragment key={option}>
          {index === 0 ? null : <CardDivider inset={wordsInset.BARE} />}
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

function HeldFieldRow({ field }: { readonly field: AnswerField }) {
  const rowPadding = useAskRowPadding();
  const colors = useColors();
  const ink = useSteppedBack() ? colors.TEXT_MUTED : colors.TEXT;

  const words = Predicate.isBoolean(field.value) ? answerOfBoolean(field.value) : field.value;

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[
        padding(rowPadding),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        SwiftModifiers.accessibilityElement("combine"),
      ]}
    >
      <FieldWords
        label={field.label}
        optional={false}
        textStyle={TYPE_ROLE.ROW_LINE}
        ink={colors.TEXT_MUTED}
      />
      {words === "" ? null : (
        <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(ink)]}>
          {words}
        </Text>
      )}
    </VStack>
  );
}

export function AnswerFields({
  fields,
  onChange,
}: {
  readonly fields: readonly AnswerField[];
  readonly onChange?: ((label: string, value: string | boolean) => void) | undefined;
}) {
  if (onChange === undefined) {
    return (
      <AskRows marked={false} carded>
        {fields.map((field) => (
          <HeldFieldRow key={field.label} field={field} />
        ))}
      </AskRows>
    );
  }

  return <OpenFields fields={fields} onChange={onChange} />;
}

function OpenFields({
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
    <AskRows marked={false} carded={false}>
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
    </AskRows>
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
