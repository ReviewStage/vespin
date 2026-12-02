import { APP_SETTING_SCHEMA, type Theme } from "@repo/settings";
import { Context, Effect } from "effect";

export interface NativeThemeSurface {
  themeSource: Theme;
  readonly shouldUseDarkColors: boolean;
  on(event: "updated", listener: () => void): void;
  removeListener(event: "updated", listener: () => void): void;
}

export class NativeTheme extends Context.Service<NativeTheme, NativeThemeSurface>()(
  "@repo/desktop/NativeTheme",
) {}

export const applyThemePreference = /* @__PURE__ */ Effect.fn("desktop/applyThemePreference")(
  function* (preference: Theme | undefined) {
    const theme = yield* NativeTheme;
    const wanted = preference ?? APP_SETTING_SCHEMA.theme.default;

    if (theme.themeSource !== wanted) theme.themeSource = wanted;
  },
);

const LIQUID_GLASS_SINCE = 26;

export const WINDOW_MATERIAL = {
  LIQUID_GLASS: "liquid-glass",
  SIDEBAR: "sidebar",
} as const;

export type WindowMaterial = (typeof WINDOW_MATERIAL)[keyof typeof WINDOW_MATERIAL];

export function windowMaterialFor(systemVersion: string): WindowMaterial {
  const major = Number.parseInt(systemVersion.split(".")[0] ?? "", 10);

  return Number.isFinite(major) && major >= LIQUID_GLASS_SINCE
    ? WINDOW_MATERIAL.LIQUID_GLASS
    : WINDOW_MATERIAL.SIDEBAR;
}
