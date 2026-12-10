export const MANAGER_SETTINGS_SECTION = {
  GENERAL: "general",
  PEOPLE: "people",
  AUTOMATIONS: "automations",
  MEMORY: "memory",
} as const;

export type ManagerSettingsSection =
  (typeof MANAGER_SETTINGS_SECTION)[keyof typeof MANAGER_SETTINGS_SECTION];
