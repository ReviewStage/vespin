import { AGENT_CALL_FAILURE, type AgentTranscriptOlderAnswer } from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
  type ManagerThreadsPageView,
  managerThreadsPageOf,
  managerThreadsPageViewSchema,
  threadClaimsReader,
} from "@repo/features/manager-threads-live";
import { READ_MARK, type ReadMark, unreadThroughOf } from "@repo/features/read-mark";
import { Deferred, Duration, Effect, Option, Schema, type Scope } from "effect";
import type { AppManagerThreads, AppManagerThreadsPage, ManagerThreadsGap } from "./app-state.js";
import { NO_KEYS_HELD } from "./app-state.js";
import { type FetchedKind, fetchedKind } from "./fetch-beside.js";
import { type HeldKeeping, type HeldKeptStore, keptHeld } from "./held-kept.js";
import { type HeldAnswers, type HeldRows, type HeldSlice, heldSlice } from "./live-collection.js";
import type { LiveFailure, SealedRead } from "./live-follow.js";
import { pushedFailure, pushLive } from "./live-push.js";

interface ThreadsUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

type ThreadsPart = keyof typeof MANAGER_THREADS_READ.parts;

export interface ManagerThreadsFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
    before?: number,
  ) => Effect.Effect<SealedRead<ThreadsPart> | ThreadsUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly now: () => number;
  readonly tell: (held: AppManagerThreads) => void;
  readonly held?: HeldKeptStore | undefined;
}

export interface ThreadMarkPress {
  readonly agentId: string;
  readonly thread: string;
  readonly readMark: ReadMark;
  readonly unreadFrom?: { readonly messageId: string; readonly sentAt: number };
}

export interface ThreadDonePress {
  readonly agentId: string;
  readonly thread: string;
  readonly done: boolean;
  readonly kept?: number | null | undefined;
}

export interface ThreadReminderPress {
  readonly agentId: string;
  readonly thread: string;
  readonly until: number | null;
  readonly messageId?: string | undefined;
}

export type HeldManagerThreads = HeldSlice<string> &
  HeldRows<string, AppManagerThreadsPage> & {
    readonly older: (before: number) => Effect.Effect<AgentTranscriptOlderAnswer>;
    readonly carried: Effect.Effect<void>;
    readonly taken: (userId: string | undefined, change: ThreadsChange) => Effect.Effect<void>;
  };

export type ThreadsChange = (page: ManagerThreadsPageView) => ManagerThreadsPageView;

export const MANAGER_THREADS_KIND: FetchedKind<ManagerThreadsPageView> =
  fetchedKind<ManagerThreadsPageView>();

type ThreadView = ManagerThreadsPageView["threads"][number];

const decodePage = Schema.decodeUnknownOption(MANAGER_THREADS_READ.rows);

const CARRY_WAIT = Duration.seconds(30);

function sealedOrGone(
  sealed: SealedRead<ThreadsPart> | ThreadsUnanswered,
  stands: boolean,
): SealedRead<ThreadsPart> | LiveFailure {
  return "failure" in sealed ? pushedFailure(sealed, stands) : sealed;
}

const KEPT_OLDER_CHARACTERS = 256 * 1024;

const KEPT_RUN_CHARACTERS = 512 * 1024;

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

function keptThreads(store: HeldKeptStore | undefined): HeldKeeping<string, AppManagerThreadsPage> {
  return keptHeld(store, {
    read: "managerThreadsRun",
    version: 2,
    entries: 1,
    characters: KEPT_RUN_CHARACTERS,
    keyOf: (userId: string) => userId,
    schema: managerThreadsPageViewSchema,
    keptOf: keptRunOf,
    rowsOf: (kept): AppManagerThreadsPage => kept,
  });
}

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

interface ThreadsReached {
  readonly before: number | undefined;
  readonly gaps: readonly ManagerThreadsGap[];
}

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

function byActivity(threads: readonly ThreadView[]): readonly ThreadView[] {
  return threads.toSorted((one, other) => other.latestSeq - one.latestSeq);
}

function unpinned(thread: ThreadView): ThreadView {
  const bare = (message: ThreadView["root"]) => ({ ...message, pinnedAt: null });

  return {
    ...thread,
    pinned: false,
    root: bare(thread.root),
    replies: thread.replies.map(bare),
    askedEarlier: thread.askedEarlier.map(bare),
  };
}

function unclaimed(held: ThreadView): ThreadView {
  const thread = held.pinned === true ? unpinned(held) : held;

  return threadClaimsReader(thread)
    ? { ...thread, mentionsUnread: false, asksReader: false, remindAt: null }
    : thread;
}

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

  const below = held.threads
    .filter(
      (thread) =>
        thread.latestSeq < floor && carried.get(thread.agentId)?.get(thread.rootId) === undefined,
    )
    .map(unclaimed);

  if (below.length === 0) return { ...page, threads };

  const meets = page.threads.some(
    (thread) => thread.latestSeq >= floor && stoodOf(thread)?.latestSeq === thread.latestSeq,
  );

  if (meets) {
    const reached = reachedTo(held, floor);

    return heldOf(byActivity([...threads, ...below]), reached.before, reached.gaps);
  }

  const gap: ManagerThreadsGap = {
    below: Math.max(...below.map((thread) => thread.latestSeq)),
    ...(held.before === undefined ? undefined : { after: held.before }),
  };

  return heldOf(byActivity([...threads, ...below]), floor, [gap, ...(held.gaps ?? [])]);
}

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

function pageAnswered(sealed: SealedRead<ThreadsPart>): Option.Option<ManagerThreadsPageView> {
  const { threads, messages } = sealed.queries;

  if (threads.rows === undefined || messages.rows === undefined) return Option.none();

  return Option.map(
    decodePage({ threads: threads.rows, messages: messages.rows }),
    managerThreadsPageOf,
  );
}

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
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;

  return pushLive({
    seal: (poll, after) =>
      stands()
        ? Effect.map(dependencies.seal(userId, poll, after), (sealed) =>
            sealedOrGone(sealed, stands()),
          )
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    rows: MANAGER_THREADS_READ.rows,
    decode: (rows) => Option.map(decodePage(rows), managerThreadsPageOf),
    publish: (page, cause) =>
      Effect.sync(() => {
        if (page === undefined) return answers.unanswered(cause);
        const held = answers.rows();

        answers.answered(settled(page, held, threadsJoined(held, page)));
        answered();
      }),
  });
}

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

function readMoved(held: ThreadView): Omit<ThreadView, "mentionsUnread"> {
  const { mentionsUnread: _mentionsUnread, ...moved } = held;

  return moved;
}

function threadMarked(held: ThreadView, press: ThreadMarkPress, now: number): ThreadView {
  const readThrough = Math.max(held.readThrough ?? now, now);

  switch (press.readMark) {
    case READ_MARK.READ:
      return { ...readMoved(held), readThrough, markedUnread: false, unread: false };
    case READ_MARK.SEEN:
      return { ...readMoved(held), readThrough, unread: held.markedUnread };
    case READ_MARK.UNREAD:
      return press.unreadFrom === undefined
        ? held
        : {
            ...readMoved(held),
            readThrough: unreadThroughOf(press.unreadFrom.sentAt),
            markedUnread: true,
            unread: true,
          };
  }
}

export function threadMarkChange(press: ThreadMarkPress, now: number): ThreadsChange {
  return (page) =>
    withThread(page, press.agentId, press.thread, (held) => threadMarked(held, press, now));
}

export function threadReminderChange(press: ThreadReminderPress): ThreadsChange {
  return (page) =>
    withThread(page, press.agentId, press.thread, (held) => threadReminded(held, press));
}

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

export function threadDoneChange(press: ThreadDonePress): ThreadsChange {
  return (page) =>
    withThread(page, press.agentId, press.thread, (held) => ({
      ...held,
      doneThrough: press.kept !== undefined ? press.kept : press.done ? held.lastActivityAt : null,
    }));
}

export function heldManagerThreads(
  dependencies: ManagerThreadsFollowDependencies,
): Effect.Effect<HeldManagerThreads, never, Scope.Scope> {
  return Effect.gen(function* () {
    let answered = Deferred.makeUnsafe<void>();

    const answeredNow = () => {
      Deferred.doneUnsafe(answered, Effect.void);
      answered = Deferred.makeUnsafe<void>();
    };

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

    const clearedBy = (userId: string, carried: readonly ThreadView[]) => {
      const byManager = suspected.get(userId);

      for (const thread of byManager === undefined ? [] : carried) {
        byManager?.get(thread.agentId)?.delete(thread.rootId);
      }

      const still = [...(byManager?.values() ?? [])].some((roots) => roots.size > 0);

      if (!still) suspected.delete(userId);

      return still ? byManager : undefined;
    };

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
      kept: keptThreads(dependencies.held),
    });

    const older = (before: number) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();

        if (!dependencies.gate() || userId === undefined) {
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

        if (suspected.has(userId)) yield* slice.retry(userId);

        return { landed };
      });

    const carried = Effect.asVoid(
      Effect.timeoutOption(
        Effect.suspend(() => Deferred.await(answered)),
        CARRY_WAIT,
      ),
    );

    const taken = (userId: string | undefined, change: ThreadsChange) =>
      Effect.sync(() => {
        if (userId !== undefined && dependencies.accountId() === userId) {
          slice.paged(userId, (held) => (held === undefined ? undefined : change(held)));
        }
      });

    return { ...slice, older, carried, taken };
  });
}
