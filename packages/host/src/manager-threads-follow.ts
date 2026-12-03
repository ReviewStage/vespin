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
 *
 * Where Instant surfaces is on (`instant`), the threads are held as Slack's
 * client holds a channel list. Each newest page is joined onto the threads
 * this session read by their Manager and root (`threadsJoined`), never in
 * their place, so a thread moves only where the service moved it and the
 * older pages a reader scrolled to (`older`) stand below it. A mark or a
 * reminder is a write of the pool's, drawn over every answer of the read
 * beside it (`fetch-beside.ts`) from the moment it is asked until the read
 * carries it (`carried`), and taken back where the service refuses it.
 */

import { AGENT_CALL_FAILURE, type AgentTranscriptOlderAnswer } from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
  type ManagerThreadsPageView,
  managerThreadsPageOf,
  managerThreadsPageViewSchema,
} from "@repo/features/manager-threads-live";
import { READ_MARK, type ReadMark, unreadThroughOf } from "@repo/features/read-mark";
import { Deferred, Duration, Effect, Option, Schema, type Scope } from "effect";
import type { AppManagerThreads } from "./app-state.js";
import { NO_KEYS_HELD } from "./app-state.js";
import { type FetchedKind, fetchedKind } from "./fetch-beside.js";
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
  /** The read of the account's newest page of threads sealed, or the page older than `before` where it names one, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
    before?: number,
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
  /** Whether Instant surfaces is on, so each newest page is joined onto the threads held and older pages are read; none reads it as off. */
  readonly instant?: (() => boolean) | undefined;
}

/** A look at one thread, or Mark unread from one of its messages, as the window names it: its Manager, its root's id, and the mark it asks. */
export interface ThreadMarkPress {
  readonly agentId: string;
  readonly thread: string;
  readonly readMark: ReadMark;
  readonly unreadFrom?: { readonly messageId: string; readonly sentAt: number };
}

/** A reminder on one thread set for an instant, in epoch milliseconds, or cleared where `until` is null, as the window names it. */
export interface ThreadReminderPress {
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
    /** The page of the account's threads older than `before` laid below those held, where they still end there: whether it landed. */
    readonly older: (before: number) => Effect.Effect<AgentTranscriptOlderAnswer>;
    /** The read's next answer from now on, which carries a write the service has just taken, or `CARRY_WAIT` at most, so a write never stands for good on a read that never moves. */
    readonly carried: Effect.Effect<void>;
    /** `change`, a write the service took for `userId`, laid on the threads that account holds as the service answered them while it is still the one signed in, so a thread below the newest page, which no newest page carries again, keeps it once the write stands down. */
    readonly taken: (userId: string | undefined, change: ThreadsChange) => Effect.Effect<void>;
  };

/** A change to the account's page of threads, as a write draws it over each answer while it stands. */
export type ThreadsChange = (page: ManagerThreadsPageView) => ManagerThreadsPageView;

/** The account's threads, as their read stands beside the pool, which a thread's mark and reminder are written on where Instant surfaces is on. */
export const MANAGER_THREADS_KIND: FetchedKind<ManagerThreadsPageView> =
  fetchedKind<ManagerThreadsPageView>();

/** One thread of a page as the reader draws it. */
type ThreadView = ManagerThreadsPageView["threads"][number];

const decodePage = Schema.decodeUnknownOption(MANAGER_THREADS_READ.rows);

/** How long a write the service took stands at most waiting for the read to carry it: past the service's longest hold, so a read that moved answers before it. */
const CARRY_WAIT = Duration.seconds(30);

/** A sealed answer as a follow reads it, a failure as `pushedFailure` reads it while the account still `stands` or not. */
function sealedOrGone(
  sealed: SealedRead<ThreadsPart> | ThreadsUnanswered,
  stands: boolean,
): SealedRead<ThreadsPart> | LiveFailure {
  return "failure" in sealed ? pushedFailure(sealed, stands) : sealed;
}

/** The newest page of the threads held, cut where an older page a reader scrolled to began, with where older than it is read; the very page where it holds no more than a page. */
function newestPageOf(page: ManagerThreadsPageView): ManagerThreadsPageView {
  const oldest = page.threads[MANAGER_THREADS_PAGE - 1];

  if (page.threads.length <= MANAGER_THREADS_PAGE || oldest === undefined) return page;

  return { threads: page.threads.slice(0, MANAGER_THREADS_PAGE), before: oldest.latestSeq };
}

/** The account's newest page kept in `store` across a launch, under the account's own database, which holds no other account's. Note that the older pages a reader scrolled to are left out, so a launch never draws a thread that may have gone below what it reads again. */
function keptThreads(store: HeldKeptStore): HeldKept<string, ManagerThreadsPageView> {
  return keptHeld(store, {
    read: "managerThreads",
    version: 1,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema: managerThreadsPageViewSchema,
    keptOf: newestPageOf,
    rowsOf: (page): ManagerThreadsPageView => page,
  });
}

/** The threads of `page` by their Manager, then their root, since a root's id is unique only within its Manager's chat. */
function threadsByRoot(
  page: ManagerThreadsPageView,
): ReadonlyMap<string, ReadonlyMap<string, ThreadView>> {
  const byManager = new Map<string, Map<string, ThreadView>>();

  for (const thread of page.threads) {
    const roots = byManager.get(thread.agentId) ?? new Map<string, ThreadView>();
    roots.set(thread.rootId, thread);
    byManager.set(thread.agentId, roots);
  }

  return byManager;
}

/**
 * A newest page joined onto the threads this session read, the latest
 * active first: the page's threads, each standing as the one held where
 * nothing in it changed, so a thread drawn keeps its identity; then those
 * held last active before the page's oldest that it does not carry, the
 * older pages a reader scrolled to, with where older than them is read.
 * Note that a thread is placed by its latest message alone, so one moves
 * only where the service moved it. The page takes the place of all held
 * where it holds every thread, or meets no thread held as it stood: then
 * more threads moved since than a page holds, and one moved below it may be
 * missing from those held, so none is kept below it.
 */
function threadsJoined(
  held: ManagerThreadsPageView | undefined,
  page: ManagerThreadsPageView,
): ManagerThreadsPageView {
  if (held === undefined) return page;
  const was = threadsByRoot(held);
  const heldOf = (thread: ThreadView) => was.get(thread.agentId)?.get(thread.rootId);

  const threads = page.threads.map((thread) => {
    const stood = heldOf(thread);

    return stood !== undefined && JSON.stringify(stood) === JSON.stringify(thread) ? stood : thread;
  });

  const floor = page.before;
  const meets = page.threads.some((thread) => heldOf(thread)?.latestSeq === thread.latestSeq);

  if (floor === undefined || !meets) return { ...page, threads };
  const carried = threadsByRoot(page);

  const below = held.threads.filter(
    (thread) =>
      thread.latestSeq < floor && carried.get(thread.agentId)?.get(thread.rootId) === undefined,
  );

  if (below.length === 0) return { ...page, threads };

  return {
    threads: [...threads, ...below],
    ...(held.before === undefined ? undefined : { before: held.before }),
  };
}

/** `held` with the older page read below `before` laid after its threads, those it holds already left out, and where older still is read; none where its threads no longer end at `before`, as once a newer page took their place. */
function olderThreadsLaid(
  held: ManagerThreadsPageView | undefined,
  before: number,
  page: ManagerThreadsPageView,
): ManagerThreadsPageView | undefined {
  if (held === undefined || held.before !== before) return undefined;
  const was = threadsByRoot(held);

  const older = page.threads.filter(
    (thread) => was.get(thread.agentId)?.get(thread.rootId) === undefined,
  );

  return {
    threads: [...held.threads, ...older],
    ...(page.before === undefined ? undefined : { before: page.before }),
  };
}

/** The page an older page's answer stands for, its rows inline; none where it carries none, or a row does not decode. */
function pageAnswered(sealed: SealedRead<ThreadsPart>): Option.Option<ManagerThreadsPageView> {
  const { threads, messages } = sealed.queries;

  if (threads.rows === undefined || messages.rows === undefined) return Option.none();

  return Option.map(
    decodePage({ threads: threads.rows, messages: messages.rows }),
    managerThreadsPageOf,
  );
}

/** Follows `userId`'s newest page of threads live until let go, each page told through `answers`, joined onto the threads held where Instant surfaces is on and they are this session's, and unanswered where a page could not be read; one held for an account no longer signed in reads nothing. Each page told is told `answered` too. */
function followThreads(
  dependencies: ManagerThreadsFollowDependencies,
  userId: string,
  answers: HeldAnswers<ManagerThreadsPageView>,
  answered: () => void,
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
        // Note that a page kept from a launch before is replaced, not joined, since threads may have moved below the page since it was kept.
        const joins = dependencies.instant?.() === true && !answers.kept();

        answers.answered(joins ? threadsJoined(answers.rows(), page) : page);
        answered();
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

/** The change drawing the mark `press` asks on the thread it names, read through `now` where a look reads it. */
export function threadMarkChange(press: ThreadMarkPress, now: number): ThreadsChange {
  return (page) =>
    withThread(page, press.agentId, press.thread, (held) => threadMarked(held, press, now));
}

/** The change drawing the reminder `press` sets or clears on the thread it names. */
export function threadReminderChange(press: ThreadReminderPress): ThreadsChange {
  return (page) =>
    withThread(page, press.agentId, press.thread, (held) => threadReminded(held, press));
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
    /** Done as the read next answers, and made anew, so a write waiting on it hears the answer after the service took it. */
    let answered = Deferred.makeUnsafe<void>();

    const answeredNow = () => {
      Deferred.doneUnsafe(answered, Effect.void);
      answered = Deferred.makeUnsafe<void>();
    };

    const slice = yield* heldSlice<typeof LIVE_READ.MANAGER_THREADS, string>({
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate: dependencies.gate,
      follow: (userId, answers) => followThreads(dependencies, userId, answers, answeredNow),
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
      Effect.suspend(() => drawing(threadMarkChange(press, dependencies.now())));

    const remindingThread = (press: ThreadReminderPress) => drawing(threadReminderChange(press));

    // Note that a refused draw is put back by the service's own page rather than the one it was drawn over, so a read that landed meanwhile is never undone.
    const redrawn = Effect.suspend(() => {
      const userId = dependencies.accountId();

      return userId === undefined ? Effect.void : slice.retry(userId);
    });

    // Note that the page is polled with no `after`, so its rows come inline at once rather than held for a move.
    const older = (before: number) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();

        if (dependencies.instant?.() !== true || !dependencies.gate() || userId === undefined) {
          return { failure: AGENT_CALL_FAILURE.UNANSWERED };
        }

        const sealed = yield* dependencies.seal(userId, true, undefined, before);

        if ("failure" in sealed) {
          return {
            failure:
              sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND
                ? AGENT_CALL_FAILURE.NOT_FOUND
                : AGENT_CALL_FAILURE.UNANSWERED,
          };
        }

        const page = pageAnswered(sealed);

        if (Option.isNone(page)) return { failure: AGENT_CALL_FAILURE.UNANSWERED };

        return {
          landed:
            dependencies.accountId() === userId &&
            slice.paged(userId, (held) => olderThreadsLaid(held, before, page.value)),
        };
      });

    const carried = Effect.asVoid(
      Effect.timeoutOption(
        Effect.suspend(() => Deferred.await(answered)),
        CARRY_WAIT,
      ),
    );

    // Note that a write is laid only on the threads of the account that asked it, so one answered after another account signed in never marks that account's.
    const taken = (userId: string | undefined, change: ThreadsChange) =>
      Effect.sync(() => {
        if (userId !== undefined && dependencies.accountId() === userId) {
          slice.paged(userId, (held) => (held === undefined ? undefined : change(held)));
        }
      });

    return { ...slice, markingThread, remindingThread, redrawn, older, carried, taken };
  });
}
