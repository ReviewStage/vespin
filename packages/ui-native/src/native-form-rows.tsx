import type { StatusTone } from "@repo/brand/status-tone";
import {
  AUTOMATION_RUN_STANDING,
  type AutomationRunStanding,
} from "@repo/features/automation-list-model";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { type ReactNode, useContext } from "react";
import { ActivityIndicator, StyleSheet, useColorScheme, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { addressWords } from "./address-words-model.js";
import { type CodeLanguage, useCodeRuns } from "./code-runs.js";
import { codePieces } from "./code-runs-model.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { HarnessPhoto } from "./harness-photo.js";
import type { IntegrationMarkAsset } from "./integration-marks.js";
import { useRowInset } from "./layout-margin.js";
import { NativeAvatar, NativeManagerFace } from "./message-row.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeMachineMark, NativeWorkingMark } from "./native-marks.js";
import { NativeRowFrame, RowGround } from "./native-row-frame.js";
import { NativeFailedMark } from "./native-row-marks.js";
import { NativeAssetMark, NativeGoesMark, RowWords } from "./native-row-parts.js";
import { NativeText } from "./native-text.js";
import { PUSH_ROW_GOES } from "./push-row-goes.js";
import { ReplayPrivate } from "./replay-private.js";
import { ROW_HEAD_LOOK, useOnHomeColumn } from "./row-look.js";
import { type LongPressGroup, ROW_ACTION_TONE, type RowAction } from "./row-menu-model.js";
import { RowGroupedContext } from "./row-open.js";
import { useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LEAD_COLUMN,
  type LeadColumn,
  MARK_SIZE,
  ROW_INSET,
  ROW_MIN_HEIGHT,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { SYNTAX_COLORS } from "./tokens/syntax-colors.js";
import { MONOSPACE_FONT, ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  words: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  lead: { alignItems: "center", justifyContent: "center" },
  marked: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  script: { gap: SPACE.S1 },
  note: { gap: SPACE.S1 },
  loading: { alignItems: "center" },
  alone: { alignItems: "center", justifyContent: "center", minHeight: ROW_MIN_HEIGHT },
  said: { gap: SPACE_OFF_GRID.S2_5 },
});

export type MemberRowProps = {
  readonly id?: string | undefined;
  readonly name: string;
  readonly line: string;
  readonly picture?: string | undefined;
  readonly role?: string | undefined;
  readonly onOpen: () => void;
};

export type AutomationRowProps = {
  readonly id?: string | undefined;
  readonly title: string;
  readonly line: string;
  readonly standing: AutomationRunStanding;
  readonly standingWords?: string | undefined;
  readonly manager?: { readonly name: string; readonly face: ManagerFace | undefined } | undefined;
  readonly symbol: Glyph;
  readonly mark?: IntegrationMarkAsset | undefined;
  readonly when?: string | undefined;
  readonly faded?: boolean | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly acts?: readonly RowAction[] | undefined;
  readonly more?: readonly LongPressGroup[] | undefined;
  readonly remove?: RowAction | undefined;
  readonly testId?: string | undefined;
};

export type ScriptRowProps = {
  readonly name?: string | undefined;
  readonly script: string;
  readonly language?: CodeLanguage | undefined;
};

export const LOADING_ROW_LOOK = {
  BARE: "bare",
  SAID: "said",
} as const;

export type LoadingRowLook = (typeof LOADING_ROW_LOOK)[keyof typeof LOADING_ROW_LOOK];

export const NOTE_REMOVE = { SYMBOL: GLYPH.DELETE, ROLE: "destructive" } as const;

const NOTE_EDIT_SYMBOL = GLYPH.RENAME;

type NoteAct = { readonly label: string; readonly onPress: () => void };

type NoteStatus = { readonly tone: StatusTone; readonly words: string };

export type NoteRowProps = {
  readonly code?: boolean;
  readonly symbol?: Glyph | undefined;
  readonly status?: NoteStatus | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly mark?: IntegrationMarkAsset | undefined;
  readonly words: string;
  readonly detail?: string | undefined;
  readonly line?: string | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly edit?: NoteAct | undefined;
  readonly remove?: NoteAct | undefined;
  readonly acts?: readonly Omit<RowAction, "tone">[] | undefined;
};

export function noteRowMenu({
  edit,
  remove,
  acts = [],
}: Pick<NoteRowProps, "edit" | "remove" | "acts">): readonly LongPressGroup[] {
  return [
    [
      ...(edit === undefined
        ? []
        : [{ ...edit, symbol: NOTE_EDIT_SYMBOL, tone: ROW_ACTION_TONE.NEUTRAL }]),
      ...acts.map((act) => ({ ...act, tone: ROW_ACTION_TONE.NEUTRAL })),
      ...(remove === undefined ? [] : [noteRemoval(remove)]),
    ],
  ];
}

function noteRemoval(remove: NoteAct): RowAction {
  return { ...remove, symbol: NOTE_REMOVE.SYMBOL, tone: ROW_ACTION_TONE.DESTRUCTIVE };
}

export function automationLastLine({
  manager,
  standingWords,
}: Pick<AutomationRowProps, "manager" | "standingWords">): string | undefined {
  if (manager === undefined) return standingWords;

  return [manager.name, standingWords].filter((words) => words !== undefined).join(" · ");
}

const CARD_LOOK = {
  RAIL: {
    column: LEAD_COLUMN.RAIL,
    horizontal: ROW_INSET.CARD_HORIZONTAL,
    vertical: ROW_INSET.CARD_VERTICAL,
    goes: false,
  },
  FORM: { column: LEAD_COLUMN.FORM, horizontal: SPACE.S5, vertical: SPACE.S4, goes: true },
} as const;

type CardLook = (typeof CARD_LOOK)[keyof typeof CARD_LOOK];

function useFormPlace(plain: LeadColumn, marked = true, card: CardLook = CARD_LOOK.RAIL) {
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const home = useOnHomeColumn();
  const column = grouped ? card.column : home ? ROW_HEAD_LOOK.AGENTS.column : plain;
  const lead = useScaledSize(column.width);

  const pastLead = grouped
    ? card.horizontal + lead + SPACE_OFF_GRID.S2_5 - inset.cardText
    : column.gutter + lead - LEAD_COLUMN.ROW.span;

  return {
    grouped,
    home,
    lead,
    goes: grouped ? card.goes : !home,
    frame: {
      dot: false,
      column,
      indent: marked ? pastLead : pastLead - lead - SPACE_OFF_GRID.S2_5,
      rule: !home,
      cardHorizontal: card.horizontal,
      vertical: grouped ? card.vertical : home ? ROW_HEAD_LOOK.AGENTS.vertical : ROW_INSET.VERTICAL,
    },
  };
}

function FormRowBody({
  lead,
  words,
  end,
  goes,
}: {
  readonly lead: ReactNode;
  readonly words: ReactNode;
  readonly end: ReactNode;
  readonly goes: boolean;
}) {
  const home = useOnHomeColumn();
  const stacked = useAccessibilitySize();

  return (
    <View style={[styles.row, { gap: home ? ROW_HEAD_LOOK.AGENTS.gap : SPACE_OFF_GRID.S2_5 }]}>
      {lead}
      <View style={[styles.words, stacked ? { gap: SPACE.S1 } : undefined]}>
        {words}
        {stacked ? end : null}
      </View>
      {stacked ? null : end}
      {goes ? <NativeGoesMark goes={PUSH_ROW_GOES.PAGE} /> : null}
    </View>
  );
}

export function NativeMemberRow({ id, name, line, picture, role, onOpen }: MemberRowProps) {
  const colors = useColors();
  const { lead, goes, frame } = useFormPlace(LEAD_COLUMN.FACE);

  return (
    <NativeRowFrame
      {...frame}
      id={id}
      onPress={onOpen}
      heard={{ label: name, value: [line, role] }}
      row={
        <FormRowBody
          goes={goes}
          lead={<NativeAvatar name={name} picture={picture} size={lead} />}
          words={
            <>
              <RowWords size={ROLE_SIZE.ROW_TITLE} ink={colors.TEXT}>
                {name}
              </RowWords>
              <RowWords ink={colors.TEXT_MUTED}>{addressWords(line)}</RowWords>
            </>
          }
          end={
            role === undefined ? null : (
              <RowWords size={ROLE_SIZE.ROW_TITLE} ink={colors.TEXT_MUTED}>
                {role}
              </RowWords>
            )
          }
        />
      }
    />
  );
}

function AutomationLead({
  standing,
  symbol,
  mark,
}: Pick<AutomationRowProps, "standing" | "symbol" | "mark">) {
  const colors = useColors();
  const size = useScaledSize(LEAD_COLUMN.FORM.mark);

  if (standing === AUTOMATION_RUN_STANDING.WORKING) return <NativeWorkingMark />;

  if (mark === undefined)
    return <NativeGlyph glyph={symbol} size={size} color={colors.TEXT_MUTED} />;

  return <NativeAssetMark asset={mark} size={size} />;
}

export function NativeAutomationRow({
  id,
  title,
  line,
  standing,
  standingWords,
  manager,
  symbol,
  mark,
  when,
  faded = false,
  onPress,
  acts = [],
  more = [],
  remove,
  testId,
}: AutomationRowProps) {
  const colors = useColors();
  const stacked = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.FACE);

  const {
    grouped,
    home,
    lead: width,
    goes,
    frame,
  } = useFormPlace(LEAD_COLUMN.FORM, true, CARD_LOOK.FORM);

  const lines = stacked ? undefined : home ? 1 : 2;

  const wordsGap = grouped ? SPACE_OFF_GRID.S1_5 : home ? SPACE_OFF_GRID.S0_5 : SPACE.S1;

  const lastLine = automationLastLine({ manager, standingWords });
  const failed = standing === AUTOMATION_RUN_STANDING.FAILED;
  const removal = remove === undefined ? [] : [remove];

  return (
    <NativeRowFrame
      {...frame}
      id={id}
      onPress={onPress}
      testId={testId}
      leadingActions={acts}
      trailingActions={removal}
      menu={[acts, ...more, removal]}
      heard={{ label: title, value: [line, lastLine, when] }}
      row={
        <FormRowBody
          goes={goes && onPress !== undefined}
          lead={
            <View style={[styles.lead, { width }]}>
              <AutomationLead standing={standing} symbol={symbol} mark={mark} />
            </View>
          }
          words={
            <View style={{ gap: wordsGap }}>
              <RowWords
                size={ROLE_SIZE.ROW_TITLE}
                ink={faded ? colors.TEXT_MUTED : colors.TEXT}
                lines={lines}
              >
                {title}
              </RowWords>
              <RowWords ink={colors.TEXT_MUTED} lines={lines}>
                {line}
              </RowWords>
              {lastLine === undefined ? null : (
                <View style={styles.marked}>
                  {manager?.face === undefined ? null : (
                    <NativeManagerFace face={manager.face} size={faceSize} />
                  )}
                  <RowWords ink={colors.TEXT_MUTED} lines={lines}>
                    {lastLine}
                  </RowWords>
                </View>
              )}
            </View>
          }
          end={
            !failed && when === undefined ? null : (
              <View style={styles.marked}>
                {failed ? <NativeFailedMark /> : null}
                {when === undefined ? null : (
                  <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED}>
                    {when}
                  </RowWords>
                )}
              </View>
            )
          }
        />
      }
    />
  );
}

function NoteLead({
  symbol,
  status,
  harness,
  mark,
}: Pick<NoteRowProps, "symbol" | "status" | "harness" | "mark">) {
  const colors = useColors();
  const size = useScaledSize(LEAD_COLUMN.FORM.mark);

  if (harness !== undefined)
    return <HarnessPhoto harness={harness} size={size} ink={colors.TEXT} />;

  if (mark !== undefined) return <NativeAssetMark asset={mark} size={size} />;

  if (symbol === undefined) return null;

  return status === undefined ? (
    <NativeGlyph glyph={symbol} size={size} color={colors.TEXT_MUTED} />
  ) : (
    <NativeMachineMark glyph={symbol} tone={status.tone} size={size} />
  );
}

export function NativeNoteRow({
  code = false,
  symbol,
  status,
  harness,
  mark,
  words,
  detail,
  line,
  onPress,
  edit,
  remove,
  acts,
}: NoteRowProps) {
  const colors = useColors();
  const pressed = onPress ?? edit?.onPress;
  const marked = harness !== undefined || mark !== undefined || symbol !== undefined;
  const { lead: width, goes, frame } = useFormPlace(LEAD_COLUMN.FORM, marked);

  return (
    <NativeRowFrame
      {...frame}
      onPress={pressed}
      trailingActions={remove === undefined ? [] : [noteRemoval(remove)]}
      menu={noteRowMenu({ edit, remove, acts })}
      heard={{ label: words, value: [detail, line ?? status?.words] }}
      row={
        <FormRowBody
          goes={goes && pressed !== undefined}
          lead={
            marked ? (
              <View style={[styles.lead, { width }]}>
                <NoteLead symbol={symbol} status={status} harness={harness} mark={mark} />
              </View>
            ) : null
          }
          words={
            <View style={styles.note}>
              <RowWords
                size={code ? ROLE_SIZE.ROW_LINE : ROLE_SIZE.ROW_TITLE}
                ink={colors.TEXT}
                weight={code ? "500" : undefined}
                style={code ? { fontFamily: MONOSPACE_FONT } : undefined}
              >
                {words}
              </RowWords>
              {detail === undefined ? null : <RowWords ink={colors.TEXT_BODY}>{detail}</RowWords>}
              {line === undefined ? null : <RowWords ink={colors.TEXT_MUTED}>{line}</RowWords>}
            </View>
          }
          end={null}
        />
      }
    />
  );
}

export function NativeScriptRow({ name, script, language }: ScriptRowProps) {
  const colors = useColors();
  const syntax = useColorScheme() === "dark" ? SYNTAX_COLORS.DARK : SYNTAX_COLORS.LIGHT;
  const runs = useCodeRuns(script, language);
  const { frame } = useFormPlace(LEAD_COLUMN.FORM, false);

  return (
    <RowGround {...frame}>
      <ReplayPrivate>
        <View accessible style={styles.script}>
          {name === undefined ? null : (
            <RowWords size={ROLE_SIZE.ROW_TITLE} ink={colors.TEXT}>
              {name}
            </RowWords>
          )}
          <RowWords ink={colors.TEXT_BODY} style={{ fontFamily: MONOSPACE_FONT }}>
            {codePieces(script, runs).map(({ start, text, style }) => (
              <NativeText
                key={start}
                style={style === undefined ? undefined : { color: syntax[style] }}
              >
                {text}
              </NativeText>
            ))}
          </RowWords>
        </View>
      </ReplayPrivate>
    </RowGround>
  );
}

export function NativeLoadingRow({
  words,
  look,
  carded,
}: {
  readonly words: string;
  readonly look: LoadingRowLook;
  readonly carded: boolean;
}) {
  const colors = useColors();
  const { frame } = useFormPlace(LEAD_COLUMN.FORM, false);
  const spinner = <ActivityIndicator color={colors.TEXT_MUTED} />;

  if (look === LOADING_ROW_LOOK.BARE && !carded) {
    return (
      <View accessible accessibilityLabel={words} style={styles.alone}>
        {spinner}
      </View>
    );
  }

  if (look === LOADING_ROW_LOOK.BARE) {
    return (
      <RowGround {...frame}>
        <View accessible accessibilityLabel={words} style={styles.loading}>
          {spinner}
        </View>
      </RowGround>
    );
  }

  return (
    <RowGround {...frame}>
      <View accessible accessibilityLabel={words} style={[styles.row, styles.said]}>
        {spinner}
        <RowWords size={ROLE_SIZE.ROW_TITLE} ink={colors.TEXT_MUTED}>
          {words}
        </RowWords>
      </View>
    </RowGround>
  );
}
