import { AGENT_CALL_FAILURE, type InboxScopeKind } from "@repo/features/agent-view";
import { refusedFacts } from "@repo/features/failure-facts";
import {
  inboxInOrder,
  inboxOfLiveRows,
  type ScopeInboxLiveAnswer,
  type ScopeInboxLiveRows,
  TASK_INBOX_READ,
} from "@repo/features/inbox-live";
import {
  INBOX_BOUNDS,
  INBOX_STATUS,
  type InboxItem,
  inboxItemSchema,
} from "@repo/features/inbox-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { type EntityPool, ephemeral, type HeldRows, NOT_KEPT, type RowKind } from "@repo/sync";
import { Data, Effect, Equal, RcMap, Schema, type Scope, Stream, SubscriptionRef } from "effect";
import { type AppHolderInboxes, NO_HOLDER_INBOXES } from "./app-state.js";
import { type HeldKeeping, type HeldKeptStore, keptHeld } from "./held-kept.js";
import {
  INBOX_ITEM,
  type InboxChange,
  itemOf,
  type PlacedInboxItem,
  placedItem,
} from "./inbox-collections.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  firstRead,
  followTakingRows,
  LIVE_STATE,
  type LiveState,
  restarting,
  type SyncStanding,
  syncIdOf,
  type TxWait,
} from "./live-follow.js";

export class InboxScopeKey extends Data.Class<{
  readonly kind: InboxScopeKind;
  readonly id: string;
}> {}

const KEPT_INBOXES = 50;

interface LiveInbox {
  readonly items: readonly InboxItem[];
  readonly confirmed?: readonly InboxItem[];
  readonly laid: boolean;
}

type Standing =
  | {
      readonly kind: typeof LIVE_STATE.LIVE;
      readonly inbox: SubscriptionRef.SubscriptionRef<ScopeInboxState>;
    }
  | {
      readonly kind: typeof LIVE_STATE.REFUSED;
      readonly failure: AgentCallFailure;
      readonly forgets: boolean;
    };

type AgentCallFailure = typeof AGENT_CALL_FAILURE.NOT_FOUND | typeof AGENT_CALL_FAILURE.UNANSWERED;

type ScopeInboxState = LiveState<{ readonly inbox: LiveInbox }>;

interface SyncedInbox {
  readonly at: string;
  readonly items: readonly InboxItem[];
}

const syncedInboxSchema = Schema.Struct({
  at: Schema.String,
  items: Schema.Array(inboxItemSchema),
});

export interface ScopeInboxCursors {
  readonly synced: (userId: string, scope: InboxScopeKey) => SyncedInbox | undefined;
  readonly stand: (userId: string, scope: InboxScopeKey, synced: SyncedInbox | undefined) => void;
}

export function scopeInboxCursors(): ScopeInboxCursors {
  const byAccount = new Map<string, Map<InboxScopeKind, Map<string, SyncedInbox>>>();

  const scopesOf = (userId: string, kind: InboxScopeKind) => {
    const kinds = byAccount.get(userId) ?? new Map<InboxScopeKind, Map<string, SyncedInbox>>();
    byAccount.set(userId, kinds);
    const scopes = kinds.get(kind) ?? new Map<string, SyncedInbox>();
    kinds.set(kind, scopes);

    return scopes;
  };

  return {
    synced: (userId, scope) => byAccount.get(userId)?.get(scope.kind)?.get(scope.id),
    stand: (userId, scope, synced) => {
      const scopes = scopesOf(userId, scope.kind);
      scopes.delete(scope.id);

      if (synced === undefined) return;
      scopes.set(scope.id, synced);

      for (const id of [...scopes.keys()].slice(0, Math.max(0, scopes.size - KEPT_INBOXES))) {
        scopes.delete(id);
      }
    },
  };
}

export function keptScopeInboxes(
  store: HeldKeptStore | undefined,
  cursors: ScopeInboxCursors,
  accountId: () => string | undefined,
): HeldKeeping<InboxScopeKey, readonly InboxItem[]> {
  const kept = keptHeld(store, {
    read: "taskInbox",
    version: 1,
    entries: KEPT_INBOXES,
    keyOf: (scope: InboxScopeKey) => JSON.stringify([scope.kind, scope.id]),
    schema: syncedInboxSchema,
    keptOf: (synced: SyncedInbox) => synced,
    rowsOf: (synced): SyncedInbox => synced,
  });

  if ("ephemeral" in kept) return kept;

  return {
    loaded: (scope) =>
      Effect.gen(function* () {
        const userId = accountId();

        if (userId === undefined) return undefined;
        const standing = cursors.synced(userId, scope);

        if (standing !== undefined) return standing.items;
        const synced = yield* kept.loaded(scope);

        if (synced === undefined) return undefined;
        cursors.stand(userId, scope, synced);

        return synced.items;
      }),
    keep: (scope, items) =>
      Effect.suspend(() => {
        const userId = accountId();
        const synced = userId === undefined ? undefined : cursors.synced(userId, scope);

        return synced !== undefined && Equal.equals(synced.items, items)
          ? kept.keep(scope, synced)
          : Effect.void;
      }),
    forget: (scope) =>
      Effect.andThen(
        Effect.sync(() => {
          const userId = accountId();

          if (userId !== undefined) cursors.stand(userId, scope, undefined);
        }),
        kept.forget(scope),
      ),
  };
}

function joinedItems(
  held: ReadonlyMap<string, InboxItem>,
  moved: readonly InboxItem[],
  gone: readonly string[],
): Map<string, InboxItem> {
  const joined = new Map(held);

  for (const id of gone) joined.delete(id);

  for (const item of moved) joined.set(item.id, item);

  return joined;
}

function withinBound(held: Map<string, InboxItem>): Map<string, InboxItem> {
  const settled = inboxInOrder(
    [...held.values()].filter((item) => item.status !== INBOX_STATUS.OPEN),
  );

  for (const item of settled.slice(INBOX_BOUNDS.MAX_ITEMS_READ)) held.delete(item.id);

  return held;
}

interface ScopeSync {
  readonly standing: (
    rows: ScopeInboxLiveRows,
    stood: SyncStanding | undefined,
  ) => readonly InboxItem[];
  readonly synced: () => boolean;
}

function scopeSync(
  bySync: boolean,
  from: SyncedInbox | undefined,
  stand: (synced: SyncedInbox) => void,
): ScopeSync {
  let held = from === undefined ? undefined : new Map(from.items.map((item) => [item.id, item]));
  let synced = false;

  return {
    standing: (rows, stood) => {
      const answer = inboxOfLiveRows(rows);

      if (!bySync) return answer;
      synced = stood !== undefined;

      const joined =
        stood?.past !== undefined && held !== undefined
          ? joinedItems(held, answer, stood.gone)
          : new Map(answer.map((item) => [item.id, item]));

      held = withinBound(joined);
      const items = inboxInOrder([...held.values()]);

      if (stood !== undefined) stand({ at: stood.next, items });

      return items;
    },
    synced: () => synced,
  };
}

export interface ScopeInboxDependencies {
  readonly seal: (
    scope: InboxScopeKey,
    poll: boolean,
    userId: string,
    after?: string,
    sync?: string,
  ) => Effect.Effect<ScopeInboxLiveAnswer | { readonly failure: string }>;
  readonly accountId: () => string | undefined;
  readonly pool: EntityPool;
  readonly kind?: RowKind<PlacedInboxItem, InboxChange>;
  readonly cursors?: ScopeInboxCursors;
}

export type ScopeInboxes = RcMap.RcMap<InboxScopeKey, Standing>;

export function scopeInboxes(
  dependencies: ScopeInboxDependencies,
): Effect.Effect<ScopeInboxes, never, Scope.Scope> {
  return RcMap.make({
    lookup: (scope: InboxScopeKey) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();
        const cursors = dependencies.cursors;
        const bySync = userId !== undefined;
        const stood = bySync ? cursors?.synced(userId, scope) : undefined;
        const from = stood !== undefined && /^\d+$/.test(stood.at) ? stood : undefined;

        const sync = scopeSync(bySync, from, (synced) => {
          if (userId !== undefined) cursors?.stand(userId, scope, synced);
        });

        const seal = (poll: boolean, after?: string, sync?: string) =>
          userId === undefined
            ? Effect.succeed(LIVE_SIGNED_OUT)
            : dependencies.seal(scope, poll, userId, after, sync);

        const inbox = yield* SubscriptionRef.make<ScopeInboxState>({ kind: LIVE_STATE.WAITING });
        let wait: TxWait | undefined;
        let answered = false;
        let laid = false;
        let confirmed: readonly InboxItem[] | undefined;

        const drawn: Effect.Effect<void> = Effect.suspend(() =>
          answered
            ? SubscriptionRef.set(inbox, {
                kind: LIVE_STATE.STANDING,
                inbox: {
                  items: inboxInOrder(items.rows().map(itemOf)),
                  laid,
                  ...(confirmed === undefined ? undefined : { confirmed }),
                },
              })
            : Effect.void,
        );

        const items: HeldRows<PlacedInboxItem, InboxChange> = yield* dependencies.pool.stand(
          dependencies.kind ?? INBOX_ITEM,
          {
            kept: ephemeral(NOT_KEPT.HOLDER),
            redraw: () => drawn,
            confirmation: () => {
              const handed = wait;

              return handed === undefined ? undefined : (txid) => confirmWrite(handed, txid);
            },
          },
        );

        const placed = (each: readonly InboxItem[]) =>
          each.map((item) => placedItem(item, scope.id));

        if (from !== undefined) {
          yield* items.answer(placed(from.items), { at: BigInt(from.at) });
          answered = true;
          laid = true;
          yield* drawn;
        }

        const first = yield* firstRead(
          seal(false, undefined, bySync ? (from?.at ?? "") : undefined),
        );

        if ("failure" in first) {
          const failure =
            first.failure === AGENT_CALL_FAILURE.NOT_FOUND
              ? AGENT_CALL_FAILURE.NOT_FOUND
              : AGENT_CALL_FAILURE.UNANSWERED;

          const forgets = bySync && failure === AGENT_CALL_FAILURE.NOT_FOUND;

          if (forgets && userId !== undefined) cursors?.stand(userId, scope, undefined);

          return { kind: LIVE_STATE.REFUSED, failure, forgets } as const;
        }

        const taken = followTakingRows(
          {
            poll: (after, _cursor, past) =>
              seal(true, sync.synced() ? undefined : after, bySync ? past : undefined),
            onTxWait: (handed) => {
              wait = handed;
            },
          },
          first,
          TASK_INBOX_READ.rows,
          (rows, standing) => {
            const standingNow = sync.standing(rows, standing);
            const at = syncIdOf(standing);

            return Effect.andThen(
              items.answer(placed(standingNow), at === undefined ? undefined : { at }),
              Effect.suspend(() => {
                answered = true;
                laid = false;
                confirmed = standing === undefined ? undefined : standingNow;

                return drawn;
              }),
            );
          },
        );

        yield* Effect.forkScoped(
          taken.pipe(Effect.catch(() => SubscriptionRef.set(inbox, { kind: LIVE_STATE.BROKEN }))),
        );

        return { kind: LIVE_STATE.LIVE, inbox } as const;
      }),
  });
}

type Told = LiveInbox | { readonly failure: AgentCallFailure; readonly forgets: boolean };

function followInbox(
  inboxes: ScopeInboxes,
  scope: InboxScopeKey,
  tell: (inbox: Told) => Effect.Effect<void>,
): Effect.Effect<void> {
  const attempt: Effect.Effect<boolean> = Effect.scoped(
    Effect.gen(function* () {
      const standing = yield* RcMap.get(inboxes, scope);

      if (standing.kind === LIVE_STATE.REFUSED) {
        yield* tell({ failure: standing.failure, forgets: standing.forgets });

        return standing.failure === AGENT_CALL_FAILURE.NOT_FOUND;
      }

      yield* SubscriptionRef.changes(standing.inbox).pipe(
        Stream.takeWhile((state) => state.kind !== LIVE_STATE.BROKEN),
        Stream.filter((state) => state.kind === LIVE_STATE.STANDING),
        Stream.map((state) => state.inbox),
        Stream.changesWith(
          (one, other) => one.laid === other.laid && Equal.equals(one.items, other.items),
        ),
        Stream.runForEach(tell),
      );

      return false;
    }),
  );

  return restarting(
    Effect.flatMap(attempt, (ended) =>
      ended ? Effect.succeed(false) : Effect.as(RcMap.invalidate(inboxes, scope), true),
    ),
  );
}

export function holderInboxes(
  inboxes: ScopeInboxes,
  dependencies: {
    readonly gate: () => boolean;
    readonly tell: (held: AppHolderInboxes) => void;
    readonly kept: HeldKeeping<InboxScopeKey, readonly InboxItem[]>;
  },
): Effect.Effect<HeldSlice<InboxScopeKey>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.HOLDER_INBOX, InboxScopeKey>({
    kept: dependencies.kept,
    empty: NO_HOLDER_INBOXES,
    path: (scope) => [scope.kind, scope.id],
    gate: dependencies.gate,
    tell: dependencies.tell,
    follow: (scope, answers) =>
      followInbox(inboxes, scope, (told) =>
        Effect.sync(() => {
          if ("failure" in told) {
            if (told.forgets) answers.refused(refusedFacts(told.failure, undefined));
            else answers.unanswered();

            return;
          }

          const { items, confirmed } = told;

          if (told.laid) answers.redrawn(items);
          else answers.answered(items, confirmed === undefined ? undefined : () => confirmed);
        }),
      ),
  });
}
