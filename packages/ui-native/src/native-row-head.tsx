import { type MatchRange, matchRanges } from "@repo/features/search-tokens";
import type { ReactNode } from "react";
import { Fragment, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { NativeSparedMarks, type SparedPiece } from "./native-spared-marks.js";
import { NativeText } from "./native-text.js";
import { ROW_HEAD_LOOK, type RowHeadLook, useRowLines } from "./row-look.js";
import { RowGroupedContext, RowSearchedContext, RowSystemLookContext } from "./row-open.js";
import { markedParts } from "./searched-title-model.js";
import { useColors } from "./tokens/colors.js";
import { LEAD_COLUMN, MARK_SIZE, ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const FADED_OPACITY = 0.45;

const GAP = SPACE_OFF_GRID.S2_5;

const END_GAP = SPACE_OFF_GRID.S1_5;

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  top: { alignItems: "flex-start" },
  lead: { alignItems: "center", justifyContent: "center" },
  marked: { fontWeight: "700" },
  title: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_TITLE },
  grows: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  pip: { position: "absolute", left: -ROW_INSET.CARD_PIP_OFFSET },
});

export function NativeMarkedWords({
  words,
  marks,
  ink,
}: {
  readonly words: string;
  readonly marks: readonly MatchRange[];
  readonly ink?: string | undefined;
}) {
  return markedParts(words, marks).map(({ text, marked }, at) =>
    marked ? (
      <NativeText key={at} style={[styles.marked, ink === undefined ? undefined : { color: ink }]}>
        {text}
      </NativeText>
    ) : (
      text
    ),
  );
}

export function NativeTitleWords({
  title,
  ink,
  lines,
  size = ROLE_SIZE.ROW_TITLE,
}: {
  readonly title: string;
  readonly ink: string;
  readonly lines: number;
  readonly size?: number | undefined;
}) {
  const searched = useContext(RowSearchedContext);

  return (
    <NativeText numberOfLines={lines} style={[styles.title, { color: ink, fontSize: size }]}>
      {searched.length === 0 ? (
        title
      ) : (
        <NativeMarkedWords words={title} marks={matchRanges(title, searched)} />
      )}
    </NativeText>
  );
}

export function RowDot({
  unread,
  faded,
  size: given,
}: {
  readonly unread: boolean;
  readonly faded: boolean;
  readonly size?: number | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(given ?? MARK_SIZE.UNREAD);

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.ACCENT,
        opacity: unread ? (faded ? FADED_OPACITY : 1) : 0,
      }}
    />
  );
}

interface RowSpared {
  readonly after: readonly SparedPiece[];
  readonly end: readonly SparedPiece[];
  readonly endInset: number;
}

function StackedWords({
  words,
  after,
  end,
  spared,
}: {
  readonly words: ReactNode;
  readonly after: ReactNode;
  readonly end: ReactNode;
  readonly spared: RowSpared | undefined;
}) {
  const whole = (pieces: readonly SparedPiece[]) =>
    pieces.map(({ key, mark }) => <Fragment key={key}>{mark}</Fragment>);

  return (
    <View style={[styles.grows, { gap: SPACE_OFF_GRID.S0_5 }]}>
      {words}
      {spared === undefined ? (
        after
      ) : spared.after.length === 0 ? null : (
        <View style={[styles.line, { gap: SPACE.S1 }]}>{whole(spared.after)}</View>
      )}
      {spared === undefined || spared.end.length === 0 ? (
        end
      ) : (
        <View style={[styles.line, { gap: GAP }]}>
          <View style={[styles.line, { gap: END_GAP, marginRight: spared.endInset }]}>
            {whole(spared.end)}
          </View>
          {end}
        </View>
      )}
    </View>
  );
}

export function NativeRowHead({
  look = ROW_HEAD_LOOK.LIST,
  dot = true,
  unread,
  faded,
  fold,
  lead,
  title,
  field,
  after,
  ink,
  beside,
  end,
  trail,
  spared,
}: {
  readonly look?: RowHeadLook | undefined;
  readonly dot?: boolean | undefined;
  readonly unread: boolean;
  readonly faded: boolean;
  readonly fold?: ReactNode;
  readonly lead: ReactNode;
  readonly title: string;
  readonly field?: ReactNode;
  readonly after?: ReactNode;
  readonly ink: string;
  readonly beside?: ReactNode;
  readonly end?: ReactNode;
  readonly trail?: ReactNode;
  readonly spared?: RowSpared | undefined;
}) {
  const system = useContext(RowSystemLookContext);
  const railed = useContext(RowGroupedContext) && !system;
  const lines = useRowLines();
  const stacked = useAccessibilitySize();
  const column = system ? LEAD_COLUMN.SIDEBAR : railed ? LEAD_COLUMN.RAIL : look.column;
  const leadWidth = useScaledSize(column.width);
  const words = field ?? <NativeTitleWords title={title} ink={ink} lines={lines.title} />;
  const placed = [styles.line, stacked ? styles.top : undefined];

  const named = stacked ? (
    <StackedWords words={words} after={after} end={end} spared={spared} />
  ) : (
    <View style={[styles.line, styles.grows]}>
      {words}
      {spared !== undefined ? (
        <NativeSparedMarks
          after={spared.after.map((piece) => ({
            ...piece,
            mark: <View style={{ paddingLeft: SPACE.S1 }}>{piece.mark}</View>,
          }))}
          end={spared.end}
          gaps={{
            beforeEnd: SPACE.S5,
            withinEnd: END_GAP,
            bare: GAP,
            endInset: spared.endInset,
          }}
        />
      ) : after === undefined ? null : (
        <View style={{ paddingLeft: SPACE.S1 }}>{after}</View>
      )}
    </View>
  );

  return (
    <View style={[...placed, { gap: ROW_INSET.GUTTER }]}>
      {dot && !railed ? <RowDot unread={unread} faded={faded} /> : null}
      <View style={[...placed, styles.grows, { gap: GAP }]}>
        <View style={[...placed, styles.grows, { gap: railed ? GAP : look.gap }]}>
          <View style={[styles.line, { gap: GAP }]}>
            {fold}
            <View style={[styles.lead, { width: leadWidth }]}>
              {lead}
              {dot && railed && unread ? (
                <View style={styles.pip}>
                  <RowDot unread faded={faded} size={MARK_SIZE.DOT} />
                </View>
              ) : null}
            </View>
          </View>
          {beside === undefined ? (
            named
          ) : (
            <View style={[...placed, styles.grows, { gap: GAP }]}>
              {beside}
              {named}
            </View>
          )}
        </View>
        {stacked ? null : end}
        {trail}
      </View>
    </View>
  );
}
