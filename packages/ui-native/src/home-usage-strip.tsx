import { Array as Arr } from "effect";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { HarnessPhoto } from "./harness-photo.js";
import { useRowInset } from "./layout-margin.js";
import { RowWords } from "./native-row-parts.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, GLYPH_GAP, LAYOUT_SIZE, MARK_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { type UsageStripMeter, usageStripColumns, usageStripHeard } from "./usage-strip-model.js";

export interface HomeUsageShown {
  readonly label: string;
  readonly meters: readonly UsageStripMeter[];
  readonly onPress: () => void;
}

const styles = StyleSheet.create({
  strip: {
    borderRadius: CARD_SIZE.RADIUS,
    borderWidth: CARD_SIZE.EDGE,
    padding: CARD_SIZE.PADDING,
    gap: SPACE.S3,
  },
  row: { flexDirection: "row", gap: SPACE.S3 },
  cell: { flex: 1, justifyContent: "space-between", gap: GLYPH_GAP.REGULAR },
  head: { flexDirection: "row", flexWrap: "wrap", columnGap: GLYPH_GAP.COMPACT },
  name: {
    flexDirection: "row",
    alignItems: "center",
    flexGrow: 1,
    maxWidth: "100%",
    gap: GLYPH_GAP.COMPACT,
  },
  words: { flexShrink: 0 },
  track: {
    height: LAYOUT_SIZE.USAGE_BAR.HEIGHT,
    borderRadius: RADIUS.PILL,
    overflow: "hidden",
  },
  fill: { height: LAYOUT_SIZE.USAGE_BAR.HEIGHT, borderRadius: RADIUS.PILL },
});

function StripMeter({ meter }: { readonly meter: UsageStripMeter }) {
  const colors = useColors();
  const mark = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <View style={styles.cell}>
      <View style={styles.head}>
        <View style={styles.name}>
          <HarnessPhoto harness={meter.provider} size={mark} ink={colors.TEXT} />
          <RowWords size={ROLE_SIZE.STAMP} ink={colors.TEXT_MUTED}>
            {meter.label}
          </RowWords>
        </View>
        <RowWords size={ROLE_SIZE.STAMP} ink={colors.TEXT} lines={1} figures style={styles.words}>
          {meter.words}
        </RowWords>
      </View>
      <View style={[styles.track, { backgroundColor: colors.FILL_STRONG }]}>
        <View
          style={[
            styles.fill,
            { width: `${meter.share * 100}%`, backgroundColor: colors.TEXT_MUTED },
          ]}
        />
      </View>
    </View>
  );
}

export const HomeUsageStrip = memo(function HomeUsageStrip({
  label,
  meters,
  onPress,
}: HomeUsageShown) {
  const colors = useColors();
  const { margin } = useRowInset();
  const columns = usageStripColumns(meters.length, useAccessibilitySize());

  return (
    <Press
      onPress={onPress}
      testID="home-usage-strip"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={{ text: usageStripHeard(meters) }}
      style={[
        styles.strip,
        {
          marginHorizontal: margin,
          marginTop: margin,
          backgroundColor: colors.SURFACE,
          borderColor: colors.CHIP_EDGE,
        },
      ]}
    >
      {Arr.chunksOf(meters, columns).map((row) => (
        <View key={row[0].id} style={styles.row}>
          {row.map((meter) => (
            <StripMeter key={meter.id} meter={meter} />
          ))}
          {Array.from({ length: columns - row.length }, (_, at) => (
            <View key={at} style={styles.cell} />
          ))}
        </View>
      ))}
    </Press>
  );
});
