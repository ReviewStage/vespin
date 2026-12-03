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
 * carries it (`carried`), and taken back where the service refuses it. The
 * older pages are kept across a launch with the newest (`keptRunOf`), and a
 * page kept from a launch before is joined as one this session read, so no
 * thread it drew goes: where the service's newest page meets none of them,
 * the threads that may stand between are a gap, read before those under it
 * (`ManagerThreadsGap`).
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
import type { AppManagerThreads, AppManagerThreadsPage, ManagerThreadsGap } from "./app-state.js";
import { NO_KEYS_HELD } from "./app-state.js";
import { type FetchedKind, fetchedKind } from "./fetch-beside.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED, turningOf } from "./held-kept.js";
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
  HeldRows<string, AppManagerThreadsPage> & {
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

/** How far the threads a reader scrolled to are kept behind Instant surfaces, in characters of JSON of those kept past the newest page: about one more page of threads with their latest replies. */
const KEPT_OLDER_CHARACTERS = 256 * 1024;

/** The most the threads kept behind Instant surfaces may come to, in characters of JSON, one past it kept not at all: the newest page whole and the older ones `KEPT_OLDER_CHARACTERS` allows. */
const KEPT_RUN_CHARACTERS = 512 * 1024;

/** `threads` with where older than them is read and the gaps between them, each left out where it is none. */
function heldOf(
  threads: readonly ThreadView[],
  before: number | undefined,
  gaps: readonly ManagerThreadsGap[],
): AppManagerThreadsPage {
  return {
    threads,
    ...(before === undefined ? undefined : { before }),
    ...(gaps.length === 0 ? undefined : { gaps }),
  };
}

/**
 * The run of threads a launch keeps behind Instant surfaces: those over the
 * newest gap, read unbroken from the newest, the newest page whole and the
 * older pages under it as far as `KEPT_OLDER_CHARACTERS` allows, cut at a
 * thread so the cut names where older than it is read. Note that a gap and
 * the threads under it are left out, since a launch reads them again below
 * the run's own cursor.
 */
function keptRunOf(held: AppManagerThreadsPage): ManagerThreadsPageView {
  const { before } = held;

  const run =
    held.gaps === undefined || before === undefined
      ? held.threads
      : held.threads.filter((thread) => thread.latestSeq >= before);

  let size = 0;
  let count = Math.min(run.length, MANAGER_THREADS_PAGE);

  for (const thread of run.slice(count)) {
    size += JSON.stringify(thread).length;

    if (size > KEPT_OLDER_CHARACTERS) break;
    count += 1;
  }

  const oldest = run[count - 1];

  if (count < run.length && oldest !== undefined) {
    return { threads: run.slice(0, count), before: oldest.latestSeq };
  }

  return before === undefined ? { threads: run } : { threads: run, before };
}

/**
 * The account's threads kept in `store` across a launch, under the
 * account's own database, which holds no other account's. Note that while
 * Instant surfaces is off (`instant`) the newest page alone is kept, as
 * before, since a newest page then takes the place of what was kept; while
 * it is on the older pages a reader scrolled to are kept too (`keptRunOf`),
 * under a read of their own, since a newest page is then joined onto them,
 * so turning it either way never draws what the other kept; a copy let go
 * goes from both.
 */
function keptThreads(
  store: HeldKeptStore,
  instant: () => boolean,
): HeldKept<string, AppManagerThreadsPage> {
  const page = keptHeld(store, {
    read: "managerThreads",
    version: 1,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema: managerThreadsPageViewSchema,
    keptOf: newestPageOf,
    rowsOf: (kept): AppManagerThreadsPage => kept,
  });

  const run = keptHeld(store, {
    read: "managerThreadsRun",
    version: 1,
    entries: 1,
    characters: KEPT_RUN_CHARACTERS,
    keyOf: (userId: string) => userId,
    schema: managerThreadsPageViewSchema,
    keptOf: keptRunOf,
    rowsOf: (kept): AppManagerThreadsPage => kept,
  });

  return {
    loaded: (userId) => Effect.suspend(() => (instant() ? run : page).loaded(userId)),
    keep: (userId, rows) => Effect.suspend(() => (instant() ? run : page).keep(userId, rows)),
    forget: (userId) => Effect.andThen(run.forget(userId), page.forget(userId)),
    // Note that the run kept behind Instant surfaces is drawn only while it is on, so a hold taken while it read as off lays it as it turns on.
    ...turningOf(page),
    behindExperiment: true,
  };
}

/** The threads of `page` by their Manager, then their root, since a root's id is unique only within its Manager's chat. */
function threadsByRoot(
  page: Pick<ManagerThreadsPageView, "threads">,
): ReadonlyMap<string, ReadonlyMap<string, ThreadView>> {
  const byManager = new Map<string, Map<string, ThreadView>>();

  for (const thread of page.threads) {
    const roots = byManager.get(thread.agentId) ?? new Map<string, ThreadView>();
    roots.set(thread.rootId, thread);
    byManager.set(thread.agentId, roots);
  }

  return byManager;
}

/** Where the threads held are read below, none where they reach the account's first thread, and the gaps still standing between them. */
interface ThreadsReached {
  readonly before: number | undefined;
  readonly gaps: readonly ManagerThreadsGap[];
}

/**
 * Where the threads held are read below, and the gaps still standing, once
 * a page holding every thread last active from `floor` on was laid over
 * them: each gap from the newest that the page reaches through, down to the
 * latest active thread under it, closed, read on where the threads under it
 * end (`after`); the newest gap the page reaches into narrowed to below
 * `floor`; and, where no gap stands, below `floor` where the page reaches
 * past the threads held. None where the page reached the account's first
 * thread.
 */
function reachedTo(held: AppManagerThreadsPage, floor: number | undefined): ThreadsReached {
  if (floor === undefined) return { before: undefined, gaps: [] };
  let before = held.before;
  let gaps = held.gaps ?? [];

  while (before !== undefined && floor < before) {
    const gap = gaps[0];

    if (gap === undefined || floor > gap.below) return { before: floor, gaps };
    before = gap.after;
    gaps = gaps.slice(1);
  }

  return { before, gaps };
}

/** `held` and `fresh`, each the latest active first, as one list in that order, a thread of `held` before one of `fresh` last active at once. */
function mergedByActivity(
  held: readonly ThreadView[],
  fresh: readonly ThreadView[],
): readonly ThreadView[] {
  const merged: ThreadView[] = [];
  let at = 0;

  for (const thread of held) {
    const newer = fresh.slice(at).findIndex((each) => each.latestSeq <= thread.latestSeq);
    const upTo = newer < 0 ? fresh.length : at + newer;

    merged.push(...fresh.slice(at, upTo), thread);
    at = upTo;
  }

  return [...merged, ...fresh.slice(at)];
}

/**
 * A newest page joined onto the threads held, whether this session read
 * them or a launch before kept them, the latest active first: the page's
 * threads, each standing as the one held where nothing in it changed, so a
 * thread drawn keeps its identity; then those held last active before the
 * page's oldest that it does not carry, each where it was drawn. Note that a
 * thread is placed by its latest message alone, so one moves only where the
 * service moved it, and none held under the page is let go.
 *
 * Where the page meets a thread held as it stood, every thread active since
 * the threads held were read is on it, so those held under it run on from
 * it unbroken. Where it meets none, as over a page kept from a launch before
 * that more threads than a page moved past, a thread moved since may have
 * gone under the page's oldest yet stand over those held: those threads are
 * a gap (`ManagerThreadsGap`), read through the page's own `before` before
 * the threads under it. Only where the page holds every thread does it take
 * the place of all held.
 */
function threadsJoined(
  held: AppManagerThreadsPage | undefined,
  page: ManagerThreadsPageView,
): AppManagerThreadsPage {
  if (held === undefined) return page;
  const was = threadsByRoot(held);
  const stoodOf = (thread: ThreadView) => was.get(thread.agentId)?.get(thread.rootId);

  const threads = page.threads.map((thread) => {
    const stood = stoodOf(thread);

    return stood !== undefined && JSON.stringify(stood) === JSON.stringify(thread) ? stood : thread;
  });

  const floor = page.before;

  if (floor === undefined) return { ...page, threads };
  const carried = threadsByRoot(page);

  const below = held.threads.filter(
    (thread) =>
      thread.latestSeq < floor && carried.get(thread.agentId)?.get(thread.rootId) === undefined,
  );

  if (below.length === 0) return { ...page, threads };
  const meets = page.threads.some((thread) => stoodOf(thread)?.latestSeq === thread.latestSeq);

  if (meets) {
    const reached = reachedTo(held, floor);

    return heldOf([...threads, ...below], reached.before, reached.gaps);
  }

  const gap: ManagerThreadsGap = {
    below: Math.max(...below.map((thread) => thread.latestSeq)),
    ...(held.before === undefined ? undefined : { after: held.before }),
  };

  return heldOf([...threads, ...below], floor, [gap, ...(held.gaps ?? [])]);
}

/**
 * `held` with the page read below `before` laid on it, where its threads or
 * its newest gap are still read there; none where they no longer are, as
 * once a newer page took their place. Each thread of the page is laid where
 * its latest message places it, among those held: below them where no gap
 * stands, inside the newest gap where one does, and those under a gap the
 * page reached through after them. Note that a thread held as a launch
 * before kept it, under a gap, is the page's word where the page carries it:
 * one that moved into the gap since is laid where the page places it, its
 * old copy let go, as the service moved it; and one last active as held
 * takes the page's copy in its place, as a mark written elsewhere changes
 * it, but only where it stands as it did when the page was `asked`, so a
 * mark the account wrote while the page was read is never undone. One held
 * more lately than the page holds it stands as it is, and so does one the
 * page reaches past without carrying, which may have moved above `before`
 * as the page was read (`readPast`).
 */
function olderThreadsLaid(
  held: AppManagerThreadsPage | undefined,
  before: number,
  page: ManagerThreadsPageView,
  asked: AppManagerThreadsPage | undefined,
): AppManagerThreadsPage | undefined {
  if (held === undefined || held.before !== before) return undefined;
  const was = threadsByRoot(held);
  const stood = threadsByRoot(asked ?? { threads: [] });
  const carried = threadsByRoot(page);

  const fresh = page.threads.filter((thread) => {
    const kept = was.get(thread.agentId)?.get(thread.rootId);

    return kept === undefined || kept.latestSeq < thread.latestSeq;
  });

  const moved = threadsByRoot({ threads: fresh });

  const standing = held.threads.flatMap((thread): readonly ThreadView[] => {
    if (moved.get(thread.agentId)?.get(thread.rootId) !== undefined) return [];
    const answered = carried.get(thread.agentId)?.get(thread.rootId);

    const refreshed =
      answered !== undefined &&
      answered.latestSeq === thread.latestSeq &&
      stood.get(thread.agentId)?.get(thread.rootId) === thread &&
      JSON.stringify(answered) !== JSON.stringify(thread);

    return [refreshed ? answered : thread];
  });

  const reached = reachedTo(held, page.before);

  return heldOf(mergedByActivity(standing, fresh), reached.before, reached.gaps);
}

/**
 * The threads of `held` the page read below `before` reached past without
 * carrying: last active, as held, from the page's oldest up to `before`,
 * where the page holds every thread. Each was deleted since, or moved above
 * `before` as the page was read, which a newest page tells apart
 * (`settledGone`).
 */
function readPast(
  held: AppManagerThreadsPage | undefined,
  before: number,
  page: ManagerThreadsPageView,
): readonly ThreadView[] {
  const carried = threadsByRoot(page);
  const floor = page.before;

  return (held?.threads ?? []).filter(
    (thread) =>
      thread.latestSeq < before &&
      (floor === undefined || thread.latestSeq >= floor) &&
      carried.get(thread.agentId)?.get(thread.rootId) === undefined,
  );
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
  answers: HeldAnswers<AppManagerThreadsPage>,
  answered: () => void,
  settled: (
    page: ManagerThreadsPageView,
    held: AppManagerThreadsPage | undefined,
    joined: AppManagerThreadsPage,
  ) => AppManagerThreadsPage,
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
        // Note that a page kept from a launch before is joined as one read this session is, a gap standing where the page does not meet it (`threadsJoined`), so no thread it drew goes.
        const joins = dependencies.instant?.() === true;

        const held = answers.rows();

        answers.answered(joins ? settled(page, held, threadsJoined(held, page)) : page);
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

    /** The threads an older page reached past without carrying, by the account, then their Manager and root: deleted, or moved above where the page was read, which a newest page settles (`settledGone`). */
    const suspected = new Map<string, Map<string, Set<string>>>();

    const suspect = (userId: string, threads: readonly ThreadView[]) => {
      const byManager = suspected.get(userId) ?? new Map<string, Set<string>>();

      for (const thread of threads) {
        byManager.set(
          thread.agentId,
          (byManager.get(thread.agentId) ?? new Set()).add(thread.rootId),
        );
      }

      if (byManager.size > 0) suspected.set(userId, byManager);
    };

    /** Each of `userId`'s threads suspected gone that `carried` names cleared, since it stands, or since it was let go; those still suspected, if any. */
    const clearedBy = (userId: string, carried: readonly ThreadView[]) => {
      const byManager = suspected.get(userId);

      for (const thread of byManager === undefined ? [] : carried) {
        byManager?.get(thread.agentId)?.delete(thread.rootId);
      }

      const still = [...(byManager?.values() ?? [])].some((roots) => roots.size > 0);

      if (!still) suspected.delete(userId);

      return still ? byManager : undefined;
    };

    /**
     * `joined`, a newest page joined onto `held`, with each thread suspected
     * gone that it does not carry let go where the page proves it: the page
     * met the threads held, leaving no new gap, so it carries every thread
     * that moved since those it met were read, and no gap stands over the
     * thread, under which a thread that moved may yet stand unread. Note
     * that a suspicion the page cannot settle stands for the next.
     */
    const settledGone = (
      userId: string,
      page: ManagerThreadsPageView,
      held: AppManagerThreadsPage | undefined,
      joined: AppManagerThreadsPage,
    ): AppManagerThreadsPage => {
      const roots = clearedBy(userId, page.threads);
      const met = (joined.gaps?.length ?? 0) <= (held?.gaps?.length ?? 0);

      if (roots === undefined || !met) return joined;
      const top = joined.gaps === undefined ? undefined : joined.before;

      const settles = (thread: ThreadView) =>
        roots.get(thread.agentId)?.has(thread.rootId) === true &&
        (top === undefined || thread.latestSeq >= top);

      const gone = joined.threads.filter(settles);

      if (gone.length === 0) return joined;
      const threads = joined.threads.filter((thread) => !settles(thread));
      clearedBy(userId, gone);

      return { ...joined, threads };
    };

    const slice = yield* heldSlice<typeof LIVE_READ.MANAGER_THREADS, string>({
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate: dependencies.gate,
      follow: (userId, answers) =>
        followThreads(dependencies, userId, answers, answeredNow, (page, held, joined) =>
          settledGone(userId, page, held, joined),
        ),
      tell: dependencies.tell,
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : keptThreads(dependencies.held, () => dependencies.instant?.() === true),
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

        const asked = slice.rowsOf(userId);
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

        if (dependencies.accountId() !== userId) return { landed: false };
        const past = readPast(slice.rowsOf(userId), before, page.value);

        const landed = slice.paged(userId, (held) =>
          olderThreadsLaid(held, before, page.value, asked),
        );

        if (!landed) return { landed };
        clearedBy(userId, page.value.threads);
        suspect(userId, past);

        // Note that a thread suspected gone is settled by the newest page read again at once, since one deleted below it moves nothing the read would otherwise answer; and again after each page that closes a gap over one still suspected, which an earlier read could not settle.
        if (suspected.has(userId)) yield* slice.retry(userId);

        return { landed };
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
