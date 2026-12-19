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
    | "ACCENT_WASH"
    | "ACCENT_EDGE"
    | "DECK_GROUND"
    | "DECK_CARD"
    | "DECK_CARD_EDGE"
    | "DECK_DIVIDER"
    | "DECK_ASK"
    | "DECK_ASK_EDGE"
    | "DECK_PILL"
    | "DECK_PILL_EDGE"
    | "DECK_ACCENT"
    | "DECK_ON_ACCENT"
    | "DECK_ACCENT_WASH"
    | "DECK_ACCENT_WASH_STRONG"]: string;
};

const DECK_PALETTE = {
  LIGHT: {
    DECK_GROUND: "#f5f2f0",
    DECK_CARD: "#ffffff",
    DECK_CARD_EDGE: "#e1dedc",
    DECK_DIVIDER: "#ece8e5",
    DECK_ASK: "#f9f6f4",
    DECK_ASK_EDGE: "#e6e2de",
    DECK_PILL: "#f5f2f0",
    DECK_PILL_EDGE: "#e6e2de",
    DECK_ACCENT: "#a7611b",
    DECK_ON_ACCENT: "#ffffff",
  },
  DARK: {
    DECK_GROUND: "#0f0d0b",
    DECK_CARD: "#1b1816",
    DECK_CARD_EDGE: "#2c2825",
    DECK_DIVIDER: "#292522",
    DECK_ASK: "#13100e",
    DECK_ASK_EDGE: "#272320",
    DECK_PILL: "#262220",
    DECK_PILL_EDGE: "#342f2c",
    DECK_ACCENT: "#cf7b26",
    DECK_ON_ACCENT: "#120f0d",
  },
} as const;

const ATTENTION_TINT_ALPHA = "24";

const ACCENT_WASH_ALPHA = "1a";

const ACCENT_EDGE_ALPHA = "40";

const ACCENT_WASH_STRONG_ALPHA = "33";

const TONE_WASH_ALPHA = "1a";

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
    ACCENT_EDGE: colors.ACCENT,
    DECK_CARD_EDGE: colors.TEXT_MUTED,
    DECK_DIVIDER: colors.CHIP_EDGE_STRONG,
    DECK_ASK_EDGE: colors.TEXT_MUTED,
    DECK_PILL_EDGE: colors.TEXT_MUTED,
    DANGER: colors.DANGER_TEXT,
  };
}

function theme(
  colors: (typeof BRAND_COLOR)[keyof typeof BRAND_COLOR],
  deck: (typeof DECK_PALETTE)[keyof typeof DECK_PALETTE],
  grouped: string,
  card: string,
): BrandColors {
  return {
    ...colors,
    ...deck,
    SELECTED: colors.CHIP_EDGE,
    GROUPED: grouped,
    RAISED: colors.OVERLAY,
    CARD: card,
    ATTENTION_TINT: `${colors.ATTENTION}${ATTENTION_TINT_ALPHA}`,
    ACCENT_WASH: `${colors.ACCENT}${ACCENT_WASH_ALPHA}`,
    ACCENT_EDGE: `${colors.ACCENT}${ACCENT_EDGE_ALPHA}`,
    DECK_ACCENT_WASH: `${deck.DECK_ACCENT}${ACCENT_WASH_ALPHA}`,
    DECK_ACCENT_WASH_STRONG: `${deck.DECK_ACCENT}${ACCENT_WASH_STRONG_ALPHA}`,
  };
}

const THEME = {
  LIGHT: theme(
    BRAND_COLOR.LIGHT,
    DECK_PALETTE.LIGHT,
    BRAND_COLOR.LIGHT.CHIP_HOVER,
    BRAND_COLOR.LIGHT.CHIP_HOVER,
  ),
  DARK: theme(
    BRAND_COLOR.DARK,
    DECK_PALETTE.DARK,
    BRAND_COLOR.DARK.SIDEBAR,
    BRAND_COLOR.DARK.SURFACE,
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

export function toneWash(colors: BrandColors, tone: StatusTone): string {
  if (tone === STATUS_TONE.NEUTRAL) return colors.CHIP_HOVER;

  return `${toneColor(colors, tone)}${TONE_WASH_ALPHA}`;
}
