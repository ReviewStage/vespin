import { createContext, useContext } from "react";

export const SETTINGS_ROWS_LOOK = {
  PAGE: "page",
  PHONE: "phone",
} as const;

export type SettingsRowsLook = (typeof SETTINGS_ROWS_LOOK)[keyof typeof SETTINGS_ROWS_LOOK];

const SettingsRowsLookContext = createContext<SettingsRowsLook>(SETTINGS_ROWS_LOOK.PAGE);

export const SettingsRowsLookProvider = SettingsRowsLookContext.Provider;

export function usePhoneSettingsRows(): boolean {
  return useContext(SettingsRowsLookContext) === SETTINGS_ROWS_LOOK.PHONE;
}
