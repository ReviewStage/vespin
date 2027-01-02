import { type ComponentType, Fragment, memo } from "react";
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from "react-native";
import { useAccessibilitySize, useScaledSize, useTextScale } from "./accessibility.js";
import { HarnessPhoto } from "./harness-photo.js";
import { useRowInset } from "./layout-margin.js";
import { RowWords } from "./native-row-parts.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { LINE_HEIGHT_SCALE, ROLE_SIZE } from "./tokens/type.js";
import {
  type UsageStripLines,
  type UsageStripMeter,
  usageStripHasBars,
  usageStripHeard,
  usageStripMarkLeads,
} from "./usage-strip-model.js";

export interface HomeUsageShown {
  readonly label: string;
  readonly lines: UsageStripLines;
  readonly onPress: () => void;
}

const styles = StyleSheet.create({
  strip: {
    borderRadius: CARD_SIZE.RADIUS,
    borderWidth: CARD_SIZE.EDGE,
    padding: CARD_SIZE.PADDING,
  },
  grid: { flexDirection: "row", gap: SPACE_OFF_GRID.S1_5 },
  column: { gap: SPACE.S2 },
  bars: { flex: 1 },
  apart: { marginRight: SPACE_OFF_GRID.S1_5 },
  cell: { justifyContent: "center" },
  wrapped: { gap: SPACE.S2 },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: SPACE.S3 },
  meter: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: "100%",
    gap: GLYPH_GAP.COMPACT,
  },
  track: {
    height: LAYOUT_SIZE.USAGE_BAR.HEIGHT,
    borderRadius: RADIUS.PILL,
    overflow: "hidden",
  },
  fill: { height: LAYOUT_SIZE.USAGE_BAR.HEIGHT, borderRadius: RADIUS.PILL },
});

function Mark({ meter }: { readonly meter: UsageStripMeter }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.INLINE_GLYPH);

  return <HarnessPhoto harness={meter.provider} size={size} ink={colors.TEXT} />;
}

function Bar({ meter }: { readonly meter: UsageStripMeter }) {
  const colors = useColors();

  return (
    <View style={[styles.track, { backgroundColor: colors.FILL_STRONG }]}>
      <View
        style={[
          styles.fill,
          {
            width: `${meter.share * 100}%`,
            backgroundColor: meter.full ? colors.ATTENTION : colors.WORKING,
          },
        ]}
      />
    </View>
  );
}

function Words({ meter }: { readonly meter: UsageStripMeter }) {
  const colors = useColors();
  const large = useAccessibilitySize();

  return (
    <RowWords size={ROLE_SIZE.STAMP} ink={colors.TEXT} lines={large ? undefined : 1} figures>
      {meter.words}{" "}
      <RowWords size={ROLE_SIZE.STAMP} ink={colors.TEXT_MUTED}>
        {meter.unit}
      </RowWords>
    </RowWords>
  );
}

function Column({
  lines,
  at,
  part: Part,
  style,
}: {
  readonly lines: UsageStripLines;
  readonly at: number;
  readonly part: ComponentType<{ readonly meter: UsageStripMeter }>;
  readonly style?: ViewStyle | undefined;
}) {
  const mark = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const height = Math.max(mark, Math.ceil(ROLE_SIZE.STAMP * LINE_HEIGHT_SCALE * useTextScale()));

  return (
    <View style={[styles.column, style]}>
      {lines.map((line) => {
        const meter = line[at];

        return (
          <View key={line[0]?.id} style={[styles.cell, { height }]}>
            {meter === undefined ? null : <Part meter={meter} />}
          </View>
        );
      })}
    </View>
  );
}

function MetersWithBars({ lines }: { readonly lines: UsageStripLines }) {
  const markLeads = usageStripMarkLeads(lines);
  const longest = lines.reduce((most, line) => (line.length > most.length ? line : most));

  return (
    <View style={styles.grid}>
      {longest.map(({ id }, at) => (
        <Fragment key={id}>
          {markLeads && at > 0 ? null : <Column lines={lines} at={at} part={Mark} />}
          <Column lines={lines} at={at} part={Bar} style={styles.bars} />
          <Column
            lines={lines}
            at={at}
            part={Words}
            style={at < longest.length - 1 ? styles.apart : undefined}
          />
        </Fragment>
      ))}
    </View>
  );
}

function MetersInWords({ lines }: { readonly lines: UsageStripLines }) {
  const markLeads = usageStripMarkLeads(lines);

  return (
    <View style={styles.wrapped}>
      {lines.map((line) => (
        <View key={line[0]?.id} style={styles.line}>
          {line.map((meter, at) => (
            <View key={meter.id} style={styles.meter}>
              {markLeads && at > 0 ? null : <Mark meter={meter} />}
              <Words meter={meter} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export const HomeUsageStrip = memo(function HomeUsageStrip({
  label,
  lines,
  onPress,
}: HomeUsageShown) {
  const colors = useColors();
  const { margin } = useRowInset();
  const { width } = useWindowDimensions();
  const room = width - (margin + CARD_SIZE.PADDING + CARD_SIZE.EDGE) * 2;
  const Meters = usageStripHasBars(lines, room, useTextScale()) ? MetersWithBars : MetersInWords;

  return (
    <Press
      onPress={onPress}
      testID="home-usage-strip"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={{ text: usageStripHeard(lines) }}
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
      <Meters lines={lines} />
    </Press>
  );
});
