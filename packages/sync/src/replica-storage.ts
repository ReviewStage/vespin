import type { Effect, Scope } from "effect";
import type {
  CollectionsStore,
  OutboxStore,
  QueuedEntry,
  RowsStore,
  StoredKind,
} from "./entity-pool.js";

export interface ReplicaOutbox<Failure> extends OutboxStore {
  readonly restored: Effect.Effect<readonly QueuedEntry[], Failure>;
}

export interface OpenReplica<Failure> {
  readonly rows: RowsStore;
  readonly queues: { readonly outbox: ReplicaOutbox<Failure> } | undefined;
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
