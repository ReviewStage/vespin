/**
 * manager-threads-follow.ts -- the Manager chat threads the account is in, across every Manager it reaches, their newest page followed over the service's held poll and told whole on its app-state slice, under the account signed in.
 *
 * The threads are the service's `managerThreads` read
 * (`@repo/features/manager-threads-live`): one page, the latest active
 * first, each with its root, its latest replies, and the account's own mark
 * on it. The windows hold the page under the account signed in
 * (`accountHeld`), and the host follows it while any window holds it and a
 * while after (`heldSlice`), so the Inbox opened again draws its threads in
 * its first frame.
 *
 * A thread's mark the account writes, a look, Mark unread from one of its
 * messages, or a reminder, is drawn on its row the moment it is asked
 * (`markingThread`, `remindingThread`), as the service will write it, so it
 * stands before the read carries it; one the service refused is put back by
 * the page read again (`redrawn`).
 *
 * The page is kept across a launch where the account keeps held reads
 * (`keptHeld`), so a launch draws the threads' cards and mentions from what
 * the device kept, and the service's page replaces them in place.
 */

import type { FailureFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  MANAGER_THREADS_READ,
  type ManagerThreadsPageView,
  managerThreadsPageOf,
  managerThreadsPageViewSchema,
} from "@repo/features/manager-threads-live";
import { READ_MARK, type ReadMark, unreadThroughOf } from "@repo/features/read-mark";
import { Effect, Option, Schema, type Scope } from "effect";
import type { AppManagerThreads } from "./app-state.js";
import { NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldRows, type HeldSlice, heldSlice } from "./live-collection.js";
import type { LiveFailure, SealedRead } from "./live-follow.js";
import { pushedFailure, pushLive } from "./live-push.js";

/** A read the service did not answer, as the client and the gate tell it, with what failed beneath it where the client said. */
interface ThreadsUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

/** The parts of the threads' read: its threads and their messages. */
type ThreadsPart = keyof typeof MANAGER_THREADS_READ.parts;

export interface ManagerThreadsFollowDependencies {
  /** The read of the account's newest page of threads sealed, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<SealedRead<ThreadsPart> | ThreadsUnanswered>;
  /** The account signed in, which every seal names; none while nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** Epoch milliseconds now, which a look is drawn through. */
  readonly now: () => number;
  readonly tell: (held: AppManagerThreads) => void;
  /** Where the account keeps its held reads' last answers across a launch, its threads' page among them; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
}

/** A look at one thread, or Mark unread from one of its messages, as the window names it: its Manager, its root's id, and the mark it asks. */
interface ThreadMarkPress {
  readonly agentId: string;
  readonly thread: string;
  readonly readMark: ReadMark;
  readonly unreadFrom?: { readonly messageId: string; readonly sentAt: number };
}

/** A reminder on one thread set for an instant, in epoch milliseconds, or cleared where `until` is null, as the window names it. */
interface ThreadReminderPress {
  readonly agentId: string;
  readonly thread: string;
  readonly until: number | null;
  /** The message of the thread it is set on; absent where it is set on the thread as a whole. */
  readonly messageId?: string | undefined;
}

/** The held threads, by the account, their rows, and a write of a thread's mark drawn on its row as it is asked. */
export type HeldManagerThreads = HeldSlice<string> &
  HeldRows<string, ManagerThreadsPageView> & {
    /** The look or Mark unread `press` asks drawn on the thread it names, where the account's page holds it. */
    readonly markingThread: (press: ThreadMarkPress) => Effect.Effect<void>;
    /** The reminder `press` sets or clears drawn on the thread it names, where the account's page holds it. */
    readonly remindingThread: (press: ThreadReminderPress) => Effect.Effect<void>;
    /** The account's page read again at once, which takes the place of a draw the service refused. */
    readonly redrawn: Effect.Effect<void>;
  };

/** One thread of a page as the reader draws it. */
type ThreadView = ManagerThreadsPageView["threads"][number];

const decodePage = Schema.decodeUnknownOption(MANAGER_THREADS_READ.rows);

/** A sealed answer as a follow reads it, a failure as `pushedFailure` reads it while the account still `stands` or not. */
function sealedOrGone(
  sealed: SealedRead<ThreadsPart> | ThreadsUnanswered,
  stands: boolean,
): SealedRead<ThreadsPart> | LiveFailure {
  return "failure" in sealed ? pushedFailure(sealed, stands) : sealed;
}

/** The account's newest page kept in `store` across a launch, whole, under the account's own database, which holds no other account's. */
function keptThreads(store: HeldKeptStore): HeldKept<string, ManagerThreadsPageView> {
  return keptHeld(store, {
    read: "managerThreads",
    version: 1,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema: managerThreadsPageViewSchema,
    keptOf: (page: ManagerThreadsPageView) => page,
    rowsOf: (page): ManagerThreadsPageView => page,
  });
}

/** Follows `userId`'s newest page of threads live until let go, each page told through `answers`, and unanswered where a page could not be read; one held for an account no longer signed in reads nothing. */
function followThreads(
  dependencies: ManagerThreadsFollowDependencies,
  userId: string,
  answers: HeldAnswers<ManagerThreadsPageView>,
): Effect.Effect<void> {
  /** Whether the account the threads are read for still stands signed in behind an open gate. */
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;

  return pushLive({
    seal: (poll, after) =>
      stands()
        ? Effect.map(dependencies.seal(userId, poll, after), (sealed) =>
            sealedOrGone(sealed, stands()),
          )
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    decode: (rows) => Option.map(decodePage(rows), managerThreadsPageOf),
    publish: (page, cause) =>
      Effect.sync(() => {
        if (page === undefined) return answers.unanswered(cause);
        answers.answered(page);
      }),
  });
}

/** `page` with `change` made to the thread of `agentId` rooted at `thread`: the very page where it holds no such thread. */
function withThread(
  page: ManagerThreadsPageView,
  agentId: string,
  thread: string,
  change: (held: ThreadView) => ThreadView,
): ManagerThreadsPageView {
  const at = page.threads.findIndex((held) => held.agentId === agentId && held.rootId === thread);
  const held = page.threads[at];

  return held === undefined ? page : { ...page, threads: page.threads.with(at, change(held)) };
}

/**
 * A thread's row with the mark `press` asks drawn on it, as the service
 * writes it: a look reads it through `now`, never moved back, Read taking a
 * mark by hand back and Seen leaving it; Mark unread from a message reads it
 * through just before that message and marks it unread by hand; Mark unread
 * from none leaves it as it stands, as the service does.
 */
function threadMarked(held: ThreadView, press: ThreadMarkPress, now: number): ThreadView {
  const readThrough = Math.max(held.readThrough ?? now, now);

  switch (press.readMark) {
    case READ_MARK.READ:
      return { ...held, readThrough, markedUnread: false, unread: false };
    case READ_MARK.SEEN:
      return { ...held, readThrough, unread: held.markedUnread };
    case READ_MARK.UNREAD:
      return press.unreadFrom === undefined
        ? held
        : {
            ...held,
            readThrough: unreadThroughOf(press.unreadFrom.sentAt),
            markedUnread: true,
            unread: true,
          };
  }
}

/** A thread's row with the reminder `press` asks drawn on it: due at `until`, over the thread as it last changed, or none where it clears it; whether it is read stands. */
function threadReminded(held: ThreadView, { until, messageId }: ThreadReminderPress): ThreadView {
  return until === null
    ? { ...held, remindAt: null, remindThrough: null, remindMessageId: null }
    : {
        ...held,
        remindAt: until,
        remindThrough: held.lastActivityAt,
        remindMessageId: messageId ?? null,
      };
}

/**
 * The held lifetime over the account's threads (`heldSlice`), told whole on
 * its slice by the account: the newest page as its follow last told it, kept
 * where a later read does not answer, and failed where it never answered,
 * with the account's own writes of a thread's mark drawn over it.
 */
export function heldManagerThreads(
  dependencies: ManagerThreadsFollowDependencies,
): Effect.Effect<HeldManagerThreads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const slice = yield* heldSlice<typeof LIVE_READ.MANAGER_THREADS, string>({
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate: dependencies.gate,
      follow: (userId, answers) => followThreads(dependencies, userId, answers),
      tell: dependencies.tell,
      kept: dependencies.held === undefined ? NOT_STORED : keptThreads(dependencies.held),
    });

    const drawing = (change: (page: ManagerThreadsPageView) => ManagerThreadsPageView) =>
      Effect.sync(() => {
        const userId = dependencies.accountId();
        const held = userId === undefined ? undefined : slice.rowsOf(userId);
        const drawn = held === undefined ? undefined : change(held);

        if (userId !== undefined && drawn !== undefined && drawn !== held) slice.lay(userId, drawn);
      });

    const markingThread = (press: ThreadMarkPress) =>
      drawing((page) =>
        withThread(page, press.agentId, press.thread, (held) =>
          threadMarked(held, press, dependencies.now()),
        ),
      );

    const remindingThread = (press: ThreadReminderPress) =>
      drawing((page) =>
        withThread(page, press.agentId, press.thread, (held) => threadReminded(held, press)),
      );

    // Note that a refused draw is put back by the service's own page rather than the one it was drawn over, so a read that landed meanwhile is never undone.
    const redrawn = Effect.suspend(() => {
      const userId = dependencies.accountId();

      return userId === undefined ? Effect.void : slice.retry(userId);
    });

    return { ...slice, markingThread, remindingThread, redrawn };
  });
}
