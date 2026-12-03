import {
  type AccountInboxAnswer,
  accountInboxAnswerSchema,
} from "@repo/features/account-inbox-wire";
import {
  ACCOUNT_INBOX_HELD_ON,
  ACCOUNT_INBOX_READ,
  type AccountInboxLiveAnswer,
  type AccountInboxLiveRows,
  accountInboxAt,
  accountInboxOfLiveRows,
  nextFailedRunExpiry,
} from "@repo/features/inbox-live";
import { liveRowsInSlices } from "@repo/features/live-read";
import type { TaskListLiveRows } from "@repo/features/task-list-live";
import { type EntityPool, ephemeral, NOT_KEPT, type PoolRead } from "@repo/sync";
import { Clock, Duration, Effect, Queue, RcMap, type Scope, Stream, SubscriptionRef } from "effect";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import {
  type AccountWideReads,
  changedIds,
  INBOX_CHANGE,
  INBOX_ITEM,
  INBOX_KEEPING,
  INBOX_THREAD,
  type InboxChange,
  type InboxKeeping,
  type PlacedInboxFields,
  remindPassesOver,
  settles,
} from "./inbox-collections.js";
import { answeredCollection, rowsOf } from "./live-collection.js";
import {
  confirmWrite,
  followTakingRows,
  LIVE_STATE,
  type LiveFailure,
  type LiveState,
  restarting,
  type TxWait,
} from "./live-follow.js";

const IDLE = Duration.seconds(30);

/** How often at most the account's answer is written to disk while it moves, in milliseconds; the latest is written again as its follow is let go. */
const KEEP_EVERY_MILLIS = 10_000;

type AnsweredPart = Exclude<
  keyof AccountInboxLiveAnswer["queries"],
  "agents" | "outsideTasks" | "outsideAgents"
>;

function heldOnOf(queries: AccountInboxLiveAnswer["queries"]): readonly AnsweredPart[] {
  // SAFETY: each is a part of the read the answer carries, `agents` among them, which the follow takes where the first answer carries it, as it takes its parts.
  return ACCOUNT_INBOX_HELD_ON.filter((part) => part in queries) as readonly AnsweredPart[];
}

const ACCOUNT_INBOX_ROWS_A_SLICE = 250;

const ACCOUNT_INBOX_ROWS = liveRowsInSlices(ACCOUNT_INBOX_READ.parts, ACCOUNT_INBOX_ROWS_A_SLICE);

type AccountInboxState = LiveState<{
  readonly answer: AccountInboxAnswer;
  readonly carried: TaskListLiveRows | undefined;
}>;

type Standing =
  | {
      readonly kind: typeof LIVE_STATE.LIVE;
      readonly inbox: SubscriptionRef.SubscriptionRef<AccountInboxState>;
    }
  | { readonly kind: typeof LIVE_STATE.BROKEN };

export interface AccountInboxDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
    carry?: boolean,
  ) => Effect.Effect<AccountInboxLiveAnswer | LiveFailure>;
  readonly pool: EntityPool;
  readonly inboxKeeping?: InboxKeeping;
  readonly accountWide: AccountWideReads;
  /** Where the account's last answer is kept on its disk for the next launch (`keptAccountInbox`); none keeps it in memory alone. */
  readonly kept?: HeldKept<string, AccountInboxAnswer> | undefined;
  /** Whether the answer is kept on disk now, as Instant surfaces keeps it; always where none is named. */
  readonly keeps?: () => boolean;
}

/**
 * The account inbox's follows, one a reader, each let go a while after its
 * last holder leaves, and the last answer each told, which outlives its
 * follow: in memory for this process, and on the account's disk for the
 * next launch, where it is kept.
 */
export interface AccountInboxes {
  readonly standings: RcMap.RcMap<string, Standing>;
  /** The last answer `userId`'s follow told: this process's, else the one its disk kept; none where neither. */
  readonly held: (userId: string) => Effect.Effect<AccountInboxAnswer | undefined>;
  /** Lets go of the answers held in memory, as a sign-out asks; the disk's go with the account's folder. */
  readonly forget: Effect.Effect<void>;
}

/**
 * The account inbox's last answer kept in `store`, one reader's alone,
 * since each account keeps a store of its own. Note that a build that
 * changes the answer's shape moves `version`, so a kept answer it cannot
 * read is none and the follow waits on the service as before.
 */
export function keptAccountInbox(store: HeldKeptStore): HeldKept<string, AccountInboxAnswer> {
  return keptHeld(store, {
    read: "account-inbox",
    version: 1,
    entries: 1,
    keyOf: (userId) => userId,
    schema: accountInboxAnswerSchema,
    keptOf: (answer) => answer,
    rowsOf: (answer) => answer,
  });
}

function answersOf(rows: AccountInboxLiveRows): Stream.Stream<AccountInboxAnswer> {
  return Stream.unwrap(
    Effect.map(Clock.currentTimeMillis, (at) => {
      const now = Stream.succeed(accountInboxOfLiveRows(rows, at));
      const expiry = nextFailedRunExpiry(rows.failedRuns, at);

      if (expiry === undefined) return now;
      const later = Stream.fromEffect(Effect.sleep(Duration.millis(expiry - at + 1)));

      return Stream.concat(
        now,
        Stream.flatMap(later, () => answersOf(rows)),
      );
    }),
  );
}

/**
 * A kept answer as it stands now and as each of its failed runs ages past
 * the window, so one kept on an earlier day never draws a failure the
 * service would no longer answer, however long the service stays silent.
 */
export function keptAnswers(kept: AccountInboxAnswer): Stream.Stream<AccountInboxAnswer> {
  return Stream.unwrap(
    Effect.map(Clock.currentTimeMillis, (at) => {
      const answer = accountInboxAt(kept, at);
      const now = Stream.succeed(answer);
      const expiry = nextFailedRunExpiry(answer.failedRuns ?? [], at);

      if (expiry === undefined) return now;
      const later = Stream.fromEffect(Effect.sleep(Duration.millis(expiry - at + 1)));

      return Stream.concat(
        now,
        Stream.flatMap(later, () => keptAnswers(answer)),
      );
    }),
  );
}

type Entry = AccountInboxLiveRows["items"][number];

function entryChanged(change: InboxChange, entry: Entry): Entry | "gone" | undefined {
  if (!changedIds(change).includes(entry.id)) return undefined;

  if (change.kind === INBOX_CHANGE.REOPENED) return undefined;

  if (change.kind === INBOX_CHANGE.REMINDED) {
    const { until } = change;

    return (entry.remindAt ?? null) === until || remindPassesOver(change, entry.remindAt)
      ? undefined
      : { ...entry, remindAt: until };
  }

  if (change.kind === INBOX_CHANGE.ANSWERED && entry.updatedAt > change.item.updatedAt) {
    return undefined;
  }

  if (settles(change)) return "gone";

  const unread =
    change.kind === INBOX_CHANGE.MARKED
      ? change.unread
      : change.kind === INBOX_CHANGE.ANSWERED
        ? change.item.unread === true
        : false;

  return (entry.unread === true) === unread ? undefined : { ...entry, unread };
}

function counted(entry: Entry, readerId: string): boolean {
  return (entry.waitsOn ?? entry.startedBy ?? readerId) === readerId;
}

type Changeable = Pick<AccountInboxLiveRows, "items" | "tasks">;

function rowsChanged(
  rows: Changeable,
  change: InboxChange,
  readerId: string,
): Changeable | undefined {
  const answered = new Map<string, number>();
  let moved = false;

  const items = rows.items.flatMap((entry) => {
    const changed = entryChanged(change, entry);

    if (changed === undefined) return [entry];
    moved = true;

    if (changed !== "gone") return [changed];

    if (entry.taskId !== null && counted(entry, readerId)) {
      answered.set(entry.taskId, (answered.get(entry.taskId) ?? 0) + 1);
    }

    return [];
  });

  const tasks = rows.tasks.map((task) => {
    const fewer = answered.get(task.taskId) ?? 0;

    return fewer === 0 || task.toDo === undefined
      ? task
      : { ...task, toDo: Math.max(0, task.toDo - fewer) };
  });

  return moved ? { items, tasks } : undefined;
}

export function accountInboxes(
  dependencies: AccountInboxDependencies,
): Effect.Effect<AccountInboxes, never, Scope.Scope> {
  return Effect.gen(function* () {
    const last = new Map<string, AccountInboxAnswer>();
    const keptAt = new Map<string, number>();
    let session = 0;

    // Note that the disk is written at most every few seconds while the answer moves, and the latest as the follow is let go, so a busy inbox asks SQLite little; and that a follow opened before a sign-out keeps nothing after it, so no answer lands in the next account's store.
    const keeper = (): Keeper => {
      const opened = session;

      return (userId, answer, now) =>
        Effect.gen(function* () {
          if (opened !== session) return;
          last.set(userId, answer);
          const at = yield* Clock.currentTimeMillis;

          if (dependencies.kept === undefined || dependencies.keeps?.() === false) return;

          if (!now && at - (keptAt.get(userId) ?? Number.NEGATIVE_INFINITY) < KEEP_EVERY_MILLIS) {
            return;
          }

          keptAt.set(userId, at);
          yield* dependencies.kept.keep(userId, answer);
        });
    };

    const standings = yield* standingInboxes(dependencies, keeper, (userId) => last.get(userId));

    return {
      standings,
      held: (userId) =>
        Effect.suspend(() => {
          const held = last.get(userId);

          if (held !== undefined || dependencies.kept === undefined) return Effect.succeed(held);

          return dependencies.kept.loaded(userId);
        }),
      forget: Effect.sync(() => {
        session += 1;
        last.clear();
        keptAt.clear();
      }),
    };
  });
}

/** Keeps `answer` as `userId`'s last, on disk too where it is `now` or the last write was a while ago. */
type Keeper = (userId: string, answer: AccountInboxAnswer, now: boolean) => Effect.Effect<void>;

function standingInboxes(
  dependencies: AccountInboxDependencies,
  keeper: () => Keeper,
  lastOf: (userId: string) => AccountInboxAnswer | undefined,
): Effect.Effect<RcMap.RcMap<string, Standing>, never, Scope.Scope> {
  return RcMap.make({
    idleTimeToLive: IDLE,
    lookup: (userId: string) =>
      Effect.gen(function* () {
        const kept = keeper();
        const first = yield* dependencies.seal(userId, false, undefined, true);

        if ("failure" in first) return { kind: LIVE_STATE.BROKEN } as const;
        const inbox = yield* SubscriptionRef.make<AccountInboxState>({ kind: LIVE_STATE.WAITING });
        const items = yield* answeredCollection({ getKey: (row: Entry) => row.id });

        const tasks = yield* answeredCollection({
          getKey: (row: AccountInboxLiveRows["tasks"][number]) => row.taskId,
        });

        let wait: TxWait | undefined;
        let answered: AccountInboxLiveRows | undefined;
        let carried: TaskListLiveRows | undefined;

        const taken = ({
          outsideTasks = [],
          outsideAgents = [],
          ...rows
        }: AccountInboxLiveRows) => {
          items.answer(rows.items);
          tasks.answer(rows.tasks);
          answered = rows;

          if (outsideTasks.length > 0) carried = { tasks: outsideTasks, agents: outsideAgents };
        };

        const shown = (): Changeable => {
          const held: Changeable = {
            // SAFETY: each collection holds only the rows of its own part, which the read answered.
            items: rowsOf(items.collection) as AccountInboxLiveRows["items"],
            tasks: rowsOf(tasks.collection),
          };

          return writes
            .standing()
            .reduce((rows, change) => rowsChanged(rows, change, userId) ?? rows, held);
        };

        const standing = yield* Queue.sliding<AccountInboxLiveRows>(1);

        const drawn = Effect.suspend(() =>
          answered === undefined ? Effect.void : Queue.offer(standing, { ...answered, ...shown() }),
        );

        const lists = (id: string) => answered?.items.some((entry) => entry.id === id) === true;

        const beside: PoolRead<PlacedInboxFields, InboxChange> = {
          kept: ephemeral(NOT_KEPT.HOLDER),
          redraw: () => Effect.asVoid(drawn),
          confirmation: () => {
            const handed = wait;

            return handed === undefined ? undefined : (txid) => confirmWrite(handed, txid);
          },
          beside: {
            shows: lists,
            take: (change) => {
              const next =
                answered === undefined ? undefined : rowsChanged(answered, change, userId);

              if (answered !== undefined && next !== undefined) taken({ ...answered, ...next });
            },
          },
        };

        const writes: { readonly standing: () => readonly InboxChange[] } =
          yield* dependencies.inboxKeeping === INBOX_KEEPING.LEAN
            ? dependencies.pool.stand(INBOX_THREAD, beside)
            : dependencies.pool.stand(INBOX_ITEM, beside);

        yield* dependencies.accountWide.stand(() => wait);

        const follow = followTakingRows<AnsweredPart, AccountInboxLiveRows>(
          {
            poll: (after) => dependencies.seal(userId, true, after),
            heldOn: heldOnOf(first.queries),
            onTxWait: (handed) => {
              wait = handed;
            },
          },
          first,
          ACCOUNT_INBOX_ROWS,
          (rows) =>
            Effect.suspend(() => {
              taken(rows);

              return drawn;
            }),
        );

        yield* Effect.addFinalizer(() =>
          Effect.suspend(() => {
            const latest = lastOf(userId);

            return latest === undefined ? Effect.void : kept(userId, latest, true);
          }),
        );
        yield* Effect.forkScoped(
          Stream.runForEach(Stream.switchMap(Stream.fromQueue(standing), answersOf), (answer) =>
            Effect.andThen(
              SubscriptionRef.set(inbox, { kind: LIVE_STATE.STANDING, answer, carried }),
              kept(userId, answer, false),
            ),
          ),
        );
        yield* Effect.forkScoped(
          follow.pipe(
            Effect.catch(() => Effect.void),
            Effect.ensuring(SubscriptionRef.set(inbox, { kind: LIVE_STATE.BROKEN })),
          ),
        );

        return { kind: LIVE_STATE.LIVE, inbox } as const;
      }),
  });
}

export function followAccountInbox(
  inboxes: AccountInboxes,
  userId: string,
  tell: (answer: AccountInboxAnswer, carried: TaskListLiveRows | undefined) => Effect.Effect<void>,
): Effect.Effect<void> {
  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const standing = yield* RcMap.get(inboxes.standings, userId);

      if (standing.kind === LIVE_STATE.BROKEN) return;
      yield* SubscriptionRef.changes(standing.inbox).pipe(
        Stream.takeWhile((state) => state.kind !== LIVE_STATE.BROKEN),
        Stream.filter((state) => state.kind === LIVE_STATE.STANDING),
        Stream.runForEach((state) => tell(state.answer, state.carried)),
      );
    }),
  );

  return restarting(
    attempt.pipe(Effect.andThen(RcMap.invalidate(inboxes.standings, userId)), Effect.as(true)),
  );
}
