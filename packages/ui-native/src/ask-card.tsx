// ask-card.tsx -- the rows a do ask's steps and an answer ask's fields stand in, as a decide ask's options do, inside the composer over its field, or in a thread's card once answered or held: a row each, a hairline between them, and the ask's acts under them.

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
import { createContext, Fragment, type ReactNode, useContext, useRef, useState } from "react";
import { Pressable } from "react-native";
import { useAnnounced } from "./accessibility.js";
import { ASK_ACTS_LAYOUT, askActsLayout } from "./ask-acts-fit-model.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { HostedViews } from "./hosted-views.js";
import { MARKDOWN_LOOK, Markdown } from "./markdown.js";
import { PickedCheck } from "./picked-check.js";
import { ProblemLine } from "./problem-line.js";
import { useSteppedBack } from "./stepped-back.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** What a flow finds an ask's note by. */
const ASK_NOTE_ID = "ask-note";

/** What a flow finds an open ask's × by. */
const RESOLVE_ASK_ID = "resolve-ask";

/** How far a row's words stand in from its sides: none in the composer's head, which already stands its rows in as far as the field's words, so the two line up; a card's margin in a thread's card. */
const ROW_SIDE = { BARE: 0, CARDED: SPACE.EDGE - 2 } as const;

/** How far a row's words stand from its top and its foot, as a decide option's. */
const ROW_VERTICAL = SPACE.ROW + 1;

/** How thick a thread's card's edge is drawn: a hairline. */
const HAIRLINE = 0.5;

/** What a flow finds an open ask answered in place by. */
const OPEN_ASK_CARD_ID = "open-ask-card";

/** What VoiceOver hears an open ask's head does, which opens its thread. */
const OPENS_THREAD_HINT = "Opens the thread";

/** Each ask's glyph, as its row's line and a card's head wear it. */
export const ASK_GLYPH = {
  [INBOX_ASK.DECIDE]: GLYPH.DECIDE,
  [INBOX_ASK.DO]: GLYPH.DO,
  [INBOX_ASK.ANSWER]: GLYPH.ANSWER,
} as const satisfies Record<InboxAsk["type"], Glyph>;

/** The bordered card on `CARD` an ask's rows stand in within a thread's message or a chat: its fill and its hairline edge. */
function cardLook(colors: ReturnType<typeof useColors>) {
  return [
    background(colors.CARD, SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.CARD })),
    strokeBorder({
      content: colors.CHIP_EDGE,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
      shape: "roundedRectangle",
      cornerRadius: RADIUS.CARD,
      style: { lineWidth: HAIRLINE },
    }),
  ];
}

/** The side margin of the rows an ask's controls stand in, which `AskRows` sets for its rows. */
const AskRowSide = createContext<number>(ROW_SIDE.BARE);

/** A row's inner margins where it stands: in the composer's head or in a thread's card. */
export function useAskRowPadding() {
  return { horizontal: useContext(AskRowSide), vertical: ROW_VERTICAL };
}

/** Where a row's words start among the ask's rows: past its margin, and past its leading mark where it has one, as a step's round check. */
function useWordsInset() {
  const side = useContext(AskRowSide);

  return { BARE: side, MARKED: side + MARK_SIZE.LEAD + SPACE.ROW };
}

/** A hairline between an ask's rows, starting where the words do, as iOS insets a list's separator past a row's leading mark. */
function CardDivider({ inset }: { readonly inset: number }) {
  return <Divider modifiers={[padding({ leading: inset })]} />;
}

/** What a ticked step is heard as after its words. */
const TICKED = "ticked";

/** What lowers a number pad, which has no return key of its own. */
const KEYBOARD_DONE = "Done";

/** The kinds of field an answer ask types its values in. */
export const ANSWER_FIELD = {
  TEXT: "text",
  NUMBER: "number",
  SELECT: "select",
  BOOLEAN: "boolean",
} as const;

export type AnswerFieldKind = (typeof ANSWER_FIELD)[keyof typeof ANSWER_FIELD];

/** One field as the card draws it: its kind, its label, what it holds, and a select's options with the one recommended. */
export type AnswerField = {
  readonly kind: AnswerFieldKind;
  readonly label: string;
  /** Whether it must be filled; one that need not be says "Optional" after its label, or as a text or number field's prompt. */
  readonly required: boolean;
  /** A text or number field's words, a select's option, or a boolean's state. */
  readonly value: string | boolean;
  readonly options?: readonly string[] | undefined;
  readonly recommended?: string | undefined;
  /** The most characters a text field takes, as the panel's field stops at; none where it takes any. */
  readonly maxLength?: number | undefined;
};

/** One of an ask's presses, such as Mark done or a yes or no's Approve: its words and its glyph. */
export type AskAct = {
  readonly label: string;
  readonly symbol: Glyph;
  /** Whether it is the lesser of the presses, such as Couldn't do it beside Mark done, which stands quiet, as the panel's does. */
  readonly quiet?: boolean | undefined;
  /** Whether it stands pressed, its answer attached to the reply until it is pressed again, as the panel's press toggles. */
  readonly pressed?: boolean | undefined;
  /** Whether the agent recommends it, which its tag says after it. */
  readonly recommended?: boolean | undefined;
  readonly onPress: () => void;
};

/** One step of a do ask: its words, and the code its fences hold, each read under the step, outside its press. */
export type AskStep = {
  readonly words: string;
  readonly code: readonly string[];
};

/** How thick the recommended tag's edge is drawn. */
const TAG_EDGE = 1;

/** The smallest share of its size the recommended tag's word is drawn at where its row is too narrow for it. */
const TAG_SMALLEST = 0.5;

/**
 * An ask's rows, a hairline between each from where their words start. An
 * open ask's stand on the composer's glass with no card of their own, as
 * the panel's box holds an ask's controls as its body with no card, border,
 * or head of their own (`inbox-answer-box.tsx`); an answered or held ask's
 * stand in a thread's message in the bordered card on its own fill
 * (`CARD`), set off from the page's ground, as the panel's answered card and
 * held ask stand there.
 */
export function AskRows({
  marked,
  carded,
  children,
}: {
  /** Whether the rows lead with a mark, such as a step's round check, which the hairlines start past. */
  readonly marked: boolean;
  /** Whether they stand in a thread's card rather than on the composer's glass. */
  readonly carded: boolean;
  readonly children: readonly ReactNode[];
}) {
  const colors = useColors();
  const side = carded ? ROW_SIDE.CARDED : ROW_SIDE.BARE;
  const inset = marked ? side + MARK_SIZE.LEAD + SPACE.ROW : side;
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
          // Note that the rows are keyed by their place, since they never reorder while the ask stands.
          <Fragment key={index}>
            {index === 0 ? null : <CardDivider inset={inset} />}
            {child}
          </Fragment>
        ))}
      </VStack>
    </AskRowSide.Provider>
  );
}

/** What the box's last send said where it did not go, under the ask: what the answer lacks, or the refusal, as every refusal stands (`ProblemLine`), never red words. */
export function AskNote({ words }: { readonly words: string }) {
  // Note that a note stands because a send did not go, so VoiceOver is told it at once, rather than the reader finding it only by walking the screen.
  useAnnounced(words, true);

  return <ProblemLine text={words} id={ASK_NOTE_ID} />;
}

/** The small bordered tag after what the agent recommends, muted, as the panel's stands, so copper is left for what is picked; its one word on one line at every size, never broken inside the tag. */
export function RecommendedTag() {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
        foregroundStyle(colors.TEXT_MUTED),
        // Note that the tag's one word stays on one line, never broken as "Recommend-ed", and is drawn smaller where even its whole row is too narrow for it, as on an iPhone at AX5, rather than held at its own width, which ran the composer past the screen there; the tag takes its room before the words beside it.
        lineLimit(1),
        minimumScaleFactor(TAG_SMALLEST),
        layoutPriority(1),
        padding({ horizontal: 5, vertical: 1 }),
        strokeBorder({
          content: colors.CHIP_EDGE,
          // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
          shape: "roundedRectangle",
          cornerRadius: RADIUS.TAG,
          style: { lineWidth: TAG_EDGE },
        }),
      ]}
    >
      {RECOMMENDED}
    </Text>
  );
}

/**
 * An ask's presses in a row, at the system's regular size so each stands a
 * 44 pt target, each a toggle as the panel's are: outlined in the ink, or
 * its words alone where it is the quiet one, such as Couldn't do it, and
 * filled in the accent once pressed, its answer attached to the reply until
 * it is pressed again, VoiceOver hearing it selected. One the agent
 * recommends wears the tag after it, as the panel's press wears its badge.
 * Note that they stand on one line only where their whole width fits it,
 * measured from an unseen copy that never cuts, as SwiftUI's ViewThatFits
 * picks (`askActsLayout`), and as `rows` otherwise, at every text size, or
 * one under the other where no rows are handed, since SwiftUI squeezed a
 * press of a line too narrow until its words broke a letter to a line.
 */
export function AskActs({
  acts,
  rows,
}: {
  readonly acts: readonly AskAct[];
  /** What stands in the presses' place where they don't fit on one line, such as a decide's options as rows. */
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
      <HStack key={act.label} spacing={SPACE.TIGHT * 2}>
        {button}
        <RecommendedTag />
      </HStack>
    ) : (
      button
    );
  });

  const shown =
    layout === ASK_ACTS_LAYOUT.LINE ? (
      // Note that the line keeps each press at its whole width, since it stands only where that fits, and SwiftUI otherwise cut Mark done to "Mark do…" on an iPad.
      <HStack spacing={SPACE.TIGHT * 2} modifiers={[fixedSize()]}>
        {buttons}
      </HStack>
    ) : (
      (rows ?? (
        <VStack alignment="leading" spacing={SPACE.TIGHT * 2}>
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
      {/* Note that the copy measuring the line takes no room and is neither seen nor heard. */}
      <HStack modifiers={[frame({ width: 0, height: 0 }), hidden(), accessibilityHidden(true)]}>
        <HStack
          spacing={SPACE.TIGHT * 2}
          modifiers={[fixedSize(), onGeometryChange(({ width }) => setLine(width))]}
        >
          {buttons}
        </HStack>
      </HStack>
    </ZStack>
  );
}

/**
 * An open ask that waits on the reader, answered in place where a chat
 * stands it: under the message that carries it, or in the place of the call
 * that posted it, as round 4's chat stands the ask's own card (Dean, Nov 27,
 * 2026). It stands in the bordered card on `CARD` an answered ask stands in,
 * headed by its kind's glyph in copper, since it wants the reader, and the
 * thread's title, whose press opens the thread, as the row it stands in
 * place of opened it from its chip, with its controls under them on the
 * card with no card of their own (`ChoiceList`, `AskActs`, `StepList`, or
 * `AnswerFields`, as `children`), and under those what a send that did not
 * go said (`AskNote`) and the answers that did not go (`UndeliveredReply`,
 * as `replies`).
 */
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
  /** Opens the ask's thread, where what was posted with it is read. */
  readonly onOpen: () => void;
  /** What the last send said where it did not go; none where nothing is said. */
  readonly note: string | undefined;
  /** The answers sent from it that did not go, each with what mends it. */
  readonly replies?: ReactNode;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.ROW}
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

/** What settles an open ask without answering it, as the panel's × beside its question: its words, heard on the ×, and its press. */
export type AskResolve = {
  readonly label: string;
  readonly onPress: () => void;
};

/**
 * An open ask's controls with the × that resolves it without an answer at
 * their top end, as the panel's question stands its × (`DraftQuestion`): the
 * system's close mark in the muted ink, a full press's size, heard by its
 * act's words. The controls alone where nothing resolves them.
 */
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
      {/* Note that the controls take the row's width, so the × stands at its top end even beside a yes or no's two presses, which are narrower than the row. */}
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
            // Note that the mark is drawn small, as the panel's compact ×, while its press stands as large as Apple asks of a target.
            frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE, alignment: "top" }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        />
      </SwiftUIButton>
    </HStack>
  );
}

/** A step's code, read whole in the monospaced face under its words and past its check, its lines selectable to copy, as the panel's code card holds a step's fence. */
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

/** A checkbox's mark, the accent's once ticked, as a step's, a yes or no's, and a held yes or no's lead their row. */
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

/**
 * One step: its checkbox, the accent's once ticked, and its words drawn as
 * the thread's Markdown draws them, so a link of ours, bare or a mention,
 * stands as its chip (`@repo/features/mention-link`'s `linkChipOf`), as the
 * panel's step draws it. A press on the box or on the words ticks the step
 * or lets it go, as the panel's checkbox and the decide card's square marks
 * take one, but a chip's press opens its link and ticks nothing, as the
 * panel's link in a step does. Note that the words stand in a React Native
 * host beside the box, never inside a SwiftUI button, which would take the
 * chip's press for its own; and that the box is the step's one element
 * VoiceOver toggles, heard by its words, while the words' lines offer each
 * chip they hold as their own actions.
 */
function StepRow({
  step,
  ticked,
  onPress,
  repository,
  onOpenLink,
}: {
  readonly step: string;
  readonly ticked: boolean;
  /** Ticks the step or lets it go; none for an ask no longer waiting, whose step stands as the answer left it. */
  readonly onPress: (() => void) | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const rowPadding = useAskRowPadding();
  const heard = linkLabels(step);
  const stepped = useSteppedBack();
  const heardAs = accessibilityLabel(ticked ? `${heard}, ${TICKED}` : heard);

  return (
    <HStack
      spacing={SPACE.ROW}
      alignment="top"
      modifiers={[
        padding(rowPadding),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      {onPress === undefined ? (
        <HStack modifiers={[SwiftModifiers.accessibilityElement("combine"), heardAs]}>
          <TickMark ticked={ticked} />
        </HStack>
      ) : (
        <SwiftUIButton onPress={onPress} modifiers={[buttonStyle("plain"), heardAs]}>
          <TickMark ticked={ticked} />
        </SwiftUIButton>
      )}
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
    </HStack>
  );
}

/** A do ask's steps as checkbox rows, by their place from the first at 0, each with its code under it, and its presses under them; with no `onToggle`, standing as an answer left it, ticked as it ticked them, taking no press. */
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
  /** Called with a step's place once its toggle is pressed; none for an ask no longer waiting. */
  readonly onToggle?: ((index: number) => void) | undefined;
  /** The acts under the steps; none for an ask no longer waiting. */
  readonly acts?: readonly AskAct[] | undefined;
  /** The thread's repository, `owner/name`, whose GitHub pages are its files' chips. */
  readonly repository: string | null | undefined;
  /** Opens a link or a chip pressed in a step's words, by the address it was written as, where the app draws it or in Safari. */
  readonly onOpenLink: (address: string) => void;
}) {
  return (
    <VStack alignment="leading" spacing={SPACE.ROW}>
      {steps.length === 0 ? null : (
        <AskRows marked carded={onToggle === undefined}>
          {steps.map((step, index) => (
            // Note that a step's code stands under its row, outside the press, so selecting a line never ticks the step, as the panel's code card stands outside its checkbox.
            <VStack key={index} alignment="leading" spacing={0}>
              <StepRow
                step={step.words}
                ticked={ticked.includes(index)}
                onPress={onToggle === undefined ? undefined : () => onToggle(index)}
                repository={repository}
                onOpenLink={onOpenLink}
              />
              {step.code.map((code, at) => (
                // A step's fences have no key of their own, and are never reordered.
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

/** A field's label, with "Optional" after it in the muted ink where it may be left empty, as the panel's form says it. */
function FieldWords({
  label,
  optional,
  textStyle,
  ink,
}: {
  readonly label: string;
  /** Whether the label says the field is optional after it, where nothing else in the row does. */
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

/**
 * A text or number field: its label over the system's plain field, as the
 * panel stands a field's name over it, the field with no box of its own
 * inside the card's (one layer, as a Form's field stands in its row); a
 * field prompts "Required" or "Optional" while it is empty, as iOS's account
 * forms do, so it never reads as a gap nor repeats the label over it, and
 * its label says nothing more; heard by its label, a number's with the
 * decimal pad.
 */
function TypedFieldRow({
  field,
  onChange,
  onFocused,
}: {
  readonly field: AnswerField;
  readonly onChange: (value: string) => void;
  /** Called with the field and whether it now holds the keyboard, so the card's Done lowers the one focused. */
  readonly onFocused: (field: TextFieldRef | null, focused: boolean) => void;
}) {
  const rowPadding = useAskRowPadding();
  const colors = useColors();
  const text = useNativeState(Predicate.isString(field.value) ? field.value : "");
  const fieldRef = useRef<TextFieldRef>(null);

  // Note that words past the field's most are cut back in the field itself, as the panel's field stops taking them, rather than held until the service refuses the answer.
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
    <VStack alignment="leading" spacing={SPACE.TIGHT} modifiers={[padding(rowPadding)]}>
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

/**
 * One of a select's options, a row under its label: its words, the
 * recommended one tagged as a decide's option is, and the copper check at
 * its end once picked; a press on the one picked lets it go, as the panel's
 * pill is taken back, since a field left empty is sent without it.
 */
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
        spacing={SPACE.TIGHT + 2}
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

/**
 * A select: its label, then each of its options as a row of the card, as
 * the panel's form stands every option as a pill under the label, so the
 * one the agent recommends is seen tagged before any is picked rather than
 * hidden behind a menu reading "None"; nothing stands picked until the
 * reader picks, as the panel's form starts.
 */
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

/**
 * A yes or no: its checkbox beside its name, "Optional" after it where it
 * may be left empty, as the panel's form draws one, the whole row pressed to
 * tick it or let it go, as the panel's checkbox is pressed by its words too.
 * Note that it is not the system's switch, which takes a press on its knob
 * alone, and which the panel's form draws nowhere.
 */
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
        spacing={SPACE.ROW}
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

/**
 * A field as an answer filled it, taking nothing, as the panel's held form
 * stands: a yes or no as its checkbox, ticked where it was, beside its
 * name; any other field its name, muted, over what was put in it, which
 * stays empty where the answer left it so.
 */
function HeldFieldRow({ field }: { readonly field: AnswerField }) {
  const rowPadding = useAskRowPadding();
  const colors = useColors();
  const ink = useSteppedBack() ? colors.TEXT_MUTED : colors.TEXT;

  if (field.kind === ANSWER_FIELD.BOOLEAN) {
    const ticked = field.value === true;

    return (
      <HStack
        spacing={SPACE.ROW}
        modifiers={[
          padding(rowPadding),
          SwiftModifiers.accessibilityElement("combine"),
          accessibilityLabel(field.label),
          // Note that the answer is heard as its value, yes or no, so a no is said rather than left silent; a yes or no the answer left empty says nothing.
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
      spacing={SPACE.TIGHT}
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

/**
 * An answer ask's fields as rows of the system's form controls, a row
 * each: a text or number field under its label, a select's options as rows
 * under its label, the recommended one tagged, and a yes or no's checkbox.
 * Note that they are rows in the composer's head rather than a SwiftUI
 * `Form`, because a `Form` scrolls on its own and the head scrolls in place
 * once tall (`BarHead`); its rows are the controls a `Form` holds. With no
 * `onChange`, the rows stand as an answer filled them (`HeldFieldRow`), in
 * the thread's message.
 */
export function AnswerFields({
  fields,
  onChange,
}: {
  readonly fields: readonly AnswerField[];
  /** Called with a field's label and what it now holds; none for an ask no longer waiting. */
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

/** An open answer ask's fields, as `AnswerFields` draws them while the ask waits. */
function OpenFields({
  fields,
  onChange,
}: {
  readonly fields: readonly AnswerField[];
  readonly onChange: (label: string, value: string | boolean) => void;
}) {
  const focused = useRef<TextFieldRef | null>(null);

  // Note that a field letting the keyboard go clears the hold only while it is still the one held, since the next field's focus can arrive before the last one's blur.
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

  // Note that a number pad has no return key, so a card holding a number field stands one Done over the keyboard, as Settings' and Contacts' number pads do, lowering whichever field is focused. It's the card's, mounted once for as long as the card holds a number field, because adding a toolbar item as a field takes focus changed the field's view and let the keyboard go.
  return fields.some((field) => field.kind === ANSWER_FIELD.NUMBER) ? (
    <Toolbar>
      {card}
      <Toolbar.Content>
        {/* Note that a flexible space stands before Done in one group, as Settings' stands it at the bar's trailing edge, because iOS 26 centers a keyboard bar's lone item, which neither a `Spacer` inside it nor a `ToolbarSpacer` moved. */}
        <ToolbarItem placement="keyboard" spacerBefore>
          <SwiftUIButton label={KEYBOARD_DONE} onPress={() => void focused.current?.blur()} />
        </ToolbarItem>
      </Toolbar.Content>
    </Toolbar>
  ) : (
    card
  );
}
