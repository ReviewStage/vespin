import { createContext, createElement, type ReactNode, useContext } from "react";
import { useColorScheme } from "react-native";
import { useIncreaseContrast } from "../accessibility.js";
import { BRAND_COLOR } from "./brand-colors.js";
import { STATUS_TONE, type StatusTone } from "./status-tone.js";

export { STATUS_TONE, type StatusTone };

export type BrandColors = {
  readonly [Role in
    | keyof typeof BRAND_COLOR.LIGHT
    | "SELECTED"
    | "GROUPED"
    | "RAISED"
    | "CARD"
    | "ATTENTION_TINT"
    | "ATTENTION_WASH"]: string;
};

const ATTENTION_TINT_ALPHA = "24";

const ATTENTION_WASH_ALPHA = {
  LIGHT: "0f",
  DARK: "0a",
} as const;

const TONE_ROLE = {
  [STATUS_TONE.NEUTRAL]: "TEXT_MUTED",
  [STATUS_TONE.WORKING]: "WORKING",
  [STATUS_TONE.STARTING]: "STARTING",
  [STATUS_TONE.ATTENTION]: "ATTENTION",
  [STATUS_TONE.COMPLETE]: "COMPLETE",
  [STATUS_TONE.MERGED]: "MERGED",
  [STATUS_TONE.DANGER]: "DANGER",
} as const satisfies Record<StatusTone, keyof BrandColors>;

function strongerContrast(colors: BrandColors): BrandColors {
  return {
    ...colors,
    TEXT_MUTED: colors.TEXT_BODY,
    SIDEBAR_INK: colors.TEXT_BODY,
    CHIP_EDGE: colors.TEXT_MUTED,
    DANGER: colors.DANGER_TEXT,
  };
}

function theme(
  colors: (typeof BRAND_COLOR)[keyof typeof BRAND_COLOR],
  grouped: string,
  card: string,
  wash: string,
): BrandColors {
  return {
    ...colors,
    SELECTED: colors.CHIP_EDGE,
    GROUPED: grouped,
    RAISED: colors.OVERLAY,
    CARD: card,
    ATTENTION_TINT: `${colors.ATTENTION}${ATTENTION_TINT_ALPHA}`,
    ATTENTION_WASH: `${colors.ATTENTION}${wash}`,
  };
}

const THEME = {
  LIGHT: theme(
    BRAND_COLOR.LIGHT,
    BRAND_COLOR.LIGHT.CHIP_HOVER,
    BRAND_COLOR.LIGHT.CHIP_HOVER,
    ATTENTION_WASH_ALPHA.LIGHT,
  ),
  DARK: theme(
    BRAND_COLOR.DARK,
    BRAND_COLOR.DARK.SIDEBAR,
    BRAND_COLOR.DARK.SURFACE,
    ATTENTION_WASH_ALPHA.DARK,
  ),
} as const;

const STRONGER = {
  LIGHT: strongerContrast(THEME.LIGHT),
  DARK: strongerContrast(THEME.DARK),
} as const;

const ELEVATED_DARK = {
  ...THEME.DARK,
  GROUND: BRAND_COLOR.DARK.SURFACE,
  SIDEBAR: BRAND_COLOR.DARK.SURFACE,
  GROUPED: BRAND_COLOR.DARK.SURFACE,
  RAISED: BRAND_COLOR.DARK.CHIP_EDGE,
} as const;

const ELEVATED_STRONGER_DARK = strongerContrast(ELEVATED_DARK);

const ElevatedContext = createContext(false);

export function useColors(elevated?: boolean): BrandColors {
  const dark = useColorScheme() === "dark";
  const stronger = useIncreaseContrast();
  const lifted = useContext(ElevatedContext) || elevated === true;

  return baseColors(dark, stronger, lifted);
}

function baseColors(dark: boolean, stronger: boolean, lifted: boolean): BrandColors {
  if (dark && lifted) return stronger ? ELEVATED_STRONGER_DARK : ELEVATED_DARK;

  if (stronger) return dark ? STRONGER.DARK : STRONGER.LIGHT;

  return dark ? THEME.DARK : THEME.LIGHT;
}

export function ElevatedGround({ children }: { readonly children: ReactNode }) {
  return createElement(ElevatedContext.Provider, { value: true }, children);
}

export type BarScheme = "light" | "dark";

export function useBarScheme(): BarScheme {
  return useColorScheme() === "dark" ? "dark" : "light";
}

export function clearOf(color: string): string {
  return /^#[\da-f]{6}$/iu.test(color) ? `${color}00` : "transparent";
}

export function toneColor(colors: BrandColors, tone: StatusTone): string {
  return colors[TONE_ROLE[tone]];
}
