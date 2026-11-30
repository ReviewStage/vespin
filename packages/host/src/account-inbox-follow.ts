import type { AccountInboxAnswer } from "@repo/features/account-inbox-wire";
import {
  ACCOUNT_INBOX_HELD_ON,
  ACCOUNT_INBOX_READ,
  type AccountInboxLiveAnswer,
  type AccountInboxLiveRows,
  accountInboxOfLiveRows,
  nextFailedRunExpiry,
} from "@repo/features/inbox-live";
import { liveRowsInSlices } from "@repo/features/live-read";
import type { TaskListLiveRows } from "@repo/features/task-list-live";
import type { EntityPool, PoolRead } from "@repo/sync";
import { Clock, Duration, Effect, Queue, RcMap, type Scope, Stream, SubscriptionRef } from "effect";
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

/**
 * account-inbox-follow.ts -- what waits on the developer across the account, followed over the service's held poll and told to main each time it moves.
 *
 * The host follows the account's live read (`live-follow.ts`) once main
 * follows the account inbox, builds the answer the held read answered from
 * each delivery (`accountInboxOfLiveRows`), and tells main each one, which
 * its notices, the Dock badge, and the Inbox tab observe. A failed run ages
 * out of the last week with no row moving, so the answer is built again as
 * it does. A read refused as signed out ends the follow, which is read again
 * after `LIVE_RESTART`. Only the answer built from the rows leaves.
 *
 * The rows of its open items and the tasks holding them stand in
 * collections of their own, each answer taken as its
 * poll answers: brief entries and per-task counts, another shape than the
 * items the sync engine's pool holds. So the read stands beside the pool
 * (`inbox-collections.ts`'s `INBOX_ITEM`), drawing every inbox write
 * standing over its own rows. So an item the reader settles leaves what
 * waits, its task counting one question fewer where it asked the reader, and
 * a mark flips its dot, the moment the write is asked, and the answer is
 * built again as each lands.
 */

/** How long a follow no reader holds is kept, so a reader started again soon finds it standing. */
const IDLE = Duration.seconds(30);

/**
 * The parts every service answers, which the follow is typed by. Note that a
 * part only a newer service answers, its agents holding items, is followed
 * too where the first answer carries it, since the follow takes its parts
 * from that answer.
 */
type AnsweredPart = Exclude<
  keyof AccountInboxLiveAnswer["queries"],
  "agents" | "outsideTasks" | "outsideAgents"
>;

/**
 * The parts of `queries` a poll is held on (`ACCOUNT_INBOX_HELD_ON`): every
 * part but the tasks outside the list and their agents, which only an ask
 * for them carries, so the digest the follow sends is the one a released
 * build sends over the parts it decodes. Note that it holds on those the
 * first answer carries, since a service before `agents` answers none of it.
 */
function heldOnOf(queries: AccountInboxLiveAnswer["queries"]): readonly AnsweredPart[] {
  // SAFETY: each is a part of the read the answer carries, `agents` among them, which the follow takes where the first answer carries it, as it takes its parts.
  return ACCOUNT_INBOX_HELD_ON.filter((part) => part in queries) as readonly AnsweredPart[];
}

/** A read the service did not answer, `gone` where it never will again. */

/**
 * How many of the read's rows are decoded between yields: the answer that
 * carries the tasks outside the list runs to thousands of rows on a busy
 * account, an agent's some 0.12 ms each under Node with its JIT off, as a
 * phone's Hermes stands in for, so 290 ms at 3x in all and some 30 ms a
 * slice of these.
 */
const ACCOUNT_INBOX_ROWS_A_SLICE = 250;

/** The read's rows decoded a slice at a time (`liveRowsInSlices`). */
const ACCOUNT_INBOX_ROWS = liveRowsInSlices(ACCOUNT_INBOX_READ.parts, ACCOUNT_INBOX_ROWS_A_SLICE);

/**
 * A follow before its first rows, with the answer they make and the rows of
 * the tasks outside the list it was carried, or stopped for good.
 */
type AccountInboxState = LiveState<{
  readonly answer: AccountInboxAnswer;
  readonly carried: TaskListLiveRows | undefined;
}>;

/** What an account's read is answered from: its follow, or that the service answered none. */
type Standing =
  | {
      readonly kind: typeof LIVE_STATE.LIVE;
      readonly inbox: SubscriptionRef.SubscriptionRef<AccountInboxState>;
    }
  | { readonly kind: typeof LIVE_STATE.BROKEN };

export interface AccountInboxDependencies {
  /** The account's read for the account named, its rows inline, held past `after` where it names one, asking for the rows of the tasks it names outside the list where `carry` (`ACCOUNT_INBOX_OUTSIDE`); signed out, or a failure where the service answered none. */
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
    carry?: boolean,
  ) => Effect.Effect<AccountInboxLiveAnswer | LiveFailure>;
  /** The sync engine's pool, beside which each account's read stands while it is followed, drawing the inbox writes standing over its rows. */
  readonly pool: EntityPool;
  /** How the platform keeps the Inbox's items, so the read stands beside the kind its writes are drawn over and draws them over its own entries; whole where none is said. */
  readonly inboxKeeping?: InboxKeeping;
  /** The account's own reads, among which each account's wait stands while it is followed. */
  readonly accountWide: AccountWideReads;
}

/** Each account's follow, by its id, held while main reads it and a while after. */
export type AccountInboxes = RcMap.RcMap<string, Standing>;

/** The answer the rows make now, and again each time a failed run they carry ages out, until the rows move. */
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

/** An open item as the read lists it. */
type Entry = AccountInboxLiveRows["items"][number];

/** What a change leaves of an open item: gone where it settles it, its reminder where it sets or cancels one, its read mark where it flips it, and none where it leaves it alone, as an item changed since the service answered it. */
function entryChanged(change: InboxChange, entry: Entry): Entry | "gone" | undefined {
  if (!changedIds(change).includes(entry.id)) return undefined;

  // Note that an item a take-back opens again is listed once the service's read holds it open again, since the read lists only open items.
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

/** Whether a task's open item, a question or an update alike, waits on the reader, as its task's count counts it. */
function counted(entry: Entry, readerId: string): boolean {
  return (entry.waitsOn ?? entry.startedBy ?? readerId) === readerId;
}

/** The parts of the read a write changes. Note that `taskless`, which the read still carries for a released desktop, holds nothing a write could change. */
type Changeable = Pick<AccountInboxLiveRows, "items" | "tasks">;

/**
 * The rows a change leaves of the read: each open item it settles gone and
 * its task counting it no longer, and each it marks flipped; none where it
 * moves no row.
 */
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

/** The map a composer holds for as long as it stands. */
export function accountInboxes(
  dependencies: AccountInboxDependencies,
): Effect.Effect<AccountInboxes, never, Scope.Scope> {
  return RcMap.make({
    idleTimeToLive: IDLE,
    lookup: (userId: string) =>
      Effect.gen(function* () {
        // Note that only the first ask asks for the tasks outside the list, since every later answer carries them empty and one after a failed poll would carry them again.
        const first = yield* dependencies.seal(userId, false, undefined, true);

        if ("failure" in first) return { kind: LIVE_STATE.BROKEN } as const;
        const inbox = yield* SubscriptionRef.make<AccountInboxState>({ kind: LIVE_STATE.WAITING });
        const items = yield* answeredCollection({ getKey: (row: Entry) => row.id });

        const tasks = yield* answeredCollection({
          getKey: (row: AccountInboxLiveRows["tasks"][number]) => row.taskId,
        });

        let wait: TxWait | undefined;
        /** The rows as the read last answered them, or a write's own answer took them in its place, but the tasks outside the list; none before it first answers. */
        let answered: AccountInboxLiveRows | undefined;
        /** The rows of the tasks outside the list as the answer that carried them carried them; none before one does. */
        let carried: TaskListLiveRows | undefined;

        /** Takes rows as the read's own, every part's, keeping those of the tasks outside the list where they carry any, since a later answer carries them empty. */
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

        /** The rows as the read holds them, each write standing drawn over them in turn. */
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

        // The answer built again from the rows as they stand each time they move, and as a failed run they carry ages out.
        const standing = yield* Queue.sliding<AccountInboxLiveRows>(1);

        const drawn = Effect.suspend(() =>
          answered === undefined ? Effect.void : Queue.offer(standing, { ...answered, ...shown() }),
        );

        /** Whether the read lists the item `id` names, open. */
        const lists = (id: string) => answered?.items.some((entry) => entry.id === id) === true;

        /** The read as it stands beside the pool, drawing the writes over its own entries. */
        const beside: PoolRead<PlacedInboxFields, InboxChange> = {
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

        // Note that the read holds no row of the kind, so it stands beside whichever kind the platform draws the Inbox's writes over.
        const writes: { readonly standing: () => readonly InboxChange[] } =
          yield* dependencies.inboxKeeping === INBOX_KEEPING.LEAN
            ? dependencies.pool.stand(INBOX_THREAD, beside)
            : dependencies.pool.stand(INBOX_ITEM, beside);

        yield* dependencies.accountWide.stand(() => wait);

        const follow = followTakingRows<AnsweredPart, AccountInboxLiveRows>(
          {
            poll: (after) => dependencies.seal(userId, true, after),
            // Note that a poll is held past the digest over the parts the read is held on alone that the first answer carries, the one a released build sends, so the parts a newer service carries beside them move no poll.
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

        yield* Effect.forkScoped(
          Stream.runForEach(Stream.switchMap(Stream.fromQueue(standing), answersOf), (answer) =>
            SubscriptionRef.set(inbox, { kind: LIVE_STATE.STANDING, answer, carried }),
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

/**
 * What waits across the account for `userId`, told whole each time it moves,
 * with the rows of the tasks it names outside the list as it was carried
 * them, the same rows each time until another answer carries some, until
 * the fiber is let go. A read the service refused, or a follow that
 * stopped, is let go and read again after `LIVE_RESTART`, for whoever the
 * caller follows then.
 */
export function followAccountInbox(
  inboxes: AccountInboxes,
  userId: string,
  tell: (answer: AccountInboxAnswer, carried: TaskListLiveRows | undefined) => Effect.Effect<void>,
): Effect.Effect<void> {
  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const standing = yield* RcMap.get(inboxes, userId);

      if (standing.kind === LIVE_STATE.BROKEN) return;
      yield* SubscriptionRef.changes(standing.inbox).pipe(
        Stream.takeWhile((state) => state.kind !== LIVE_STATE.BROKEN),
        Stream.filter((state) => state.kind === LIVE_STATE.STANDING),
        Stream.runForEach((state) => tell(state.answer, state.carried)),
      );
    }),
  );

  return restarting(
    attempt.pipe(Effect.andThen(RcMap.invalidate(inboxes, userId)), Effect.as(true)),
  );
}
