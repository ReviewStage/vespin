export const THEME = {
  LIGHT: "light",
  DARK: "dark",
  SYSTEM: "system",
} as const;

export type Theme = (typeof THEME)[keyof typeof THEME];

export function isTheme(value: string | null): value is Theme {
  return Object.values(THEME).some((theme) => theme === value);
}
