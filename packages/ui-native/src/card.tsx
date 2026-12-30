import { Host, Spacer, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  background,
  frame,
  glassEffect,
  type ModifierConfig,
  padding,
  strokeBorder,
} from "@expo/ui/swift-ui/modifiers";
import { createContext, type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { HostedRoomInset } from "./hosted-views.js";
import { ReplayPrivate } from "./replay-private.js";
import { type BrandColors, useColors, useOnWallpaper } from "./tokens/colors.js";
import { CARD_SIZE } from "./tokens/space.js";

export type CardSurface = {
  readonly fill: string;
  readonly edge: string;
};

const CardSurfaceContext = createContext<CardSurface | undefined>(undefined);

export function CardSurfaceProvider({
  fill,
  edge,
  children,
}: CardSurface & { readonly children: ReactNode }) {
  return (
    <CardSurfaceContext.Provider value={{ fill, edge }}>{children}</CardSurfaceContext.Provider>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    borderWidth: CARD_SIZE.EDGE,
    borderRadius: CARD_SIZE.RADIUS,
    overflow: "hidden",
  },
  padded: { padding: CARD_SIZE.PADDING },
  inside: { margin: -CARD_SIZE.EDGE, padding: CARD_SIZE.PADDING, gap: CARD_SIZE.GAP },
});

export function cardLook(colors: BrandColors, surface?: CardSurface): readonly ModifierConfig[] {
  const fill = surface?.fill ?? colors.SURFACE;
  const edge = surface?.edge ?? colors.CHIP_EDGE;

  return [
    background(fill, SwiftModifiers.shapes.roundedRectangle({ cornerRadius: CARD_SIZE.RADIUS })),
    strokeBorder({
      content: edge,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
      shape: "roundedRectangle",
      cornerRadius: CARD_SIZE.RADIUS,
      style: { lineWidth: CARD_SIZE.EDGE },
    }),
  ];
}

function useCardLook(): readonly ModifierConfig[] {
  const colors = useColors();
  const surface = useContext(CardSurfaceContext);

  return cardLook(colors, surface);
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
  const look = useCardLook();

  return (
    <VStack
      alignment="leading"
      spacing={CARD_SIZE.GAP}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ...(padded ? [padding({ all: CARD_SIZE.PADDING })] : []),
        ...look,
        ...modifiers,
      ]}
    >
      {padded ? <HostedRoomInset inset={CARD_SIZE.SIDES}>{children}</HostedRoomInset> : children}
    </VStack>
  );
}

export function useCardStyle(padded = false) {
  const colors = useColors();
  const surface = useContext(CardSurfaceContext);

  return [
    styles.card,
    ...(padded ? [styles.padded] : []),
    {
      backgroundColor: surface?.fill ?? colors.SURFACE,
      borderColor: surface?.edge ?? colors.CHIP_EDGE,
    },
  ] as const;
}

const GLASS_CARD: readonly ModifierConfig[] = [
  frame({ maxWidth: Number.POSITIVE_INFINITY, maxHeight: Number.POSITIVE_INFINITY }),
  glassEffect({
    glass: { variant: "regular" },
    // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
    shape: "roundedRectangle",
    cornerRadius: CARD_SIZE.RADIUS,
  }),
];

const CLEAR_CARD = { backgroundColor: "transparent", borderColor: "transparent" } as const;

export function NativeCard({
  testID,
  children,
}: {
  readonly testID?: string | undefined;
  readonly children: ReactNode;
}) {
  const card = useCardStyle();
  const glass = useOnWallpaper();

  return (
    <ReplayPrivate
      {...(testID === undefined ? undefined : { testID })}
      style={glass ? [card, CLEAR_CARD] : card}
    >
      {glass ? (
        <Host style={StyleSheet.absoluteFill} pointerEvents="none">
          <VStack modifiers={[...GLASS_CARD]}>
            <Spacer />
          </VStack>
        </Host>
      ) : null}
      <View style={styles.inside}>{children}</View>
    </ReplayPrivate>
  );
}
