export const NOT_KEPT = {
  SEARCH: "search",
  PRIVATE: "private",
  ONE_SHOT: "one-shot",
  MOMENT: "moment",
  HOLDER: "holder",
  POOL: "pool",
  KIND: "kind",
  NO_STORE: "no-store",
  PENDING: "pending",
} as const;

export type NotKeptReason = (typeof NOT_KEPT)[keyof typeof NOT_KEPT];

export interface Ephemeral {
  readonly ephemeral: NotKeptReason;
}

export function ephemeral(reason: NotKeptReason): Ephemeral {
  return { ephemeral: reason };
}

export function keptOf<Kept extends object>(declared: Kept | Ephemeral): Kept | undefined {
  return "ephemeral" in declared ? undefined : declared;
}
