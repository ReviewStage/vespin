import { HStack, ScrollView, Spacer, Button as SwiftUIButton, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  background,
  buttonStyle,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  type ModifierConfig,
  monospacedDigit,
  opacity,
  padding,
  strokeBorder,
} from "@expo/ui/swift-ui/modifiers";
import { useAccessibilitySize } from "./accessibility.js";
import { cardLook } from "./card.js";
import { font } from "./font.js";
import type { Glyph } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { useRowInset } from "./layout-margin.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { CARD_SIZE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const COUNT_HELD_PLACE = "0";

export interface HomeTileShown {
  readonly key: string;
  readonly glyph: Glyph;
  readonly label: string;
  readonly count: number | undefined;
  readonly accent?: boolean | undefined;
  readonly onPress: () => void;
}

function tileLook(colors: BrandColors, accent: boolean): readonly ModifierConfig[] {
  if (!accent) return cardLook(colors);

  return [
    background(
      colors.ACCENT_WASH,
      SwiftModifiers.shapes.roundedRectangle({ cornerRadius: CARD_SIZE.RADIUS }),
    ),
    strokeBorder({
      content: colors.ACCENT_EDGE,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
      shape: "roundedRectangle",
      cornerRadius: CARD_SIZE.RADIUS,
      style: { lineWidth: CARD_SIZE.EDGE },
    }),
  ];
}

function HomeTile({ tile }: { readonly tile: HomeTileShown }) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const counted = tile.count === undefined ? undefined : String(tile.count);
  const accent = tile.accent === true;
  const mutedInk = accent ? colors.ACCENT_TEXT : colors.TEXT_MUTED;
  const labelInk = accent ? colors.ACCENT_TEXT : colors.TEXT;

  return (
    <SwiftUIButton
      onPress={tile.onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityIdentifier(`home-tile-${tile.key}`),
        accessibilityLabel(tile.label),
        ...(counted === undefined ? [] : [accessibilityValue(counted)]),
      ]}
    >
      <VStack
        alignment="leading"
        spacing={CARD_SIZE.GAP}
        modifiers={[
          frame({ minWidth: CARD_SIZE.TILE_WIDTH, alignment: "leading" }),
          padding({ all: CARD_SIZE.PADDING }),
          ...tileLook(colors, accent),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <HStack>
          <GlyphImage glyph={tile.glyph} color={mutedInk} />
          <Spacer />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.TIME }),
              monospacedDigit(),
              foregroundStyle(mutedInk),
              ...(counted === undefined ? [opacity(0), accessibilityHidden(true)] : []),
            ]}
          >
            {counted ?? COUNT_HELD_PLACE}
          </Text>
        </HStack>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
            foregroundStyle(labelInk),
            ...(large ? [] : [lineLimit(1)]),
          ]}
        >
          {tile.label}
        </Text>
      </VStack>
    </SwiftUIButton>
  );
}

export function HomeTiles({ tiles }: { readonly tiles: readonly HomeTileShown[] }) {
  const colors = useColors();
  const inset = useRowInset();

  return (
    <ScrollView
      axes="horizontal"
      showsIndicators={false}
      modifiers={[
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowBackground(colors.GROUND),
        listRowSeparator("hidden"),
      ]}
    >
      <HStack spacing={inset.margin} modifiers={[padding({ all: inset.margin })]}>
        {tiles.map((tile) => (
          <HomeTile key={tile.key} tile={tile} />
        ))}
      </HStack>
    </ScrollView>
  );
}
