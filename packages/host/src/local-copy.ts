import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type {
  CollectionsStore,
  KeptAnswer,
  OpenReplica,
  OutboxStore,
  PoolStore,
  QueuedEntry,
  ReplicaStorage,
  RowsStore,
} from "@repo/sync";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Result, Scope, Stream } from "effect";
import type { DraftStore } from "./description-drafts.js";
import type { HeldKeptStore } from "./held-kept.js";
import { INBOX_KEEPING, INBOX_THREAD, type InboxKeeping } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import {
  type HeardWords,
  heardWords,
  type KeptWords,
  keptWordsInMemory,
  keptWordsOnceOpen,
} from "./kept-words.js";
import {
  KEEPS_EVERY_KIND,
  KEPT_KINDS,
  type KeepsKind,
  type KeptCollections,
  type KeptKinds,
  type KeptStoreSize,
  keepsKind,
  type LocalDatabaseFailed,
} from "./local-database.js";
import type {
  LocalDrafts,
  LocalOutbox,
  LocalQueueReadFailed,
  LocalRefused,
} from "./local-queues.js";

const LOCAL_DATABASE_REPORT = {
  OPEN_FAILED: "host.localDatabase.openFailed",
  COLLECTIONS_FAILED: "host.localDatabase.collectionsFailed",
  RETIRE_FAILED: "host.localDatabase.retireFailed",
  SETTLE_FAILED: "host.localDatabase.settleFailed",
  SIZE_FAILED: "host.localDatabase.sizeFailed",
  OUTBOX_UNREAD: "host.localDatabase.outboxUnread",
  DRAFTS_UNREAD: "host.localDatabase.draftsUnread",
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
  readonly drafts: LocalDrafts;
}

type LocalStoreFailure = LocalDatabaseFailed | LocalQueueReadFailed;

export interface LocalStoreOpened extends OpenReplica<LocalStoreFailure> {
  readonly queues: LocalQueues | undefined;
  readonly held?: HeldKeptStore | undefined;
  readonly collections: Effect.Effect<
    KeptCollections | undefined,
    LocalDatabaseFailed,
    Scope.Scope
  >;
}

export const KEEPS_INBOX = {
  ALWAYS: "always",
  ON_SWITCH: "on-switch",
  NEVER: "never",
} as const;

export type KeepsInbox = (typeof KEEPS_INBOX)[keyof typeof KEEPS_INBOX];

const INBOX_KINDS = [INBOX_THREAD, INBOX_MESSAGE];

export function keepsInboxOf(kept: KeptKinds | undefined): KeepsInbox {
  if (kept === KEPT_KINDS.EVERY) return KEEPS_INBOX.ALWAYS;

  return kept !== undefined &&
    INBOX_KINDS.every((kind) => kind.stored !== undefined && keepsKind(kept, kind.stored))
    ? KEEPS_INBOX.ON_SWITCH
    : KEEPS_INBOX.NEVER;
}

export function inboxKeepingOf(keeps: KeepsInbox, switchedOn: boolean): InboxKeeping {
  return keeps === KEEPS_INBOX.ALWAYS || (keeps === KEEPS_INBOX.ON_SWITCH && switchedOn)
    ? INBOX_KEEPING.LEAN
    : INBOX_KEEPING.WHOLE;
}

export interface LocalStoreBackendSeam extends ReplicaStorage<LocalStoreFailure> {
  readonly open: (
    accountId: string,
    keeps: KeepsKind,
  ) => Effect.Effect<LocalStoreOpened, LocalDatabaseFailed, Scope.Scope>;
  readonly forget: (accountId: string) => Effect.Effect<void, LocalDatabaseFailed>;
  readonly keepsInbox: KeepsInbox;
}

export class LocalStoreBackend extends Context.Service<LocalStoreBackend, LocalStoreBackendSeam>()(
  "@repo/host/LocalStoreBackend",
) {}

export interface LocalOpening {
  readonly drawn?: Effect.Effect<void>;
  readonly sized?: (size: KeptStoreSize) => Effect.Effect<void>;
  readonly warm?: Effect.Effect<void>;
  readonly keeps?: KeepsKind;
}

interface LocalCopy {
  readonly store: PoolStore & { readonly forget: Effect.Effect<void> };
  readonly open: (
    accountId: string,
    refused: RefusedMessages,
    opening?: LocalOpening,
  ) => Effect.Effect<readonly QueuedEntry[] | undefined>;
  readonly keepsInbox: KeepsInbox;
  readonly words: HeardWords;
  readonly held: HeldKeptStore;
  readonly drafts: DraftStore;
}

interface Opened {
  readonly rows: RowsStore;
  readonly outbox: OutboxStore | undefined;
  readonly drafts: LocalDrafts | undefined;
  readonly held: HeldKeptStore | undefined;
  readonly collections: CollectionsStore | undefined;
  readonly words: KeptWords;
  readonly settled: Effect.Effect<void>;
  readonly unparked: Effect.Effect<void>;
  readonly scope: Scope.Closeable;
}

function reported(kind: string, failure: LocalStoreFailure): Effect.Effect<void> {
  return reportUnexpected(kind, { failure: failure._tag, cause: failureKind(failure.cause) });
}

const keptOpened = (
  collections: LocalStoreOpened["collections"],
  scope: Scope.Scope,
  drawn: Effect.Effect<void>,
  sized: (size: KeptStoreSize) => Effect.Effect<void>,
  settle: (keep: Pick<Opened, "collections" | "unparked">, words: KeptWords) => void,
) =>
  Effect.gen(function* () {
    const kept = yield* Effect.result(collections.pipe(Scope.provide(scope)));

    if (Result.isFailure(kept)) {
      return yield* reported(LOCAL_DATABASE_REPORT.COLLECTIONS_FAILED, kept.failure);
    }

    const keep = kept.success;

    if (keep === undefined) return;

    yield* Effect.forkIn(
      drawn.pipe(
        Effect.andThen(
          keep.retired.pipe(
            Effect.catch((failure) => reported(LOCAL_DATABASE_REPORT.RETIRE_FAILED, failure)),
          ),
        ),
        Effect.andThen(
          keep.settled.pipe(
            Effect.catch((failure) => reported(LOCAL_DATABASE_REPORT.SETTLE_FAILED, failure)),
          ),
        ),
        Effect.andThen(
          keep.sized === undefined
            ? Effect.void
            : keep.sized.pipe(
                Effect.flatMap(sized),
                Effect.catch((failure) => reported(LOCAL_DATABASE_REPORT.SIZE_FAILED, failure)),
              ),
        ),
      ),
      scope,
    );

    settle(
      {
        collections: { keep: keep.keep, scope, heldRows: keep.heldRows },
        unparked: keep.unparked ?? Effect.void,
      },
      keep.words,
    );
  });

export const queuedWritesKept = (
  backend: LocalStoreBackendSeam,
  accountId: string,
): Effect.Effect<number | undefined> =>
  Effect.scoped(
    Effect.flatMap(
      backend.open(accountId, KEEPS_EVERY_KIND),
      ({ queues }) => queues?.outbox.restored ?? Effect.succeed([]),
    ),
  ).pipe(
    Effect.map((queued) => queued.length),
    Effect.catch((failure) =>
      Effect.as(reported(LOCAL_DATABASE_REPORT.OUTBOX_UNREAD, failure), undefined),
    ),
  );

export const localCopy = Effect.fn("host/localCopy")(function* (backend: LocalStoreBackendSeam) {
  const { keepsInbox } = backend;
  let opened: Opened | undefined;
  let unopenedWords = keptWordsInMemory();
  let account: string | undefined;
  const openings = new Set<Fiber.Fiber<readonly QueuedEntry[]>>();

  const openingStopped = Effect.suspend(() => {
    const running = [...openings];
    openings.clear();

    return Fiber.interruptAll(running);
  });

  const close = Effect.suspend(() => {
    const standing = opened;
    opened = undefined;

    return standing === undefined
      ? Effect.void
      : Effect.andThen(standing.unparked, Scope.close(standing.scope, Exit.void));
  });

  yield* Effect.addFinalizer(() => close);

  const forget = Effect.gen(function* () {
    yield* openingStopped;
    yield* close;
    unopenedWords = keptWordsInMemory();
    const forgotten = account;
    account = undefined;

    if (forgotten === undefined) return;

    yield* backend
      .forget(forgotten)
      .pipe(Effect.catch((failure) => reported(LOCAL_DATABASE_REPORT.FORGET_FAILED, failure)));
  });

  const store: LocalCopy["store"] = {
    outbox: {
      added: (entry: QueuedEntry) => opened?.outbox?.added(entry) ?? Effect.void,
      removed: (entry: QueuedEntry) => opened?.outbox?.removed(entry) ?? Effect.void,
      replaced: (entry: QueuedEntry) => opened?.outbox?.replaced(entry) ?? Effect.void,
    },
    rows: {
      answered: (answer: KeptAnswer) => opened?.rows.answered(answer) ?? Effect.void,
      loaded: (name) => opened?.rows.loaded(name) ?? Effect.undefined,
      held: (name) => opened?.rows.held?.(name) ?? Effect.undefined,
      keyed: (name, keys) => opened?.rows.keyed?.(name, keys) ?? Effect.undefined,
    },
    collections: () => opened?.collections,
    settled: Effect.suspend(() => opened?.settled ?? Effect.void),
    forget,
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

  const drafts: DraftStore = {
    kept: (draft) => opened?.drafts?.kept(draft.id, JSON.stringify(draft)) ?? Effect.succeed(true),
    settled: (taskId) => opened?.drafts?.settled(taskId) ?? Effect.succeed(true),
    restored: Effect.suspend(() => {
      const stored = opened?.drafts;

      if (stored === undefined) return Effect.succeed([]);

      return Effect.catch(stored.restored, (failure) =>
        Effect.as(reported(LOCAL_DATABASE_REPORT.DRAFTS_UNREAD, failure), []),
      );
    }),
  };

  const open = (
    accountId: string,
    refused: RefusedMessages,
    {
      drawn = Effect.void,
      sized = () => Effect.void,
      warm = Effect.void,
      keeps = KEEPS_EVERY_KIND,
    }: LocalOpening = {},
  ) =>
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

      const discarded = Effect.suspend(() =>
        opened?.scope === scope ? close : Scope.close(scope, Exit.void),
      );

      const opens = Effect.gen(function* () {
        const store = yield* Effect.result(
          backend.open(accountId, keeps).pipe(Scope.provide(scope)),
        );

        if (Result.isFailure(store)) {
          yield* Scope.close(scope, Exit.void);
          yield* reported(LOCAL_DATABASE_REPORT.OPEN_FAILED, store.failure);

          return [];
        }

        const { rows } = store.success;

        const { queues } = store.success;

        if (queues !== undefined) yield* refusedOpened(queues.refused, scope);

        const settling = Deferred.makeUnsafe<void>();
        let wordsOpened: (words: KeptWords) => void = () => undefined;

        const wordsOpening = new Promise<KeptWords>((resolve) => {
          wordsOpened = resolve;
        });

        const standing: Opened = {
          rows,
          outbox: queues?.outbox,
          drafts: queues?.drafts,
          held: store.success.held,
          collections: undefined,
          words: keptWordsOnceOpen(wordsOpening),
          settled: Deferred.await(settling),
          unparked: Effect.void,
          scope,
        };

        opened = standing;

        yield* Effect.forkIn(
          keptOpened(store.success.collections, scope, drawn, sized, (keep, words) => {
            wordsOpened(words);

            if (opened === standing) opened = { ...standing, ...keep };
          }).pipe(
            Effect.onExit(() =>
              Effect.andThen(
                Effect.sync(() => wordsOpened(keptWordsInMemory())),
                Deferred.done(settling, Exit.void),
              ),
            ),
          ),
          scope,
        );
        yield* Effect.forkIn(warm, scope);

        if (queues === undefined) return [];

        const restored = yield* Effect.result(queues.outbox.restored);

        if (Result.isFailure(restored)) {
          yield* reported(LOCAL_DATABASE_REPORT.OUTBOX_UNREAD, restored.failure);

          return [];
        }

        return restored.success;
      });

      const running = yield* Effect.forkChild(
        Effect.onExit(opens, (exit) => (Exit.isSuccess(exit) ? Effect.void : discarded)),
        {
          startImmediately: true,
        },
      );

      openings.add(running);

      const exit = yield* Fiber.await(running).pipe(
        Effect.onInterrupt(() => Fiber.interrupt(running)),
        Effect.ensuring(
          Effect.sync(() => {
            openings.delete(running);
          }),
        ),
      );

      if (Exit.isSuccess(exit)) return exit.value;

      return Cause.hasInterruptsOnly(exit.cause) ? undefined : yield* exit;
    });

  const words = heardWords(() => opened?.words ?? unopenedWords);

  return {
    store,
    open,
    keepsInbox,
    words,
    held,
    drafts,
  } satisfies LocalCopy;
});
