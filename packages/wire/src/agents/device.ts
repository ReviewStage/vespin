export const DEVICE_KIND = {
  DESKTOP: "desktop",
  HOST: "host",
} as const;

export const DEVICE_PLATFORM = {
  DARWIN: "darwin",
  LINUX: "linux",
} as const;

export type DevicePlatform = (typeof DEVICE_PLATFORM)[keyof typeof DEVICE_PLATFORM];

export const DEVICE_SETUP = {
  PREPARING: "preparing",
  FAILED: "failed",
} as const;

export const DEVICE_SETUP_FAILURE_MAX_CHARS = 200;

export const DEVICE_LAUNCH_STEP = {
  PREPARING: "preparing",
  FETCHING: "fetching",
  STARTING: "starting",
} as const;

export type DeviceLaunchStep = (typeof DEVICE_LAUNCH_STEP)[keyof typeof DEVICE_LAUNCH_STEP];

export const DEVICE_LAUNCH_UNSTARTED = {
  GITHUB_SIGN_IN: "github-sign-in",
} as const;

export type DeviceLaunchUnstarted =
  (typeof DEVICE_LAUNCH_UNSTARTED)[keyof typeof DEVICE_LAUNCH_UNSTARTED];
