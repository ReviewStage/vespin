import { SymbolView } from "expo-symbols";
import { StyleSheet, Text } from "react-native";
import { useBoldText, useSizeScale } from "./accessibility.js";
import { BUTTON_LOOK } from "./button.js";
import { type Glyph, glyphSymbol } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { useTextRamp } from "./native-text.js";
import { Press } from "./press.js";
import { type BarScheme, type BrandColors, useBarScheme, useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TEXT_SIZE } from "./tokens/type.js";

export type NativeButtonLook = Exclude<
  (typeof BUTTON_LOOK)[keyof typeof BUTTON_LOOK],
  typeof BUTTON_LOOK.GLASS | typeof BUTTON_LOOK.GLASS_PROMINENT
>;

const BORDERED_FILL_ALPHA = { light: "2E", dark: "40" } as const;

const DISABLED_OPACITY = 0.4;

const PRESS_REACH = {
  top: LAYOUT_SIZE.SYSTEM_BUTTON.REACH,
  bottom: LAYOUT_SIZE.SYSTEM_BUTTON.REACH,
} as const;

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: GLYPH_GAP.REGULAR,
    minHeight: LAYOUT_SIZE.SYSTEM_BUTTON.HEIGHT,
    borderRadius: RADIUS.PILL,
  },
  padded: { paddingHorizontal: SPACE.S3, paddingVertical: SPACE_OFF_GRID.S1_5 },
  disabled: { opacity: DISABLED_OPACITY },
  label: { flexShrink: 1, fontSize: TEXT_SIZE.BODY, textAlign: "center" },
  boldLabel: { fontWeight: "600" },
});

function buttonFace(look: NativeButtonLook, colors: BrandColors, scheme: BarScheme) {
  switch (look) {
    case BUTTON_LOOK.PROMINENT:
      return { ink: colors.ON_ACCENT, box: [styles.padded, { backgroundColor: colors.ACCENT }] };
    case BUTTON_LOOK.BORDERED:
      return {
        ink: colors.TEXT,
        box: [styles.padded, { backgroundColor: `${colors.TEXT}${BORDERED_FILL_ALPHA[scheme]}` }],
      };
    case BUTTON_LOOK.OUTLINED:
      return {
        ink: colors.TEXT,
        box: [
          styles.padded,
          {
            backgroundColor: colors.SURFACE,
            borderWidth: CARD_SIZE.EDGE,
            borderColor: colors.CHIP_EDGE_STRONG,
          },
        ],
      };
    case BUTTON_LOOK.PLAIN:
      return { ink: colors.TEXT, box: [] };
  }
}

export function NativeButton({
  label,
  symbol,
  look = BUTTON_LOOK.PROMINENT,
  disabled = false,
  onPress,
}: {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly look?: NativeButtonLook | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const ramp = useTextRamp();
  const bold = useBoldText();
  const glyph = MARK_SIZE.FORM_GLYPH * useSizeScale();
  const { ink, box } = buttonFace(look, colors, useBarScheme());

  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      hitSlop={PRESS_REACH}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.button, ...box, disabled ? styles.disabled : undefined]}
    >
      {symbol === undefined ? null : (
        <SymbolView
          name={glyphSymbol(symbol)}
          size={glyphBox(symbol, glyph)}
          tintColor={ink}
          accessibilityElementsHidden
        />
      )}
      <Text
        dynamicTypeRamp={ramp}
        style={[styles.label, bold ? styles.boldLabel : undefined, { color: ink }]}
      >
        {label}
      </Text>
    </Press>
  );
}
