export const USER_PIN_TARGET = {
  TASK: "task",
  AGENT: "agent",
} as const;

export type UserPinTargetKind = (typeof USER_PIN_TARGET)[keyof typeof USER_PIN_TARGET];
