import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { GLYPH_GAP, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: GLYPH_GAP.MESSAGE },
  grows: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  lines: { gap: ROW_INSET.ACTIVITY_LINE_GAP },
  head: { flexDirection: "row", alignItems: "baseline", gap: SPACE_OFF_GRID.S2_5 },
});

export function FacedRow({
  face,
  title,
  end,
  children,
}: {
  readonly face: ReactNode;
  readonly title: ReactNode;
  readonly end: ReactNode;
  readonly children?: ReactNode;
}) {
  const stacked = useAccessibilitySize();

  return (
    <View style={styles.row}>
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
}
