export const AUTOMATION_PRESET = {
  MEMORY_DIGEST: "memory-digest",
  RED_MAIN_TRIAGE: "red-main-triage",
  SENTRY_ALERT_INVESTIGATION: "sentry-alert-investigation",
} as const;

export type AutomationPresetName = (typeof AUTOMATION_PRESET)[keyof typeof AUTOMATION_PRESET];

export const BUILT_IN_AUTOMATION = {
  CHIEF_OF_STAFF_CHECK_IN: "chief-of-staff-check-in",
} as const;

export type BuiltInAutomation = (typeof BUILT_IN_AUTOMATION)[keyof typeof BUILT_IN_AUTOMATION];

export type StoredAutomationPreset = AutomationPresetName | BuiltInAutomation;
