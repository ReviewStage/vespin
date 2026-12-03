/**
 * read-keeping.ts -- what a read laid for a window declares it keeps across a launch: kept, as its own declaration names, or ephemeral, and why.
 *
 * Every read the host lays for a window declares one or the other, so a
 * new read can never forget to be kept: a pool read's `kept`
 * (`PoolRead.kept`) and a held read's (`@repo/host`'s `heldSlice` and
 * `heldFetch`) are required, and an ephemeral one names its reason from
 * this closed set, which review reads.
 */

/** Why a read keeps nothing across a launch. */
export const NOT_KEPT = {
  /** It answers a query the member typed, asked anew each time. */
  SEARCH: "search",
  /** It holds what must never reach the device's disk, such as a private browser tab's pages. */
  PRIVATE: "private",
  /** It is a lookup asked once and let go, which no launch draws again. */
  ONE_SHOT: "one-shot",
  /** It says how something stands this moment, as a device's presence does, which a copy from an earlier launch would misstate. */
  MOMENT: "moment",
  /** What it holds is kept, or not, by the read it serves: the held read it stands under, or the rows it keeps beside the pool (`PoolRead.beside`), each of which declares its own. */
  HOLDER: "holder",
  /** Its rows are kept one by one by the pool read beneath it (`PoolRead.kept`), which a launch draws from. */
  POOL: "pool",
  /** Its kind is kept on disk whole (`RowKind.stored`), which a launch draws from. */
  KIND: "kind",
  /** The platform keeps no store for it, as a browser tab keeps no held reads. */
  NO_STORE: "no-store",
  /** Nothing yet: a later change keeps it, and declares it kept then. */
  PENDING: "pending",
} as const;

export type NotKeptReason = (typeof NOT_KEPT)[keyof typeof NOT_KEPT];

/** A read that keeps nothing across a launch, and why. */
export interface Ephemeral {
  readonly ephemeral: NotKeptReason;
}

/** The declaration of a read that keeps nothing across a launch, for `reason`. */
export function ephemeral(reason: NotKeptReason): Ephemeral {
  return { ephemeral: reason };
}

/** What `declared` keeps: none where it is ephemeral. */
export function keptOf<Kept extends object>(declared: Kept | Ephemeral): Kept | undefined {
  return "ephemeral" in declared ? undefined : declared;
}
