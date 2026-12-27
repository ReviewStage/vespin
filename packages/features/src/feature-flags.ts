export const FEATURE_FLAG = {
  DESKTOP_RENDERER_CLIENT: "desktop-renderer-client",
  SANDBOX_INSTABOX: "sandbox-instabox",
  CHIEF_OF_STAFF_ROUNDS: "chief-of-staff-rounds",
} as const;

export type FeatureFlag = (typeof FEATURE_FLAG)[keyof typeof FEATURE_FLAG];
