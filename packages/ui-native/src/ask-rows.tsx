import { stepsDoneWords } from "@repo/features/inbox-ask-words";
import { ALL_STEPS, type AllSteps } from "@repo/features/inbox-draft";
import { answerOfBoolean } from "@repo/features/inbox-wire";
import { plainWords } from "@repo/features/plain-words";
import { SELECTION_WORDS } from "@repo/features/words";
import { Predicate } from "effect";
import { createContext, Fragment, type ReactNode, useContext } from "react";
import { PlatformColor, Pressable, StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import type { AnswerField } from "./ask-card.js";
import { useCardStyle } from "./card.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { MARKDOWN_LOOK, Markdown } from "./markdown.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { useSteppedBack } from "./stepped-back.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const ROW_SIDE = { BARE: 0, CARDED: CARD_SIZE.PADDING } as const;

const MARK_REACH = { top: ROW_INSET.VERTICAL, bottom: ROW_INSET.VERTICAL } as const;

const styles = StyleSheet.create({
  underEdge: { margin: -CARD_SIZE.EDGE },
  bare: { marginBottom: -ROW_INSET.VERTICAL },
  divider: { backgroundColor: PlatformColor("separator") },
  allSteps: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.ROW },
  step: { flexDirection: "row", alignItems: "flex-start", gap: GLYPH_GAP.ROW },
  stepWords: { flexGrow: 1, flexShrink: 1 },
  field: { gap: SPACE.S1 },
  fieldLabel: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500" },
  fieldValue: { fontSize: ROLE_SIZE.ROW_TITLE },
});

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

const RowSide = createContext<number>(ROW_SIDE.BARE);

export function useAskRowStyle() {
  return { paddingHorizontal: useContext(RowSide), paddingVertical: ROW_INSET.VERTICAL };
}

function RowDivider({ inset }: { readonly inset: number }) {
  const height = useAccessibilitySize() ? CARD_SIZE.EDGE : StyleSheet.hairlineWidth;

  return <View style={[styles.divider, { height, marginLeft: inset }]} />;
}

export function AskRowList({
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
  const card = useCardStyle();
  const side = carded ? ROW_SIDE.CARDED : ROW_SIDE.BARE;
  const inset = marked ? side + MARK_SIZE.LEAD + GLYPH_GAP.ROW : side;

  return (
    <RowSide.Provider value={side}>
      <View style={carded ? card : styles.bare}>
        <View style={carded ? styles.underEdge : undefined}>
          {header === undefined ? null : (
            <>
              {header}
              <RowDivider inset={side} />
            </>
          )}
          {children.map((child, index) => (
            <Fragment key={index}>
              {index === 0 ? null : <RowDivider inset={inset} />}
              {child}
            </Fragment>
          ))}
        </View>
      </View>
    </RowSide.Provider>
  );
}

function TickMark({ all }: { readonly all: AllSteps }) {
  const colors = useColors();

  return (
    <NativeGlyph
      glyph={ALL_STEPS_GLYPH[all]}
      size={MARK_SIZE.LEAD}
      color={all === ALL_STEPS.NONE ? colors.TEXT_MUTED : colors.ACCENT}
    />
  );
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
  const row = useAskRowStyle();
  const colors = useColors();
  const heard = ALL_STEPS_HEARD[all];

  const drawn = {
    accessibilityLabel:
      all === ALL_STEPS.ALL ? SELECTION_WORDS.SELECT_NONE : SELECTION_WORDS.SELECT_ALL,
    accessibilityValue: { text: heard === undefined ? done : `${heard}, ${done}` },
    style: [styles.allSteps, row],
  };

  const content = (
    <>
      <TickMark all={all} />
      <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{done}</Text>
    </>
  );

  return onPress === undefined ? (
    <View accessible {...drawn}>
      {content}
    </View>
  ) : (
    <Press onPress={onPress} accessibilityRole="button" {...drawn}>
      {content}
    </Press>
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
  const row = useAskRowStyle();
  const stepped = useSteppedBack();
  const words = plainWords(step);
  const heard = ticked ? `${words}, ${TICKED}` : words;
  const mark = <TickMark all={ticked ? ALL_STEPS.ALL : ALL_STEPS.NONE} />;

  return (
    <View style={[styles.step, row]}>
      {onPress === undefined ? (
        <View accessible accessibilityLabel={heard}>
          {mark}
        </View>
      ) : (
        <Press
          onPress={onPress}
          hitSlop={MARK_REACH}
          accessibilityRole="button"
          accessibilityLabel={heard}
        >
          {mark}
        </Press>
      )}
      <Pressable
        accessible={false}
        disabled={onPress === undefined}
        onPress={onPress}
        style={styles.stepWords}
      >
        <Markdown
          words={step}
          look={stepped ? MARKDOWN_LOOK.STEPPED_BACK : MARKDOWN_LOOK.MESSAGE}
          repository={repository}
          onOpenLink={onOpenLink}
        />
      </Pressable>
    </View>
  );
}

export function StepList({
  steps,
  ticked,
  all,
  onToggle,
  onAll,
  selectAll = true,
  repository,
  onOpenLink,
}: {
  readonly steps: readonly string[];
  readonly ticked: readonly number[];
  readonly all: AllSteps;
  readonly onToggle?: ((index: number) => void) | undefined;
  readonly onAll?: (() => void) | undefined;
  readonly selectAll?: boolean | undefined;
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

  if (steps.length === 0) return null;

  return (
    <AskRowList
      marked
      carded={onToggle === undefined}
      header={
        selectAll && steps.length > 1 ? (
          <SelectAllHeader
            all={all}
            done={stepsDoneWords(ticked, steps.length)}
            onPress={pressed(onToggle === undefined ? undefined : onAll)}
          />
        ) : undefined
      }
    >
      {steps.map((step, index) => (
        <StepRow
          key={index}
          step={step}
          ticked={ticked.includes(index)}
          onPress={pressed(onToggle === undefined ? undefined : () => onToggle(index))}
          repository={repository}
          onOpenLink={onOpenLink}
        />
      ))}
    </AskRowList>
  );
}

function AnsweredFieldRow({ field }: { readonly field: AnswerField }) {
  const row = useAskRowStyle();
  const colors = useColors();
  const ink = useSteppedBack() ? colors.TEXT_MUTED : colors.TEXT;
  const words = Predicate.isBoolean(field.value) ? answerOfBoolean(field.value) : field.value;

  return (
    <View
      accessible
      accessibilityLabel={words === "" ? field.label : `${field.label}, ${words}`}
      style={[styles.field, row]}
    >
      <Text style={[styles.fieldLabel, { color: colors.TEXT_MUTED }]}>{field.label}</Text>
      {words === "" ? null : <Text style={[styles.fieldValue, { color: ink }]}>{words}</Text>}
    </View>
  );
}

export function AnsweredFields({ fields }: { readonly fields: readonly AnswerField[] }) {
  return (
    <ReplayPrivate>
      <AskRowList marked={false} carded>
        {fields.map((field) => (
          <AnsweredFieldRow key={field.label} field={field} />
        ))}
      </AskRowList>
    </ReplayPrivate>
  );
}
