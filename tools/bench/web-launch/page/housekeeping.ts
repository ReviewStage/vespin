export const HOUSEKEEPING = {
  EARLY: "early",
  AFTER_LIST: "after-list",
  POOL_AFTER_LIST: "pool-after-list",
} as const;

export type Housekeeping = (typeof HOUSEKEEPING)[keyof typeof HOUSEKEEPING];

export const housekeepingOf = (asked: string | null | undefined): Housekeeping | undefined =>
  Object.values(HOUSEKEEPING).find((each) => each === asked);
