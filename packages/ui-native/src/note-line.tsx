import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { type Glyph, glyphSymbol } from "./glyph.js";
import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S2,
    minHeight: LAYOUT_SIZE.CARD_LINE,
  },
});

export function NoteLine({
  glyph,
  words,
  glyphInk,
}: {
  readonly glyph: Glyph;
  readonly words: string;
  readonly glyphInk?: string | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const large = useAccessibilitySize();

  return (
    <View style={styles.line} accessible accessibilityLabel={words}>
      <SymbolView
        name={glyphSymbol(glyph)}
        size={size}
        tintColor={glyphInk ?? colors.TEXT_MUTED}
        accessibilityElementsHidden
      />
      <Text
        numberOfLines={large ? undefined : 2}
        style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
      >
        {words}
      </Text>
    </View>
  );
}
