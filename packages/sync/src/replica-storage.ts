import type { Effect, Scope } from "effect";
import type { CollectionsStore, RowsStore, StoredKind } from "./entity-pool.js";

export interface OpenReplica<Failure> {
  readonly rows: RowsStore;
  readonly collections: Effect.Effect<
    Pick<CollectionsStore, "keep"> | undefined,
    Failure,
    Scope.Scope
  >;
}

export interface ReplicaStorage<Failure> {
  readonly open: (
    accountId: string,
    keeps: (name: StoredKind["name"]) => boolean,
  ) => Effect.Effect<OpenReplica<Failure>, Failure, Scope.Scope>;
  readonly forget: (accountId: string) => Effect.Effect<void, Failure>;
}
