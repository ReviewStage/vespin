import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import { THEME, type Theme } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect } from "react";
import { Appearance } from "react-native";
import { appStateQuery } from "./host/app-state-query.js";

const COLOR_SCHEME = {
  [THEME.LIGHT]: "light",
  [THEME.DARK]: "dark",
  [THEME.SYSTEM]: "auto",
} as const satisfies Record<Theme, string>;

const selectTheme = (state: AppStateSnapshot): Theme | undefined =>
  selectAppSettingsView(state)?.theme;

export function AppTheme(): null {
  const { data: theme } = useQuery({ ...appStateQuery, select: selectTheme });

  useLayoutEffect(() => {
    if (theme !== undefined) Appearance.setColorScheme(COLOR_SCHEME[theme]);
  }, [theme]);

  return null;
}
