import { HStack, ScrollView, Spacer, Button as SwiftUIButton, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  monospacedDigit,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { useAccessibilitySize } from "./accessibility.js";
import { cardLook } from "./card.js";
import { font } from "./font.js";
import type { Glyph } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { useRowInset } from "./layout-margin.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export interface HomeTileShown {
  readonly key: string;
  readonly glyph: Glyph;
  readonly label: string;
  readonly count: number | undefined;
  readonly onPress: () => void;
}

function HomeTile({ tile }: { readonly tile: HomeTileShown }) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const counted = tile.count === undefined ? undefined : String(tile.count);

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
          ...cardLook(colors),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <HStack>
          <GlyphImage glyph={tile.glyph} color={colors.TEXT_MUTED} />
          <Spacer />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.TIME }),
              monospacedDigit(),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {counted ?? ""}
          </Text>
        </HStack>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
            foregroundStyle(colors.TEXT),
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
      <HStack
        spacing={SPACE.S2}
        modifiers={[
          padding({
            leading: inset.margin,
            trailing: inset.margin,
            top: SPACE.S2,
            bottom: SPACE.S2,
          }),
        ]}
      >
        {tiles.map((tile) => (
          <HomeTile key={tile.key} tile={tile} />
        ))}
      </HStack>
    </ScrollView>
  );
}
