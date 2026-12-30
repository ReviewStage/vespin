import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ReactNode } from "react";
import { StyleSheet, type TextStyle, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { AgentFace } from "./message-row.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeWorkingFace } from "./native-marks.js";
import { NativeText } from "./native-text.js";
import { FOLD_TURN } from "./row-look.js";
import { type StatusTone, toneColor, useColors } from "./tokens/colors.js";
import { MARK_SIZE, RADIUS_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  centered: { alignItems: "center", justifyContent: "center" },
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

export function NativeToneGlyph({
  glyph,
  tone,
  size: given = ROLE_SIZE.TIME,
}: {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly size?: number | undefined;
}) {
  const colors = useColors();

  return <NativeGlyph glyph={glyph} size={useScaledSize(given)} color={toneColor(colors, tone)} />;
}

export function NativeRailWell({
  size,
  fill,
  children,
}: {
  readonly size: number;
  readonly fill: string;
  readonly children: ReactNode;
}) {
  return (
    <View
      style={[
        styles.centered,
        { width: size, height: size, borderRadius: RADIUS_OFF_GRID.BLOCK, backgroundColor: fill },
      ]}
    >
      {children}
    </View>
  );
}

export function NativeAgentTile({
  harness,
  face,
  size,
  working = false,
}: {
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFace | undefined;
  readonly size: number;
  readonly working?: boolean | undefined;
}) {
  return face === undefined ? (
    <AgentFace harness={harness} size={size} />
  ) : (
    <NativeWorkingFace face={face} size={size} working={working} />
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
