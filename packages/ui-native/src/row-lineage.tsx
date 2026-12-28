import { type ReactElement, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import type { RowLineage } from "./agent-tree-model.js";
import { RowSidebarPickedContext } from "./row-open.js";
import { useColors } from "./tokens/colors.js";
import { LINEAGE_SIZE } from "./tokens/space.js";

const styles = StyleSheet.create({
  over: { position: "absolute" },
  rail: { position: "absolute", top: 0, bottom: 0, width: LINEAGE_SIZE.LINE },
  elbow: {
    position: "absolute",
    top: 0,
    borderLeftWidth: LINEAGE_SIZE.LINE,
    borderBottomWidth: LINEAGE_SIZE.LINE,
    borderBottomLeftRadius: LINEAGE_SIZE.RADIUS,
  },
});

function LineageLines({
  lineage,
  step,
  lead,
  reach,
  ink,
}: {
  readonly lineage: RowLineage;
  readonly step: number;
  readonly lead: number;
  readonly reach: number;
  readonly ink: string;
}) {
  const stacked = useAccessibilitySize();
  const inset = lead / 4 - LINEAGE_SIZE.HALF_LINE;
  const levels = [...lineage.rails, !lineage.last];

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      style={[styles.over, { top: -reach, bottom: -reach, left: 0, right: 0 }]}
    >
      {levels.map((through, level) =>
        through ? (
          <View
            key={`rail-${String(level)}`}
            style={[styles.rail, { left: level * step + inset, backgroundColor: ink }]}
          />
        ) : null,
      )}
      <View
        style={[
          styles.elbow,
          {
            left: lineage.rails.length * step + inset,
            width: step - inset - LINEAGE_SIZE.GAP,
            height: stacked ? reach + lead / 2 : "50%",
            borderColor: ink,
          },
        ]}
      />
    </View>
  );
}

export function LineagedRow({
  id,
  lineage,
  step,
  lead,
  fill,
  past,
  children,
}: {
  readonly id: string;
  readonly lineage: RowLineage;
  readonly step: number;
  readonly lead: number;
  readonly fill: number;
  readonly past: number;
  readonly children: ReactElement;
}) {
  const colors = useColors();
  const picked = useContext(RowSidebarPickedContext) === id;
  const lines = { lineage, step, lead };

  return (
    <View>
      {children}
      <LineageLines {...lines} reach={fill + past} ink={colors.CHIP_EDGE} />
      {picked ? <LineageLines {...lines} reach={fill} ink={colors.CHIP_EDGE_STRONG} /> : null}
    </View>
  );
}
