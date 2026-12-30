import type { ReactNode } from "react";
import { StyleSheet, type TextStyle, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH } from "./glyph.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText } from "./native-text.js";
import { FOLD_TURN } from "./row-look.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  figures: { fontVariant: ["tabular-nums"] },
});

export function RowWords({
  size = ROLE_SIZE.ROW_LINE,
  ink,
  weight,
  lines,
  figures = false,
  style,
  children,
}: {
  readonly size?: number | undefined;
  readonly ink: string;
  readonly weight?: TextStyle["fontWeight"] | undefined;
  readonly lines?: number | undefined;
  readonly figures?: boolean | undefined;
  readonly style?: TextStyle | undefined;
  readonly children: ReactNode;
}) {
  return (
    <NativeText
      numberOfLines={lines}
      style={[
        { flexShrink: 1, fontSize: size, color: ink, fontWeight: weight },
        figures ? styles.figures : undefined,
        style,
      ]}
    >
      {children}
    </NativeText>
  );
}

export function NativeFoldCaret({ folded }: { readonly folded: boolean }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.FOLD);

  return (
    <View style={{ transform: [{ rotate: `${folded ? FOLD_TURN.FOLDED : FOLD_TURN.OPEN}deg` }] }}>
      <NativeGlyph glyph={GLYPH.UNFOLDED} size={size} color={colors.TEXT_MUTED} />
    </View>
  );
}
