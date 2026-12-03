/**
 * local-copy.ts -- the signed-in account's local store as the sync engine's store: opened at sign-in on the platform's backend, written as the pool answers and its writes wait, read back as each kept read first stands and as its waiting writes and refused agent messages are laid over the pool, and deleted at sign-out.
 *
 * The pool is handed one store for its life (`PoolOptions.store`), which
 * forwards to the store open now and does nothing while none is, so a
 * sign-in opens it without rebuilding the pool. The store stands on a
 * backend (`LocalStoreBackendSeam`): the account's SQLite database on the Mac
 * and the iPhone (`local-sqlite.ts`), whose kept reads' answers go to
 * `localRows`, its waiting writes to `localOutbox`, and the agent messages
 * the service refused to `localRefused`, each move written whole; and the
 * browser's IndexedDB in a tab (`apps/web`), whose queues only the tab that
 * writes the store keeps, so every other tab's waiting writes and refused
 * messages stay in memory for its life, as they did before it kept any
 * store. A tab keeps them only behind an experiment
 * (`queuesKeptBehindExperiment`): the host hands its open a gate, and while
 * it is shut nothing new is kept (`queuesKeptWhen`).
 *
 * Each kept read draws from it as it first stands (`loaded`), before the
 * service answers, as Linear's local bootstrap does, and its follow reads
 * past the cursor it kept; a read stood while none is open loads nothing.
 *
 * The outbox, where the backend keeps one, is the only place waiting writes
 * are kept: an open answers them oldest first, for the caller to lay back
 * over the pool (`requeue`) before any read draws. A store that will not
 * open leaves it doing nothing for that sign-in, which runs in memory, and
 * the failure is reported to Sentry by its tag and its cause's kind, never
 * by a row or a path, which is what the release's gate reads.
 *
 * The `refused` table is likewise the only place the agent messages the
 * service refused are kept: an open lays back what it holds, and keeps them
 * as they move. Where the store will not open, its table will not read, or
 * its backend keeps no queues, none are laid back and they are kept in
 * memory for that launch alone, as the waiting writes are.
 *
 * The held reads' last answers (`held-kept.ts`) are kept beside them where
 * the backend keeps them, so a launch draws a Manager's chat a window opened
 * before the service answers. A browser tab's backend keeps them too, but
 * says they are drawn only behind an experiment (`heldDrawnBehindExperiment`),
 * which the host reads as each is loaded.
 *
 * The words the kept Inbox messages say (`kept-words.ts`) stand beside the
 * kept collections, opened with them (`LocalStoreOpened.collections`), and
 * are kept in memory while no store is open, or where its backend keeps
 * none, as a sign-out lets them go.
 */

import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type {
  CollectionsStore,
  KeptAnswer,
  OutboxStore,
  PoolStore,
  QueuedEntry,
  RowsStore,
} from "@repo/sync";
import { Context, Effect, Exit, Option, Result, Schema, Scope, Stream } from "effect";
import type { HeldKeptStore } from "./held-kept.js";
import { type HeardWords, heardWords, type KeptWords, keptWordsInMemory } from "./kept-words.js";
import type { KeptCollections, LocalDatabaseFailed } from "./local-database.js";
import type { LocalOutbox, LocalQueueReadFailed, LocalRefused } from "./local-queues.js";

/** What Sentry is told of a local database that would not open, read a queue back, or be deleted. */
const LOCAL_DATABASE_REPORT = {
  OPEN_FAILED: "host.localDatabase.openFailed",
  COLLECTIONS_FAILED: "host.localDatabase.collectionsFailed",
  RETIRE_FAILED: "host.localDatabase.retireFailed",
  OUTBOX_UNREAD: "host.localDatabase.outboxUnread",
  REFUSED_UNREAD: "host.localDatabase.refusedUnread",
  FORGET_FAILED: "host.localDatabase.forgetFailed",
} as const;

/** The agent messages the service refused, as the agents' composer hands them out (`compose-agents.ts`). */
export interface RefusedMessages {
  /** The signed-in account's, whole. */
  readonly kept: () => readonly unknown[];
  /** Each moving of them. */
  readonly moves: Stream.Stream<void>;
  /** `account`'s, as they were kept, laid back. */
  readonly restored: (account: string, kept: readonly unknown[]) => Effect.Effect<void>;
}

/** The account's two durable queues, where its backend keeps them. */
export interface LocalQueues {
  readonly outbox: LocalOutbox;
  readonly refused: LocalRefused;
}

/** One account's store as its backend opened it, for as long as the scope it opened in stands. */
export interface LocalStoreOpened {
  /** The pool's kept reads. */
  readonly rows: RowsStore;
  /** The waiting writes and refused messages; none where the backend keeps them in memory, as a browser tab that does not write the store does. */
  readonly queues: LocalQueues | undefined;
  /** The held reads' last answers; none where the backend keeps none. */
  readonly held?: HeldKeptStore | undefined;
  /** Opens the database of collections kept on disk whole beside it, with the words their Inbox messages say, in the caller's scope; none where the platform keeps every kind in memory. */
  readonly collections: Effect.Effect<
    KeptCollections | undefined,
    LocalDatabaseFailed,
    Scope.Scope
  >;
}

/** Where the platform keeps the account's store: opened per account for as long as the caller's scope stands, and deleted at its sign-out. */
export interface LocalStoreBackendSeam {
  /** Opens `accountId`'s store, creating it where it stands not, or fails so the caller runs in memory. */
  readonly open: (
    accountId: string,
  ) => Effect.Effect<LocalStoreOpened, LocalDatabaseFailed, Scope.Scope>;
  /** Deletes `accountId`'s store, as a sign-out does; one that stands not is already forgotten. */
  readonly forget: (accountId: string) => Effect.Effect<void, LocalDatabaseFailed>;
  /** Whether the platform keeps collections on disk beside the store (`LocalDatabaseDriverSeam.collections`), as the iPhone does, which keeps the Inbox kind there. */
  readonly keepsCollections: boolean;
  /** Whether the held reads' kept answers are drawn only where Instant surfaces is on in a workspace of the account, as the browser tab's are while that experiment runs; none draws them always, as the Mac and the iPhone do. */
  readonly heldDrawnBehindExperiment?: boolean | undefined;
  /** Whether a new waiting write or refused message is kept only where Instant surfaces is on in a workspace of the account (`queuesKeptWhen`), as the browser tab's are while that experiment runs; none keeps them always, as the Mac and the iPhone do. */
  readonly queuesKeptBehindExperiment?: boolean | undefined;
}

/**
 * The store a platform keeps other than over the SQLite driver
 * (`LocalDatabaseDriver`): the browser tab's IndexedDB. A host given
 * neither keeps no store and runs in memory.
 */
export class LocalStoreBackend extends Context.Service<LocalStoreBackend, LocalStoreBackendSeam>()(
  "@repo/host/LocalStoreBackend",
) {}

/** The account's store, from its sign-in until its sign-out. */
export interface LocalCopy {
  /** The pool's store for its life: the store open now, or nothing while none is. */
  readonly store: PoolStore;
  /**
   * Opens `accountId`'s store where none stands, its refused messages
   * laid back from it and kept as they move, and answers its waiting
   * writes, oldest first, where its backend keeps them; a failure is
   * reported, leaves none open, and answers none. One standing already
   * answers none, since its writes were laid back as it opened.
   */
  readonly open: (
    accountId: string,
    refused: RefusedMessages,
  ) => Effect.Effect<readonly QueuedEntry[]>;
  /** Closes the store and deletes the one of the account it was last opened for, as a sign-out does. */
  readonly forget: Effect.Effect<void>;
  /** Whether the platform keeps collections on disk beside the store (`LocalStoreBackendSeam.keepsCollections`). */
  readonly keepsCollections: boolean;
  /** The words the kept Inbox messages say, as the follow writes them and a search reads them: the open store's, or held in memory while none stands, each write heard once it lands. */
  readonly words: HeardWords;
  /** The held reads' last answers: the open store's, or none kept and none read while none stands or its backend keeps none. */
  readonly held: HeldKeptStore;
}

/** The stores over one open store, and the scope it closes with. */
interface Opened {
  readonly rows: RowsStore;
  readonly outbox: OutboxStore | undefined;
  readonly held: HeldKeptStore | undefined;
  /** The database the stored kinds' collections are kept in beside it, where the platform keeps one and it opened. */
  readonly collections: CollectionsStore | undefined;
  /** The words beside those collections, or held in memory where none opened. */
  readonly words: KeptWords;
  readonly scope: Scope.Closeable;
}

/** Reports `failure` by its tag and its cause's kind alone. */
function reported(
  kind: string,
  failure: LocalDatabaseFailed | LocalQueueReadFailed,
): Effect.Effect<void> {
  return reportUnexpected(kind, { failure: failure._tag, cause: failureKind(failure.cause) });
}

/**
 * A refused message's client key, the one it was sent under, which stays as
 * long as it stands however its refusal moves: at its top for an agent's
 * (`agent-queue-writes.ts`), under `managerChat` for a Manager chat's
 * (`manager-chat-follow.ts`); none for one of another shape.
 */
const decodeRefusedKey = Schema.decodeUnknownOption(
  Schema.Union([
    Schema.Struct({ clientKey: Schema.String }),
    Schema.Struct({ managerChat: Schema.Struct({ clientKey: Schema.String }) }),
  ]),
);

/** `entries` by their client keys, in order, each without one left out. */
function refusedByKey(entries: readonly unknown[]): Map<string, unknown> {
  return new Map(
    entries.flatMap((entry) =>
      Option.match(decodeRefusedKey(entry), {
        onNone: () => [],
        onSome: (key) => [["clientKey" in key ? key.clientKey : key.managerChat.clientKey, entry]],
      }),
    ),
  );
}

/**
 * `queues` keeping nothing new while `on` says not, as a browser tab's are
 * while Instant surfaces runs as an experiment: a write that may wait, and a
 * message the service refused, are then held in memory alone, as they were
 * before the tab kept any. Note that a write standing down, and a refused
 * message let go, leave the store whether or not it is on, so one kept
 * while it was on is never laid back once it is gone, and that what an open
 * lays back is read before any workspace is drawn, so it is what was kept
 * while it was on. While it is off, a refused message the store holds
 * already, told by its client key, is kept as it now stands, since its
 * refusal moves under the same key as it is sent again or rewound.
 */
function queuesKeptWhen({ outbox, refused }: LocalQueues, on: () => boolean): LocalQueues {
  /** The client keys of the refused messages the store holds, as they were last read or kept. */
  let refusedStored = new Set<string>();

  return {
    outbox: {
      added: (entry) => Effect.suspend(() => (on() ? outbox.added(entry) : Effect.void)),
      removed: outbox.removed,
      restored: outbox.restored,
    },
    refused: {
      keep: (entries) =>
        Effect.suspend(() => {
          const stored = refusedStored;

          const kept = on()
            ? entries
            : [...refusedByKey(entries)].flatMap(([key, entry]) =>
                stored.has(key) ? [entry] : [],
              );

          refusedStored = new Set(refusedByKey(kept).keys());

          return refused.keep(kept);
        }),
      kept: Effect.tap(refused.kept, (entries) =>
        Effect.sync(() => {
          refusedStored = new Set(refusedByKey(entries).keys());
        }),
      ),
    },
  };
}

/**
 * The local copy on `backend`, for as long as the caller's scope stands,
 * which closes a store still open; where `queuesOn` is handed, the queues it
 * opens keep nothing new while it says not (`queuesKeptWhen`).
 */
export const localCopy = Effect.fn("host/localCopy")(function* (
  backend: LocalStoreBackendSeam,
  queuesOn?: () => boolean,
) {
  const { keepsCollections } = backend;
  let opened: Opened | undefined;
  /** The words kept while no store is open, which a sign-out lets go. */
  let unopenedWords = keptWordsInMemory();
  /** The account the last open was for, whose store a sign-out deletes even where it would not open. */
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
    // Note that the backend's own `stored` is forwarded, so a nested keep reads past the draw gate without noting a load (`keptNested`).
    stored: (name) => {
      const held = opened?.held;

      if (held === undefined) return Effect.undefined;

      return (held.stored ?? held.loaded)(name);
    },
  };

  const open = (accountId: string, refused: RefusedMessages) =>
    Effect.gen(function* () {
      /** The refused messages laid back from the table, and kept as they move. Note that a table that will not read is left as it stands. */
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

      const queues =
        store.success.queues === undefined || queuesOn === undefined
          ? store.success.queues
          : queuesKeptWhen(store.success.queues, queuesOn);

      if (queues !== undefined) yield* refusedOpened(queues.refused, scope);

      // Note that a database of kept collections that will not open leaves each stored kind in memory for that sign-in, as it is where the platform keeps none.
      const kept = yield* Effect.result(store.success.collections.pipe(Scope.provide(scope)));

      if (Result.isFailure(kept))
        yield* reported(LOCAL_DATABASE_REPORT.COLLECTIONS_FAILED, kept.failure);
      const keep = Result.isSuccess(kept) ? kept.success : undefined;

      // Note that the retired kinds' collections are dropped beside the open rather than before it, so a launch's reads never wait on them.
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

      // Note that an outbox that will not read back leaves its writes on disk for the next launch.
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
