export const FEATURE_FLAG = {
  DESKTOP_RENDERER_CLIENT: "desktop-renderer-client",
} as const;

export type FeatureFlag = (typeof FEATURE_FLAG)[keyof typeof FEATURE_FLAG];
