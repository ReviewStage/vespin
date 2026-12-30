import { Overlay, Rectangle, RoundedRectangle, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  clipped,
  foregroundStyle,
  frame,
  offset,
  padding,
  strokeBorder,
} from "@expo/ui/swift-ui/modifiers";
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

const EVERY_HEIGHT = { maxHeight: Number.POSITIVE_INFINITY } as const;

function Elbow({
  x,
  width,
  height,
  ink,
}: {
  readonly x: number;
  readonly width: number;
  readonly height: number | undefined;
  readonly ink: string;
}) {
  const tall = height === undefined ? EVERY_HEIGHT : { height };

  return (
    <VStack spacing={0} modifiers={[offset({ x })]}>
      <RoundedRectangle
        cornerRadius={LINEAGE_SIZE.RADIUS}
        modifiers={[
          foregroundStyle("clear"),
          strokeBorder({
            content: ink,
            style: { lineWidth: LINEAGE_SIZE.LINE },
            // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
            shape: "roundedRectangle",
            cornerRadius: LINEAGE_SIZE.RADIUS,
          }),
          padding({ top: -LINEAGE_SIZE.PAST_CORNER, trailing: -LINEAGE_SIZE.PAST_CORNER }),
          frame({ width, ...tall }),
          clipped(),
        ]}
      />
      <Rectangle modifiers={[foregroundStyle("clear"), frame({ width, ...EVERY_HEIGHT })]} />
    </VStack>
  );
}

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
  const own = lineage.rails.length * step + inset;

  return (
    <ZStack
      alignment="topLeading"
      modifiers={[padding({ vertical: -reach }), accessibilityHidden()]}
    >
      {levels.map((through, level) =>
        through ? (
          <Rectangle
            key={`rail-${String(level)}`}
            modifiers={[
              foregroundStyle(ink),
              frame({ width: LINEAGE_SIZE.LINE, ...EVERY_HEIGHT }),
              offset({ x: level * step + inset }),
            ]}
          />
        ) : null,
      )}
      <Elbow
        x={own}
        width={step - inset - LINEAGE_SIZE.GAP}
        height={stacked ? reach + lead / 2 : undefined}
        ink={ink}
      />
    </ZStack>
  );
}

type LineagedRowProps = {
  readonly id: string;
  readonly lineage: RowLineage;
  readonly step: number;
  readonly lead: number;
  readonly fill: number;
  readonly past: number;
  readonly children: ReactElement;
};

export function LineagedRow({ id, lineage, step, lead, fill, past, children }: LineagedRowProps) {
  const colors = useColors();
  const picked = useContext(RowSidebarPickedContext) === id;
  const lines = { lineage, step, lead };

  return (
    <Overlay alignment="topLeading">
      {children}
      <Overlay.Content>
        <ZStack alignment="topLeading">
          <LineageLines {...lines} reach={fill + past} ink={colors.CHIP_EDGE} />
          {picked ? <LineageLines {...lines} reach={fill} ink={colors.CHIP_EDGE_STRONG} /> : null}
        </ZStack>
      </Overlay.Content>
    </Overlay>
  );
}

function NativeLineageLines({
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

export function NativeLineagedRow({
  id,
  lineage,
  step,
  lead,
  fill,
  past,
  children,
}: LineagedRowProps) {
  const colors = useColors();
  const picked = useContext(RowSidebarPickedContext) === id;
  const lines = { lineage, step, lead };

  return (
    <View>
      {children}
      <NativeLineageLines {...lines} reach={fill + past} ink={colors.CHIP_EDGE} />
      {picked ? <NativeLineageLines {...lines} reach={fill} ink={colors.CHIP_EDGE_STRONG} /> : null}
    </View>
  );
}
