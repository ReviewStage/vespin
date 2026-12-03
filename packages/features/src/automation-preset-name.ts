export const AUTOMATION_PRESET = {
  MEMORY_DIGEST: "memory-digest",
  RED_MAIN_TRIAGE: "red-main-triage",
  SENTRY_ALERT_INVESTIGATION: "sentry-alert-investigation",
} as const;

export type AutomationPresetName = (typeof AUTOMATION_PRESET)[keyof typeof AUTOMATION_PRESET];
