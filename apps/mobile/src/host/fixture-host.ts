/**
 * fixture-host.ts -- a fixture run's host: the profile's synthetic data laid over the host's own document, so the screens read it as they read a live run's.
 *
 * The desktop's and the web's fixture runs lay the synthetic data over the
 * document on the window's side, as each delivery lands
 * (`@repo/panel`'s `tasks-fixture-loader.ts`). The app runs the host in its
 * own process and holds its document, so it lays the data into the document
 * itself, after the launch's bootstrap has been read into it and again after
 * each change the host writes (`compose-mobile.ts`): the Inbox profile's
 * account signed in, its tasks' items (`@repo/host/fixture-inbox`), which
 * the Inbox lists, the tasks holding them, which name its rows, and, where
 * the launch asks, the service's refusal of an old build. A live run, and a profile that stages nothing, is left as
 * the host wrote it, and a document already staged is handed nothing new.
 */

import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { AGENT_CALL_FAILURE, type SendingMessage } from "@repo/features/agent-view";
import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { AUTOMATION_SCOPE, type AutomationWorkspaceRun } from "@repo/features/automation-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { PULL_REQUEST_WRITE_OUTCOME } from "@repo/features/pull-request-write-wire";
import { markedAs, type ReadMark, type ReadMarked } from "@repo/features/read-mark";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import {
  COMMENT_SUBJECT,
  FOLLOWER_CALL_FAILURE,
  type ListedApart,
  type ListedTasksView,
  listedApart,
  TASK_CALL_FAILURE,
  type TaskListParts,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppStateSnapshot,
  OWN_TRANSCRIPT,
  RUN_PROFILE,
  type RunProfile,
} from "@repo/host/app-state";
import type { AppStateStore } from "@repo/host/client";
import type {
  ActPortClient,
  PortActCall,
  PortActKind,
  PortActPayload,
  PortActResult,
} from "@repo/host/contract";
import {
  type AgentChoices,
  type AutomationSwitches,
  agentChangeOf,
  automationSwitchOf,
  chosenTasksView,
  dueThreadReminders,
  FIXTURE_RECORDING_ID,
  fixtureResetPlan,
  type InboxReadMarks,
  type InboxReminders,
  type InboxSentReplies,
  inboxActAnswer,
  inboxAppState,
  inboxAutomationsAppState,
  inboxReadMarksAppState,
  inboxRemindersAppState,
  inboxSentFile,
  inboxSentRepliesAppState,
  inboxSentReply,
  inboxTasksView,
  type KeptQueues,
  type KeptViewChoices,
  landedThreadsAppState,
  MEMORY_SAVE_REFUSED,
  machineAskAppState,
  NEW_MEMORY_ID,
  olderPageAnswer,
  olderPageAppState,
  type PullRequestMoves,
  pullRequestMovedBy,
  pullRequestPartsAppState,
  queueAfter,
  queuedAppState,
  type SavedMemoryWords,
  STREAMED_AGENT_CHANGE,
  STREAMED_AGENT_ID,
  savedMemoriesAppState,
  streamedTurnAppState,
  type ThreadReminders,
  type ThreadResolves,
  threadRemindersAppState,
  threadResolveOf,
  viewChoicesAppState,
  viewChoicesKept,
} from "@repo/host/fixture-inbox";
import { FIXTURE_IDS } from "@repo/host/fixture-stage";
import { EXPERIMENT, SETUP_AUDIENCE, setupPlaceStored } from "@repo/settings";
import { sentLineId } from "@repo/wire/host-ids";
import { Predicate, Struct } from "effect";

/** The one workspace a fixture run's account is in. */
const FIXTURE_WORKSPACE_IDS: readonly string[] = [FIXTURE_IDS.WORKSPACE];

/** Each task list as staged, so a list staged already is never staged twice, which would list its tasks twice. */
const stagedLists = new WeakSet<TaskListParts>();

/** A read mark a run's screen set on one of the fixture's tasks, and the instant it was set. */
type KeptReadMark = { readonly mark: ReadMark; readonly at: number };

/** The read marks each run's screens set on the fixture's tasks, by task, each map replaced whole as one is set. */
type KeptReadMarks = ReadonlyMap<string, KeptReadMark>;

/** A task with a kept read mark laid on it: the very task where it stands so already. */
function markedTask<Task extends ReadMarked>(task: Task, kept: KeptReadMark): Task {
  const marked = markedAs(kept.mark, task, kept.at);
  const keys = Struct.keys(marked);

  return keys.every((key) => task[key] === marked[key]) ? task : { ...task, ...marked };
}

/**
 * The tasks of a list with the read marks a run set laid on them, as the
 * host draws a mark: the list itself where no task's mark moved. Note that a
 * task already standing as its mark says is kept, and a list none of whose
 * tasks moved is kept whole, because the store tells the lists apart by
 * identity, and each change it announces stages the fixture again: a fresh
 * list on every stage never settled, and starved the JS thread.
 */
function markedTasksView(list: ListedTasksView, marks: KeptReadMarks): ListedTasksView {
  if (marks.size === 0) return list;

  const tasks = list.tasks.map((task) => {
    const kept = marks.get(task.id);

    return kept === undefined ? task : markedTask(task, kept);
  });

  return tasks.every((task, place) => task === list.tasks[place]) ? list : { ...list, tasks };
}

/** The fixture's tasks laid over the list held beside the document, or the list held where it is staged already, its agents on the choices the run made and its rows on the read marks it set: the tasks slice, and the lists beside it. */
function stagedTasks(
  held: AppStateSnapshot,
  lists: TaskListParts,
  choices: AgentChoices,
  marks: KeptReadMarks,
): ListedApart {
  const view = { ...held.tasks, ...lists };
  const listed = stagedLists.has(lists) ? view : inboxTasksView(held.run.profile, view);
  const apart = listedApart(markedTasksView(chosenTasksView(listed, choices), marks));
  stagedLists.add(apart.lists);

  return apart;
}

/** The moves each run's changes made to the fixture's pull requests, by the store the run stages, each map replaced whole as a change lands so a staging reads it anew. */
const MOVES = new WeakMap<object, PullRequestMoves>();

/** How many reads of the invitations agent's older page each run's screens asked, by the store the run stages. */
const OLDER_ASKS = new WeakMap<object, number>();

/** No pull request moved yet. */
const NO_MOVES: PullRequestMoves = new Map();

/** The review threads each run resolved or opened again, by the store the run stages, each map replaced whole as a change lands. */
const RESOLVES = new WeakMap<object, ThreadResolves>();

/** No thread resolved or opened again yet. */
const NO_RESOLVES: ThreadResolves = new Map();

/** The reminders each run set on the fixture's items, by the store the run stages, each map replaced whole as one is set. */
const REMINDERS = new WeakMap<object, InboxReminders>();

/** No reminder set yet. */
const NO_REMINDERS: InboxReminders = new Map();

/** The reminders each run set on the fixture's Manager chat threads, by the store the run stages, each map replaced whole as one is set; a run under `-dueReminder true` starts with the staged thread's come due (`dueThreadReminders`). */
const THREAD_REMINDERS = new WeakMap<object, ThreadReminders>();

/** No thread's reminder set yet. */
const NO_THREAD_REMINDERS: ThreadReminders = new Map();

/** The Inbox read marks each fixture run made, by its store. */
const INBOX_READ_MARKS = new WeakMap<object, InboxReadMarks>();

/** The replies with pictures each fixture run sent, by its store, each map replaced whole as one is sent. */
const SENT_REPLIES = new WeakMap<object, InboxSentReplies>();

/** No reply with pictures sent yet. */
const NO_SENT_REPLIES: InboxSentReplies = new Map();

/** The tasks whose first start the fixture refused, by their id, kept for the run whose document it is. */
const STARTS_REFUSED = new WeakMap<object, ReadonlySet<string>>();

/** No Inbox read mark made. */
const NO_INBOX_READ_MARKS: InboxReadMarks = new Map();

/** The runs that hold a machine's ask, as `-machineAsk true` asks, by the store each stages, since a stage after a press is asked with none of the launch's own. */
const MACHINE_ASKED = new WeakSet<object>();

/** The runs whose account stands owed setup, as `-setupOwed true` asks, by the store each stages, since a stage after a press is asked with none of the launch's own. */
const SETUP_OWED = new WeakSet<object>();

/** The runs whose account stands with its Inbox turned off, as `-inboxOff true` asks, by the store each stages, since a stage after a press is asked with none of the launch's own. */
const INBOX_OFF = new WeakSet<object>();

/** The runs whose account stands with the Inbox feed experiment on, as `-inboxFeed true` asks, by the store each stages, since a stage after a press is asked with none of the launch's own. */
const INBOX_FEED_ON = new WeakSet<object>();

/** The runs that list more automations than a screen holds, as `-longLists true` asks, by the store each stages, since a stage after a press is asked with none of the launch's own. */
const LONG_LISTS = new WeakSet<object>();

/** The automations a long list adds after the fixture's own, by id and name, each a copy of its first enabled workspace automation. */
const LONG_LIST_AUTOMATIONS = [
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d01", name: "Triage new issues" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d02", name: "Tidy stale branches" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d03", name: "Bump dependencies" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d04", name: "Sweep flaky tests" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d05", name: "Summarize support tickets" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d06", name: "Label pull requests" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d07", name: "Audit access keys" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d08", name: "Close answered questions" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d09", name: "Review open drafts" },
  { id: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4d10", name: "Post the release notes" },
] as const;

/** How many threads each run landed on its feed while it stood, as `-landThreads true` asks, by the store each stages. */
const LANDED_THREADS = new WeakMap<object, number>();

/** The runs whose account holds the ChatGPT plan the usage-limit agent runs on, with its reset credits, as `-resetCredits true` asks, by the store each stages, since a stage after a press is asked with none of the launch's own. */
const RESET_CREDITS = new WeakSet<object>();

/** The runs whose Teammate invitations description ends with a Mermaid diagram, as `-descriptionDiagram true` asks, by the store each stages. */
const DESCRIPTION_DIAGRAM = new WeakSet<object>();

/** The diagram `-descriptionDiagram true` ends Teammate invitations' description with: a short Mermaid flow of an invite, and a line of words under it, which a press puts the caret on with the diagram in sight above the keyboard. */
const INVITE_DIAGRAM = [
  "",
  "## Flow",
  "",
  "```mermaid",
  "flowchart TD",
  "  A[Invite sent] --> B{Link opened?}",
  "  B -->|Yes| C[Member added]",
  "  B -->|No| D[Invite expires]",
  "```",
  "",
  "Each invite takes one path through it.",
  "",
].join("\n");

/** The heading the diagram stands under, which its open thread is on. */
const DIAGRAM_HEADING = "## Flow";

/** When the diagram's thread was written, a fixed moment so its time reads the same in every run. */
const DIAGRAM_THREAD_AT = Date.UTC(2026, 10, 16, 15);

/** The open thread `-descriptionDiagram true` stands on the diagram's heading, anchored on it in `body`, so a flow sees a count below the words it types in. */
function diagramThread(body: string): DescriptionCommentThread {
  const from = body.indexOf(DIAGRAM_HEADING);

  return {
    id: "6d1f0b3a-7c2e-4d5f-8a9b-0c1d2e3f4a5b",
    scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
    quote: "Flow",
    anchor: { from, to: from + DIAGRAM_HEADING.length },
    section: "Flow",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: "7e2a1c4b-8d3f-4e6a-9b0c-1d2e3f4a5b6c",
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: {
          actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
          by: { userId: "user-ada", name: "Ada Lovelace" },
        },
        words: "Should an expired invite say who sent it?",
        at: DIAGRAM_THREAD_AT,
      },
    ],
    createdAt: DIAGRAM_THREAD_AT,
    updatedAt: DIAGRAM_THREAD_AT,
    revision: 1,
  };
}

/** Each held comments slice with the diagram's thread laid on Teammate invitations' threads, one object for each. */
const THREADED = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS],
  AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS]
>();

/** Each held tasks slice with the diagram laid on Teammate invitations' description, one object for each, so staging it again patches nothing. */
const DIAGRAMMED = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.HELD_TASK],
  AppStateSnapshot[typeof LIVE_READ.HELD_TASK]
>();

/** Where an account owed setup stands until it moves: its first step, set up for itself. */
const SETUP_START = setupPlaceStored({ audience: SETUP_AUDIENCE.ME, at: 0 });

/** The machines' asks each run answered, by the store the run stages, each set replaced whole as one is answered. */
const ANSWERED_ASKS = new WeakMap<object, ReadonlySet<string>>();

/** No ask answered yet. */
const NO_ANSWERED_ASKS: ReadonlySet<string> = new Set();

/** The words each run saved over the fixture's memories, by the store the run stages, each map replaced whole as one is saved. */
const MEMORY_WORDS = new WeakMap<object, SavedMemoryWords>();

/** No memory's words saved yet. */
const NO_MEMORY_WORDS: SavedMemoryWords = new Map();

/** The switches each run turned on the fixture's automations, by the store the run stages, each map replaced whole as one is turned. */
const SWITCHES = new WeakMap<object, AutomationSwitches>();

/** No automation's switch turned yet. */
const NO_SWITCHES: AutomationSwitches = new Map();

/** What each run changed of the fixture's agents, by the store the run stages, each map replaced whole as one is changed. */
const CHOICES = new WeakMap<object, AgentChoices>();

/** Nothing changed yet. */
const NO_CHOICES: AgentChoices = new Map();

/** The queues each run changed, by the store the run stages, each map replaced whole as one is changed. */
const QUEUES = new WeakMap<object, KeptQueues>();

/** No queue changed yet. */
const NO_QUEUES: KeptQueues = new Map();

/** The view choices each run's account kept, by the store the run stages, each list replaced whole as one is kept. */
const VIEW_CHOICES = new WeakMap<object, KeptViewChoices>();

/** No view choice kept: the account's read, answered with none. */
const NO_VIEW_CHOICES: KeptViewChoices = [];

/** The read marks each run's screens set on the fixture's tasks, by the store the run stages. */
const READ_MARKS = new WeakMap<object, KeptReadMarks>();

/** No read mark set yet. */
const NO_READ_MARKS: KeptReadMarks = new Map();

/** What the store is handed: whole slices of the document. */
type StorePatch = Parameters<AppStateStore["update"]>[0];

/** The slices of the document as staged that differ from the document as held, which is what the store is handed. */
function stagedPatch(held: AppStateSnapshot, staged: AppStateSnapshot): StorePatch {
  const names = Struct.keys(staged);

  // SAFETY: each entry carries a slice's own name with the staged value of that slice.
  return Object.fromEntries(
    names
      .filter((name) => name !== "window" && name !== "version" && staged[name] !== held[name])
      .map((name) => [name, staged[name]]),
  ) as StorePatch;
}

/** The network as held, or with the service refusing this build as older than it serves where the launch asks for that; the slice held where it says so already. */
/**
 * The document as held, or, where the launch stands the account owed setup,
 * its settings read and holding setup's first place, as an account that
 * started setup on another device and never finished it holds; as held once
 * the run moved or finished setup itself, so its own moves stand.
 */
function withSetupOwed(held: AppStateSnapshot, setupOwed: boolean): AppStateSnapshot {
  const { settings } = held;

  if (!setupOwed || settings === undefined) return held;
  const { stored } = settings;

  if (stored.setupPlace !== undefined || stored.setupFinished === true) return held;

  return {
    ...held,
    settings: { ...settings, accountRead: true, stored: { ...stored, setupPlace: SETUP_START } },
  };
}

/**
 * The document as held, or, where the launch stands the account with its
 * Inbox turned off, its settings read with the Inbox off, as an account that
 * turned it off on another device holds them; as held once the run chose
 * for itself, so a turn of Settings' switch stands.
 */
function withInboxOff(held: AppStateSnapshot, inboxOff: boolean): AppStateSnapshot {
  const { settings } = held;

  if (!inboxOff || settings === undefined || settings.stored.inbox !== undefined) return held;

  return { ...held, settings: { ...settings, stored: { ...settings.stored, inbox: false } } };
}

/** The fixture workspace's automations with a long list's after them, where the run asks it, so the Automations tab scrolls far enough to collapse its large title (`maestro/large-titles.yaml`). */
function withLongLists(held: AppStateSnapshot, longLists: boolean): AppStateSnapshot {
  const automations = held[LIVE_READ.AUTOMATIONS];
  const listed = automations?.[FIXTURE_IDS.WORKSPACE];
  const rows = listed?.rows;
  const model = rows?.find((row) => row.enabled && row.scope === AUTOMATION_SCOPE.WORKSPACE);

  if (!longLists || rows === undefined || model === undefined) return held;
  const added = LONG_LIST_AUTOMATIONS.map(({ id, name }) => ({ ...model, id, name }));

  return {
    ...held,
    [LIVE_READ.AUTOMATIONS]: {
      ...automations,
      [FIXTURE_IDS.WORKSPACE]: { ...listed, rows: [...rows, ...added] },
    },
  };
}

/** The account's settings with the Inbox feed experiment on, where the run asks it, so the Inbox stands as the feed (`maestro/inbox-feed.yaml`). */
function withInboxFeed(held: AppStateSnapshot, inboxFeed: boolean): AppStateSnapshot {
  const { settings } = held;

  if (!inboxFeed || settings === undefined || settings.experiments[EXPERIMENT.INBOX_FEED] === true)
    return held;

  return {
    ...held,
    settings: {
      ...settings,
      experiments: { ...settings.experiments, [EXPERIMENT.INBOX_FEED]: true },
    },
  };
}

/**
 * The document as held, or, where the launch asks for a description diagram,
 * with Teammate invitations' description ending in one, so only the flow
 * that asks (`maestro/description-media.yaml`) sees a Mermaid fence.
 */
function withDescriptionDiagram(held: AppStateSnapshot, diagram: boolean): AppStateSnapshot {
  const tasks = held[LIVE_READ.HELD_TASK];
  const invites = tasks[FIXTURE_IDS.TASK]?.rows;

  if (!diagram || invites === undefined || !("task" in invites)) return held;
  const { task } = invites;
  const body = `${task.description.body.trimEnd()}\n${INVITE_DIAGRAM}`;

  const diagrammed = DIAGRAMMED.get(tasks) ?? {
    ...tasks,
    [FIXTURE_IDS.TASK]: {
      rows: { ...invites, task: { ...task, description: { ...task.description, body } } },
    },
  };

  DIAGRAMMED.set(tasks, diagrammed);
  DIAGRAMMED.set(diagrammed, diagrammed);
  // Note that a slice laid before holds the diagram already, so its body is read from it rather than laid again.
  const laid = diagrammed[FIXTURE_IDS.TASK]?.rows;
  const anchoredIn = laid !== undefined && "task" in laid ? laid.task.description.body : body;

  return {
    ...held,
    [LIVE_READ.HELD_TASK]: diagrammed,
    [LIVE_READ.DESCRIPTION_COMMENTS]: withDiagramThread(
      held[LIVE_READ.DESCRIPTION_COMMENTS],
      anchoredIn,
    ),
    [LIVE_READ.LINK_STANDINGS]: withMergedFollowUp(held[LIVE_READ.LINK_STANDINGS]),
  };
}

/** The follow-up pull request Teammate invitations' description links, which `-descriptionDiagram true` stands merged, so its chip draws and is heard by its state. */
const MERGED_FOLLOW_UP = {
  number: 131,
  title: "Let an owner resend an invite that expired from the members page, with a fresh link",
  url: "https://github.com/ada/relay/pull/131",
} as const;

/** Each held standings slice with the follow-up laid on it, merged, one object for each. */
const MERGED = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.LINK_STANDINGS],
  AppStateSnapshot[typeof LIVE_READ.LINK_STANDINGS]
>();

/** The standings the workspace reads its links through, the follow-up's answered merged as GitHub would answer it. */
function withMergedFollowUp(
  standings: AppStateSnapshot[typeof LIVE_READ.LINK_STANDINGS],
): AppStateSnapshot[typeof LIVE_READ.LINK_STANDINGS] {
  const laid = MERGED.get(standings);

  if (laid !== undefined) return laid;
  const pullRequest = { ...MERGED_FOLLOW_UP, state: PULL_REQUEST_STATE.MERGED };

  const merged = {
    ...standings,
    [FIXTURE_IDS.WORKSPACE]: {
      ...standings[FIXTURE_IDS.WORKSPACE],
      [MERGED_FOLLOW_UP.url]: { rows: { pullRequest } },
    },
  };

  MERGED.set(standings, merged);
  MERGED.set(merged, merged);

  return merged;
}

/** Teammate invitations' threads with the diagram's open thread after them, anchored in `body`. */
function withDiagramThread(
  comments: AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS],
  body: string,
): AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS] {
  const laid = THREADED.get(comments);

  if (laid !== undefined) return laid;
  const description = comments[COMMENT_SUBJECT.DESCRIPTION];
  const rows = description[FIXTURE_IDS.TASK]?.rows ?? [];
  const thread = diagramThread(body);

  // Note that a slice a write laid anew, such as a reply's or a resolve's, already holds the thread as that write left it, so it is never laid again over it.
  if (rows.some((row) => row.id === thread.id)) return comments;

  const threaded = {
    ...comments,
    [COMMENT_SUBJECT.DESCRIPTION]: {
      ...description,
      [FIXTURE_IDS.TASK]: { rows: [...rows, thread] },
    },
  };

  THREADED.set(comments, threaded);
  THREADED.set(threaded, threaded);

  return threaded;
}

function stagedNetwork(held: AppStateSnapshot, updateNeeded: boolean): AppStateSnapshot["network"] {
  if (!updateNeeded || held.network.updateNeeded === true) return held.network;

  return { ...held.network, updateNeeded: true };
}

/**
 * The account's saved keys as the fixture holds them: read, with no key
 * saved, so Talk in a new agent's sheet answers a press as an account with
 * no OpenAI key does, and no plan but, where `resetCredits`, the ChatGPT
 * plan the usage-limit agent runs on, so its pause offers Use reset; the
 * slice held where no account is signed in.
 */
function stagedKeys(
  held: AppStateSnapshot,
  resetCredits: boolean,
): AppStateSnapshot[typeof LIVE_READ.PROVIDER_KEYS] {
  const accountId = signedInAccountId(held.account);
  const keys = held[LIVE_READ.PROVIDER_KEYS];

  if (accountId === undefined || keys[accountId]?.rows !== undefined) return keys;
  const subscriptions = resetCredits ? [fixtureResetPlan(Date.now())] : [];

  return { ...keys, [accountId]: { rows: { keys: [], subscriptions } } };
}

/** The messages to an agent the run sent, by the agent, in the order sent: on their way where the run took them, and left unanswered where `-refuseWrites` refused them, kept as the host keeps a refused line. */
const KEPT_SENDS = new WeakMap<object, ReadonlyMap<string, readonly SendingMessage[]>>();

/** No messages sent. */
const NO_KEPT_SENDS: ReadonlyMap<string, readonly SendingMessage[]> = new Map();

/** The messages and thread replies the run sent a Manager's chat, by the Manager, oldest first, each as the row the chat lands it as. */
const KEPT_CHAT = new WeakMap<object, ReadonlyMap<string, readonly ManagerChatLiveMessage[]>>();

/** Where the sequence of the messages the run sends a Manager's chat starts, past every row the fixture stages, so each lands newest, as the chat orders its rows. */
const SENT_CHAT_SEQ = 1_000_000;

/** No message sent a Manager's chat. */
const NO_KEPT_CHAT: ReadonlyMap<string, readonly ManagerChatLiveMessage[]> = new Map();

/**
 * Keeps a message the run took for a Manager's chat, or a reply in one of
 * its threads, as the row the chat lands it as, under the key it went
 * under, written by the signed-in account, and lays it over the document at
 * once; nothing for any other act.
 */
function keepChatSend(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind !== ACT_KIND.AGENTS_CHAT_SEND) return;
  const sent = act.payload;
  const { account } = state.snapshot();
  const held = KEPT_CHAT.get(state) ?? NO_KEPT_CHAT;
  const rows = (held.get(sent.agentId) ?? []).filter((row) => row.clientKey !== sent.clientKey);

  const row: ManagerChatLiveMessage = {
    id: sent.clientKey,
    clientKey: sent.clientKey,
    seq: SENT_CHAT_SEQ + rows.length,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: signedInAccountId(account) ?? null,
    authorName: account.status === ACCOUNT_STATUS.SIGNED_IN ? (account.name ?? "") : "",
    text: sent.text,
    attachments: [],
    threadRoot: sent.threadRoot ?? null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: Date.now(),
    editedAt: null,
  };

  KEPT_CHAT.set(state, new Map(held).set(sent.agentId, [...rows, row]));
  stageFixture(state);
}

/** Lays the document again once the run took a reaction to a Manager chat's message, which the fixture keeps for the run (`@repo/host/fixture-inbox`), so the chat stands with it as its next read would carry it; nothing for any other act. */
function keepChatReaction(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind === ACT_KIND.AGENTS_CHAT_REACT) stageFixture(state);
}

/** The document with each message the run sent a Manager's chat standing as the newest of its rows, as the chat's next read carries it. */
function chatSentAppState(
  state: AppStateSnapshot,
  sent: ReadonlyMap<string, readonly ManagerChatLiveMessage[]>,
): AppStateSnapshot {
  if (sent.size === 0) return state;
  const held = state[LIVE_READ.MANAGER_CHAT];
  const laid = { ...held };

  for (const [agentId, rows] of sent) {
    const chat = held[agentId]?.rows;

    if (chat !== undefined)
      laid[agentId] = { rows: { ...chat, messages: [...rows.toReversed(), ...chat.messages] } };
  }

  return { ...state, [LIVE_READ.MANAGER_CHAT]: laid };
}

/**
 * The document with each message the run sent standing in its agent's
 * transcript as the host draws one (`AppTranscript.sending`): one taken on
 * its way, since nothing the run stages moves and the host lays its own
 * lines over no transcript it did not read, and one refused marked Not
 * delivered with Retry, Edit, and Delete, which the fixture answers at the
 * act port before the host's own record could keep it.
 */
function sendsAppState(
  state: AppStateSnapshot,
  sends: ReadonlyMap<string, readonly SendingMessage[]>,
): AppStateSnapshot {
  if (sends.size === 0) return state;
  const held = state[LIVE_READ.TRANSCRIPT];
  const laid = { ...held };

  for (const [agentId, lines] of sends) {
    const rows = held[agentId]?.[OWN_TRANSCRIPT]?.rows;

    if (rows !== undefined)
      laid[agentId] = { ...held[agentId], [OWN_TRANSCRIPT]: { rows: { ...rows, sending: lines } } };
  }

  return { ...state, [LIVE_READ.TRANSCRIPT]: laid };
}

/**
 * Keeps a message to an agent as a line under its key, refused where
 * `-refuseWrites` left it unanswered and on its way where the run took it,
 * in place of one sent before under the same key, as a Retry is, or lets one
 * go on its Unsend, and lays them over the document at once; answers whether
 * the act was one of those.
 */
function keepSend(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
  refused: boolean,
): boolean {
  const held = KEPT_SENDS.get(state) ?? NO_KEPT_SENDS;

  if (act.kind === ACT_KIND.AGENTS_UNSEND) {
    const { agentId, lineId } = act.payload;
    const lines = (held.get(agentId) ?? []).filter((line) => line.id !== lineId);
    KEPT_SENDS.set(state, new Map(held).set(agentId, lines));
    stageFixture(state);

    return true;
  }

  if (act.kind !== ACT_KIND.AGENTS_MESSAGE) return false;
  const sent = act.payload;
  const id = sentLineId(sent.clientKey);

  const line: SendingMessage = {
    id,
    clientKey: sent.clientKey,
    text: sent.text,
    sentAt: Date.now(),
    steers: sent.steers === true,
    ...(refused ? { refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } } : undefined),
  };

  const lines = [...(held.get(sent.agentId) ?? []).filter((each) => each.id !== id), line];
  KEPT_SENDS.set(state, new Map(held).set(sent.agentId, lines));
  stageFixture(state);

  return true;
}

/** How many changes each run's streamed turn has made, by the store the run stages (`-streamTurn`). */
const STREAMED_CHANGES = new WeakMap<object, number>();

/**
 * Starts the release Manager's turn streaming once its page first follows
 * its transcript, where the launch asks it (`-streamTurn <ms>`, `every`): the
 * Manager held at work and its turn moved one change every that many
 * milliseconds, each laid over the document as the host lays a delta, for
 * the rest of the run (`scripts/working-manager.sh`); nothing for any other
 * act, or once it streams.
 */
function streamTurn(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
  every: number | undefined,
): void {
  if (every === undefined || act.kind !== ACT_KIND.AGENTS_TRANSCRIPT || STREAMED_CHANGES.has(state))
    return;
  const read = act.payload;

  if (!("agentId" in read) || read.agentId !== STREAMED_AGENT_ID) return;
  STREAMED_CHANGES.set(state, 0);
  const held = CHOICES.get(state) ?? NO_CHOICES;
  // Note that the status is laid over what the run already chose of the Manager, as `keepChoice` lays a change, so its model or face stands.
  const change = { ...held.get(STREAMED_AGENT_ID), ...STREAMED_AGENT_CHANGE };
  CHOICES.set(state, new Map(held).set(STREAMED_AGENT_ID, change));

  setInterval(() => {
    STREAMED_CHANGES.set(state, (STREAMED_CHANGES.get(state) ?? 0) + 1);
    stageFixture(state);
  }, every);
}

/**
 * Lays the fixture profile's data over the host's document; nothing in a
 * live run. Where `updateNeeded`, as `-updateNeeded true` asks, the network
 * stands as the service's refusal of an old build leaves it, so a flow
 * shoots the screen that asks for the update (`maestro/update-needed.yaml`).
 * Where `machineAsk`, as `-machineAsk true` asks, the run holds an ask of
 * Ada's MacBook for an agent's command from then on (`maestro/machine-ask.yaml`).
 * Where `inboxOff`, as `-inboxOff true` asks, the account reads its Inbox
 * turned off until the run turns it on (`maestro/inbox-off.yaml`). Where
 * `resetCredits`, as `-resetCredits true` asks, the account holds the
 * ChatGPT plan the usage-limit agent runs on (`maestro/agent-usage-limit.yaml`).
 * Where `inboxFeed`, as `-inboxFeed true` asks, the account has the Inbox
 * feed experiment on (`maestro/inbox-feed.yaml`). Where `dueReminder`, as
 * `-dueReminder true` asks, the staged Manager thread's reminder stands come
 * due on the account's question in it (`maestro/message-reminder.yaml`).
 * Where `longLists`, as `-longLists true` asks, the workspace lists more
 * automations than a screen holds (`maestro/large-titles.yaml`).
 * Where `descriptionDiagram`, as `-descriptionDiagram true` asks, Teammate
 * invitations' description ends with a Mermaid diagram
 * (`maestro/description-media.yaml`).
 */
export function stageFixture(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  updateNeeded = false,
  machineAsk = false,
  setupOwed = false,
  inboxOff = false,
  resetCredits = false,
  inboxFeed = false,
  dueReminder = false,
  longLists = false,
  descriptionDiagram = false,
): void {
  if (dueReminder && !THREAD_REMINDERS.has(state))
    THREAD_REMINDERS.set(state, dueThreadReminders());

  if (machineAsk) MACHINE_ASKED.add(state);

  if (setupOwed) SETUP_OWED.add(state);

  if (inboxOff) INBOX_OFF.add(state);

  if (resetCredits) RESET_CREDITS.add(state);

  if (inboxFeed) INBOX_FEED_ON.add(state);

  if (longLists) LONG_LISTS.add(state);

  if (descriptionDiagram) DESCRIPTION_DIAGRAM.add(state);

  const snapshot = state.snapshot();

  if (!snapshot.run.fixtureMode || snapshot.run.profile === RUN_PROFILE.IDLE) return;
  const held: AppStateSnapshot = { ...snapshot, window: { fullScreen: false } };
  const inbox = inboxAppState(held, FIXTURE_WORKSPACE_IDS);

  if (inbox === held) return;

  const parts = queuedAppState(
    olderPageAppState(
      pullRequestPartsAppState(
        inbox,
        MOVES.get(state) ?? NO_MOVES,
        RESOLVES.get(state) ?? NO_RESOLVES,
      ),
      OLDER_ASKS.get(state) ?? 0,
    ),
    QUEUES.get(state) ?? NO_QUEUES,
  );

  const saved = savedMemoriesAppState(
    inboxReadMarksAppState(
      inboxRemindersAppState(
        inboxSentRepliesAppState(parts, SENT_REPLIES.get(state) ?? NO_SENT_REPLIES),
        REMINDERS.get(state) ?? NO_REMINDERS,
      ),
      INBOX_READ_MARKS.get(state) ?? NO_INBOX_READ_MARKS,
    ),
    MEMORY_WORDS.get(state) ?? NO_MEMORY_WORDS,
  );

  const sendsKept = threadRemindersAppState(
    landedThreadsAppState(
      chatSentAppState(
        sendsAppState(
          streamedTurnAppState(saved, STREAMED_CHANGES.get(state) ?? 0),
          KEPT_SENDS.get(state) ?? NO_KEPT_SENDS,
        ),
        KEPT_CHAT.get(state) ?? NO_KEPT_CHAT,
      ),
      LANDED_THREADS.get(state) ?? 0,
    ),
    THREAD_REMINDERS.get(state) ?? NO_THREAD_REMINDERS,
  );

  const landedRows = LANDED_ROWS.get(state) ?? NO_LANDED_ROWS;

  const switched = landedRunsAppState(
    inboxAutomationsAppState(sendsKept, SWITCHES.get(state) ?? NO_SWITCHES),
    landedRows,
  );

  const reminded = MACHINE_ASKED.has(state)
    ? machineAskAppState(switched, ANSWERED_ASKS.get(state) ?? NO_ANSWERED_ASKS)
    : switched;

  const listed = stagedTasks(
    held,
    state.taskList(),
    CHOICES.get(state) ?? NO_CHOICES,
    READ_MARKS.get(state) ?? NO_READ_MARKS,
  );

  const chosen = viewChoicesAppState(reminded, VIEW_CHOICES.get(state) ?? NO_VIEW_CHOICES);

  const staged = {
    ...withDescriptionDiagram(
      withLongLists(
        withInboxFeed(
          withInboxOff(withSetupOwed(chosen, SETUP_OWED.has(state)), INBOX_OFF.has(state)),
          INBOX_FEED_ON.has(state),
        ),
        LONG_LISTS.has(state),
      ),
      DESCRIPTION_DIAGRAM.has(state),
    ),
    tasks: listed.tasks,
    network: stagedNetwork(held, updateNeeded),
    [LIVE_READ.PROVIDER_KEYS]: stagedKeys(inbox, RESET_CREDITS.has(state)),
  };

  const lists = landedTasksList(listed.lists, landedRows);
  // Note that the tasks landed stand in the lists the next staging starts from, as staged ones, so it lays nothing over them again.
  stagedLists.add(lists);
  state.update(stagedPatch(held, staged), lists);
}

/**
 * Lands one more thread on the run's feed and stages the document again, as
 * the service's next read carries a thread posted while the reader reads
 * (`-landThreads true`, `maestro/inbox-feed.yaml`).
 */
export function landThread(state: Pick<AppStateStore, "snapshot" | "taskList" | "update">): void {
  LANDED_THREADS.set(state, (LANDED_THREADS.get(state) ?? 0) + 1);
  stageFixture(state);
}

/** When each row a run landed at the top of its Tasks list and its workspace's runs landed, first to last, as `-landRows true` asks, by the store each stages. */
const LANDED_ROWS = new WeakMap<object, readonly number[]>();

/** No row landed. */
const NO_LANDED_ROWS: readonly number[] = [];

/** The workspace's runs with the rows landed laid over them, by the runs they were laid over, so a staging that lands nothing new hands the very rows again and the document settles. */
const LANDED_RUNS = new WeakMap<
  object,
  { readonly landed: readonly number[]; readonly rows: readonly AutomationWorkspaceRun[] }
>();

/** The id of the `n`th row a run landed of a kind, the task's or the run's, in the fixture's own range. */
function landedRowId(kind: number, n: number): string {
  return `1a4d5e6f-7a8b-4c9d-8${String(kind)}00-${n.toString(16).padStart(12, "0")}`;
}

/** What the kind of a landed task's id says. */
const LANDED_TASK = 1;

/** What the kind of a landed run's id says. */
const LANDED_RUN = 2;

/**
 * The task list with `count` tasks landed at its top, each a copy of its
 * most active task with no parent, as active as the moment it landed, so
 * the Tasks list draws it first in that task's group; the very list where
 * none landed. Tasks landed before stand once, as their staging keeps them.
 */
function landedTasksList(lists: TaskListParts, landedAt: readonly number[]): TaskListParts {
  const count = landedAt.length;

  if (count === 0) return lists;
  const ids = Array.from({ length: count }, (_, n) => landedRowId(LANDED_TASK, count - 1 - n));

  // Note that a list already headed by every task landed, in order, is handed back as it is, so a staging that lands nothing new settles.
  if (ids.every((id, at) => lists.tasks[at]?.id === id)) return lists;
  const landedIds = new Set(ids);
  const kept = lists.tasks.filter((task) => !landedIds.has(task.id));

  const base = kept
    .filter((task) => task.parentTaskId === undefined)
    .toSorted((a, b) => b.updatedAt - a.updatedAt)[0];

  if (base === undefined) return lists;
  const { pinnedAt: _pinnedAt, pinPosition: _pinPosition, number: _number, ...copied } = base;

  const landed = ids.map((id, n) => {
    const at = landedAt[count - 1 - n] ?? base.updatedAt;

    return {
      ...copied,
      id,
      name: `Landed task ${String(count - n)}`,
      createdAt: at,
      updatedAt: at,
    };
  });

  return { ...lists, tasks: [...landed, ...kept] };
}

/** The document with the runs landed at `landedAt` at the top of the fixture workspace's runs, each a copy of its newest, fired as it landed; the very document where none landed, and the very rows where none landed since. */
function landedRunsAppState(
  state: AppStateSnapshot,
  landedAt: readonly number[],
): AppStateSnapshot {
  const held = state[LIVE_READ.AUTOMATION_WORKSPACE_RUNS];
  const runs = held[FIXTURE_IDS.WORKSPACE]?.rows;
  const newest = runs?.[0];
  const count = landedAt.length;

  if (count === 0 || runs === undefined || newest === undefined) return state;
  const kept = LANDED_RUNS.get(runs);

  const rows =
    kept?.landed === landedAt
      ? kept.rows
      : [
          ...landedAt
            .map((at, n) => ({ ...newest, id: landedRowId(LANDED_RUN, n), firedAt: at }))
            .toReversed(),
          ...runs,
        ];

  LANDED_RUNS.set(runs, { landed: landedAt, rows });

  return {
    ...state,
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: { ...held, [FIXTURE_IDS.WORKSPACE]: { rows } },
  };
}

/**
 * Lands one more row at the top of the run's Tasks list and of its
 * workspace's runs, and stages the document again, as the service's next
 * read carries a task worked on and a run fired while the reader reads
 * further down (`-landRows true`, `maestro/lists-new-above.yaml`).
 */
export function landRows(state: Pick<AppStateStore, "snapshot" | "taskList" | "update">): void {
  LANDED_ROWS.set(state, [...(LANDED_ROWS.get(state) ?? NO_LANDED_ROWS), Date.now()]);
  stageFixture(state);
}

/** What a Manager says, in turn, as a run lands its messages in its chat (`-landManagerChat true`). */
const LANDED_CHAT_WORDS = [
  "**Checks:** all green on the release branch.",
  "**Notarized:** the DMG passed Apple's check.",
  "**Published:** the update manifest is live.",
] as const;

/**
 * Lands one more message of each Manager whose chat the run holds, written
 * by the Manager as the newest of its rows, and stages the document again,
 * as the service's next read carries a message the Manager sent while the
 * reader reads (`-landManagerChat true`, `maestro/manager-chat-new-below.yaml`).
 */
export function landManagerMessage(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
): void {
  const chats = state.snapshot()[LIVE_READ.MANAGER_CHAT];
  const held = KEPT_CHAT.get(state) ?? NO_KEPT_CHAT;
  const kept = new Map(held);

  for (const [agentId, chat] of Object.entries(chats)) {
    const said = chat?.rows?.messages.find(
      (message) => message.authorKind === MANAGER_CHAT_AUTHOR.AGENT,
    );

    if (said === undefined) continue;
    const rows = kept.get(agentId) ?? [];
    const at = rows.length;

    kept.set(agentId, [
      ...rows,
      {
        ...said,
        id: `fixture-landed-${String(at)}`,
        clientKey: `fixture-landed-${String(at)}`,
        seq: SENT_CHAT_SEQ + at,
        text: LANDED_CHAT_WORDS[at % LANDED_CHAT_WORDS.length] ?? "",
        attachments: [],
        threadRoot: null,
        turnId: null,
        lineId: null,
        createdAt: Date.now(),
        editedAt: null,
      },
    ]);
  }

  KEPT_CHAT.set(state, kept);
  stageFixture(state);
}

/**
 * Keeps a reply with pictures the fixture took and lays it over the
 * document at once, as the service's next read carries one, so the thread
 * draws the reply's pictures as a live run does; nothing for any other act,
 * one the fixture refused, or a reply with no pictures.
 */
function keepSentReply(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
  answer: PortActResult<PortActKind>,
): void {
  if (act.kind !== ACT_KIND.AGENTS_INBOX_MESSAGE) return;

  if (Predicate.isObject(answer) && "failure" in answer) return;

  const reply = inboxSentReply(act.payload, Date.now());

  if (reply === undefined) return;
  const sent = SENT_REPLIES.get(state) ?? NO_SENT_REPLIES;
  const replies = [...(sent.get(reply.itemId) ?? []), reply];
  SENT_REPLIES.set(state, new Map(sent).set(reply.itemId, replies));
  stageFixture(state);
}

/**
 * Lays a comment thread the fixture started, replied to, resolved, or
 * reopened over the document at once, as the host draws a declared write,
 * since the fixture answers it before it reaches the host; nothing for any
 * other act, or one the fixture refused. Note that the fixture keeps the
 * thread itself as it answers (`inboxAppState`'s comments), so this only
 * stages the run again.
 */
function keepCommentThread(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  kind: PortActKind,
  answer: PortActResult<PortActKind>,
): void {
  if (kind !== ACT_KIND.TASKS_COMMENT_START && kind !== ACT_KIND.TASKS_COMMENT_ACT) return;

  if (Predicate.isObject(answer) && "thread" in answer) stageFixture(state);
}

/** The path a rig serves the fixture's recording at, under `-mediaOrigin`. */
const REMOTE_RECORDING_PATH = "/fixture-recording.mp4";

/**
 * The source of the agent's recording where the rig serves it over HTTP
 * (`-mediaOrigin`), with a header as the service's source carries one, so
 * the player takes the remote path a device's does, its own cache among
 * it; none for any other act or picture, or where no origin is named.
 */
function remoteRecording(
  mediaOrigin: string | undefined,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.ACCOUNT_PICTURE_SOURCE> | undefined {
  if (mediaOrigin === undefined || act.kind !== ACT_KIND.ACCOUNT_PICTURE_SOURCE) return undefined;
  const picture = act.payload;

  if (picture.owner !== PICTURE_OWNER.AGENT || picture.pictureId !== FIXTURE_RECORDING_ID) {
    return undefined;
  }

  return {
    uri: `${mediaOrigin}${REMOTE_RECORDING_PATH}`,
    headers: { authorization: "Bearer fixture" },
  };
}

/** A picture a reply of this run carried, read back as the service answers one; none for any other act or attachment. */
function sentFileRead(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.AGENTS_INBOX_ATTACHMENT> | undefined {
  if (act.kind !== ACT_KIND.AGENTS_INBOX_ATTACHMENT) return undefined;
  const { attachmentId } = act.payload;

  return inboxSentFile(SENT_REPLIES.get(state) ?? NO_SENT_REPLIES, attachmentId);
}

/** Keeps a reminder the fixture took, set or cleared, and lays it over the document at once, as the host draws one; nothing for any other act. */
function keepReminder(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind !== ACT_KIND.AGENTS_INBOX_REMIND) return;
  const { itemId, until } = act.payload;
  REMINDERS.set(state, new Map(REMINDERS.get(state) ?? NO_REMINDERS).set(itemId, until));
  stageFixture(state);
}

/** Keeps a reminder the fixture took on a Manager chat thread, set on one of its messages or the whole thread, or cleared, and lays it over the threads read at once, as the host draws one; nothing for any other act. */
function keepThreadReminder(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind !== ACT_KIND.AGENTS_REMIND_THREAD) return;
  const { thread, until, messageId } = act.payload;
  const held = THREAD_REMINDERS.get(state) ?? NO_THREAD_REMINDERS;
  THREAD_REMINDERS.set(state, new Map(held).set(thread, { until, messageId }));
  stageFixture(state);
}

/**
 * Keeps a read mark the fixture took, Mark as read or unread or the read an
 * open sends, and lays it over the document at once, as the host draws one;
 * nothing for any other act. Note that the fixture answers the mark itself,
 * since the host's own drawing of it stands only until the fixture lays its
 * tasks over the list again, which a run with no service does as the write
 * goes unanswered.
 */
function keepReadMark(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): boolean {
  if (act.kind !== ACT_KIND.TASKS_MARK_READ) return false;
  const { taskId, readMark } = act.payload;
  const kept: KeptReadMark = { mark: readMark, at: Date.now() };
  READ_MARKS.set(state, new Map(READ_MARKS.get(state) ?? NO_READ_MARKS).set(taskId, kept));
  stageFixture(state);

  return true;
}

/**
 * Keeps a view choice the fixture took, kept or forgotten, and lays the
 * account's choices over the document at once, as the host draws a live
 * one; nothing for any other act. Note that the fixture answers the write
 * itself, since a run with no service never reads the account's choices,
 * so the host's own drawing of it never reached the document and the
 * Inbox's scope never moved.
 */
function keepViewChoice(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): boolean {
  if (act.kind !== ACT_KIND.VIEW_CHOICE_WRITE) return false;
  VIEW_CHOICES.set(state, viewChoicesKept(VIEW_CHOICES.get(state) ?? NO_VIEW_CHOICES, act.payload));
  stageFixture(state);

  return true;
}

/** Keeps an Inbox read mark the fixture took and lays it over the document at once, as the host draws one; nothing for any other act. */
function keepInboxReadMark(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind !== ACT_KIND.AGENTS_INBOX_READ_STATE) return;
  const { itemId, unread } = act.payload;
  INBOX_READ_MARKS.set(
    state,
    new Map(INBOX_READ_MARKS.get(state) ?? NO_INBOX_READ_MARKS).set(itemId, unread),
  );
  stageFixture(state);
}

/** Keeps a machine's ask the fixture answered and takes it off the document at once, as the service's read drops it (`machineAskAppState`); nothing for any other act. */
function keepMachineAnswer(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind !== ACT_KIND.MACHINE_ASK_ANSWER) return;
  const { id } = act.payload;
  ANSWERED_ASKS.set(state, new Set(ANSWERED_ASKS.get(state) ?? NO_ANSWERED_ASKS).add(id));
  stageFixture(state);
}

/** Keeps the words of a memory the fixture saved, over one of its own or as a new one, and lays them over the document at once (`savedMemoriesAppState`); nothing for any other act. */
function keepMemory(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind !== ACT_KIND.MEMORIES_SAVE) return;
  const { text, replaces } = act.payload;

  const id = replaces ?? NEW_MEMORY_ID;
  MEMORY_WORDS.set(state, new Map(MEMORY_WORDS.get(state) ?? NO_MEMORY_WORDS).set(id, text));
  stageFixture(state);
}

/** Keeps an automation's switch the fixture turned, and lays it over the list at once, as the host draws a switch turned (`inboxAutomationsAppState`); nothing for any other act. */
function keepAutomationSwitch(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  const turned = automationSwitchOf(act);

  if (turned === undefined) return;
  const switches = new Map(SWITCHES.get(state) ?? NO_SWITCHES);
  SWITCHES.set(state, switches.set(turned.automationId, turned.enabled));
  stageFixture(state);
}

/** Keeps a change of one of its agents the fixture took, its model, mode, servers, name, pin, or archive, and lays it over the document at once, as the host draws one; nothing for any other act. */
function keepChoice(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  const changed = agentChangeOf(act);

  if (changed === undefined) return;
  const held = CHOICES.get(state) ?? NO_CHOICES;
  const change = { ...held.get(changed.agentId), ...changed.change };
  CHOICES.set(state, new Map(held).set(changed.agentId, change));
  stageFixture(state);
}

/** Keeps the queue a change to it or a Stop the fixture took leaves its agent, and lays it over the document at once, as the host draws one; nothing for any other act. */
function keepQueue(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  const held = QUEUES.get(state) ?? NO_QUEUES;
  const after = queueAfter(held, act);

  if (after === undefined) return;
  QUEUES.set(state, new Map(held).set(after.agentId, after.queue));
  stageFixture(state);
}

/** Keeps how a change the fixture took moved its pull request, or a review thread it resolved or opened again, and lays it over the document at once; nothing for any other act. */
function keepMove(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): void {
  if (act.kind !== ACT_KIND.PULL_REQUESTS_ACTION) return;
  const { number, request } = act.payload;
  const moves = MOVES.get(state) ?? NO_MOVES;
  const moved = pullRequestMovedBy(moves.get(number), request);
  const resolve = threadResolveOf(request);

  if (moved !== undefined) MOVES.set(state, new Map(moves).set(number, moved));

  if (resolve !== undefined) {
    RESOLVES.set(
      state,
      new Map(RESOLVES.get(state) ?? NO_RESOLVES).set(resolve.threadId, resolve.resolved),
    );
  }

  if (moved !== undefined || resolve !== undefined) stageFixture(state);
}

/** What a read of the invitations agent's older page answers, counted, its page laid over the document at once where it lands; none for any other act or transcript. */
function olderRead(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  profile: RunProfile,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.AGENTS_TRANSCRIPT_OLDER> | undefined {
  if (act.kind !== ACT_KIND.AGENTS_TRANSCRIPT_OLDER) return undefined;
  const asks = (OLDER_ASKS.get(state) ?? 0) + 1;
  const params = act.payload;
  const answer = olderPageAnswer(profile, params, asks);

  if (answer === undefined) return undefined;
  OLDER_ASKS.set(state, asks);
  stageFixture(state);

  return answer;
}

/** Stages the document again once the run answered a page of the account's older Inbox items, or a place's search of them, which the staged Inbox then holds past its feed (`inboxAppState`), as the panel's run stages its own again (`tasks-fixture-loader.ts`); nothing for any other act. */
function keepInboxPastFeed(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  kind: PortActKind,
): void {
  if (kind === ACT_KIND.AGENTS_INBOX_OLDER_PAGE || kind === ACT_KIND.AGENTS_INBOX_SEARCH)
    stageFixture(state);
}

/** What GitHub says of a pull request change the fixture refuses, as it words a merge it will not make. */
const PULL_REQUEST_REFUSED_WORDS = "Pull Request is not mergeable";

/** The agent a refused description's edit names as having written over it, the invitations agent as its row names it. */
const EDIT_CONFLICT_AGENT = "Build the invite flow";

/**
 * A task's start answered as unanswered the first time its task's id is
 * sent, as a dropped connection leaves it, so a flow sees New task's notice
 * with Try again, and a Try again under the same id goes through; nothing for
 * any other act, or a start sent again.
 */
function startRefusedOnce(
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.TASKS_START> | undefined {
  if (act.kind !== ACT_KIND.TASKS_START) return undefined;
  const { id } = act.payload;
  const refused = STARTS_REFUSED.get(state) ?? new Set<string>();

  if (id === undefined || refused.has(id)) return undefined;
  STARTS_REFUSED.set(state, new Set(refused).add(id));

  return { failure: TASK_CALL_FAILURE.UNANSWERED };
}

/** A description's edit answered as a conflict with the invitations agent's change to its first line, written meanwhile, as the service answers one whose lines both changed. */
function editConflict({
  edit,
}: PortActPayload<typeof ACT_KIND.TASKS_EDIT>): PortActResult<typeof ACT_KIND.TASKS_EDIT> {
  const [first = "", ...rest] = edit.description.base.split("\n");
  const current = [`${first} (noted by the agent)`, ...rest].join("\n");

  return {
    conflict: {
      current,
      by: {
        actor: DESCRIPTION_ACTOR.AGENT,
        label: EDIT_CONFLICT_AGENT,
        at: Date.now(),
        duringCall: false,
      },
    },
  };
}

/**
 * The writes `-refuseWrites true` refuses, each answered as the host
 * answers once the service has refused it: a task's status and its pin
 * not kept, so the screens put the row back and say why, as they would
 * of a live refusal (a task's start is refused on its first send alone,
 * `startRefusedOnce`), an agent's start unanswered, so a flow sees New
 * agent's notice with Try again once its sheet has closed, and a follower
 * added, a memory deleted or a thread's reminder or reply unanswered, so a
 * flow sees the notice over Add a follower's sheet, Settings', and a
 * thread's composer, the keyboard up or down, and a reply standing on its
 * thread marked Not delivered, a message to an agent standing in its
 * transcript marked Not delivered (`keepSend`), and a description's edit met by the
 * invitations agent's note written meanwhile over the same lines, so a flow
 * sees Edit description's conflict ask.
 */
const REFUSED_WRITES: ReadonlyMap<
  PortActKind,
  (payload: PortActPayload<PortActKind>) => PortActResult<PortActKind>
> = new Map<PortActKind, (payload: PortActPayload<PortActKind>) => PortActResult<PortActKind>>([
  // Note that a memory's save and a version's restore are refused too, so their notices and Try again show.
  [ACT_KIND.MEMORIES_SAVE, () => MEMORY_SAVE_REFUSED],
  [ACT_KIND.TASKS_RESTORE, () => ({ restored: false })],
  // SAFETY: the payload is the kind's, which the map's key names.
  [
    ACT_KIND.TASKS_EDIT,
    (payload) => editConflict(payload as PortActPayload<typeof ACT_KIND.TASKS_EDIT>),
  ],
  [ACT_KIND.TASKS_SET_STANDING, () => false],
  [ACT_KIND.TASKS_PIN, () => false],
  [ACT_KIND.AGENTS_START, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.TASKS_ADD_FOLLOWER, () => ({ failure: FOLLOWER_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.MEMORIES_FORGET, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.AGENTS_INBOX_REMIND, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  // Note that a thread's reply is unanswered too, so a flow sees it stand on its thread marked Not delivered.
  [ACT_KIND.AGENTS_INBOX_MESSAGE, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  // Note that a note to the people who make the app is refused too, so its footer's failure tone shows.
  [ACT_KIND.FEEDBACK_SEND, () => ({ delivered: false })],
  // Note that a change to a pull request is refused as GitHub refuses one, its words beside, so the pull request page shows its write note.
  [
    ACT_KIND.PULL_REQUESTS_ACTION,
    () => ({ outcome: PULL_REQUEST_WRITE_OUTCOME.REFUSED, words: PULL_REQUEST_REFUSED_WORDS }),
  ],
]);

/** A member of `members` by a key known only at run time, as the fixture reads each one of the port before it answers or forwards it. */
function memberAt<Member>(
  members: { readonly [key: PropertyKey]: Member },
  key: PropertyKey,
): Member | undefined {
  return members[key];
}

/**
 * The act port a fixture run's screens act through: each act the profile
 * answers, such as a mark, a thread's file read, or a reply or a resolve on
 * a thread, one of them refused (`inboxActAnswer`),
 * answered by the fixture, as the panel's fixture run answers it on the
 * window's side, and every other act sent to the host. The invitations
 * agent's older page is read as the service would read it, though its first
 * read is not heard back, so a flow sees Try again, and the next lays the
 * page before the transcript's first message. A page of the account's
 * older Inbox items stages the document again, so the Inbox's All lists it
 * past the feed. Note that a thread's read
 * mark and a task's each move their row's dot (`keepInboxReadMark`,
 * `keepReadMark`), and a change to one of the
 * fixture's pull requests moves it on the document of `state`, as GitHub
 * would, so a screen draws it merged, out of the queue, closed, or a
 * draft, and a reminder set or cleared moves its item there, as the host draws one, so the Inbox
 * puts it away under Reminders, an automation's switch turned moves it on
 * the list there, and a change of an agent's model, permission
 * mode, servers, name, or pin moves the agent there, as the host draws one,
 * and a change to its queue moves the queue there, a Stop pausing it, so a
 * flow may move a queued message and Resume, and a description comment
 * thread started, replied to, resolved, or reopened stands so on its task's
 * comments there (`keepCommentThread`), and a view choice kept or forgotten,
 * such as the Inbox's scope, stands so on the account's choices there
 * (`keepViewChoice`).
 * Where `refusesWrites`, the writes `REFUSED_WRITES` names are refused
 * before anything else answers them, so a flow sees the failure notice.
 * Where `streamEvery` is given, the release Manager's turn streams a change
 * every that many milliseconds once its page follows it (`streamTurn`).
 */
export function fixtureActs(
  acts: ActPortClient,
  profile: RunProfile,
  state: Pick<AppStateStore, "snapshot" | "taskList" | "update">,
  refusesWrites = false,
  mediaOrigin?: string,
  streamEvery?: number | undefined,
): ActPortClient {
  return new Proxy(acts, {
    get(target, kind) {
      const sent = memberAt<unknown>(target, kind);

      if (!Predicate.isString(kind) || !Predicate.isFunction(sent)) return sent;

      // Note that each function under a kind takes that kind's payload.
      return (payload: PortActPayload<PortActKind>, ...rest: unknown[]) => {
        // SAFETY: the port is keyed by act kind, and each function under a kind takes that kind's payload.
        const act = { kind, payload } as PortActCall;
        const refused = refusesWrites ? REFUSED_WRITES.get(act.kind) : undefined;

        if (refused !== undefined) return Promise.resolve(refused(payload));

        // Note that a message to an agent is left unanswered too, and kept as the host keeps a refused line, so a flow sees it stand Not delivered.
        if (refusesWrites && keepSend(state, act, true)) {
          return Promise.resolve(
            kind === ACT_KIND.AGENTS_UNSEND
              ? undefined
              : { failure: AGENT_CALL_FAILURE.UNANSWERED },
          );
        }

        const startRefused = refusesWrites ? startRefusedOnce(state, act) : undefined;

        if (startRefused !== undefined) return Promise.resolve(startRefused);
        streamTurn(state, act, streamEvery);
        const older = olderRead(state, profile, act);

        if (older !== undefined) return Promise.resolve(older);

        if (keepReadMark(state, act)) return Promise.resolve(true);

        if (keepViewChoice(state, act)) return Promise.resolve({});

        const remote = remoteRecording(mediaOrigin, act);

        if (remote !== undefined) return Promise.resolve(remote);

        const sentFile = sentFileRead(state, act);

        if (sentFile !== undefined) return Promise.resolve(sentFile);

        const staged = inboxActAnswer(profile, act.kind, act.payload);

        if (staged === undefined) return sent.call(target, payload, ...rest);
        keepMove(state, act);
        keepReminder(state, act);
        keepThreadReminder(state, act);
        keepInboxReadMark(state, act);
        keepChoice(state, act);
        keepQueue(state, act);
        keepMemory(state, act);
        keepAutomationSwitch(state, act);
        keepMachineAnswer(state, act);
        keepSentReply(state, act, staged.answer);
        keepCommentThread(state, act.kind, staged.answer);
        keepInboxPastFeed(state, act.kind);
        // Note that a message the run took stands in its agent's transcript on its way, as a sent line does until its row lands, since nothing the run stages moves.
        keepSend(state, act, false);
        // Note that a message the run took for a Manager's chat lands as its row at once, a reply in its thread's, as the chat's next read carries it.
        keepChatSend(state, act);
        keepChatReaction(state, act);

        return Promise.resolve(staged.answer);
      };
    },
  });
}
