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
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  background,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  hidden,
  keyboardType,
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
  onGeometryChange,
  padding,
  strokeBorder,
  textFieldStyle,
  textSelection,
} from "@expo/ui/swift-ui/modifiers";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import { fieldValueWords, INBOX_ASK, type InboxAsk } from "@repo/features/inbox-wire";
import { linkLabels } from "@repo/features/mention-link";
import { FIELD_WORDS } from "@repo/features/words";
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
import { ASK_ACTS_LAYOUT, askActsLayout } from "./ask-acts-fit-model.js";
import { AskNote } from "./ask-note.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { heldValue, useHeldValue } from "./held-value.js";
import { HostedRoomInset, HostedViews } from "./hosted-views.js";
import { MARKDOWN_LOOK, Markdown } from "./markdown.js";
import { PickedCheck } from "./picked-check.js";
import { useSteppedBack } from "./stepped-back.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  MARK_SIZE,
  PRESS_SIZE,
  RADIUS,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const RESOLVE_ASK_ID = "resolve-ask";

const ROW_SIDE = { BARE: 0, CARDED: SPACE_OFF_GRID.S3_5 } as const;

const ROW_VERTICAL = ROW_INSET.VERTICAL;

const HAIRLINE = 0.5;

const OPEN_ASK_CARD_ID = "open-ask-card";

const OPENS_THREAD_HINT = "Opens the thread";

export const ASK_GLYPH = {
  [INBOX_ASK.DECIDE]: GLYPH.DECIDE,
  [INBOX_ASK.DO]: GLYPH.DO,
  [INBOX_ASK.ANSWER]: GLYPH.ANSWER,
} as const satisfies Record<InboxAsk["type"], Glyph>;

function cardLook(colors: ReturnType<typeof useColors>) {
  return [
    background(colors.CARD, SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L })),
    strokeBorder({
      content: colors.CHIP_EDGE,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
      shape: "roundedRectangle",
      cornerRadius: RADIUS.L,
      style: { lineWidth: HAIRLINE },
    }),
  ];
}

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

  return { BARE: side, MARKED: side + MARK_SIZE.LEAD + SPACE_OFF_GRID.S2_5 };
}

function CardDivider({ inset }: { readonly inset: number }) {
  return <Divider modifiers={[padding({ leading: inset })]} />;
}

const TICKED = "ticked";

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
  readonly onPress: () => void;
};

export type AskStep = {
  readonly words: string;
  readonly code: readonly string[];
};

const TAG_EDGE = 1;

const TAG_SMALLEST = 0.5;

export function AskRows({
  marked,
  carded,
  children,
}: {
  readonly marked: boolean;
  readonly carded: boolean;
  readonly children: readonly ReactNode[];
}) {
  const colors = useColors();
  const side = carded ? ROW_SIDE.CARDED : ROW_SIDE.BARE;
  const inset = marked ? side + MARK_SIZE.LEAD + SPACE_OFF_GRID.S2_5 : side;
  const card = cardLook(colors);

  return (
    <AskRowSide.Provider value={side}>
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          ...(carded ? card : []),
        ]}
      >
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

export function RecommendedTag() {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
        foregroundStyle(colors.TEXT_MUTED),
        lineLimit(1),
        minimumScaleFactor(TAG_SMALLEST),
        layoutPriority(1),
        padding({ horizontal: SPACE.S1 }),
        strokeBorder({
          content: colors.CHIP_EDGE,
          // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
          shape: "roundedRectangle",
          cornerRadius: RADIUS.S,
          style: { lineWidth: TAG_EDGE },
        }),
      ]}
    >
      {RECOMMENDED}
    </Text>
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
          : BUTTON_LOOK.BORDERED;

    const button = (
      <Button
        key={act.label}
        label={act.label}
        symbol={act.symbol}
        look={look}
        selected={act.pressed === true}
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
  const colors = useColors();

  return (
    <VStack
      alignment="leading"
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        padding({ all: ROW_SIDE.CARDED }),
        ...cardLook(colors),
        accessibilityIdentifier(OPEN_ASK_CARD_ID),
      ]}
    >
      <SwiftUIButton
        onPress={onOpen}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(title),
          accessibilityAddTraits(["isHeader"]),
          SwiftModifiers.accessibilityHint(OPENS_THREAD_HINT),
        ]}
      >
        <HStack spacing={GLYPH_GAP.ROW} alignment="firstTextBaseline">
          <Image {...glyphImage(glyph)} size={MARK_SIZE.GLYPH} color={colors.ACCENT} />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LEAD }),
              foregroundStyle(colors.TEXT),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            ]}
          >
            {title}
          </Text>
        </HStack>
      </SwiftUIButton>
      {children}
      {note === undefined ? null : <AskNote words={note} />}
      {replies}
    </VStack>
  );
}

export type AskResolve = {
  readonly label: string;
  readonly onPress: () => void;
};

export function ResolvableAsk({
  resolve,
  children,
}: {
  readonly resolve: AskResolve | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  if (resolve === undefined) return children;

  return (
    <HStack alignment="top" spacing={0}>
      <VStack
        alignment="leading"
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
      >
        {children}
      </VStack>
      <SwiftUIButton
        onPress={resolve.onPress}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(resolve.label),
          accessibilityIdentifier(RESOLVE_ASK_ID),
        ]}
      >
        <Image
          {...glyphImage(GLYPH.CLOSE)}
          size={MARK_SIZE.GLYPH}
          color={colors.TEXT_MUTED}
          modifiers={[
            frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE, alignment: "top" }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        />
      </SwiftUIButton>
    </HStack>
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

function TickMark({ ticked }: { readonly ticked: boolean }) {
  const colors = useColors();

  return (
    <Image
      {...glyphImage(ticked ? GLYPH.ROUND_BOX_TICKED : GLYPH.ROUND_BOX)}
      size={MARK_SIZE.LEAD}
      color={ticked ? colors.ACCENT : colors.TEXT_MUTED}
    />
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
  const heard = linkLabels(step);
  const stepped = useSteppedBack();
  const heardAs = accessibilityLabel(ticked ? `${heard}, ${TICKED}` : heard);
  const tick = useRowMarkWidth(ROW_MARK.TICK, MARK_SIZE.LEAD);

  return (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      alignment="top"
      modifiers={[
        padding(rowPadding),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      {onPress === undefined ? (
        <HStack modifiers={[SwiftModifiers.accessibilityElement("combine"), heardAs, tick.measure]}>
          <TickMark ticked={ticked} />
        </HStack>
      ) : (
        <SwiftUIButton onPress={onPress} modifiers={[buttonStyle("plain"), heardAs, tick.measure]}>
          <TickMark ticked={ticked} />
        </SwiftUIButton>
      )}
      <HostedRoomInset inset={rowPadding.horizontal * 2 + SPACE_OFF_GRID.S2_5 + tick.width}>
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
  onToggle,
  acts = [],
  repository,
  onOpenLink,
}: {
  readonly steps: readonly AskStep[];
  readonly ticked: readonly number[];
  readonly onToggle?: ((index: number) => void) | undefined;
  readonly acts?: readonly AskAct[] | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  return (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S2_5}>
      {steps.length === 0 ? null : (
        <AskRows marked carded={onToggle === undefined}>
          {steps.map((step, index) => (
            <VStack key={index} alignment="leading" spacing={0}>
              <StepRow
                step={step.words}
                ticked={ticked.includes(index)}
                onPress={onToggle === undefined ? undefined : () => onToggle(index)}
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
      {acts.length === 0 ? null : <AskActs acts={acts} />}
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
    <VStack alignment="leading" spacing={SPACE.S1} modifiers={[padding(rowPadding)]}>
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
        spacing={SPACE_OFF_GRID.S1_5}
        modifiers={[
          padding(rowPadding),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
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

function SelectRows({
  field,
  onChange,
}: {
  readonly field: AnswerField;
  readonly onChange: (value: string) => void;
}) {
  const wordsInset = useWordsInset();
  const rowPadding = useAskRowPadding();
  const colors = useColors();
  const picked = Predicate.isString(field.value) ? field.value : "";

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
      {(field.options ?? []).map((option, index) => (
        <Fragment key={option}>
          {index === 0 ? null : <CardDivider inset={wordsInset.BARE} />}
          <SelectOptionRow
            option={option}
            recommended={option === field.recommended}
            picked={option === picked}
            onPress={() => onChange(option === picked ? "" : option)}
          />
        </Fragment>
      ))}
    </VStack>
  );
}

function BooleanRow({
  field,
  onChange,
}: {
  readonly field: AnswerField;
  readonly onChange: (value: boolean) => void;
}) {
  const rowPadding = useAskRowPadding();
  const colors = useColors();
  const ticked = field.value === true;
  const optional = !field.required;
  const heard = optional ? `${field.label}, ${FIELD_WORDS.OPTIONAL}` : field.label;

  return (
    <SwiftUIButton
      onPress={() => onChange(!ticked)}
      modifiers={[buttonStyle("plain"), accessibilityLabel(ticked ? `${heard}, ${TICKED}` : heard)]}
    >
      <HStack
        spacing={SPACE_OFF_GRID.S2_5}
        alignment="top"
        modifiers={[
          padding(rowPadding),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <TickMark ticked={ticked} />
        <FieldWords
          label={field.label}
          optional={optional}
          textStyle={TYPE_ROLE.ROW_TITLE}
          ink={colors.TEXT}
        />
        <Spacer />
      </HStack>
    </SwiftUIButton>
  );
}

function HeldFieldRow({ field }: { readonly field: AnswerField }) {
  const rowPadding = useAskRowPadding();
  const colors = useColors();
  const ink = useSteppedBack() ? colors.TEXT_MUTED : colors.TEXT;

  if (field.kind === ANSWER_FIELD.BOOLEAN) {
    const ticked = field.value === true;

    return (
      <HStack
        spacing={SPACE_OFF_GRID.S2_5}
        modifiers={[
          padding(rowPadding),
          SwiftModifiers.accessibilityElement("combine"),
          accessibilityLabel(field.label),
          ...(Predicate.isBoolean(field.value)
            ? [accessibilityValue(fieldValueWords(field.value))]
            : []),
        ]}
      >
        <TickMark ticked={ticked} />
        <FieldWords
          label={field.label}
          optional={!field.required}
          textStyle={TYPE_ROLE.ROW_TITLE}
          ink={ink}
        />
        <Spacer />
      </HStack>
    );
  }

  const words = Predicate.isString(field.value) ? field.value : "";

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
          return <BooleanRow key={field.label} field={field} onChange={change} />;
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
