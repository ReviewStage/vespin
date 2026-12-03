import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type {
  CollectionsStore,
  KeptAnswer,
  OutboxStore,
  PoolStore,
  QueuedEntry,
  RowsStore,
} from "@repo/sync";
import { Context, Effect, Exit, Result, Scope, Stream } from "effect";
import type { HeldKeptStore } from "./held-kept.js";
import { type HeardWords, heardWords, type KeptWords, keptWordsInMemory } from "./kept-words.js";
import type { KeptCollections, LocalDatabaseFailed } from "./local-database.js";
import type { LocalOutbox, LocalQueueReadFailed, LocalRefused } from "./local-queues.js";

const LOCAL_DATABASE_REPORT = {
  OPEN_FAILED: "host.localDatabase.openFailed",
  COLLECTIONS_FAILED: "host.localDatabase.collectionsFailed",
  RETIRE_FAILED: "host.localDatabase.retireFailed",
  OUTBOX_UNREAD: "host.localDatabase.outboxUnread",
  REFUSED_UNREAD: "host.localDatabase.refusedUnread",
  FORGET_FAILED: "host.localDatabase.forgetFailed",
} as const;

export interface RefusedMessages {
  readonly kept: () => readonly unknown[];
  readonly moves: Stream.Stream<void>;
  readonly restored: (account: string, kept: readonly unknown[]) => Effect.Effect<void>;
}

export interface LocalQueues {
  readonly outbox: LocalOutbox;
  readonly refused: LocalRefused;
}

export interface LocalStoreOpened {
  readonly rows: RowsStore;
  readonly queues: LocalQueues | undefined;
  readonly held?: HeldKeptStore | undefined;
  readonly collections: Effect.Effect<
    KeptCollections | undefined,
    LocalDatabaseFailed,
    Scope.Scope
  >;
}

export interface LocalStoreBackendSeam {
  readonly open: (
    accountId: string,
  ) => Effect.Effect<LocalStoreOpened, LocalDatabaseFailed, Scope.Scope>;
  readonly forget: (accountId: string) => Effect.Effect<void, LocalDatabaseFailed>;
  readonly keepsCollections: boolean;
}

export class LocalStoreBackend extends Context.Service<LocalStoreBackend, LocalStoreBackendSeam>()(
  "@repo/host/LocalStoreBackend",
) {}

export interface LocalCopy {
  readonly store: PoolStore;
  readonly open: (
    accountId: string,
    refused: RefusedMessages,
  ) => Effect.Effect<readonly QueuedEntry[]>;
  readonly forget: Effect.Effect<void>;
  readonly keepsCollections: boolean;
  readonly words: HeardWords;
  readonly held: HeldKeptStore;
}

interface Opened {
  readonly rows: RowsStore;
  readonly outbox: OutboxStore | undefined;
  readonly held: HeldKeptStore | undefined;
  readonly collections: CollectionsStore | undefined;
  readonly words: KeptWords;
  readonly scope: Scope.Closeable;
}

function reported(
  kind: string,
  failure: LocalDatabaseFailed | LocalQueueReadFailed,
): Effect.Effect<void> {
  return reportUnexpected(kind, { failure: failure._tag, cause: failureKind(failure.cause) });
}

export const localCopy = Effect.fn("host/localCopy")(function* (backend: LocalStoreBackendSeam) {
  const { keepsCollections } = backend;
  let opened: Opened | undefined;
  let unopenedWords = keptWordsInMemory();
  let account: string | undefined;

  const close = Effect.suspend(() => {
    const standing = opened;
    opened = undefined;

    return standing === undefined ? Effect.void : Scope.close(standing.scope, Exit.void);
  });

  yield* Effect.addFinalizer(() => close);

  const store: PoolStore = {
    outbox: {
      added: (entry: QueuedEntry) => opened?.outbox?.added(entry) ?? Effect.void,
      removed: (entry: QueuedEntry) => opened?.outbox?.removed(entry) ?? Effect.void,
    },
    rows: {
      answered: (answer: KeptAnswer) => opened?.rows.answered(answer) ?? Effect.void,
      loaded: (name) => opened?.rows.loaded(name) ?? Effect.undefined,
    },
    collections: () => opened?.collections,
  };

  const held: HeldKeptStore = {
    loaded: (name) => opened?.held?.loaded(name) ?? Effect.undefined,
    kept: (name, value, bound) => opened?.held?.kept(name, value, bound) ?? Effect.void,
    forgotten: (name) => opened?.held?.forgotten(name) ?? Effect.void,
    stored: (name) => {
      const held = opened?.held;

      if (held === undefined) return Effect.undefined;

      return (held.stored ?? held.loaded)(name);
    },
  };

  const open = (accountId: string, refused: RefusedMessages) =>
    Effect.gen(function* () {
      const refusedOpened = (kept: LocalRefused, scope: Scope.Scope) =>
        Effect.gen(function* () {
          const stored = yield* Effect.result(kept.kept);

          if (Result.isFailure(stored)) {
            return yield* reported(LOCAL_DATABASE_REPORT.REFUSED_UNREAD, stored.failure);
          }

          yield* refused.restored(accountId, stored.success);
          const keep = Effect.suspend(() => kept.keep(refused.kept()));
          yield* keep;

          yield* Effect.forkIn(
            Stream.runForEach(refused.moves, () => keep),
            scope,
          );
        });

      if (opened !== undefined) return [];
      account = accountId;
      const scope = yield* Scope.make();

      const store = yield* Effect.result(backend.open(accountId).pipe(Scope.provide(scope)));

      if (Result.isFailure(store)) {
        yield* Scope.close(scope, Exit.void);
        yield* reported(LOCAL_DATABASE_REPORT.OPEN_FAILED, store.failure);

        return [];
      }

      const { rows } = store.success;

      const { queues } = store.success;

      if (queues !== undefined) yield* refusedOpened(queues.refused, scope);

      const kept = yield* Effect.result(store.success.collections.pipe(Scope.provide(scope)));

      if (Result.isFailure(kept))
        yield* reported(LOCAL_DATABASE_REPORT.COLLECTIONS_FAILED, kept.failure);
      const keep = Result.isSuccess(kept) ? kept.success : undefined;

      if (keep !== undefined) {
        yield* Effect.forkIn(
          keep.retired.pipe(
            Effect.catch((failure) => reported(LOCAL_DATABASE_REPORT.RETIRE_FAILED, failure)),
          ),
          scope,
        );
      }

      opened = {
        rows,
        outbox: queues?.outbox,
        held: store.success.held,
        collections: keep === undefined ? undefined : { keep: keep.keep, scope },
        words: keep?.words ?? keptWordsInMemory(),
        scope,
      };

      if (queues === undefined) return [];

      const restored = yield* Effect.result(queues.outbox.restored);

      if (Result.isFailure(restored)) {
        yield* reported(LOCAL_DATABASE_REPORT.OUTBOX_UNREAD, restored.failure);

        return [];
      }

      return restored.success;
    });

  const forget = Effect.gen(function* () {
    yield* close;
    unopenedWords = keptWordsInMemory();
    const forgotten = account;
    account = undefined;

    if (forgotten === undefined) return;

    yield* backend
      .forget(forgotten)
      .pipe(Effect.catch((failure) => reported(LOCAL_DATABASE_REPORT.FORGET_FAILED, failure)));
  });

  const words = heardWords(() => opened?.words ?? unopenedWords);

  return { store, open, forget, keepsCollections, words, held } satisfies LocalCopy;
});
