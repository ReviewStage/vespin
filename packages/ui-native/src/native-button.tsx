import { SymbolView } from "expo-symbols";
import { StyleSheet, Text, type TextProps } from "react-native";
import { useBoldText, useSizeScale } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, type ButtonAccent } from "./button.js";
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

type NativeButtonSize = typeof BUTTON_SIZE.SMALL | typeof BUTTON_SIZE.REGULAR;

function pressReach(reach: number) {
  return { top: reach, bottom: reach };
}

const PRESS_REACH = {
  [BUTTON_SIZE.SMALL]: pressReach(LAYOUT_SIZE.SMALL_SYSTEM_BUTTON.REACH),
  [BUTTON_SIZE.REGULAR]: pressReach(LAYOUT_SIZE.SYSTEM_BUTTON.REACH),
} as const satisfies Record<NativeButtonSize, ReturnType<typeof pressReach>>;

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: GLYPH_GAP.REGULAR,
    borderRadius: RADIUS.PILL,
  },
  disabled: { opacity: DISABLED_OPACITY },
  label: { flexShrink: 1, textAlign: "center" },
  boldLabel: { fontWeight: "600" },
});

const small = StyleSheet.create({
  button: { minHeight: LAYOUT_SIZE.SMALL_SYSTEM_BUTTON.HEIGHT },
  padded: { paddingHorizontal: SPACE_OFF_GRID.S2_5, paddingVertical: SPACE.S1 },
  label: { fontSize: TEXT_SIZE.SUBHEADLINE },
});

const regular = StyleSheet.create({
  button: { minHeight: LAYOUT_SIZE.SYSTEM_BUTTON.HEIGHT },
  padded: { paddingHorizontal: SPACE.S3, paddingVertical: SPACE_OFF_GRID.S1_5 },
  label: { fontSize: TEXT_SIZE.BODY },
});

const SIZE_RAMP = {
  [BUTTON_SIZE.SMALL]: "subheadline",
  [BUTTON_SIZE.REGULAR]: undefined,
} as const satisfies Record<NativeButtonSize, TextProps["dynamicTypeRamp"]>;

const SIZE_STYLES = {
  [BUTTON_SIZE.SMALL]: small,
  [BUTTON_SIZE.REGULAR]: regular,
} as const satisfies Record<NativeButtonSize, typeof regular | typeof small>;

export function borderedFill(colors: BrandColors, scheme: BarScheme): string {
  return `${colors.TEXT}${BORDERED_FILL_ALPHA[scheme]}`;
}

function buttonFace(
  look: NativeButtonLook,
  colors: BrandColors,
  scheme: BarScheme,
  accent: ButtonAccent | undefined,
) {
  switch (look) {
    case BUTTON_LOOK.PROMINENT:
      return {
        ink: accent?.ink ?? colors.ON_ACCENT,
        box: { backgroundColor: accent?.fill ?? colors.ACCENT },
      };
    case BUTTON_LOOK.BORDERED:
      return {
        ink: colors.TEXT,
        box: { backgroundColor: borderedFill(colors, scheme) },
      };
    case BUTTON_LOOK.OUTLINED:
      return {
        ink: colors.TEXT,
        box: {
          backgroundColor: colors.SURFACE,
          borderWidth: CARD_SIZE.EDGE,
          borderColor: colors.CHIP_EDGE_STRONG,
        },
      };
    case BUTTON_LOOK.PLAIN:
      return { ink: colors.TEXT, box: undefined };
  }
}

export function NativeButton({
  label,
  symbol,
  look = BUTTON_LOOK.PROMINENT,
  size = BUTTON_SIZE.REGULAR,
  accent,
  disabled = false,
  testId,
  onPress,
}: {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly look?: NativeButtonLook | undefined;
  readonly size?: NativeButtonSize | undefined;
  readonly accent?: ButtonAccent | undefined;
  readonly disabled?: boolean | undefined;
  readonly testId?: string | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const ramp = useTextRamp();
  const bold = useBoldText();
  const glyph = MARK_SIZE.FORM_GLYPH * useSizeScale();
  const { ink, box } = buttonFace(look, colors, useBarScheme(), accent);
  const sized = SIZE_STYLES[size];

  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      testID={testId}
      hitSlop={PRESS_REACH[size]}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.button,
        sized.button,
        box === undefined ? undefined : sized.padded,
        box,
        disabled ? styles.disabled : undefined,
      ]}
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
        dynamicTypeRamp={SIZE_RAMP[size] ?? ramp}
        style={[styles.label, sized.label, bold ? styles.boldLabel : undefined, { color: ink }]}
      >
        {label}
      </Text>
    </Press>
  );
}
