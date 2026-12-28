import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { RowDot } from "./native-row-head.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start" },
  dot: { justifyContent: "center" },
  body: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  lines: { gap: ROW_INSET.ACTIVITY_LINE_GAP },
  head: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: SPACE_OFF_GRID.S2_5,
  },
  title: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
});

export interface RowDotted {
  readonly unread: boolean;
  readonly faded: boolean;
}

export function FacedRow({
  dot,
  face,
  title,
  end,
  children,
  under,
}: {
  readonly dot?: RowDotted | undefined;
  readonly face: ReactNode;
  readonly title: ReactNode;
  readonly end: ReactNode;
  readonly children?: ReactNode;
  readonly under?: ReactNode;
}) {
  const stacked = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);

  return (
    <View style={[styles.row, { gap: ROW_INSET.GUTTER }]}>
      {dot === undefined ? null : (
        <View style={[styles.dot, { height: faceSize }]}>
          <RowDot {...dot} />
        </View>
      )}
      <View style={[styles.row, styles.body, { gap: GLYPH_GAP.MESSAGE }]}>
        {face}
        <View style={[styles.body, { gap: SPACE_OFF_GRID.S2_5 }]}>
          <View style={styles.lines}>
            {stacked ? (
              <>
                {title}
                {end}
              </>
            ) : (
              <View style={styles.head}>
                <View style={styles.title}>{title}</View>
                {end}
              </View>
            )}
            {children}
          </View>
          {under}
        </View>
      </View>
    </View>
  );
}
