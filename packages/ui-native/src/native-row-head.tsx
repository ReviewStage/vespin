import { type MatchRange, matchRanges } from "@repo/features/search-tokens";
import type { ReactNode } from "react";
import { useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { NativeText } from "./native-text.js";
import { ROW_HEAD_LOOK, useRowLines } from "./row-look.js";
import { RowGroupedContext, RowSearchedContext, RowSystemLookContext } from "./row-open.js";
import { markedParts } from "./searched-title-model.js";
import { useColors } from "./tokens/colors.js";
import { LEAD_COLUMN, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const FADED_OPACITY = 0.45;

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
}: {
  readonly words: string;
  readonly marks: readonly MatchRange[];
}) {
  return markedParts(words, marks).map(({ text, marked }, at) =>
    marked ? (
      <NativeText key={at} style={styles.marked}>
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

export function NativeRowHead({
  unread,
  faded,
  lead,
  title,
  ink,
  end,
}: {
  readonly unread: boolean;
  readonly faded: boolean;
  readonly lead: ReactNode;
  readonly title: string;
  readonly ink: string;
  readonly end?: ReactNode;
}) {
  const system = useContext(RowSystemLookContext);
  const railed = useContext(RowGroupedContext) && !system;
  const lines = useRowLines();
  const stacked = useAccessibilitySize();

  const column = system
    ? LEAD_COLUMN.SIDEBAR
    : railed
      ? LEAD_COLUMN.RAIL
      : ROW_HEAD_LOOK.LIST.column;

  const leadWidth = useScaledSize(column.width);
  const placed = [styles.line, stacked ? styles.top : undefined];
  const words = <NativeTitleWords title={title} ink={ink} lines={lines.title} />;

  return (
    <View style={[...placed, { gap: ROW_INSET.GUTTER }]}>
      {railed ? null : <RowDot unread={unread} faded={faded} />}
      <View style={[...placed, styles.grows, { gap: SPACE_OFF_GRID.S2_5 }]}>
        <View style={[styles.lead, { width: leadWidth }]}>
          {lead}
          {railed && unread ? (
            <View style={styles.pip}>
              <RowDot unread faded={faded} size={MARK_SIZE.DOT} />
            </View>
          ) : null}
        </View>
        {stacked ? (
          <View style={[styles.grows, { gap: SPACE_OFF_GRID.S0_5 }]}>
            {words}
            {end}
          </View>
        ) : (
          <>
            <View style={[styles.line, styles.grows]}>{words}</View>
            {end}
          </>
        )}
      </View>
    </View>
  );
}
