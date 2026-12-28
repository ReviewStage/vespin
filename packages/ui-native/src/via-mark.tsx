import { WRITE_VIA_WORDS, type WriteVia } from "@repo/features/write-via";
import { SymbolView } from "expo-symbols";
import { Image as Photo, StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { glyphSymbol } from "./glyph.js";
import { NativeText } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { VIA_MARK, type ViaAppMark, viaLookOf } from "./via-mark-model.js";

const styles = StyleSheet.create({
  mark: { flexDirection: "row", alignItems: "center", flexShrink: 1, gap: GLYPH_GAP.COMPACT },
  app: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE },
  via: { fontSize: ROLE_SIZE.ROW_LINE },
});

function NativeMarkImage({ mark }: { readonly mark: ViaAppMark }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.INLINE_GLYPH);

  if (mark.kind === VIA_MARK.GLYPH) {
    return (
      <SymbolView
        name={glyphSymbol(mark.glyph)}
        size={size}
        tintColor={colors.TEXT_MUTED}
        accessibilityElementsHidden
      />
    );
  }

  return (
    <Photo
      source={{ uri: mark.asset }}
      style={{
        width: size,
        height: size,
        ...(mark.inked ? { tintColor: colors.TEXT_MUTED } : undefined),
      }}
      resizeMode="contain"
      accessibilityElementsHidden
    />
  );
}

export function NativeViaMark({ via }: { readonly via: WriteVia }) {
  const colors = useColors();
  const look = viaLookOf(via);

  return (
    <View accessible accessibilityLabel={look.heard} style={styles.mark}>
      <NativeText style={[styles.via, { color: colors.TEXT_MUTED }]}>
        {WRITE_VIA_WORDS.VIA}
      </NativeText>
      <NativeMarkImage mark={look.mark} />
      <NativeText numberOfLines={1} style={[styles.app, { color: colors.TEXT_MUTED }]}>
        {look.app}
      </NativeText>
    </View>
  );
}
