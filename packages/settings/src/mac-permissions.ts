export const MAC_PERMISSION = {
  NOTIFICATIONS: "notifications",
  FULL_DISK_ACCESS: "full-disk-access",
  SCREEN_RECORDING: "screen-recording",
  ACCESSIBILITY: "accessibility",
  MICROPHONE: "microphone",
} as const;

export type MacPermission = (typeof MAC_PERMISSION)[keyof typeof MAC_PERMISSION];

export const GUIDED_PERMISSIONS = [
  MAC_PERMISSION.FULL_DISK_ACCESS,
  MAC_PERMISSION.SCREEN_RECORDING,
  MAC_PERMISSION.ACCESSIBILITY,
] as const;

export type GuidedPermission = (typeof GUIDED_PERMISSIONS)[number];

export const GUIDED_PERMISSION_PANE = {
  [MAC_PERMISSION.FULL_DISK_ACCESS]:
    "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
  [MAC_PERMISSION.SCREEN_RECORDING]:
    "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
  [MAC_PERMISSION.ACCESSIBILITY]:
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
} as const satisfies Record<GuidedPermission, string>;

export const MAC_PERMISSION_SYMBOL = {
  [MAC_PERMISSION.NOTIFICATIONS]: "bell",
  [MAC_PERMISSION.FULL_DISK_ACCESS]: "internaldrive",
  [MAC_PERMISSION.SCREEN_RECORDING]: "rectangle.inset.filled.badge.record",
  [MAC_PERMISSION.ACCESSIBILITY]: "accessibility",
  [MAC_PERMISSION.MICROPHONE]: "mic",
} as const satisfies Record<MacPermission, string>;

interface CoachRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PermissionCoach {
  readonly dim: boolean;
  readonly spotlight?: CoachRect | undefined;
  readonly hint?: { readonly from: CoachRect; readonly to: CoachRect } | undefined;
}
