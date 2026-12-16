import { HStack, Image } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  foregroundStyle,
  frame,
  lineLimit,
  resizable,
} from "@expo/ui/swift-ui/modifiers";
import { WRITE_VIA_WORDS, type WriteVia } from "@repo/features/write-via";
import { SymbolView } from "expo-symbols";
import { Image as Photo, StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { glyphImage, glyphSymbol } from "./glyph.js";
import { NativeText } from "./native-text.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE } from "./tokens/space.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";
import { VIA_MARK, type ViaAppMark, viaLookOf } from "./via-mark-model.js";

const styles = StyleSheet.create({
  mark: { flexDirection: "row", alignItems: "center", flexShrink: 1, gap: GLYPH_GAP.COMPACT },
  app: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE },
  via: { fontSize: ROLE_SIZE.ROW_LINE },
});

function MarkImage({ mark }: { readonly mark: ViaAppMark }) {
  const colors = useColors();
  const size = MARK_SIZE.INLINE_GLYPH;

  if (mark.kind === VIA_MARK.GLYPH) {
    return (
      <Image
        {...glyphImage(mark.glyph)}
        size={size}
        color={colors.TEXT_MUTED}
        modifiers={[accessibilityHidden()]}
      />
    );
  }

  return (
    <Image
      assetName={mark.asset}
      modifiers={[
        resizable(),
        frame({ width: size, height: size }),
        ...(mark.inked ? [foregroundStyle(colors.TEXT_MUTED)] : []),
        accessibilityHidden(),
      ]}
    />
  );
}

export function ViaMark({ via }: { readonly via: WriteVia }) {
  const colors = useColors();
  const look = viaLookOf(via);

  const muted = [font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)];

  return (
    <HStack
      spacing={GLYPH_GAP.COMPACT}
      alignment="center"
      modifiers={[accessibilityElement("ignore"), accessibilityLabel(look.heard)]}
    >
      <Text modifiers={muted}>{WRITE_VIA_WORDS.VIA}</Text>
      <MarkImage mark={look.mark} />
      <Text modifiers={[...muted, lineLimit(1)]}>{look.app}</Text>
    </HStack>
  );
}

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
