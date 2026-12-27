import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import { THEME, type Theme } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect } from "react";
import { Appearance, StatusBar } from "react-native";
import { appStateQuery } from "./host/app-state-query.js";

const THEME_LOOK = {
  [THEME.LIGHT]: { scheme: "light", bar: "dark-content" },
  [THEME.DARK]: { scheme: "dark", bar: "light-content" },
  [THEME.SYSTEM]: { scheme: "auto", bar: "default" },
} as const satisfies Record<Theme, { readonly scheme: string; readonly bar: string }>;

const selectTheme = (state: AppStateSnapshot): Theme | undefined =>
  selectAppSettingsView(state)?.theme;

export function AppTheme(): null {
  const { data: theme } = useQuery({ ...appStateQuery, select: selectTheme });

  useLayoutEffect(() => {
    if (theme === undefined) return;
    const { scheme, bar } = THEME_LOOK[theme];
    Appearance.setColorScheme(scheme);
    StatusBar.setBarStyle(bar);
  }, [theme]);

  return null;
}
