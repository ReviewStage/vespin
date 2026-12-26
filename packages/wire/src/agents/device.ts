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
