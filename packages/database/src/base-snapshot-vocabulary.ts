export const BASE_SNAPSHOT_STATE = {
  BUILDING: "building",
  READY: "ready",
  EXPIRED: "expired",
  FAILED: "failed",
} as const;

export type BaseSnapshotState = (typeof BASE_SNAPSHOT_STATE)[keyof typeof BASE_SNAPSHOT_STATE];
