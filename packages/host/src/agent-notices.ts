import type {
  AccountInboxAnswer,
  AccountInboxEntry,
  AccountInboxTask,
} from "@repo/features/account-inbox-wire";
import { LIMIT_REACHED_WORDS } from "@repo/features/agent-failure-words";
import { agentAtWork } from "@repo/features/agent-status";
import type { AgentAccountInboxAnswerView } from "@repo/features/agent-view";
import {
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentFailure,
  type AgentStatus,
  type AgentSummary,
  type ManagerNotice,
} from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_BADGE,
  FEED_NEED,
  FEED_NEED_WORDS,
  type FeedAgent,
  type FeedBadge,
  type FeedBadgeAt,
  type FeedSources,
  feedBadge,
  inboxFeedEntries,
} from "@repo/features/inbox-feed-model";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_FILTER, laterFilterOf, nextDueAt } from "@repo/features/later-model";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { type ManagedAgent, managerOfAgent } from "@repo/features/manager-of-agent";
import type { TaskSummary } from "@repo/features/task-wire";
import { countWords, TERM } from "@repo/features/words";
import { SOUND_WHEN, type SoundWhen } from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
import { Clock, Context, Duration, Effect, FiberHandle, type Scope, Stream } from "effect";
import type { AppInboxSlice, AppInboxWaitingItem } from "./app-state.js";
import type { ListMove } from "./list-moves.js";

const UNNAMED_PUSHES_KEPT = 2;

const BURST = Duration.millis(1500);

const UNNAMED_AGENT = "Your agent";

export const NOTICE_KIND = {
  MACHINE_COMMAND_ASK: "mac-command-ask",
  AGENT_FINISHED: "agent-finished",
  MANAGER_UPDATE: "manager-update",
  MANAGER_ALERT: "manager-alert",
  ITEM_ASKED: "item-asked",
  LATER_DUE: "later-due",
} as const;

export type NoticeSubject =
  | { readonly kind: typeof NOTICE_KIND.MACHINE_COMMAND_ASK; readonly askId: string }
  | { readonly kind: typeof NOTICE_KIND.AGENT_FINISHED; readonly agentId: string }
  | {
      readonly kind: typeof NOTICE_KIND.MANAGER_UPDATE | typeof NOTICE_KIND.MANAGER_ALERT;
      readonly messageId: string;
    }
  | { readonly kind: typeof NOTICE_KIND.ITEM_ASKED; readonly itemId: string }
  | { readonly kind: typeof NOTICE_KIND.LATER_DUE; readonly laterId: string };

const UPDATE_KINDS: ReadonlySet<NoticeSubject["kind"]> = new Set([
  NOTICE_KIND.AGENT_FINISHED,
  NOTICE_KIND.MANAGER_UPDATE,
]);

interface SoundChoice {
  readonly when: SoundWhen;
  readonly sound: CompletionSound;
  readonly askSound: CompletionSound;
}

interface Told {
  readonly kind: Exclude<
    NoticeSubject["kind"],
    typeof NOTICE_KIND.MACHINE_COMMAND_ASK | typeof NOTICE_KIND.LATER_DUE
  >;
  readonly title: string;
  readonly body: string;
  readonly place: LinkDestination;
}

export interface AgentNotice {
  subject: NoticeSubject;
  title: string;
  body: string;
  onClick: () => void;
}

export interface AgentNoticeDoorsSurface {
  post(notice: AgentNotice): void;
  badge(badge: FeedBadge): void;
  waitingCount(count: number): void;
  chime(sound: CompletionSound): void;
}

export class AgentNoticeDoors extends Context.Service<AgentNoticeDoors, AgentNoticeDoorsSurface>()(
  "@repo/desktop/AgentNoticeDoors",
) {}

function guardedDoors(
  doors: AgentNoticeDoorsSurface,
  report: (message: string) => void,
): AgentNoticeDoorsSurface {
  const guarded =
    <Said>(door: string, say: (said: Said) => void) =>
    (said: Said): void => {
      try {
        say(said);
      } catch (defect) {
        report(
          `the notice's ${door} door failed: ${defect instanceof Error ? defect.message : String(defect)}`,
        );
      }
    };

  return {
    post: guarded("post", (notice: AgentNotice) => doors.post(notice)),
    badge: guarded("badge", (badge: FeedBadge) => doors.badge(badge)),
    waitingCount: guarded("waiting count", (count: number) => doors.waitingCount(count)),
    chime: guarded("chime", (sound: CompletionSound) => doors.chime(sound)),
  };
}

export interface AgentNoticesDependencies {
  onUnseenChanged: (unseen: readonly string[]) => void;
  onPanelFocusChanged: (listener: (focused: boolean) => void) => () => void;
  signedInAs: () => string | undefined;
  accountId: () => string | undefined;
  onAccountChanged: (listener: (signedInAs: string | undefined) => void) => () => void;
  followAccountInbox: () => Stream.Stream<AgentAccountInboxAnswerView>;
  accounts: Stream.Stream<string | undefined>;
  onInboxChanged: (inbox: AppInboxSlice) => void;
  inboxFeed: Stream.Stream<InboxFeedCounted | undefined>;
  later: Stream.Stream<LaterHeld | undefined>;
  remindsLater: boolean;
  sound: () => SoundChoice;
  notify: () => boolean;
  tasks: ReadonlyMap<string, Pick<TaskSummary, "name" | "manager">>;
  open: (place: LinkDestination) => void;
  report: (line: string) => void;
}

export interface LaterHeld {
  readonly rows: readonly LaterLiveRow[];
  readonly fresh: boolean;
}

export type InboxFeedCounted = Omit<FeedSources<unknown, InboxRow, FeedAgent>, "now" | "managerId">;

export interface AgentNotices {
  observeAgents(agents: readonly AgentSummary[]): void;
  observeStatus(agentId: string, status: AgentStatus): void;
  observeMessaged(agent: AgentSummary): void;
  observeTaskGone(taskId: string): void;
  observeFollowed(agents: readonly AgentSummary[], taskIds: readonly string[]): void;
  observeFollowedMoved(
    agents: readonly ListMove<AgentSummary>[],
    tasks: readonly ListMove<{ readonly id: string }>[],
  ): void;
  shown(agentId: string | null): void;
  seen(agentId: string): void;
  heard(subject: NoticeSubject): void;
}

interface HeldAgent extends ManagedAgent {
  kind: AgentSummary["kind"];
  notice: ManagerNotice | undefined;
  status: AgentStatus;
  failure: AgentFailure | undefined;
  turnId: string | null;
  pastTurns: ReadonlySet<string>;
  startedBy: string | undefined;
  title: string | null;
}

function waitingOnAccount(
  answer: AccountInboxAnswer,
  accountId: string | undefined,
): AccountInboxAnswer {
  if (accountId === undefined) return answer;

  const ownOf = (item: AccountInboxEntry) => {
    const waitsOn = item.waitsOn ?? item.startedBy;

    return waitsOn === undefined || waitsOn === accountId;
  };

  return { ...answer, items: answer.items.filter(ownOf) };
}

function reminderOf(item: { readonly remindAt?: number | null }): {
  readonly remindAt?: number;
} {
  return item.remindAt === undefined || item.remindAt === null ? {} : { remindAt: item.remindAt };
}

function laterPlace(subject: LaterLiveRow["subject"]): LinkDestination | undefined {
  if (subject.kind !== LATER_SUBJECT.MESSAGE) return undefined;
  const task = subject.taskId === null ? undefined : { taskId: subject.taskId };

  if (subject.agentId !== null && subject.chatId !== null) {
    return {
      kind: LINK_DESTINATION.MESSAGE,
      ...task,
      agentId: subject.agentId,
      messageId: subject.chatId,
    };
  }

  if (subject.itemId === null) return undefined;

  return {
    kind: LINK_DESTINATION.INBOX_ITEM,
    ...task,
    itemId: subject.itemId,
    messageId: subject.messageId,
  };
}

function earliest(one: number | undefined, other: number | undefined): number | undefined {
  if (one === undefined) return other;

  return other === undefined ? one : Math.min(one, other);
}

function waitingTasks(items: readonly AccountInboxEntry[]): AppInboxSlice["waiting"] {
  const tasks = new Map<string, AppInboxWaitingItem[]>();

  for (const item of items) {
    const { taskId } = item;

    if (taskId === null) continue;

    const waiting = {
      id: item.id,
      agentId: item.agentId,
      title: item.title,
      postedAt: item.postedAt,
      ...(item.asking === undefined ? undefined : { asking: item.asking }),
      ...reminderOf(item),
    };

    const held = tasks.get(taskId);

    if (held === undefined) tasks.set(taskId, [waiting]);
    else held.push(waiting);
  }

  return [...tasks].map(([taskId, held]) => ({ taskId, items: held }));
}

function dueBy(now: number): (item: { readonly remindAt?: number | null }) => boolean {
  return (item) => item.remindAt === undefined || item.remindAt === null || item.remindAt <= now;
}

type InboxAnswered = Pick<AccountInboxAnswer, "items" | "tasks" | "failedRuns">;

function waitingCountAt(answer: InboxAnswered, now: number): number {
  return answer.items.filter(dueBy(now)).length;
}

const NOTHING_WAITING: InboxAnswered = { items: [], tasks: [] };

function sameTasks(one: readonly AccountInboxTask[], other: readonly AccountInboxTask[]): boolean {
  return (
    one.length === other.length &&
    one.every((task, at) => {
      const was = other[at];

      return (
        was !== undefined &&
        was.taskId === task.taskId &&
        was.items === task.items &&
        was.toDo === task.toDo &&
        was.updatedAt === task.updatedAt
      );
    })
  );
}

function agentsCounted(count: number): string {
  return countWords(count, TERM.AGENT);
}

function noticeOf(burst: readonly Told[]): Omit<AgentNotice, "subject" | "onClick"> & {
  readonly place: LinkDestination;
} {
  const [only, ...rest] = burst;

  if (only !== undefined && rest.length === 0) return only;
  const finished = burst.filter((told) => told.kind === NOTICE_KIND.AGENT_FINISHED);
  const updates = burst.filter((told) => told.kind === NOTICE_KIND.MANAGER_UPDATE);
  const asks = burst.filter((told) => !UPDATE_KINDS.has(told.kind));
  const settled = burst.length - asks.length;

  const said = [
    ...(finished.length > 0 ? [`${agentsCounted(finished.length)} finished`] : []),
    ...(updates.length > 0 ? [countWords(updates.length, TERM.UPDATE)] : []),
    ...(asks.length > 0
      ? [`${settled > 0 ? asks.length : agentsCounted(asks.length)} need you`]
      : []),
  ];

  const inInbox = asks.some((told) => told.kind === NOTICE_KIND.ITEM_ASKED);
  const newest = asks.at(-1) ?? burst.at(-1);

  return {
    title: said.join(", "),
    body: [...new Set(burst.map((told) => told.title))].join(", "),
    place: inInbox || newest === undefined ? { kind: LINK_DESTINATION.INBOX } : newest.place,
  };
}

export const createAgentNotices = /* @__PURE__ */ Effect.fn("desktop/createAgentNotices")(
  function* (
    dependencies: AgentNoticesDependencies,
  ): Effect.fn.Return<AgentNotices, never, Scope.Scope | AgentNoticeDoors> {
    const { onUnseenChanged, report } = dependencies;
    const doors = guardedDoors(yield* AgentNoticeDoors, report);
    const clock = yield* Clock.Clock;
    const ledger = new Map<string, HeldAgent>();
    const unseen = new Set<string>();
    let followedAgents = new Set<string>();
    let followedTasks = new Set<string>();
    const unnamedPushes = new Map<string, number>();
    let shownAgent: string | null = null;
    let focused = false;
    let holder: string | undefined;
    let waiting: AccountInboxAnswer | undefined;
    let waitingReader: string | undefined;
    let asking: ReadonlySet<string> | undefined;
    let chimedAt: number | undefined;
    let chimedAsking = false;
    let gathering: Told[] = [];
    const forkGathering = yield* FiberHandle.makeRuntime<never, never, void>();

    function publishUnseen(): void {
      onUnseenChanged([...unseen]);
    }

    function notify(subject: NoticeSubject, told: Told): void {
      if (focused || !dependencies.notify()) return;
      gathering.push(told);

      if (gathering.length > 1) return;
      const teller = dependencies.signedInAs();
      forkGathering(
        Effect.andThen(
          Effect.sleep(BURST),
          Effect.sync(() => {
            const burst = gathering;
            gathering = [];

            if (focused || !dependencies.notify() || dependencies.signedInAs() !== teller) return;
            const { title, body, place } = noticeOf(burst);
            doors.post({ subject, title, body, onClick: () => dependencies.open(place) });
          }),
        ),
      );
    }

    function heard(subject: NoticeSubject, told?: Told): void {
      if (told !== undefined) notify(subject, told);
      const { when, sound, askSound } = dependencies.sound();

      if (when === SOUND_WHEN.OFF || (when === SOUND_WHEN.BACKGROUND && focused)) return;
      const asking = !UPDATE_KINDS.has(subject.kind);
      const now = clock.currentTimeMillisUnsafe();
      const inBurst = chimedAt !== undefined && now - chimedAt < Duration.toMillis(BURST);

      if (inBurst && (chimedAsking || !asking)) return;
      chimedAt = now;
      chimedAsking = asking;
      doors.chime(asking ? askSound : sound);
    }

    function underManager(agent: HeldAgent): boolean {
      const managerIds = new Set(
        [...ledger].flatMap(([id, held]) => (held.kind === AGENT_KIND.MANAGER ? [id] : [])),
      );

      return managerOfAgent(agent, dependencies.tasks, managerIds) !== undefined;
    }

    function noticed(agentId: string, agent: HeldAgent, notice: ManagerNotice): void {
      if (notice.to !== dependencies.accountId()) return;
      const kind = notice.needsYou ? NOTICE_KIND.MANAGER_ALERT : NOTICE_KIND.MANAGER_UPDATE;
      heard(
        { kind, messageId: notice.messageId },
        {
          kind,
          title: agent.title ?? UNNAMED_AGENT,
          body: notice.text,
          place: {
            kind: LINK_DESTINATION.MESSAGE,
            ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
            agentId,
            messageId: notice.messageId,
          },
        },
      );
    }

    function ended(agentId: string, agent: HeldAgent): void {
      const failed = agent.status === AGENT_STATUS.FAILED;

      if (agent.status !== AGENT_STATUS.COMPLETED && !failed) return;

      if (agent.kind === AGENT_KIND.MANAGER && !failed) return;

      const accountId = dependencies.accountId();

      if (
        accountId !== undefined &&
        agent.startedBy === accountId &&
        (failed || !underManager(agent))
      ) {
        const taskName =
          agent.taskId === null ? undefined : dependencies.tasks.get(agent.taskId)?.name;

        heard(
          { kind: NOTICE_KIND.AGENT_FINISHED, agentId },
          {
            kind: NOTICE_KIND.AGENT_FINISHED,
            title: agent.title ?? taskName ?? UNNAMED_AGENT,
            body: !failed
              ? "Your agent finished."
              : agent.failure === AGENT_FAILURE.PLAN_LIMIT
                ? LIMIT_REACHED_WORDS
                : "Your agent failed.",
            place: {
              kind: LINK_DESTINATION.AGENT,
              ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
              agentId,
            },
          },
        );
      }

      if (focused && shownAgent === agentId) return;
      unseen.add(agentId);
      publishUnseen();
    }

    function sliceOf(answer: InboxAnswered): AppInboxSlice {
      return {
        waiting: waitingTasks(answer.items),
        tasks: answer.tasks.map(({ taskId, ...holding }) => ({
          ...holding,
          taskId,
        })),
        failedRuns: answer.failedRuns ?? [],
      };
    }

    const reminders = yield* FiberHandle.make<void>();

    let badged: InboxAnswered = NOTHING_WAITING;
    let feed: InboxFeedCounted | undefined;
    let later: LaterHeld | undefined;
    let laterUpcoming: ReadonlyMap<string, number> = new Map();

    function postLaterDue(row: LaterLiveRow): Effect.Effect<void> {
      return Effect.gen(function* () {
        const place = laterPlace(row.subject);

        if (place === undefined || row.subject.kind !== LATER_SUBJECT.MESSAGE) return;
        const subject = { kind: NOTICE_KIND.LATER_DUE, laterId: row.id };
        heard(subject);

        if (focused || !dependencies.notify()) return;

        const { markdownPlainText } = yield* Effect.promise(
          () => import("@repo/features/markdown-plain-text"),
        );

        doors.post({
          subject,
          title: FEED_NEED_WORDS[FEED_NEED.REMINDER],
          body: markdownPlainText(row.subject.preview),
          onClick: () => dependencies.open(place),
        });
      });
    }

    function laterCameDue(now: number): readonly LaterLiveRow[] {
      const held = later;
      const was = laterUpcoming;

      if (held === undefined) {
        laterUpcoming = new Map();

        return [];
      }

      const upcoming = held.rows.flatMap((row) =>
        laterFilterOf(row, now) === LATER_FILTER.UPCOMING && row.remindAt !== null
          ? [[row.id, row.remindAt] as const]
          : [],
      );

      if (!held.fresh) {
        laterUpcoming = new Map([...was, ...upcoming]);

        return [];
      }

      laterUpcoming = new Map(upcoming);

      return held.rows.filter(
        (row) =>
          was.get(row.id) === row.remindAt && laterFilterOf(row, now) === LATER_FILTER.OVERDUE,
      );
    }

    function waitingBadgeAt(answer: InboxAnswered, now: number): FeedBadgeAt {
      const count = waitingCountAt(answer, now);
      const changesAt = nextDueOf(answer, now);

      const badge: FeedBadge =
        count > 0 ? { kind: FEED_BADGE.COUNT, count } : { kind: FEED_BADGE.NONE };

      return changesAt === undefined ? { badge } : { badge, changesAt };
    }

    function badgeAt(now: number): FeedBadgeAt {
      if (feed === undefined) return waitingBadgeAt(badged, now);

      return feedBadge(inboxFeedEntries({ ...feed, now }));
    }

    function nextDueOf(answer: InboxAnswered, now: number): number | undefined {
      let next: number | undefined;

      for (const { remindAt } of answer.items) {
        if (remindAt === undefined || remindAt === null || remindAt <= now) continue;

        if (next === undefined || remindAt < next) next = remindAt;
      }

      return next;
    }

    const badgeAsDue: Effect.Effect<void> = Effect.gen(function* () {
      for (;;) {
        const now = yield* Clock.currentTimeMillis;
        yield* Effect.uninterruptible(
          Effect.suspend(() => Effect.forEach(laterCameDue(now), postLaterDue, { discard: true })),
        );
        const { badge, changesAt: badgeChangesAt } = badgeAt(now);
        doors.badge(badge);

        const changesAt = earliest(
          badgeChangesAt,
          later === undefined ? undefined : nextDueAt(later.rows, now),
        );

        if (changesAt === undefined) return;
        yield* Effect.sleep(Duration.millis(changesAt - now));
      }
    });

    const rebadge: Effect.Effect<void> = Effect.asVoid(
      Effect.suspend(() => FiberHandle.run(reminders, badgeAsDue)),
    );

    function publishWaiting(answer: InboxAnswered): Effect.Effect<void> {
      dependencies.onInboxChanged(sliceOf(answer));
      badged = answer;

      return rebadge;
    }

    const counting = yield* FiberHandle.make<void>();

    const countAsDue = (answer: InboxAnswered): Effect.Effect<void> =>
      Effect.gen(function* () {
        for (;;) {
          const now = yield* Clock.currentTimeMillis;
          doors.waitingCount(waitingCountAt(answer, now));
          const changesAt = nextDueOf(answer, now);

          if (changesAt === undefined) return;
          yield* Effect.sleep(Duration.millis(changesAt - now));
        }
      });

    function observeWaiting(
      read: AccountInboxAnswer & { readonly kept?: true },
    ): Effect.Effect<void> {
      const answer = waitingOnAccount(read, dependencies.accountId());

      if (read.kept === true) return observeAnswer(answer);
      observeAsking(answer);

      return Effect.andThen(FiberHandle.run(counting, countAsDue(answer)), observeAnswer(answer));
    }

    function observeAnswer(answer: AccountInboxAnswer): Effect.Effect<void> {
      const was = waiting;

      if (was?.cursor === answer.cursor && was.items.length === answer.items.length) {
        if (sameTasks(was.tasks, answer.tasks)) return Effect.void;
        const moved = { ...was, tasks: answer.tasks };
        waiting = moved;
        dependencies.onInboxChanged(sliceOf(moved));

        return Effect.void;
      }

      waiting = answer;

      return publishWaiting(answer);
    }

    function observeAsking(answer: InboxAnswered): void {
      const was = asking;
      const now = new Map<string, Told>();

      for (const item of answer.items) {
        if (item.asking !== true) continue;
        now.set(item.id, {
          kind: NOTICE_KIND.ITEM_ASKED,
          title:
            (item.taskId === null ? undefined : dependencies.tasks.get(item.taskId)?.name) ??
            item.agentTitle ??
            UNNAMED_AGENT,
          body: item.title,
          place: {
            kind: LINK_DESTINATION.INBOX_ITEM,
            ...(item.taskId === null ? undefined : { taskId: item.taskId }),
            itemId: item.id,
          },
        });
      }

      asking = new Set(now.keys());

      if (was === undefined) return;

      for (const [itemId, told] of now) {
        if (!was.has(itemId)) heard({ kind: NOTICE_KIND.ITEM_ASKED, itemId }, told);
      }
    }

    const waitingOf = (reader: string | undefined): Effect.Effect<void> =>
      Effect.suspend(() => {
        waiting = undefined;
        asking = undefined;

        if (waitingReader !== undefined) doors.waitingCount(0);
        waitingReader = reader;

        const letGo = Effect.andThen(FiberHandle.clear(counting), publishWaiting(NOTHING_WAITING));

        if (reader === undefined) return letGo;

        const look = (answer: AgentAccountInboxAnswerView) =>
          Effect.catchDefect(
            Effect.suspend(() => {
              if (dependencies.signedInAs() !== reader || "failure" in answer) return Effect.void;

              return observeWaiting(answer);
            }),
            (defect) =>
              Effect.sync(() =>
                report(
                  `the inbox answer could not be noted: ${defect instanceof Error ? defect.message : String(defect)}`,
                ),
              ),
          );

        return Effect.andThen(letGo, Stream.runForEach(dependencies.followAccountInbox(), look));
      });

    function observe(agentId: string, read: HeldAgent): void {
      const before = ledger.get(agentId);

      const newer =
        read.notice !== undefined &&
        read.notice.messageId !== before?.notice?.messageId &&
        read.notice.at >= (before?.notice?.at ?? 0);

      const notice = newer ? read.notice : before?.notice;
      const next = { ...read, notice };
      const was = before === undefined ? undefined : { ...before, notice };

      if (was !== undefined && notice !== undefined && newer) {
        ledger.set(agentId, was);
        noticed(agentId, next, notice);
      }

      if (was === undefined) {
        if (ledger.size === 0) holder = dependencies.signedInAs();
        ledger.set(agentId, next);

        if (!followedAgents.has(agentId)) unnamedPushes.set(agentId, 0);

        return;
      }

      if (next.turnId === null ? was.turnId !== null : was.pastTurns.has(next.turnId)) return;
      const startedBy = next.startedBy ?? was.startedBy;
      const title = next.title ?? was.title;

      if (was.turnId === next.turnId) {
        if (!agentAtWork(was.status)) return;
        const held = { ...next, pastTurns: was.pastTurns, startedBy, title };
        ledger.set(agentId, held);

        if (agentAtWork(next.status)) return;
        ended(agentId, held);

        return;
      }

      const pastTurns = new Set(was.pastTurns);

      if (was.turnId !== null) pastTurns.add(was.turnId);
      const held = { ...next, pastTurns, startedBy, title };
      ledger.set(agentId, held);

      if (!agentAtWork(next.status)) ended(agentId, held);
    }

    function letGo(agentIds: Iterable<string>): void {
      let dotted = false;

      for (const agentId of agentIds) {
        ledger.delete(agentId);
        unnamedPushes.delete(agentId);

        if (unseen.delete(agentId)) dotted = true;
      }

      if (dotted) publishUnseen();
    }

    function forget(keep: (agent: HeldAgent, agentId: string) => boolean): void {
      letGo([...ledger].flatMap(([agentId, agent]) => (keep(agent, agentId) ? [] : [agentId])));
    }

    function pushedUnnamed(agentId: string): boolean {
      const pushes = (unnamedPushes.get(agentId) ?? 0) + 1;
      unnamedPushes.set(agentId, pushes);

      return pushes <= UNNAMED_PUSHES_KEPT;
    }

    function seen(agentId: string | null): void {
      if (agentId === null || !unseen.delete(agentId)) return;
      publishUnseen();
    }

    function heldOf(
      agent: Pick<
        AgentSummary,
        | "taskId"
        | "status"
        | "turn"
        | "turnId"
        | "startedBy"
        | "startedByAgentId"
        | "title"
        | "kind"
        | "notice"
      >,
    ): HeldAgent {
      return {
        taskId: agent.taskId,
        startedByAgentId: agent.startedByAgentId,
        kind: agent.kind,
        notice: agent.notice,
        status: agent.status,
        failure: agent.turn?.failure,
        turnId: agent.turnId,
        pastTurns: new Set(),
        startedBy: agent.startedBy?.userId,
        title: agent.title,
      };
    }

    const notices: AgentNotices = {
      observeAgents: (agents) => {
        for (const agent of agents) observe(agent.id, heldOf(agent));
      },
      observeMessaged: (agent) => observe(agent.id, heldOf(agent)),
      observeStatus: (agentId, status) => {
        const held = ledger.get(agentId);

        if (held !== undefined) observe(agentId, { ...held, status });
      },
      observeTaskGone: (taskId) => forget((agent) => agent.taskId !== taskId),
      observeFollowed: (agents, taskIds) => {
        followedTasks = new Set(taskIds);
        const named = new Set(agents.map((agent) => agent.id));
        forget((agent, agentId) => {
          if (agent.taskId === null) return true;

          if (!followedTasks.has(agent.taskId)) return false;

          if (named.has(agentId)) return true;

          if (followedAgents.has(agentId)) return false;

          return pushedUnnamed(agentId);
        });

        for (const agentId of named) unnamedPushes.delete(agentId);

        followedAgents = named;
        notices.observeAgents(agents);
      },
      observeFollowedMoved: (agents, tasks) => {
        for (const { was, now } of tasks) {
          if (now !== undefined) followedTasks.add(now.id);
          else if (was !== undefined) followedTasks.delete(was.id);
        }

        if (agents.length === 0) return;
        const named: AgentSummary[] = [];
        const gone: string[] = [];

        for (const { was, now } of agents) {
          if (now !== undefined) {
            followedAgents.add(now.id);
            unnamedPushes.delete(now.id);
            named.push(now);
          } else if (was !== undefined && followedAgents.delete(was.id)) gone.push(was.id);
        }

        for (const [agentId] of unnamedPushes) {
          const agent = ledger.get(agentId);

          if (agent?.taskId === null) continue;

          if (agent === undefined || !followedTasks.has(agent.taskId) || !pushedUnnamed(agentId)) {
            gone.push(agentId);
          }
        }

        letGo(gone);
        notices.observeAgents(named);
      },
      shown: (agentId) => {
        shownAgent = agentId;
        seen(agentId);
      },
      seen,
      heard: (subject) => heard(subject),
    };

    yield* Effect.forkScoped(
      Stream.runForEach(dependencies.inboxFeed, (next) =>
        Effect.catchDefect(
          Effect.suspend(() => {
            feed = next;

            return rebadge;
          }),
          (defect) =>
            Effect.sync(() =>
              report(
                `the Inbox feed could not be counted: ${defect instanceof Error ? defect.message : String(defect)}`,
              ),
            ),
        ),
      ),
    );
    yield* Effect.forkScoped(
      Stream.runForEach(dependencies.remindsLater ? dependencies.later : Stream.never, (next) =>
        Effect.catchDefect(
          Effect.suspend(() => {
            later = next;

            return rebadge;
          }),
          (defect) =>
            Effect.sync(() =>
              report(
                `the Later items could not be watched: ${defect instanceof Error ? defect.message : String(defect)}`,
              ),
            ),
        ),
      ),
    );
    yield* Effect.forkScoped(
      Stream.runDrain(
        Stream.switchMap(Stream.changes(dependencies.accounts), (reader) =>
          Stream.fromEffect(waitingOf(reader)),
        ),
      ),
    );
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        dependencies.onPanelFocusChanged((next) => {
          focused = next;

          if (focused) seen(shownAgent);
        }),
      ),
      (unsubscribe) => Effect.sync(unsubscribe),
    );
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        dependencies.onAccountChanged((signedInAs) => {
          if (ledger.size === 0 || signedInAs === holder) return;
          forget(() => false);
        }),
      ),
      (unsubscribe) => Effect.sync(unsubscribe),
    );

    return notices;
  },
);
