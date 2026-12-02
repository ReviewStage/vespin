import type {
  AccountInboxAnswer,
  AccountInboxEntry,
  AccountInboxTask,
} from "@repo/features/account-inbox-wire";
import { LIMIT_REACHED_WORDS } from "@repo/features/agent-failure-words";
import type { AgentAccountInboxAnswerView } from "@repo/features/agent-view";
import {
  AGENT_FAILURE,
  AGENT_STATUS,
  type AgentFailure,
  type AgentStatus,
  type AgentSummary,
} from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_BADGE,
  type FeedAgent,
  type FeedBadge,
  type FeedBadgeAt,
  type FeedSources,
  feedBadge,
  inboxFeedEntries,
} from "@repo/features/inbox-feed-model";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { SOUND_WHEN, type SoundWhen } from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
import { Clock, Context, Duration, Effect, FiberHandle, type Scope, Stream } from "effect";
import type { AppInboxSlice, AppInboxWaitingItem } from "./app-state.js";
import type { ListMove } from "./list-moves.js";

/**
 * agent-notices.ts -- keeps where each coding agent stands and what waits across the account, for the window's marks and counts: the ledger of each agent's turn, fed by the plan list followed live, the follow of what waits, and the Dock's badge.
 *
 * Nothing here announces anything the developer did not ask for. An agent's
 * turn ending, an Inbox item posted, or an automation's run failing to start
 * is said by the window's own marks and counts, focused or behind, and by no
 * toast, since news the developer did not ask for interrupts more than it
 * tells: the agent's unseen dot, the Inbox's counts and the Dock's badge,
 * and the Automations failed mark. A command waiting on this Mac is always
 * posted as a notification (`client/client-notices.ts`), through the same
 * doors, since Ask every time is the developer's own ask to be asked. The
 * rest is told only where the developer turned it on, Settings › Account ›
 * Sounds: as a turn of an agent the account started ends, completed or
 * failed and never a Stop, and as an item asking the account something is
 * posted, a sound plays (`soundWhen`), as it does as a command waits on this
 * Mac, in the background only while the window is behind; and the OS posts
 * a notification (`turnNotifications`), only while the window is behind,
 * naming the agent or its task and saying it finished or failed, or naming
 * the task and the question asked, its click opening the agent's tab or the
 * Inbox item. Note that those names then reach the OS's notification
 * center, which is why the notification waits on the developer's switch.
 * A burst sounds once and posts one notification counting its news. Each
 * is heard in one place (`heard`), which chimes and posts through the
 * doors, in one window of the app. The phone is opted into apart from this:
 * the service pushes the iOS app an Inbox item waiting on the member and a
 * failed run of theirs (`@repo/service`'s `push/inbox-pushes.ts`) once the
 * member grants it iOS notification permission, and reads no
 * `turnNotifications`, since that grant is the developer's own ask.
 *
 * The panel reads an agent's status only while its tab is on screen, so
 * main keeps a ledger of its own, fed by every coding-agent answer that
 * passes through the acts (a list, a Start, a Stop, a transcript page) and
 * by the plan list, followed live over Neon Realtime, which carries every
 * agent on a plan as each moves, so an agent on a plan the developer has
 * left is still heard and nothing is read on a clock. The ledger keys an agent's run by the turn its status is
 * read from (`turnId`): a status that moves from still writing to ended under
 * one turn is that turn's end, marked once as the agent's unseen dot, until
 * its tab is shown or the window comes forward on it, and not at all while
 * the window is focused on that agent's tab, where the developer sees the
 * end for themselves. A message to an agent that had ended reads it running
 * under the ended turn's id until its harness opens the next turn, which is the old
 * run read again and not a new one: the ledger keeps the end it marked until
 * the new turn's id arrives, whose own end is the next dot. A list that
 * landed late, describing a turn the agent has left behind, says nothing
 * newer. A Stop is the developer's own and leaves no dot. The ledger is this
 * launch's and this account's, so an agent that ended before the app watched
 * it, or while the app was not running, is not dotted, a reload of the window
 * dots nothing twice, and an account that signs out takes its agents with
 * it. Only another account is a change of hands: the account's own session
 * renewing, which it does mid-run, says the same account again and keeps the
 * ledger, or an agent running across the renewal would be first seen again
 * already ended and never dotted.
 *
 * The notices hold one more read of their own: what waits on the developer
 * across the account's tasks, every open inbox item, followed over Neon
 * Realtime for as long as an account is signed in, so an item an agent posts
 * is heard whichever task is open, or none, and whichever Mac started the
 * agent. Of those, only the items of agents the account started wait on
 * it, since an agent runs on its starter's keys and asks its starter: each
 * answer is written whole as each task's open items of those, which the
 * sidebar counts; every task holding any member's item is listed for the
 * Inbox. The Dock's badge is Slack's, while the account has the Inbox feed
 * on: how many of the feed's threads need the developer, every workspace's,
 * by the rule the sidebar's Inbox row counts each workspace's by, else a dot
 * where one is unread, else nothing (`feedBadge`), read from the feed the
 * windows draw (`inboxFeed`) and weighed again as each reminder in it comes
 * due. While the account has the feed off, it counts what waits as the
 * Inbox's Open lists it: every open item, a question and a notice not yet
 * acknowledged alike, but those whose reminder is set for later than now,
 * each counted again the moment its reminder comes due. The same read carries the newest
 * run of each of the account's own automations that failed to start lately,
 * which is written for the window's Automations to mark until that
 * automation is opened, and counts on no badge, since nothing answers it.
 * Another account, or nobody, ends the follow of the last, and lets go of
 * its items, its counts, and its badge before anything of the next is read.
 */

/** The statuses under which an agent may still write, which is when its task is watched. */
const WRITING_STATUSES: ReadonlySet<AgentStatus> = new Set([
  AGENT_STATUS.STARTING,
  AGENT_STATUS.RUNNING,
]);

/** How many pushes of the followed list in a row may leave out an agent only a Start answered before the ledger lets it go. */
const UNNAMED_PUSHES_KEPT = 2;

/** How long after a chime the news heard is told by that one chime rather than one of its own, so a burst of ends sounds once; and how long a notification gathers the news heard after its first, so a burst of ends posts once. */
const BURST = Duration.millis(1500);

/** What names an agent in a notification where neither it nor its task has a name yet. */
const UNNAMED_AGENT = "Your agent";

/** What kind of event a notice tells of. */
export const NOTICE_KIND = {
  /** A command an agent asked to run on this Mac waits on the developer (`client/client-notices.ts`). */
  MACHINE_COMMAND_ASK: "mac-command-ask",
  /** A turn of an agent the account started ended, completed or failed. */
  AGENT_FINISHED: "agent-finished",
  /** An inbox item asking the account something was posted. */
  ITEM_ASKED: "item-asked",
} as const;

/** The event a notice tells of, by the identifiers that name it. */
export type NoticeSubject =
  | { readonly kind: typeof NOTICE_KIND.MACHINE_COMMAND_ASK; readonly askId: string }
  | { readonly kind: typeof NOTICE_KIND.AGENT_FINISHED; readonly agentId: string }
  | { readonly kind: typeof NOTICE_KIND.ITEM_ASKED; readonly itemId: string };

/** When a sound plays as news is heard, and which one for a finish and for an ask, as the account's preferences hold them now. */
interface SoundChoice {
  readonly when: SoundWhen;
  /** What an agent's finish plays (`completionSound`). */
  readonly sound: CompletionSound;
  /** What something new that needs the account plays, a question or a command waiting on this Mac (`askSound`). */
  readonly askSound: CompletionSound;
}

/** What one piece of news says in a notification, and the place its click opens. */
interface Told {
  readonly kind: typeof NOTICE_KIND.AGENT_FINISHED | typeof NOTICE_KIND.ITEM_ASKED;
  readonly title: string;
  readonly body: string;
  readonly place: LinkDestination;
}

/** The notification as the OS posts it: the event it tells of, what it says, and what its click does. */
export interface AgentNotice {
  subject: NoticeSubject;
  title: string;
  body: string;
  onClick: () => void;
}

/**
 * The doors a notice leaves this process through: the OS's notification,
 * which a command waiting on this Mac posts (`client/client-notices.ts`), as
 * does news where the account turned notifications on (`heard`), the Dock's
 * badge, and the chime. A service rather than a dependency handed
 * in, because it is this process's door to Electron, so a test stands a Layer
 * of its own on it.
 */
export interface AgentNoticeDoorsSurface {
  post(notice: AgentNotice): void;
  /** What the Dock's badge says of the account's Inbox, every workspace's: how many threads need the developer, a dot where none does but one is unread, or nothing (`agent-notices.ts`'s `badgeAt`). */
  badge(badge: FeedBadge): void;
  /** Plays the sound once, in one window of the app: the desktop's focused panel or its main one, or the web's tab. */
  chime(sound: CompletionSound): void;
}

export class AgentNoticeDoors extends Context.Service<AgentNoticeDoors, AgentNoticeDoorsSurface>()(
  "@repo/desktop/AgentNoticeDoors",
) {}

/**
 * The doors as the notices call them: one that throws is reported and its
 * count dropped. Note that the throw never reaches the caller, because the
 * badge is set from the inbox's answers, and a throw there would end the
 * follow for the rest of the run.
 */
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
    chime: guarded("chime", (sound: CompletionSound) => doors.chime(sound)),
  };
}

export interface AgentNoticesDependencies {
  /** Where the unseen agents are written, for the tabs to draw. */
  onUnseenChanged: (unseen: readonly string[]) => void;
  /** The panel window coming forward or going behind, for as long as the subscription stands. */
  onPanelFocusChanged: (listener: (focused: boolean) => void) => () => void;
  /** Who is signed in now, by the account's own key, or nobody. */
  signedInAs: () => string | undefined;
  /** The signed-in account's id, which an inbox item's starter is named by; none for an identity stored without one, which counts every item. */
  accountId: () => string | undefined;
  /** The account as each change of it says, for as long as the subscription stands: the ledger is no one else's. */
  onAccountChanged: (listener: (signedInAs: string | undefined) => void) => () => void;
  /** What waits across the account, followed for as long as the stream is run: each answer the host tells as it moves. */
  followAccountInbox: () => Stream.Stream<AgentAccountInboxAnswerView>;
  /** Who is signed in, by the account's own key, from where the launch stands and at each change: whose items the inbox read reads. */
  accounts: Stream.Stream<string | undefined>;
  /** Where each task's waiting items, and every task holding an item, are written, for the window's Inbox. */
  onInboxChanged: (inbox: AppInboxSlice) => void;
  /** The account's Inbox feed as the windows draw it, every workspace's, at each change, which the Dock's badge counts while the account has the feed on; none while it has it off, or nobody is signed in. */
  inboxFeed: Stream.Stream<InboxFeedCounted | undefined>;
  /** When a sound plays as news is heard, and which, read as each piece of news lands. */
  sound: () => SoundChoice;
  /** Whether the account turned notifications on (`turnNotifications`), read as each piece of news lands and again as its notification is posted. */
  notify: () => boolean;
  /** A task's name as the account's list holds it; none for a task it does not. */
  taskName: (taskId: string) => string | undefined;
  /** Opens a place in the window, brought forward: a notification's click. */
  open: (place: LinkDestination) => void;
  report: (line: string) => void;
}

/** What the Dock counts of the account's Inbox feed: what the feed is read from, weighed at each instant the badge is drawn. */
export type InboxFeedCounted = Omit<FeedSources<unknown, InboxRow, FeedAgent>, "now" | "managerId">;

export interface AgentNotices {
  /** Agents as an answer carried them: a task's list, or the one a Start or a Stop answered. */
  observeAgents(agents: readonly AgentSummary[]): void;
  /** One agent's status as a transcript page carried it; an agent no answer has named yet is left for the list. */
  observeStatus(agentId: string, status: AgentStatus): void;
  /** The agent as the answer to a message carried it: running, with a line awaiting the turn it opens. */
  observeMessaged(agent: AgentSummary): void;
  /** A task the host no longer holds: its agents are forgotten. */
  observeTaskGone(taskId: string): void;
  /** Every agent on a plan as the list followed live carries them, and the tasks it holds: an agent of any other plan, or one of a held plan the list no longer names, as one archived, is forgotten. */
  observeFollowed(agents: readonly AgentSummary[], taskIds: readonly string[]): void;
  /**
   * What one drawing of the list followed live moved since the one before,
   * read as `observeFollowed` reads the list whole: the tasks that came or
   * went, and each agent it came to name, still names as moved, or no longer
   * names (`now` none), as one archived. Only the rows moved are read, and
   * the agents no list has named yet.
   */
  observeFollowedMoved(
    agents: readonly ListMove<AgentSummary>[],
    tasks: readonly ListMove<{ readonly id: string }>[],
  ): void;
  /** The panel said which agent's tab it shows, or none. */
  shown(agentId: string | null): void;
  /** The developer marked the agent as read by hand: its unseen dot goes, whichever page shows. */
  seen(agentId: string): void;
  /** News heard outside the notices' own reads, a command waiting on this Mac: told as the notices tell their own. */
  heard(subject: NoticeSubject): void;
}

/** What the ledger keeps of one agent: enough to tell one turn's end from the next's. */
interface HeldAgent {
  /** The task it works on; null for an agent on no task. */
  taskId: string | null;
  status: AgentStatus;
  /** Why the turn the status is read from failed, where it did. */
  failure: AgentFailure | undefined;
  /** The turn the status is read from; none before the first. */
  turnId: string | null;
  /** The turns the agent has left behind, which a list that landed late may still describe. */
  pastTurns: ReadonlySet<string>;
  /** The id of the member who started it; none where no answer named them. */
  startedBy: string | undefined;
  /** Its title as its tab shows it; null until it has one. */
  title: string | null;
}

function stillWriting(status: AgentStatus): boolean {
  return WRITING_STATUSES.has(status);
}

/**
 * The answer as it waits on the account: a task's items that wait on it
 * (`waitsOn`), its assignee's, or its agent's starter's where nobody is
 * assigned, and the tasks holding any item whole, since every member's
 * Inbox lists them. An item a service before `waitsOn` names goes by its
 * starter; one naming neither, or an account whose id is not known, is the
 * account's own, as every item was before.
 */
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

/** An item's reminder as the window counts it: when it comes due, read or unread alike, since the service answers none once a change ended it; nothing where it has none. */
function reminderOf(item: { readonly remindAt?: number | null }): {
  readonly remindAt?: number;
} {
  return item.remindAt === undefined || item.remindAt === null ? {} : { remindAt: item.remindAt };
}

/** The items each task holds waiting, the task whose item changed latest first, as the read answered them latest first. */
function waitingTasks(items: readonly AccountInboxEntry[]): AppInboxSlice["waiting"] {
  const tasks = new Map<string, AppInboxWaitingItem[]>();

  for (const item of items) {
    const { taskId } = item;

    // Note that an item on no task waits under no task, so the counts by task leave it out.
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

/** Whether an item waits now rather than under a reminder set for later than `now`, as the Inbox's Open lists it. */
function dueBy(now: number): (item: { readonly remindAt?: number | null }) => boolean {
  return (item) => item.remindAt === undefined || item.remindAt === null || item.remindAt <= now;
}

/** What an answer of the inbox read carries that the window and the Dock are told of. */
type InboxAnswered = Pick<AccountInboxAnswer, "items" | "tasks" | "failedRuns">;

/** Nothing waiting, as the inbox stands before an account's first answer and after it signs out. */
const NOTHING_WAITING: InboxAnswered = { items: [], tasks: [] };

/** Whether two answers list the same tasks holding items, alike in order, count, To do count, and instant: a read mark moves the To do count alone. */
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

/** How many of a kind, as a notification's title counts them: "1 agent", "3 agents". */
function agentsCounted(count: number): string {
  return count === 1 ? "1 agent" : `${count} agents`;
}

/**
 * The one notification a burst of news posts: one piece says its own
 * title and body and opens its own place; several are counted ("3 agents
 * finished"), name each in the body, and open the newest agent's tab, or
 * the Inbox where any of them asks.
 */
function noticeOf(burst: readonly Told[]): Omit<AgentNotice, "subject" | "onClick"> & {
  readonly place: LinkDestination;
} {
  const [only, ...rest] = burst;

  if (only !== undefined && rest.length === 0) return only;
  const finished = burst.filter((told) => told.kind === NOTICE_KIND.AGENT_FINISHED);
  const asked = burst.length - finished.length;

  const said = [
    ...(finished.length > 0 ? [`${agentsCounted(finished.length)} finished`] : []),
    ...(asked > 0 ? [`${finished.length > 0 ? asked : agentsCounted(asked)} need you`] : []),
  ];

  const newest = burst.at(-1);

  return {
    title: said.join(", "),
    body: [...new Set(burst.map((told) => told.title))].join(", "),
    place: asked > 0 || newest === undefined ? { kind: LINK_DESTINATION.INBOX } : newest.place,
  };
}

/**
 * The notices, built on the ambient scope: the inbox follow forks into it
 * and the focus subscription is given back when it closes, so both end with
 * the launch rather than with a handle a caller had to remember.
 */
export const createAgentNotices = /* @__PURE__ */ Effect.fn("desktop/createAgentNotices")(
  function* (
    dependencies: AgentNoticesDependencies,
  ): Effect.fn.Return<AgentNotices, never, Scope.Scope | AgentNoticeDoors> {
    const { onUnseenChanged, report } = dependencies;
    const doors = guardedDoors(yield* AgentNoticeDoors, report);
    const clock = yield* Clock.Clock;
    const ledger = new Map<string, HeldAgent>();
    const unseen = new Set<string>();
    /** The agents on tasks the followed list last named, so one it stops naming is known to have left it rather than not reached it yet. */
    let followedAgents = new Set<string>();
    /** The tasks the followed list last held. */
    let followedTasks = new Set<string>();
    /** Each agent the ledger holds that the followed list does not name, as one only a Start answered, and how many pushes in a row have left it out. */
    const unnamedPushes = new Map<string, number>();
    let shownAgent: string | null = null;
    let focused = false;
    /** Whose agents the ledger holds: read as it takes its first, and moved only by another account. */
    let holder: string | undefined;
    /** The inbox read's last answer for the account signed in, as it waits on the account (`waitingOnAccount`); none before its first. */
    let waiting: AccountInboxAnswer | undefined;
    /** The asking items waiting on the account as the inbox read last answered them; none before the first answer for the account signed in, which only seeds them. */
    let asking: ReadonlySet<string> | undefined;
    /** When the last chime played, by the Clock; none before the first. */
    let chimedAt: number | undefined;
    /** Whether the last chime told of something that needs the account, rather than a finish. */
    let chimedAsking = false;
    /** The news the notification gathering now will tell of, the oldest first; none while none gathers. */
    let gathering: Told[] = [];
    /** Forks the wait for the gathering notification, on the services and the scope the notices were built with. */
    const forkGathering = yield* FiberHandle.makeRuntime<never, never, void>();

    function publishUnseen(): void {
      onUnseenChanged([...unseen]);
    }

    /**
     * A notification of news, where the account turned them on and the
     * window is behind: the first piece opens a burst, which gathers what
     * else is heard within `BURST` and is then posted as one notification,
     * never a stack, unless the window came forward, the account turned
     * notifications off, or another account signed in meanwhile. A command waiting on this Mac is posted
     * by its own follow (`client/client-notices.ts`), so it tells nothing here.
     */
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

    /**
     * News the developer may want told of, heard once each: the one place an
     * agent's finish, a new ask, and a command waiting on this Mac land. It
     * chimes where the account turned a sound on, in the background only
     * while the window is behind: a finish its finish sound, and an ask or a
     * waiting command its ask sound, so the two are told apart by ear. A
     * burst chimes once: news within `BURST` of the last chime is told by
     * that chime, unless it needs the account and the chime only told of a
     * finish, since what needs the developer is the news worth hearing. What
     * the notices heard themselves, an agent's finish or an ask, is said too
     * (`told`), which a notification posts (`notify`).
     */
    function heard(subject: NoticeSubject, told?: Told): void {
      if (told !== undefined) notify(subject, told);
      const { when, sound, askSound } = dependencies.sound();

      if (when === SOUND_WHEN.OFF || (when === SOUND_WHEN.BACKGROUND && focused)) return;
      const asking = subject.kind !== NOTICE_KIND.AGENT_FINISHED;
      const now = clock.currentTimeMillisUnsafe();
      const inBurst = chimedAt !== undefined && now - chimedAt < Duration.toMillis(BURST);

      if (inBurst && (chimedAsking || !asking)) return;
      chimedAt = now;
      chimedAsking = asking;
      doors.chime(asking ? askSound : sound);
    }

    /** A turn ended: dot its tab, unless the developer is looking at it, and tell of it where the account started the agent. */
    function ended(agentId: string, agent: HeldAgent): void {
      if (agent.status !== AGENT_STATUS.COMPLETED && agent.status !== AGENT_STATUS.FAILED) {
        return;
      }

      const accountId = dependencies.accountId();

      if (accountId !== undefined && agent.startedBy === accountId) {
        const taskName = agent.taskId === null ? undefined : dependencies.taskName(agent.taskId);
        heard(
          { kind: NOTICE_KIND.AGENT_FINISHED, agentId },
          {
            kind: NOTICE_KIND.AGENT_FINISHED,
            title: agent.title ?? taskName ?? UNNAMED_AGENT,
            body:
              agent.status !== AGENT_STATUS.FAILED
                ? "Your agent finished."
                : // An agent its plan's usage limit stopped is told so, not that it failed.
                  agent.failure === AGENT_FAILURE.PLAN_LIMIT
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

    /** What the window holds of an answer: each task's items waiting on the account, and every task holding one. */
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

    /** The wait for the next reminder of the answer last written to come due, which the next answer replaces. */
    const reminders = yield* FiberHandle.make<void>();

    /** What waits on the account as the inbox read last answered it, which the Dock counts while the account has the feed off. */
    let badged: InboxAnswered = NOTHING_WAITING;
    /** The account's Inbox feed, which the Dock counts while the account has it on; none while it has it off. */
    let feed: InboxFeedCounted | undefined;

    /**
     * The Dock's badge as the Inbox's Open lists what waits, while the
     * account has the feed off: a count of every open item, a question or a
     * notice not yet acknowledged, but one whose reminder is set for later
     * than `now`, until the next of those comes due. Note that it is the
     * whole app's, so every workspace's items count.
     */
    function waitingBadgeAt(answer: InboxAnswered, now: number): FeedBadgeAt {
      const count = answer.items.filter(dueBy(now)).length;
      const changesAt = nextDueOf(answer, now);

      const badge: FeedBadge =
        count > 0 ? { kind: FEED_BADGE.COUNT, count } : { kind: FEED_BADGE.NONE };

      return changesAt === undefined ? { badge } : { badge, changesAt };
    }

    /**
     * The Dock's badge at `now`. While the account has the Inbox feed on, it
     * is the feed's, every workspace's, read by the rule the sidebar's Inbox
     * row counts each workspace's by (`feedBadge`): how many threads need the
     * developer, else a dot where one is unread, else nothing, as Slack's
     * badge does. While it has the feed off, it counts what Open lists.
     */
    function badgeAt(now: number): FeedBadgeAt {
      if (feed === undefined) return waitingBadgeAt(badged, now);

      return feedBadge(inboxFeedEntries({ ...feed, now }));
    }

    /** When the answer's next reminder later than `now` comes due; none where it holds none. */
    function nextDueOf(answer: InboxAnswered, now: number): number | undefined {
      let next: number | undefined;

      for (const { remindAt } of answer.items) {
        if (remindAt === undefined || remindAt === null || remindAt <= now) continue;

        if (next === undefined || remindAt < next) next = remindAt;
      }

      return next;
    }

    /** The Dock's badge, drawn now and again as each reminder it holds comes due, on the Clock rather than a timer of its own. */
    const badgeAsDue: Effect.Effect<void> = Effect.gen(function* () {
      for (;;) {
        const now = yield* Clock.currentTimeMillis;
        const { badge, changesAt } = badgeAt(now);
        doors.badge(badge);

        if (changesAt === undefined) return;
        yield* Effect.sleep(Duration.millis(changesAt - now));
      }
    });

    /** The Dock's badge drawn again from what it counts now, its wait for the last reminders replaced. */
    const rebadge: Effect.Effect<void> = Effect.asVoid(
      Effect.suspend(() => FiberHandle.run(reminders, badgeAsDue)),
    );

    /** Writes what waits for the window, and, the account's own alone, for the Dock. */
    function publishWaiting(answer: InboxAnswered): Effect.Effect<void> {
      dependencies.onInboxChanged(sliceOf(answer));
      badged = answer;

      return rebadge;
    }

    /**
     * An answer of the inbox read, written whole. Nothing of it is announced:
     * the window's counts and the Dock's badge say what waits. Only what
     * waits on the account (`waitingOnAccount`) is counted.
     */
    function observeWaiting(read: AccountInboxAnswer): Effect.Effect<void> {
      const answer = waitingOnAccount(read, dependencies.accountId());
      observeAsking(answer);
      const was = waiting;

      // Note that an answer at the same cursor holding fewer of the account's own items is written, because the account's id, which picks them, may have arrived since.
      if (was?.cursor === answer.cursor && was.items.length === answer.items.length) {
        // Note that the tasks holding items may move with nothing waiting moving, an archive or a read mark, so they are written alone.
        if (sameTasks(was.tasks, answer.tasks)) return Effect.void;
        const moved = { ...was, tasks: answer.tasks };
        waiting = moved;
        dependencies.onInboxChanged(sliceOf(moved));

        return Effect.void;
      }

      waiting = answer;

      return publishWaiting(answer);
    }

    /**
     * The asking items an answer holds waiting on the account, each new one
     * told of once. The first answer for the account signed in only seeds
     * them, since what already waited is no news, and a notice that asks
     * nothing is told by the counts alone.
     */
    function observeAsking(answer: InboxAnswered): void {
      const was = asking;
      const now = new Map<string, Told>();

      for (const item of answer.items) {
        if (item.asking !== true) continue;
        now.set(item.id, {
          kind: NOTICE_KIND.ITEM_ASKED,
          title:
            (item.taskId === null ? undefined : dependencies.taskName(item.taskId)) ??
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

    /**
     * What waits for one account, followed for as long as it stays signed in:
     * whatever the last account left is let go first, and nobody's is
     * nothing to follow. Note that an answer is let go where the account it
     * was told for is no longer signed in, because it may land in the tick
     * before the change ends the follow, and one telling why there is none
     * says nothing: the host seals the follow again itself.
     */
    const waitingOf = (reader: string | undefined): Effect.Effect<void> =>
      Effect.suspend(() => {
        waiting = undefined;
        asking = undefined;
        const letGo = publishWaiting(NOTHING_WAITING);

        if (reader === undefined) return letGo;

        // An answer that throws is reported rather than left to end the follow, which would never resume.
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

    /** One agent as an answer carried it, against where the ledger last had it. */
    function observe(agentId: string, next: HeldAgent): void {
      const was = ledger.get(agentId);

      // An agent first seen ended ended before the app watched it; one first seen at work may have just started.
      if (was === undefined) {
        if (ledger.size === 0) holder = dependencies.signedInAs();
        ledger.set(agentId, next);

        if (!followedAgents.has(agentId)) unnamedPushes.set(agentId, 0);

        return;
      }

      // The reads overlap, so a list can land after a newer read moved the
      // ledger on: one describing a turn the agent has left behind, or no
      // turn yet, says nothing newer and is let go whole.
      if (next.turnId === null ? was.turnId !== null : was.pastTurns.has(next.turnId)) return;
      // Note that a read naming no starter keeps the one an earlier read named, because not every read carries it.
      const startedBy = next.startedBy ?? was.startedBy;
      // So does one naming no title, since a status page carries none.
      const title = next.title ?? was.title;

      if (was.turnId === next.turnId) {
        // A turn that ended stays ended, so an end is never a second turn's,
        // and running again under the ended turn's id is a late read or a
        // message awaiting the next turn, which its own answer says.
        if (!stillWriting(was.status)) return;
        const held = { ...next, pastTurns: was.pastTurns, startedBy, title };
        ledger.set(agentId, held);

        if (stillWriting(next.status)) return;
        ended(agentId, held);

        return;
      }

      // A new turn: the one before it is left behind, and its own end is the next dot.
      const pastTurns = new Set(was.pastTurns);

      if (was.turnId !== null) pastTurns.add(was.turnId);
      const held = { ...next, pastTurns, startedBy, title };
      ledger.set(agentId, held);

      if (!stillWriting(next.status)) ended(agentId, held);
    }

    /** Lets go of each agent of `agentIds`, their dots with them, as a plan or an agent deleted or an account left has no tab to clear one. */
    function letGo(agentIds: Iterable<string>): void {
      let dotted = false;

      for (const agentId of agentIds) {
        ledger.delete(agentId);
        unnamedPushes.delete(agentId);

        if (unseen.delete(agentId)) dotted = true;
      }

      if (dotted) publishUnseen();
    }

    /** Lets go of every agent `keep` refuses. */
    function forget(keep: (agent: HeldAgent, agentId: string) => boolean): void {
      letGo([...ledger].flatMap(([agentId, agent]) => (keep(agent, agentId) ? [] : [agentId])));
    }

    /**
     * One more push of the followed list that leaves out the agent no list
     * named yet: whether it is still kept. One only a Start answered is kept
     * through a push or two that leave it out, since a push of the tasks may
     * carry agents from before that Start, and let go after that, as one
     * archived before the list ever named it.
     */
    function pushedUnnamed(agentId: string): boolean {
      const pushes = (unnamedPushes.get(agentId) ?? 0) + 1;
      unnamedPushes.set(agentId, pushes);

      return pushes <= UNNAMED_PUSHES_KEPT;
    }

    function seen(agentId: string | null): void {
      if (agentId === null || !unseen.delete(agentId)) return;
      publishUnseen();
    }

    /** The agent as the ledger holds it. */
    function heldOf(
      agent: Pick<AgentSummary, "taskId" | "status" | "turn" | "turnId" | "startedBy" | "title">,
    ): HeldAgent {
      return {
        taskId: agent.taskId,
        status: agent.status,
        failure: agent.turn?.failure,
        turnId: agent.turnId,
        pastTurns: new Set(),
        startedBy: agent.startedBy?.userId,
        title: agent.title,
      };
    }

    // Note that the ledger holds every agent a read names, any member's,
    // because a teammate's turn ending is news to whoever reads its page.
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
        // The list names every agent on its tasks but the archived, so one it named and no longer
        // does takes its dot with it, and one it never named is let go as `pushedUnnamed` says.
        const named = new Set(agents.map((agent) => agent.id));
        // Note that an agent on no task is never named by the list, so only its account's change lets it go.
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

        // Note that a push is counted as the list's agents move, as the whole list's is.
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

    // The account's Inbox feed, as the windows draw it, counted on the Dock as it moves.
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
    // Each account's inbox followed in turn, the follow for the last one
    // ended as the next is signed in, so nothing of one is told for another.
    yield* Effect.forkScoped(
      Stream.runDrain(
        Stream.switchMap(Stream.changes(dependencies.accounts), (reader) =>
          Stream.fromEffect(waitingOf(reader)),
        ),
      ),
    );
    // Coming forward on the shown agent's tab is seeing it.
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        dependencies.onPanelFocusChanged((next) => {
          focused = next;

          if (focused) seen(shownAgent);
        }),
      ),
      (unsubscribe) => Effect.sync(unsubscribe),
    );
    // Another account leaves the ledger no one's: nothing of the account
    // that left is dotted for whoever signs in next, and an answer still on
    // its way lands as a first sighting, which dots nothing.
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
