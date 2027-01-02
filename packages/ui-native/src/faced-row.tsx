import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { RowDot } from "./native-row-head.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";

const styles = StyleSheet.create({
  dotted: { flexDirection: "row", alignItems: "flex-start", gap: ROW_INSET.GUTTER },
  dot: { justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start", gap: GLYPH_GAP.MESSAGE },
  grows: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  lines: { gap: ROW_INSET.ACTIVITY_LINE_GAP },
  head: { flexDirection: "row", alignItems: "baseline", gap: SPACE_OFF_GRID.S2_5 },
});

export function FacedRow({
  dot,
  face,
  title,
  end,
  children,
}: {
  readonly dot?: { readonly unread: boolean; readonly faded: boolean } | undefined;
  readonly face: ReactNode;
  readonly title: ReactNode;
  readonly end: ReactNode;
  readonly children?: ReactNode;
}) {
  const stacked = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);

  const row = (
    <View style={[styles.row, dot === undefined ? undefined : styles.grows]}>
      {face}
      <View style={[styles.grows, styles.lines]}>
        {stacked ? (
          <>
            {title}
            {end}
          </>
        ) : (
          <View style={styles.head}>
            <View style={styles.grows}>{title}</View>
            {end}
          </View>
        )}
        {children}
      </View>
    </View>
  );

  if (dot === undefined) return row;

  return (
    <View style={styles.dotted}>
      <View style={[styles.dot, { height: faceSize }]}>
        <RowDot {...dot} />
      </View>
      {row}
    </View>
  );
}
