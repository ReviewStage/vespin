import { HStack } from "@expo/ui/swift-ui";
import type { PlanRing } from "@repo/features/provider-room-model";
import { memo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import type { Glyph } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { InlineHost } from "./inline-host.js";
import { useRowInset } from "./layout-margin.js";
import { UsageGauge } from "./marks.js";
import { NativeGlyph } from "./native-glyph.js";
import { RowWords } from "./native-row-parts.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, MARK_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { usageRingsHeard } from "./usage-ring-model.js";

const COUNT_HELD_PLACE = "0";

const RING_GAP = SPACE.S2;

export interface HomeTileShown {
  readonly key: string;
  readonly glyph: Glyph;
  readonly label: string;
  readonly count: number | undefined;
  readonly accent?: boolean | undefined;
  readonly rings?: readonly PlanRing[] | undefined;
  readonly onPress: () => void;
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row" },
  tile: {
    borderRadius: CARD_SIZE.RADIUS,
    borderWidth: CARD_SIZE.EDGE,
  },
  inside: { margin: -CARD_SIZE.EDGE, padding: CARD_SIZE.PADDING, gap: CARD_SIZE.GAP },
  head: {
    minWidth: CARD_SIZE.TILE_WIDTH,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  held: { opacity: 0 },
  rings: { justifyContent: "center" },
});

function UsageRings({ rings }: { readonly rings: readonly PlanRing[] }) {
  const size = useScaledSize(MARK_SIZE.ROW_MARK);
  const width = rings.length * (size + RING_GAP) - RING_GAP;

  return (
    <InlineHost style={{ width, height: size }}>
      <HStack spacing={RING_GAP}>
        {rings.map((ring) => (
          <UsageGauge key={ring.provider} ring={ring} size={size} />
        ))}
      </HStack>
    </InlineHost>
  );
}

const HomeTile = memo(function HomeTile({ tile }: { readonly tile: HomeTileShown }) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const size = useScaledSize(ROLE_SIZE.ROW_TITLE);
  const accent = tile.accent === true;
  const counted = tile.count === undefined ? undefined : String(tile.count);
  const rings = tile.rings ?? [];
  const heard = rings.length > 0 ? usageRingsHeard(rings) : counted;
  const muted = accent ? colors.ACCENT_TEXT : colors.TEXT_MUTED;

  return (
    <Press
      onPress={tile.onPress}
      testID={`home-tile-${tile.key}`}
      accessibilityRole="button"
      accessibilityLabel={tile.label}
      accessibilityValue={heard === undefined ? undefined : { text: heard }}
      style={[
        styles.tile,
        {
          backgroundColor: accent ? colors.ACCENT_WASH : colors.SURFACE,
          borderColor: accent ? colors.ACCENT_EDGE : colors.CHIP_EDGE,
        },
      ]}
    >
      <View style={styles.inside}>
        <View style={styles.head}>
          {rings.length > 0 ? (
            <View
              style={[styles.rings, { height: glyphBox(tile.glyph, size) }]}
              pointerEvents="none"
            >
              <UsageRings rings={rings} />
            </View>
          ) : (
            <NativeGlyph glyph={tile.glyph} size={size} color={muted} />
          )}
          <View style={counted === undefined ? styles.held : undefined}>
            <RowWords size={ROLE_SIZE.TIME} ink={muted} figures>
              {counted ?? COUNT_HELD_PLACE}
            </RowWords>
          </View>
        </View>
        <RowWords
          size={ROLE_SIZE.ROW_TITLE}
          weight="600"
          ink={accent ? colors.ACCENT_TEXT : colors.TEXT}
          lines={large ? undefined : 1}
        >
          {tile.label}
        </RowWords>
      </View>
    </Press>
  );
});

export function HomeTiles({ tiles }: { readonly tiles: readonly HomeTileShown[] }) {
  const inset = useRowInset();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.tiles, { gap: inset.margin, padding: inset.margin }]}
    >
      {tiles.map((tile) => (
        <HomeTile key={tile.key} tile={tile} />
      ))}
    </ScrollView>
  );
}
