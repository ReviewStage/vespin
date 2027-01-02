import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type {
  CollectionsStore,
  KeptAnswer,
  OpenReplica,
  PoolStore,
  ReplicaStorage,
  RowsStore,
} from "@repo/sync";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Result, Scope } from "effect";
import type { DraftStore } from "./description-drafts.js";
import type { HeldKeptStore } from "./held-kept.js";
import { INBOX_KEEPING, type InboxKeeping } from "./inbox-collections.js";
import { keptInMemoryCounted, keptOpenedCounted, keptOpenFailureOf } from "./kept-openings.js";
import { heardWords, type KeptWords, keptWordsInMemory, keptWordsOnceOpen } from "./kept-words.js";
import {
  type InboxThreadsPage,
  KEPT_KINDS,
  type KeptCollections,
  type KeptKinds,
  type KeptStoreSize,
  keepsInboxWords,
  type LocalDatabaseFailed,
} from "./local-database.js";
import type { LocalDrafts, LocalDraftsReadFailed } from "./local-drafts.js";

export type { LocalDrafts } from "./local-drafts.js";

const LOCAL_DATABASE_REPORT = {
  OPEN_FAILED: "host.localDatabase.openFailed",
  COLLECTIONS_FAILED: "host.localDatabase.collectionsFailed",
  RETIRE_FAILED: "host.localDatabase.retireFailed",
  SETTLE_FAILED: "host.localDatabase.settleFailed",
  SIZE_FAILED: "host.localDatabase.sizeFailed",
  DRAFTS_UNREAD: "host.localDatabase.draftsUnread",
  FORGET_FAILED: "host.localDatabase.forgetFailed",
} as const;

type LocalStoreFailure = LocalDatabaseFailed | LocalDraftsReadFailed;

export interface LocalStoreOpened extends OpenReplica<LocalStoreFailure> {
  readonly drafts: LocalDrafts | undefined;
  readonly held?: HeldKeptStore | undefined;
  readonly collections: Effect.Effect<
    KeptCollections | undefined,
    LocalDatabaseFailed,
    Scope.Scope
  >;
}

export const KEEPS_INBOX = {
  ALWAYS: "always",
  ONCE_OPENED: "once-opened",
  NEVER: "never",
} as const;

export type KeepsInbox = (typeof KEEPS_INBOX)[keyof typeof KEEPS_INBOX];

export function keepsInboxOf(kept: KeptKinds | undefined): KeepsInbox {
  if (kept === KEPT_KINDS.EVERY) return KEEPS_INBOX.ALWAYS;

  return kept !== undefined && keepsInboxWords(kept) ? KEEPS_INBOX.ONCE_OPENED : KEEPS_INBOX.NEVER;
}

export function inboxKeepingOf(keeps: KeepsInbox, opened: boolean): InboxKeeping {
  return keeps === KEEPS_INBOX.ALWAYS || (keeps === KEEPS_INBOX.ONCE_OPENED && opened)
    ? INBOX_KEEPING.LEAN
    : INBOX_KEEPING.WHOLE;
}

export interface LocalStoreBackendSeam extends ReplicaStorage<LocalStoreFailure> {
  readonly open: (
    accountId: string,
  ) => Effect.Effect<LocalStoreOpened, LocalDatabaseFailed, Scope.Scope>;
  readonly forget: (accountId: string) => Effect.Effect<void, LocalDatabaseFailed>;
  readonly keepsInbox: KeepsInbox;
  readonly keepsOnDisk: Effect.Effect<boolean>;
}

export class LocalStoreBackend extends Context.Service<LocalStoreBackend, LocalStoreBackendSeam>()(
  "@repo/host/LocalStoreBackend",
) {}

export interface LocalOpening {
  readonly drawn?: Effect.Effect<void>;
  readonly sized?: (size: KeptStoreSize) => Effect.Effect<void>;
  readonly warm?: Effect.Effect<void>;
}

interface Opened {
  readonly rows: RowsStore;
  readonly drafts: LocalDrafts | undefined;
  readonly held: HeldKeptStore | undefined;
  readonly collections: CollectionsStore | undefined;
  readonly words: KeptWords;
  readonly inboxThreads?: InboxThreadsPage | undefined;
  readonly settled: Effect.Effect<void>;
  readonly unparked: Effect.Effect<void>;
  readonly scope: Scope.Closeable;
}

function reported(kind: string, failure: LocalStoreFailure): Effect.Effect<void> {
  return reportUnexpected(
    kind,
    { failure: failure._tag, cause: failureKind(failure.cause) },
    failure.cause,
  );
}

const keptOpened = (
  collections: LocalStoreOpened["collections"],
  scope: Scope.Scope,
  drawn: Effect.Effect<void>,
  sized: (size: KeptStoreSize) => Effect.Effect<void>,
  settle: (keep: Pick<Opened, "collections" | "unparked" | "words" | "inboxThreads">) => void,
) =>
  Effect.gen(function* () {
    const kept = yield* Effect.result(collections.pipe(Scope.provide(scope)));

    if (Result.isFailure(kept)) {
      yield* keptInMemoryCounted(keptOpenFailureOf(kept.failure));

      return yield* reported(LOCAL_DATABASE_REPORT.COLLECTIONS_FAILED, kept.failure);
    }

    const keep = kept.success;

    if (keep === undefined) return;
    yield* keptOpenedCounted;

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

    settle({
      collections: {
        keep: keep.keep,
        rowsNow: keep.rowsNow,
        scope,
        heldRows: keep.heldRows,
      },
      unparked: keep.unparked ?? Effect.void,
      words: keep.words,
      inboxThreads: keep.inboxThreads,
    });
  });

export const localCopy = Effect.fn("host/localCopy")(function* (backend: LocalStoreBackendSeam) {
  const { keepsInbox, keepsOnDisk } = backend;
  let opened: Opened | undefined;
  let unopenedWords = keptWordsInMemory();
  let account: string | undefined;
  const openings = new Set<Fiber.Fiber<void>>();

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

  const store: PoolStore & { readonly forget: Effect.Effect<void> } = {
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
    { drawn = Effect.void, sized = () => Effect.void, warm = Effect.void }: LocalOpening = {},
  ) =>
    Effect.gen(function* () {
      if (opened !== undefined) return true;
      account = accountId;
      const scope = yield* Scope.make();

      const discarded = Effect.suspend(() =>
        opened?.scope === scope ? close : Scope.close(scope, Exit.void),
      );

      const opens = Effect.gen(function* () {
        const store = yield* Effect.result(backend.open(accountId).pipe(Scope.provide(scope)));

        if (Result.isFailure(store)) {
          yield* Scope.close(scope, Exit.void);
          yield* keptInMemoryCounted(keptOpenFailureOf(store.failure));
          yield* reported(LOCAL_DATABASE_REPORT.OPEN_FAILED, store.failure);

          return;
        }

        const { rows, drafts } = store.success;

        const settling = Deferred.makeUnsafe<void>();
        let wordsOpened: (words: KeptWords) => void = () => undefined;

        const wordsOpening = new Promise<KeptWords>((resolve) => {
          wordsOpened = resolve;
        });

        const standing: Opened = {
          rows,
          drafts,
          held: store.success.held,
          collections: undefined,
          words: keptWordsOnceOpen(() => wordsOpening),
          settled: Deferred.await(settling),
          unparked: Effect.void,
          scope,
        };

        opened = standing;

        yield* Effect.forkIn(
          keptOpened(store.success.collections, scope, drawn, sized, (keep) => {
            wordsOpened(keep.words);
            keep.words.movedWithRows?.(words.moved);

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

      if (Exit.isSuccess(exit)) return true;

      return Cause.hasInterruptsOnly(exit.cause) ? false : yield* Effect.failCause(exit.cause);
    });

  const words = heardWords(() => opened?.words ?? unopenedWords);

  return {
    store,
    open,
    keepsInbox,
    keepsOnDisk,
    words,
    inboxThreads: () => opened?.inboxThreads,
    held,
    drafts,
  };
});
