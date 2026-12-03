import { AGENT_CALL_FAILURE, type InboxScopeKind } from "@repo/features/agent-view";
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
import {
  type HeldKeeping,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  turningOf,
} from "./held-kept.js";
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
  followTakingRows,
  LIVE_STATE,
  type LiveState,
  restarting,
  type SyncStanding,
  syncIdOf,
  type TxWait,
} from "./live-follow.js";

/**
 * scope-inbox-follow.ts -- a plan's inbox followed for main over the service's held poll while a window holds it, and told whole on the app state as it changes.
 *
 * The host follows the scope's live read (`live-follow.ts`) the first time
 * the scope is held, stands its items in the sync engine's pool
 * (`inbox-collections.ts`'s `INBOX_ITEM`), which every inbox write is drawn
 * over, takes each answer's rows as its poll answers, and tells the items
 * as they stand after each answer and each write drawn over them. One the account does
 * not reach is not found, as the held read said. A window holds the scopes
 * it chose (`holderInboxes`, on `live-collection.ts`'s `heldSlice`), and
 * the host keeps the few let go latest followed, so a window stepping back
 * to one draws it from where it stands; every held scope is told whole on
 * the one slice the windows draw (`LIVE_READ.HOLDER_INBOX`).
 *
 * Behind Instant surfaces, in the task's workspace (`bySync`), a follow
 * reads by sync id, as the account's feed does: past the id its items last
 * stood at, only the items that moved, each laid over those held by id and
 * those gone let go, and whole only where the service says the id is too
 * far behind. Where its items stood (`ScopeInboxCursors`) outlives a follow
 * that dropped, so the next reads on from it, and is kept with them across
 * a launch (`keptScopeInboxes`), so a window draws the kept items at once
 * and the first read asks only past their id. Its items are held to the
 * read's own bound, every open one and the latest settled, as a whole
 * answer carries them.
 */

/** Which inbox: one plan's, by its id. */
export class InboxScopeKey extends Data.Class<{
  readonly kind: InboxScopeKind;
  readonly id: string;
}> {}

/** How many tasks' inboxes the account keeps across a launch, and holds where their items last stood this session, the latest followed first. */
const KEPT_INBOXES = 50;

/** Where a scope's items stand as the follow last delivered them, a standing write's among them; the service's alone, where they stand at a sync id; and whether they were laid from where they last stood, a launch's or a follow's, before this follow's read answered. */
interface LiveInbox {
  readonly items: readonly InboxItem[];
  readonly confirmed?: readonly InboxItem[];
  readonly laid: boolean;
}

/** What a scope's read is answered from. */
type Standing =
  | {
      readonly kind: typeof LIVE_STATE.LIVE;
      readonly inbox: SubscriptionRef.SubscriptionRef<ScopeInboxState>;
    }
  | {
      readonly kind: typeof LIVE_STATE.REFUSED;
      readonly failure: AgentCallFailure;
      /** Whether its kept items are let go, as a follow by sync id not found asks. */
      readonly forgets: boolean;
    };

/** Why a scope's read is refused: not found, or unanswered. */
type AgentCallFailure = typeof AGENT_CALL_FAILURE.NOT_FOUND | typeof AGENT_CALL_FAILURE.UNANSWERED;

/** A follow before its first rows, with them, or stopped for good. */
type ScopeInboxState = LiveState<{ readonly inbox: LiveInbox }>;

/** A scope's items as the service answered them by sync id, and the id they stand at. */
interface SyncedInbox {
  readonly at: string;
  readonly items: readonly InboxItem[];
}

const syncedInboxSchema = Schema.Struct({
  at: Schema.String,
  items: Schema.Array(inboxItemSchema),
});

/**
 * Where each scope's items last stood by sync id, the account's alone: as a
 * launch kept them, or as a follow last answered them, which the scope's
 * next follow reads past and a keep writes beside its items. It holds the
 * latest `KEPT_INBOXES` scopes of each account.
 */
export interface ScopeInboxCursors {
  readonly synced: (userId: string, scope: InboxScopeKey) => SyncedInbox | undefined;
  /** Stands `synced` as where the scope's items stand now, or lets go of where they stood. */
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
    // Note that a scope stood again moves to the newest, so the scopes let go are those followed longest ago.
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

/**
 * Each task's inbox kept in `store` across a launch with the sync id its
 * items stand at, the latest `KEPT_INBOXES` tasks of the account: kept only
 * where the items a window was told are those a follow by sync id last
 * answered (`cursors`), so a launch never reads past an id its items do not
 * stand at; and laid back as where the scope's items stand, which its next
 * follow reads past, unless a follow this session already stands on.
 */
export function keptScopeInboxes(
  store: HeldKeptStore,
  cursors: ScopeInboxCursors,
  accountId: () => string | undefined,
): HeldKept<InboxScopeKey, readonly InboxItem[]> {
  const kept = keptHeld(store, {
    read: "taskInbox",
    version: 1,
    entries: KEPT_INBOXES,
    keyOf: (scope: InboxScopeKey) => JSON.stringify([scope.kind, scope.id]),
    schema: syncedInboxSchema,
    keptOf: (synced: SyncedInbox) => synced,
    rowsOf: (synced): SyncedInbox => synced,
  });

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
    ...turningOf(kept),
  };
}

/** `held` with what moved past its sync id laid over it: the items gone let go, then each item answered in the place of the one of its id. */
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

/** `held` cut to the read's bound, as a whole answer carries a scope: every open item, and the latest `MAX_ITEMS_READ` settled. */
function withinBound(held: Map<string, InboxItem>): Map<string, InboxItem> {
  const settled = inboxInOrder(
    [...held.values()].filter((item) => item.status !== INBOX_STATUS.OPEN),
  );

  for (const item of settled.slice(INBOX_BOUNDS.MAX_ITEMS_READ)) held.delete(item.id);

  return held;
}

/** What a follow holds of its scope's items as answers land: none of it where the follow reads whole, and by sync id what each answer leaves standing. */
interface ScopeSync {
  /** The items an answer leaves standing: those it carries, or, past the sync id, those it carries laid over the items held, within the read's bound. */
  readonly standing: (
    rows: ScopeInboxLiveRows,
    stood: SyncStanding | undefined,
  ) => readonly InboxItem[];
  /** Whether the last answer stood by sync id; one that did not, as a service from before the read answered by one does, is polled past its digest. */
  readonly synced: () => boolean;
}

/** A follow's hold of its items by sync id from `from`, where its items last stood, each answer's items stood by `stand` where it stands at an id; one that reads whole (`bySync` false) holds none. */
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
  /** The scope's read for the account named, its rows inline, held past `after` where it names one, or, where `sync` is named, read by sync id past it, whole where it is empty; not found, signed out, or a failure where the service answered none. */
  readonly seal: (
    scope: InboxScopeKey,
    poll: boolean,
    userId: string,
    after?: string,
    sync?: string,
  ) => Effect.Effect<ScopeInboxLiveAnswer | { readonly failure: string }>;
  /** The account signed in now, which a follow is read for from its first read on; none where nobody is. */
  readonly accountId: () => string | undefined;
  /** The sync engine's pool, which each scope's items stand in while it is followed. */
  readonly pool: EntityPool;
  /** The kind a scope's items stand on: the Inbox's own (`INBOX_ITEM`) unless said otherwise, which a test may name otherwise. */
  readonly kind?: RowKind<PlacedInboxItem, InboxChange>;
  /** Whether a follow of the scope started now reads by sync id, each answer past the last only what moved (Instant surfaces in its task's workspace); read whole each time it moves otherwise. */
  readonly bySync?: (scope: InboxScopeKey) => boolean;
  /** Where each scope's items last stood by sync id, which a follow by sync id reads on from and stands as it answers; none holds nothing past a follow. */
  readonly cursors?: ScopeInboxCursors;
}

/** The follows the windows' reads share, each held while read and a while after. */
export type ScopeInboxes = RcMap.RcMap<InboxScopeKey, Standing>;

/**
 * The map a composer holds for as long as it stands. Note that a scope's
 * follow goes with its last reader, since what keeps one standing for a
 * window coming back is the held lifetime (`holderInboxes`). A follow by
 * sync id lays the items where they last stood before its first read, so a
 * write drawn meanwhile draws over them, and reads past their id.
 */
export function scopeInboxes(
  dependencies: ScopeInboxDependencies,
): Effect.Effect<ScopeInboxes, never, Scope.Scope> {
  return RcMap.make({
    lookup: (scope: InboxScopeKey) =>
      Effect.gen(function* () {
        // The account the follow starts for, which every renewal and poll names, so one under another's session is refused as signed out.
        const userId = dependencies.accountId();
        const cursors = dependencies.cursors;
        const bySync = userId !== undefined && dependencies.bySync?.(scope) === true;
        // Note that items whose sync id spells no id, as a kept copy written wrong would, are read whole rather than past it.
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

        // Note that nothing is told before the read first answers, or the items laid from where they last stood, since a write drawn on no items shows nothing of the scope.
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

        const first = yield* seal(false, undefined, bySync ? (from?.at ?? "") : undefined);

        if ("failure" in first) {
          const failure =
            first.failure === AGENT_CALL_FAILURE.NOT_FOUND
              ? AGENT_CALL_FAILURE.NOT_FOUND
              : AGENT_CALL_FAILURE.UNANSWERED;

          // Note that a scope a follow by sync id finds no longer reached lets go of where its items stood, so no later follow reads on from what the reader may not read.
          const forgets = bySync && failure === AGENT_CALL_FAILURE.NOT_FOUND;

          if (forgets && userId !== undefined) cursors?.stand(userId, scope, undefined);

          return { kind: LIVE_STATE.REFUSED, failure, forgets } as const;
        }

        const taken = followTakingRows(
          {
            // Note that a poll past an answer that stood by sync id names no digest, since a delta's digests are of what moved alone, and one past any other names it, so a service that answers no sync id holds it as before.
            poll: (after, _cursor, past) =>
              seal(true, sync.synced() ? undefined : after, bySync ? past : undefined),
            onTxWait: (handed) => {
              wait = handed;
            },
          },
          first,
          TASK_INBOX_READ.rows,
          (rows, standing) => {
            // Note that every item a plan's inbox answers stands on that plan.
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

/** A followed inbox as its follow tells it: its items whole, as `LiveInbox` holds them, or why there are none, and whether its kept items are let go. */
type Told = LiveInbox | { readonly failure: AgentCallFailure; readonly forgets: boolean };

/**
 * The scope's inbox followed until interrupted, each change told whole from
 * its follow once its first rows land, the same follow the reads share. One
 * the account does not reach is told not found, which ends the follow. A
 * read the service did not answer is told unanswered, and it, or a follow
 * that stopped, is let go and read again after `LIVE_RESTART`.
 */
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

      // Note that a delivery that moved nothing is told nobody, every item compared whole, its thread's messages and files among it, unless it is the read's first answer over items laid from where they last stood.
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

  // Note that a follow that goes on is let go before the wait, so the next run reads it afresh.
  return restarting(
    Effect.flatMap(attempt, (ended) =>
      ended ? Effect.succeed(false) : Effect.as(RcMap.invalidate(inboxes, scope), true),
    ),
  );
}

/**
 * The held lifetime over every scope's follow (`heldSlice`), told whole on
 * the held inboxes' slice: each scope's read as its follow last told it,
 * kept where a later read does not answer, and failed where it never
 * answered; one let go for good is told no more. Items laid from where they
 * last stood are laid as a send drawn on a kept answer is, so they stand as
 * kept until the read answers; a read by sync id hands the slice the
 * service's own items to keep (`kept`), and one not found lets them go.
 */
export function holderInboxes(
  inboxes: ScopeInboxes,
  dependencies: {
    /** Whether the account gate stands open, so a follow may read. */
    readonly gate: () => boolean;
    readonly tell: (held: AppHolderInboxes) => void;
    /** What the slice keeps across a launch (`keptScopeInboxes`, behind Instant surfaces), or nothing, and why. */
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
            if (told.forgets) answers.refused();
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
