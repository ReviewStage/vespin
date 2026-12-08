import { VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  background,
  frame,
  type ModifierConfig,
  padding,
  strokeBorder,
} from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { CARD_SIZE } from "./tokens/space.js";

const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    borderWidth: CARD_SIZE.EDGE,
    borderRadius: CARD_SIZE.RADIUS,
    overflow: "hidden",
  },
  padded: { padding: CARD_SIZE.PADDING },
});

export function cardLook(colors: BrandColors): readonly ModifierConfig[] {
  return [
    background(
      colors.SURFACE,
      SwiftModifiers.shapes.roundedRectangle({ cornerRadius: CARD_SIZE.RADIUS }),
    ),
    strokeBorder({
      content: colors.CHIP_EDGE,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
      shape: "roundedRectangle",
      cornerRadius: CARD_SIZE.RADIUS,
      style: { lineWidth: CARD_SIZE.EDGE },
    }),
  ];
}

export function Card({
  padded = true,
  modifiers = [],
  children,
}: {
  readonly padded?: boolean | undefined;
  readonly modifiers?: readonly ModifierConfig[] | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  return (
    <VStack
      alignment="leading"
      spacing={CARD_SIZE.GAP}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ...(padded ? [padding({ all: CARD_SIZE.PADDING })] : []),
        ...cardLook(colors),
        ...modifiers,
      ]}
    >
      {children}
    </VStack>
  );
}

export function useCardStyle(padded = false) {
  const colors = useColors();

  return [
    styles.card,
    ...(padded ? [styles.padded] : []),
    { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
  ] as const;
}
