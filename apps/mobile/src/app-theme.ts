import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import { THEME, type Theme } from "@repo/settings";

import { useLayoutEffect } from "react";
import { Appearance, StatusBar } from "react-native";
import { useAppState } from "./host/use-app-state.js";

const THEME_LOOK = {
  [THEME.LIGHT]: { scheme: "light", bar: "dark-content" },
  [THEME.DARK]: { scheme: "dark", bar: "light-content" },
  [THEME.SYSTEM]: { scheme: "auto", bar: "default" },
} as const satisfies Record<Theme, { readonly scheme: string; readonly bar: string }>;

const selectTheme = (state: AppStateSnapshot): Theme | undefined =>
  selectAppSettingsView(state)?.theme;

export function AppTheme(): null {
  const theme = useAppState(selectTheme);

  useLayoutEffect(() => {
    if (theme === undefined) return;
    const { scheme, bar } = THEME_LOOK[theme];
    Appearance.setColorScheme(scheme);
    StatusBar.setBarStyle(bar);
  }, [theme]);

  return null;
}
