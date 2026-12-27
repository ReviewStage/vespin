import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScaledSize } from "./accessibility.js";
import { type Glyph, glyphSymbol } from "./glyph.js";
import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: GLYPH_GAP.REGULAR,
    paddingHorizontal: SPACE.S4,
    paddingVertical: SPACE_OFF_GRID.S1_5,
  },
});

export function OfflineStrip({
  glyph,
  word,
  hint,
}: {
  readonly glyph: Glyph;
  readonly word: string;
  readonly hint: string;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const { top } = useSafeAreaInsets();

  return (
    <View style={{ paddingTop: top, backgroundColor: colors.ATTENTION_TINT }}>
      <View
        accessible
        accessibilityLabel={word}
        accessibilityValue={{ text: hint }}
        testID="offline-strip"
        style={styles.line}
      >
        <SymbolView
          name={glyphSymbol(glyph)}
          size={size}
          tintColor={colors.ATTENTION}
          accessibilityElementsHidden
        />
        <Text style={{ fontSize: ROLE_SIZE.TIME, fontWeight: "600", color: colors.ATTENTION }}>
          {word}
        </Text>
      </View>
    </View>
  );
}
