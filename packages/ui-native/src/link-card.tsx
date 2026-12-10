import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { useCardStyle } from "./card.js";
import { NativeText as Text } from "./native-text.js";
import { HOLD_UNDER_MENU, Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, LINK_CARD_SIZE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: CARD_SIZE.PADDING },
  tile: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: LINK_CARD_SIZE.TILE_RADIUS,
  },
  words: { flex: 1, minWidth: 0 },
  title: { fontSize: ROLE_SIZE.ROW_TITLE, fontWeight: "600" },
  line: { fontSize: ROLE_SIZE.ROW_LINE },
});

export function LinkCard({
  tile,
  title,
  line,
  heard,
  onPress,
}: {
  readonly tile: ReactNode;
  readonly title: string;
  readonly line: string;
  readonly heard: string;
  readonly onPress: (() => void) | undefined;
}) {
  const colors = useColors();
  const card = useCardStyle(true);
  const large = useAccessibilitySize();
  const side = useScaledSize(LINK_CARD_SIZE.TILE);

  return (
    <Press
      {...HOLD_UNDER_MENU}
      onPress={onPress}
      disabled={onPress === undefined}
      accessibilityRole={onPress === undefined ? "text" : "link"}
      accessibilityLabel={`${heard}, ${line}`}
      style={[...card, styles.card]}
    >
      <View
        style={[styles.tile, { width: side, height: side, backgroundColor: colors.FILL_STRONG }]}
      >
        {tile}
      </View>
      <View style={styles.words}>
        <Text numberOfLines={large ? undefined : 1} style={[styles.title, { color: colors.TEXT }]}>
          {title}
        </Text>
        <Text
          numberOfLines={large ? undefined : 1}
          style={[styles.line, { color: colors.TEXT_MUTED }]}
        >
          {line}
        </Text>
      </View>
    </Press>
  );
}
