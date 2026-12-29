import { ALL_STEPS } from "@repo/features/inbox-draft";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import {
  answerOfBoolean,
  BOOLEAN_ANSWER,
  INBOX_ASK,
  type InboxAsk,
} from "@repo/features/inbox-wire";
import { FIELD_WORDS } from "@repo/features/words";
import { Predicate } from "effect";
import { type ComponentRef, Fragment, type ReactNode, useContext, useRef, useState } from "react";
import { PlatformColor, StyleSheet, TextInput, type TextStyle, View } from "react-native";
import { useAccessibilitySize, useBoldText } from "./accessibility.js";
import { ANSWER_FIELD, type AnswerFieldKind, fieldWords } from "./answer-field-model.js";
import { NativeRecommendedTag } from "./ask-recommended-tag.js";
import { RowDivider, TickMark } from "./ask-rows.js";
import { BUTTON_LOOK } from "./button.js";
import { NativeCard } from "./card.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { NativeAskNote } from "./native-ask-note.js";
import { NativeButton } from "./native-button.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LEAD_COLUMN, MARK_SIZE, ROW_INSET, SPACE } from "./tokens/space.js";
import { ROLE_SIZE, TEXT_FONT, TEXT_SIZE, TYPE_ROLE } from "./tokens/type.js";
import { TypedFieldContext } from "./typed-field.js";

const LINE_HEIGHT = { HEAD: 22, LABEL: 20, OPTION: 22 } as const;

const INPUT_RAMP = { dynamicTypeRamp: TYPE_ROLE.ROW_TITLE } as const;

const LINE_TALL = "\u200B";

const styles = StyleSheet.create({
  acts: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.S2 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: GLYPH_GAP.ROW },
  onLine: { flexDirection: "row", alignItems: "center" },
  headType: { fontSize: TEXT_SIZE.HEADLINE, lineHeight: LINE_HEIGHT.HEAD, fontWeight: "600" },
  headWords: { flexGrow: 1, flexShrink: 1 },
  fields: { gap: SPACE.S5, marginBottom: -ROW_INSET.VERTICAL },
  typed: { gap: SPACE.S1, paddingVertical: ROW_INSET.VERTICAL },
  input: { padding: 0, fontFamily: TEXT_FONT, fontSize: ROLE_SIZE.ROW_TITLE, fontWeight: "400" },
  boldInput: { fontWeight: "500" },
  label: { fontSize: ROLE_SIZE.ROW_LINE, lineHeight: LINE_HEIGHT.LABEL, fontWeight: "500" },
  optional: { fontWeight: "400" },
  optionsLabel: { paddingTop: ROW_INSET.VERTICAL },
  option: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: GLYPH_GAP.ROW,
    paddingVertical: ROW_INSET.VERTICAL,
  },
  optionBody: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: SPACE.S2,
    rowGap: SPACE.S1,
  },
  stackedOption: { flexDirection: "column", flexWrap: "nowrap", alignItems: "stretch" },
  optionMark: { width: MARK_SIZE.LEAD, alignItems: "center" },
  optionType: { fontSize: ROLE_SIZE.ROW_TITLE, lineHeight: LINE_HEIGHT.OPTION },
  optionWords: { flexGrow: 1, flexShrink: 1 },
});

const OPEN_ASK_CARD_ID = "open-ask-card";

const OPENS_THREAD_HINT = "Opens the thread";

export const ASK_GLYPH = {
  [INBOX_ASK.DECIDE]: GLYPH.DECIDE,
  [INBOX_ASK.DO]: GLYPH.DO,
  [INBOX_ASK.ANSWER]: GLYPH.ANSWER,
  [INBOX_ASK.SETUP]: GLYPH.PLUG,
} as const satisfies Record<InboxAsk["type"], Glyph>;

const KEYBOARD_DONE = "Done";

const DECIMAL_PAD = {
  keyboardType: "decimal-pad",
  inputAccessoryViewButtonLabel: KEYBOARD_DONE,
} as const;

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
  readonly onPress: () => void;
};

export function AskActs({ acts }: { readonly acts: readonly AskAct[] }) {
  return (
    <View style={styles.acts}>
      {acts.map((act) => (
        <NativeButton key={act.label} {...act} look={BUTTON_LOOK.OUTLINED} />
      ))}
    </View>
  );
}

function OnFirstLine({
  ramp,
  type,
  children,
}: {
  readonly ramp: typeof TYPE_ROLE.ROW_LEAD | typeof TYPE_ROLE.ROW_TITLE;
  readonly type: TextStyle;
  readonly children: ReactNode;
}) {
  return (
    <View style={styles.onLine}>
      <Text dynamicTypeRamp={ramp} style={type} accessible={false}>
        {LINE_TALL}
      </Text>
      {children}
    </View>
  );
}

function AskHeadWords({ glyph, words }: { readonly glyph: Glyph; readonly words: string }) {
  const colors = useColors();

  return (
    <View style={styles.head}>
      <OnFirstLine ramp={TYPE_ROLE.ROW_LEAD} type={styles.headType}>
        <NativeGlyph glyph={glyph} size={MARK_SIZE.GLYPH} color={colors.ACCENT} />
      </OnFirstLine>
      <Text
        dynamicTypeRamp={TYPE_ROLE.ROW_LEAD}
        lineBreakStrategyIOS="standard"
        style={[styles.headType, styles.headWords, { color: colors.TEXT }]}
      >
        {words}
      </Text>
    </View>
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
    <NativeCard testID={OPEN_ASK_CARD_ID}>
      <Press
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={OPENS_THREAD_HINT}
      >
        <AskHeadWords glyph={glyph} words={title} />
      </Press>
      {children}
      {note === undefined ? null : <NativeAskNote words={note} />}
      {replies}
    </NativeCard>
  );
}

export type AskHead = {
  readonly glyph: Glyph;
  readonly words: string;
};

export function HeadedAsk({
  head,
  children,
}: {
  readonly head: AskHead;
  readonly children: ReactNode;
}) {
  return (
    <ReplayPrivate>
      <View accessible accessibilityRole="header" accessibilityLabel={head.words}>
        <AskHeadWords glyph={head.glyph} words={head.words} />
      </View>
      {children}
    </ReplayPrivate>
  );
}

function FieldLabel({ label, optional }: { readonly label: string; readonly optional: boolean }) {
  const colors = useColors();

  return (
    <Text dynamicTypeRamp={TYPE_ROLE.ROW_LINE} style={[styles.label, { color: colors.TEXT_MUTED }]}>
      {label}
      {optional ? <Text style={styles.optional}>{`  ${FIELD_WORDS.OPTIONAL}`}</Text> : null}
    </Text>
  );
}

function TypedFieldRow({
  field,
  onChange,
}: {
  readonly field: AnswerField;
  readonly onChange: (value: string) => void;
}) {
  const colors = useColors();
  const bold = useBoldText();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const holder = useContext(TypedFieldContext);
  const drafted = Predicate.isString(field.value) ? field.value : "";
  const [typed, setTyped] = useState(drafted);

  return (
    <View style={styles.typed}>
      <FieldLabel label={field.label} optional={false} />
      <TextInput
        ref={input}
        {...INPUT_RAMP}
        onPressIn={holder?.onPressIn}
        onFocus={() => holder?.onFocus(input.current)}
        onBlur={holder?.onBlur}
        value={fieldWords(field.kind, typed, drafted)}
        placeholder={field.required ? FIELD_WORDS.REQUIRED : FIELD_WORDS.OPTIONAL}
        placeholderTextColor={PlatformColor("placeholderText")}
        maxLength={field.maxLength}
        onChangeText={(words) => {
          setTyped(words);
          onChange(words);
        }}
        accessibilityLabel={field.label}
        testID={`answer-field-${field.label}`}
        style={[styles.input, bold ? styles.boldInput : undefined, { color: colors.TEXT }]}
        {...(field.kind === ANSWER_FIELD.NUMBER ? DECIMAL_PAD : undefined)}
      />
    </View>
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
  const stacked = useAccessibilitySize();

  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={recommended ? `${option}, ${RECOMMENDED}` : option}
      accessibilityState={{ selected: picked }}
      style={styles.option}
    >
      <OnFirstLine ramp={TYPE_ROLE.ROW_TITLE} type={styles.optionType}>
        <View style={styles.optionMark}>
          <TickMark all={picked ? ALL_STEPS.ALL : ALL_STEPS.NONE} />
        </View>
      </OnFirstLine>
      <View style={[styles.optionBody, stacked ? styles.stackedOption : undefined]}>
        <Text
          dynamicTypeRamp={TYPE_ROLE.ROW_TITLE}
          style={[styles.optionType, styles.optionWords, { color: colors.TEXT }]}
        >
          {option}
        </Text>
        {recommended ? <NativeRecommendedTag ramp={TYPE_ROLE.ROW_LINE} /> : null}
      </View>
    </Press>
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
  return (
    <View>
      <View style={styles.optionsLabel}>
        <FieldLabel label={field.label} optional={!field.required} />
      </View>
      {options.map((option, index) => (
        <Fragment key={option}>
          {index === 0 ? null : <RowDivider inset={LEAD_COLUMN.ROW.span} />}
          <SelectOptionRow
            option={option}
            recommended={option === field.recommended}
            picked={option === picked}
            onPress={() => onPick(option === picked ? undefined : option)}
          />
        </Fragment>
      ))}
    </View>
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
  return (
    <ReplayPrivate style={styles.fields}>
      {fields.map((field) => {
        const change = (value: string | boolean) => onChange(field.label, value);

        if (field.kind === ANSWER_FIELD.BOOLEAN) {
          return <BooleanRows key={field.label} field={field} onChange={change} />;
        }

        if (field.kind === ANSWER_FIELD.SELECT) {
          return <SelectRows key={field.label} field={field} onChange={change} />;
        }

        return <TypedFieldRow key={field.label} field={field} onChange={change} />;
      })}
    </ReplayPrivate>
  );
}
