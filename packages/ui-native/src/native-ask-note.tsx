import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAnnounced, useScaledSize } from "./accessibility.js";
import { ASK_NOTE_ID } from "./ask-note.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { NativeText } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  note: { flexDirection: "row", alignItems: "flex-start", gap: GLYPH_GAP.COMPACT },
  words: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE },
});

export function NativeAskNote({ words }: { readonly words: string }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.SETTINGS_GLYPH);
  useAnnounced(words, true);

  return (
    <View style={styles.note} accessible accessibilityLabel={words} testID={ASK_NOTE_ID}>
      <SymbolView
        name={glyphSymbol(GLYPH.FAILED)}
        size={glyphBox(GLYPH.FAILED, size)}
        tintColor={colors.ATTENTION}
      />
      <NativeText
        dynamicTypeRamp="subheadline"
        style={[styles.words, { color: colors.TEXT_MUTED }]}
      >
        {words}
      </NativeText>
    </View>
  );
}
