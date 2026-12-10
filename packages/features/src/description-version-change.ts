export const VERSION_CHANGE = {
  SAME: "same",
  ADDED: "added",
  REMOVED: "removed",
  CHANGED: "changed",
} as const;

export type VersionChange = (typeof VERSION_CHANGE)[keyof typeof VERSION_CHANGE];
