import { SymbolView } from "expo-symbols";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { BUTTON_LOOK, Button } from "./button.js";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  well: {
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.S1,
    padding: SPACE_OFF_GRID.S2_5,
  },
  said: { alignItems: "center", gap: SPACE.S1 },
  grows: { aspectRatio: undefined, minHeight: LAYOUT_SIZE.MEDIA_LEAST_HEIGHT, overflow: "visible" },
});

export function MediaFailed({
  glyph = GLYPH.FAILED,
  line,
  heard,
  onRetry,
  elsewhere,
  style,
}: {
  readonly glyph?: Glyph | undefined;
  readonly line: string;
  readonly heard: string;
  readonly onRetry?: (() => void) | undefined;
  readonly elsewhere?: { readonly label: string; readonly onPress: () => void } | undefined;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();

  return (
    <View style={[styles.well, { backgroundColor: colors.WELL }, style, styles.grows]}>
      <View style={styles.said} accessible accessibilityLabel={heard}>
        <SymbolView name={glyphSymbol(glyph)} size={MARK_SIZE.LEAD} tintColor={colors.TEXT_MUTED} />
        <Text
          style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED, textAlign: "center" }}
        >
          {line}
        </Text>
      </View>
      {onRetry === undefined ? null : (
        <InlineHost matchContents>
          <Button label={TRY_AGAIN_WORDS} look={BUTTON_LOOK.BORDERED} onPress={onRetry} />
        </InlineHost>
      )}
      {elsewhere === undefined ? null : (
        <InlineHost matchContents>
          <Button label={elsewhere.label} look={BUTTON_LOOK.PLAIN} onPress={elsewhere.onPress} />
        </InlineHost>
      )}
    </View>
  );
}
