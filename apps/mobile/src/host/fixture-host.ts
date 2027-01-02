import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import {
  AGENT_CALL_FAILURE,
  INBOX_SCOPE_KIND,
  type MachineChangeParams,
  type ManagerChatSending,
  type SendingMessage,
} from "@repo/features/agent-view";
import {
  AGENT_KIND,
  type ListedAgent,
  MANAGER_ROLE,
  MODEL_FALLBACK_REASON,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { AUTOMATION_SCOPE, type AutomationWorkspaceRun } from "@repo/features/automation-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type {
  GitHubRepositoriesAnswer,
  WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import {
  GITHUB_TOKEN_STATUS,
  type GitHubTokenSummary,
  pastedTokenHint,
} from "@repo/features/github-token-wire";
import { harnessOfProvider } from "@repo/features/harness-spec";
import { INBOX_REPLY } from "@repo/features/inbox-wire";
import { laterRowOn } from "@repo/features/later-words";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { MODEL_PROVIDER, type ModelChoice } from "@repo/features/models-wire";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import {
  PROVIDER_KEY_STATUS,
  type ProviderKeyStatus,
  type ProviderKeysAnswer,
  RESET_CREDIT_OUTCOME,
} from "@repo/features/provider-key-wire";
import { PULL_REQUEST_WRITE_OUTCOME } from "@repo/features/pull-request-write-wire";
import { markedAs, type ReadMark, type ReadMarked } from "@repo/features/read-mark";
import { DESCRIPTION_ACTOR, type TaskSummary, taskStatusColumns } from "@repo/features/task-wire";
import {
  COMMENT_SUBJECT,
  FOLLOWER_CALL_FAILURE,
  type ListedApart,
  type ListedTasksView,
  listedApart,
  TASK_CALL_FAILURE,
  TASKS_READ,
  type TaskListParts,
  type TasksSetStandingParams,
  type TasksView,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppInboxItems,
  type AppInboxRead,
  type AppMessageSends,
  type AppProviderKeyList,
  type AppSending,
  type AppStateSnapshot,
  NO_MESSAGE_SENDS,
  OWN_TRANSCRIPT,
  QUEUED_MESSAGE_SEND_KIND,
  RUN_PROFILE,
  type RunProfile,
} from "@repo/host/app-state";
import { selectHeldChat } from "@repo/host/app-state-reads";
import type { AppStateStore } from "@repo/host/client";
import type {
  ActPortClient,
  PortActCall,
  PortActKind,
  PortActPayload,
  PortActResult,
} from "@repo/host/contract";
import { withChatMessages, withChatSending } from "@repo/host/fixture-chats";
import {
  type AgentChoices,
  type AutomationSwitches,
  agentChangeOf,
  agentDefaultAppState,
  automationSwitchOf,
  changedMachinesAppState,
  chosenTasksView,
  cleanSidebarTasksView,
  dueLaterKept,
  dueThreadReminders,
  FIXTURE_LATER,
  FIXTURE_RECORDING_ID,
  fixtureCapSet,
  fixtureConnectionsCopied,
  fixtureManagerPlan,
  fixtureProviderAccounts,
  fixtureResetPlan,
  fixtureResetSpent,
  fixtureUsageHeard,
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
  type KeptLater,
  type KeptQueues,
  type KeptViewChoices,
  laterAppState,
  laterChangeKept,
  laterPutKept,
  laterRemoveKept,
  MEMORY_SAVE_REFUSED,
  machineAskAppState,
  machineChipsAppState,
  managerChatThreadsAppState,
  managerThreadGapAnswer,
  managerThreadGapAppState,
  NEW_MEMORY_ID,
  OPENED_MANAGERS_VIEW_CHOICES,
  olderPageAnswer,
  olderPageAppState,
  type PostedComments,
  type PullRequestMoves,
  pairedHostAppState,
  postedCommentOf,
  pullRequestChipsAppState,
  pullRequestMovedBy,
  pullRequestPartsAppState,
  queueAfter,
  queuedAppState,
  removedOver,
  renamedOver,
  reorderedOver,
  type SavedMemories,
  STREAMED_AGENT_CHANGE,
  STREAMED_AGENT_ID,
  type StagedThreadMark,
  savedMemoriesAppState,
  savedOver,
  streamedTurnAppState,
  type ThreadMarks,
  type ThreadReminder,
  type ThreadReminders,
  type ThreadResolves,
  type TopLanding,
  threadMarksAppState,
  threadRemindersAppState,
  threadResolveOf,
  topChiefOfStaffAppState,
  topLandingFollowed,
  topThreadGapLanding,
  viewChoicesAppState,
  viewChoicesKept,
} from "@repo/host/fixture-inbox";
import {
  FIXTURE_MANAGER_PHOTO,
  FIXTURE_MANAGER_PHOTO_ORIGINAL,
} from "@repo/host/fixture-manager-photo";
import { FIXTURE_IDS } from "@repo/host/fixture-stage";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { SETUP_AUDIENCE, setupPlaceStored } from "@repo/settings";
import { keepIdentity } from "@repo/wire";
import type { ManagerPhotoBackground } from "@repo/wire/agents";
import { sentLineId } from "@repo/wire/host-ids";
import { Predicate, Struct } from "effect";
import type { FixtureScenario } from "./launch-arguments.js";

type FixtureState = Pick<AppStateStore, "snapshot" | "taskList" | "update">;

const FIXTURE_WORKSPACE_IDS: readonly string[] = [FIXTURE_IDS.WORKSPACE];

const stagedLists = new WeakSet<TaskListParts>();

type KeptReadMark = { readonly mark: ReadMark; readonly at: number };

type KeptReadMarks = ReadonlyMap<string, KeptReadMark>;

function markedTask<Task extends ReadMarked>(task: Task, kept: KeptReadMark): Task {
  const marked = markedAs(kept.mark, task, kept.at);
  const keys = Struct.keys(marked);

  return keys.every((key) => task[key] === marked[key]) ? task : { ...task, ...marked };
}

function markedTasksView(list: ListedTasksView, marks: KeptReadMarks): ListedTasksView {
  if (marks.size === 0) return list;

  const tasks = list.tasks.map((task) => {
    const kept = marks.get(task.id);

    return kept === undefined ? task : markedTask(task, kept);
  });

  return tasks.every((task, place) => task === list.tasks[place]) ? list : { ...list, tasks };
}

const ARRANGED_SIDEBAR = new WeakSet<object>();

function sidebarTasksView(
  state: FixtureState,
  held: AppStateSnapshot,
  view: ListedTasksView,
): ListedTasksView {
  const staged = inboxTasksView(held.run.profile, view);

  return ARRANGED_SIDEBAR.has(state) ? staged : cleanSidebarTasksView(staged);
}

type StandingField = "status" | "completedAt" | "priority" | "assignee" | "manager";

type KeptStanding = { readonly [Field in StandingField]?: NonNullable<TaskSummary[Field]> | null };

type KeptStandings = ReadonlyMap<string, KeptStanding>;

function standingAfter(press: TasksSetStandingParams, at: number): KeptStanding {
  const { status, priority, assigneeId, assigneeName, managerAgentId, manager } = press;

  return {
    ...(status === undefined ? undefined : taskStatusColumns(status, at)),
    ...(priority === undefined ? undefined : { priority }),
    ...(assigneeId === undefined
      ? undefined
      : {
          assignee: assigneeId === null ? null : { userId: assigneeId, name: assigneeName ?? "" },
        }),
    ...(managerAgentId === undefined ? undefined : { manager: manager ?? null }),
  };
}

function stoodTask(task: TaskSummary, kept: KeptStanding): TaskSummary {
  if (Struct.keys(kept).every((field) => (task[field] ?? null) === kept[field])) return task;
  const { status, completedAt, priority, assignee, manager, ...rest } = { ...task, ...kept };

  return {
    ...rest,
    ...(Predicate.isNotNullish(status) ? { status } : undefined),
    ...(Predicate.isNotNullish(completedAt) ? { completedAt } : undefined),
    ...(Predicate.isNotNullish(priority) ? { priority } : undefined),
    ...(Predicate.isNotNullish(assignee) ? { assignee } : undefined),
    ...(Predicate.isNotNullish(manager) ? { manager } : undefined),
  };
}

function stoodTasksView(list: ListedTasksView, standings: KeptStandings): ListedTasksView {
  if (standings.size === 0) return list;

  const tasks = list.tasks.map((task) => {
    const kept = standings.get(task.id);

    return kept === undefined ? task : stoodTask(task, kept);
  });

  return tasks.every((task, place) => task === list.tasks[place]) ? list : { ...list, tasks };
}

function stagedTasks(
  state: FixtureState,
  held: AppStateSnapshot,
  lists: TaskListParts,
  choices: AgentChoices,
  marks: KeptReadMarks,
  standings: KeptStandings,
): ListedApart {
  const view = { ...held.tasks, ...lists };
  const listed = stagedLists.has(lists) ? view : sidebarTasksView(state, held, view);
  const marked = markedTasksView(chosenTasksView(listed, choices), marks);
  const apart = listedApart(stoodTasksView(marked, standings));
  stagedLists.add(apart.lists);

  return apart;
}

const MOVES = new WeakMap<object, PullRequestMoves>();

const OLDER_ASKS = new WeakMap<object, number>();

const THREAD_GAPS_READ = new WeakMap<object, number>();

const NO_MOVES: PullRequestMoves = new Map();

const RESOLVES = new WeakMap<object, ThreadResolves>();

const NO_RESOLVES: ThreadResolves = new Map();

const POSTED = new WeakMap<object, PostedComments>();

const NO_POSTED: PostedComments = new Map();

const REMINDERS = new WeakMap<object, InboxReminders>();

const NO_REMINDERS: InboxReminders = new Map();

const THREAD_REMINDERS = new WeakMap<object, ThreadReminders>();

const NO_THREAD_REMINDERS: ThreadReminders = new Map();

const THREAD_MARKS = new WeakMap<object, ThreadMarks>();

const NO_THREAD_MARKS: ThreadMarks = new Map();

const INBOX_READ_MARKS = new WeakMap<object, InboxReadMarks>();

const SENT_REPLIES = new WeakMap<object, InboxSentReplies>();

const NO_SENT_REPLIES: InboxSentReplies = new Map();

const STARTS_REFUSED = new WeakMap<object, ReadonlySet<string>>();

const NO_INBOX_READ_MARKS: InboxReadMarks = new Map();

const MACHINE_ASKED = new WeakSet<object>();

const SETUP_OWED = new WeakSet<object>();

const LONG_LISTS = new WeakSet<object>();

const PULL_REQUEST_CHIPS = new WeakSet<object>();

const MACHINE_CHIPS = new WeakSet<object>();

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

const RESET_CREDITS = new WeakSet<object>();

const PROVIDER_ACCOUNTS = new WeakMap<object, AppProviderKeyList>();

const DESCRIPTION_DIAGRAM = new WeakSet<object>();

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

const DIAGRAM_HEADING = "## Flow";

const DIAGRAM_THREAD_AT = Date.UTC(2026, 10, 16, 15);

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
          by: { userId: "user-ada", name: "Dean Stratakos" },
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

const THREADED = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS],
  AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS]
>();

const DIAGRAMMED = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.HELD_TASK],
  AppStateSnapshot[typeof LIVE_READ.HELD_TASK]
>();

const SETUP_START = setupPlaceStored({ audience: SETUP_AUDIENCE.ME, at: 0 });

const ANSWERED_ASKS = new WeakMap<object, ReadonlySet<string>>();

const NO_ANSWERED_ASKS: ReadonlySet<string> = new Set();

const MACHINE_CHANGES = new WeakMap<object, readonly MachineChangeParams[]>();

const HOST_PAIRED = new WeakSet<object>();

const SAVED_MEMORIES = new WeakMap<object, SavedMemories>();

const NO_SAVED_MEMORIES: SavedMemories = new Map();

const SWITCHES = new WeakMap<object, AutomationSwitches>();

const NO_SWITCHES: AutomationSwitches = new Map();

const CHOICES = new WeakMap<object, AgentChoices>();

const NO_CHOICES: AgentChoices = new Map();

const QUEUES = new WeakMap<object, KeptQueues>();

const NO_QUEUES: KeptQueues = new Map();

const AGENT_DEFAULTS = new WeakMap<object, ModelChoice>();

const VIEW_CHOICES = new WeakMap<object, KeptViewChoices>();

const NO_VIEW_CHOICES: KeptViewChoices = [];

function keptViewChoices(state: FixtureState): KeptViewChoices {
  return (
    VIEW_CHOICES.get(state) ??
    (ARRANGED_SIDEBAR.has(state) ? NO_VIEW_CHOICES : OPENED_MANAGERS_VIEW_CHOICES)
  );
}

const LATER = new WeakMap<object, KeptLater>();

const LATER_PUTS = new WeakMap<object, number>();

const READ_MARKS = new WeakMap<object, KeptReadMarks>();

const NO_READ_MARKS: KeptReadMarks = new Map();

const STANDINGS = new WeakMap<object, KeptStandings>();

const NO_STANDINGS: KeptStandings = new Map();

type StorePatch = Parameters<AppStateStore["update"]>[0];

function stagedPatch(held: AppStateSnapshot, staged: AppStateSnapshot): StorePatch {
  const names = Struct.keys(staged);

  // SAFETY: each entry carries a slice's own name with the staged value of that slice.
  return Object.fromEntries(
    names
      .filter((name) => name !== "window" && name !== "version" && staged[name] !== held[name])
      .map((name) => [name, staged[name]]),
  ) as StorePatch;
}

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

function withSetupFinished(held: AppStateSnapshot): AppStateSnapshot {
  const { settings } = held;

  if (settings === undefined || settings.stored.setupFinished === true) return held;

  return {
    ...held,
    settings: {
      ...settings,
      accountRead: true,
      stored: { ...settings.stored, setupFinished: true },
    },
  };
}

function withoutTasks(lists: TaskListParts): TaskListParts {
  return lists.tasks.length === 0 ? lists : { ...lists, tasks: [] };
}

function servesAsChief(agent: ListedAgent): boolean {
  return agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;
}

function withoutChiefOfStaff(lists: TaskListParts): TaskListParts {
  const agents = lists.taskAgents;

  if (agents === undefined || !agents.some(servesAsChief)) return lists;

  return { ...lists, taskAgents: agents.filter((agent) => !servesAsChief(agent)) };
}

function withManagerPhoto(lists: TaskListParts, photo: ManagerPhotoBackground): TaskListParts {
  const agents = lists.taskAgents;

  const plain = (agent: ListedAgent) =>
    agent.kind === AGENT_KIND.MANAGER && agent.background !== photo;

  if (agents === undefined || !agents.some(plain)) return lists;

  return {
    ...lists,
    taskAgents: agents.map((agent) => (plain(agent) ? { ...agent, background: photo } : agent)),
  };
}

const MODEL_FALLBACKS = new WeakSet<object>();

const FALLBACK_CHOICE = {
  model: "google/gemini-4-neon",
  runtime: harnessOfProvider(MODEL_PROVIDER.GOOGLE),
  modelFallback: {
    activeModel: "google/gemini-4-hydrogen",
    reason: MODEL_FALLBACK_REASON.MODEL_NOT_IN_PLAN,
  },
} as const;

function withModelFallback(lists: TaskListParts, choices: AgentChoices): TaskListParts {
  const agents = lists.taskAgents;

  if (agents === undefined) return lists;

  const fallen = agents.map((agent) => {
    if (agent.kind !== AGENT_KIND.MANAGER) return agent;
    const { modelFallback, ...rest } = agent;

    if (choices.get(agent.id)?.model !== undefined)
      return modelFallback === undefined ? agent : rest;

    return modelFallback === undefined ? { ...agent, ...FALLBACK_CHOICE } : agent;
  });

  return fallen.every((agent, place) => agent === agents[place])
    ? lists
    : { ...lists, taskAgents: fallen };
}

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

const EMPTY_TASKS = new WeakSet<object>();

const NO_CHIEF_OF_STAFF = new WeakSet<object>();

const MANAGER_PHOTOS = new WeakMap<object, ManagerPhotoBackground>();

const INBOX_STORED = new WeakSet<object>();

const STORED_LAID = new WeakSet<object>();

const STORED_ROWS = new WeakMap<object, AppInboxItems>();

const STORED_MOVED = new WeakMap<object, () => void>();

const STORED_INBOX_READ: AppInboxRead = { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true };

const UNSENT_SENDS = new WeakSet<object>();

const CLEARED_UNSENT = new WeakMap<object, ReadonlySet<string>>();

const STAGED_UNSENT = new WeakMap<object, AppMessageSends>();

const FIXTURE_UNSENT_KEYS = {
  FAILED_CHAT: "fixture-unsent-failed-chat",
  FAILED_INBOX: "fixture-unsent-failed-inbox",
  QUEUED_CHAT: "fixture-unsent-queued-chat",
} as const;

const FIXTURE_UNSENT_AGENTS = {
  CHIEF_OF_STAFF: "d7d8fa7b-bc9e-4f5d-a708-4d5e6f708192",
  MANAGER: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
} as const;

function firstFixtureInboxItem(held: AppStateSnapshot) {
  const rows = held[LIVE_READ.INBOX_ITEMS].rows;

  if (rows === undefined || rows === null) return undefined;

  for (const [taskId, items] of Object.entries(rows.task)) {
    const first = items[0];

    if (first !== undefined) return { item: first, taskId };
  }

  for (const items of Object.values(rows.agents ?? {})) {
    const first = items[0];

    if (first !== undefined) return { item: first, taskId: null };
  }

  return undefined;
}

function withUnsentSends(state: FixtureState, held: AppStateSnapshot): AppStateSnapshot {
  if (!UNSENT_SENDS.has(state)) return held;
  const cached = STAGED_UNSENT.get(state);

  if (cached !== undefined) {
    return held.messageSends === cached ? held : { ...held, messageSends: cached };
  }

  const cleared = CLEARED_UNSENT.get(state);
  const kept = (key: string) => cleared?.has(key) !== true;
  const found = firstFixtureInboxItem(held);
  const now = Date.now();

  const queued: AppMessageSends["queued"] = [
    ...(kept(FIXTURE_UNSENT_KEYS.QUEUED_CHAT)
      ? [
          {
            kind: QUEUED_MESSAGE_SEND_KIND.CHAT_SEND,
            key: FIXTURE_UNSENT_KEYS.QUEUED_CHAT,
            agentId: FIXTURE_UNSENT_AGENTS.MANAGER,
            text: "Hold off on the rollout until the train is out of the tunnel.",
            at: now - 45_000,
          },
        ]
      : []),
  ];

  const refused: NonNullable<AppMessageSends["refused"]> = [
    ...(kept(FIXTURE_UNSENT_KEYS.FAILED_CHAT)
      ? [
          {
            kind: QUEUED_MESSAGE_SEND_KIND.CHAT_SEND,
            key: FIXTURE_UNSENT_KEYS.FAILED_CHAT,
            agentId: FIXTURE_UNSENT_AGENTS.CHIEF_OF_STAFF,
            text: "Please post the release notes once the checks are green.",
            at: now - 120_000,
            failure: AGENT_CALL_FAILURE.UNANSWERED,
          },
        ]
      : []),
    ...(found !== undefined && kept(FIXTURE_UNSENT_KEYS.FAILED_INBOX)
      ? [
          {
            kind: QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE,
            key: FIXTURE_UNSENT_KEYS.FAILED_INBOX,
            itemId: found.item.id,
            taskId: found.taskId,
            text: "Approved — go ahead and ship the patch.",
            at: now - 180_000,
            failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
          },
        ]
      : []),
  ];

  const messageSends: AppMessageSends = {
    queued,
    ...(refused.length === 0 ? undefined : { refused }),
  };

  STAGED_UNSENT.set(state, messageSends);

  return {
    ...held,
    messageSends,
  };
}

function clearFixtureUnsent(state: FixtureState, key: string): boolean {
  if (!UNSENT_SENDS.has(state)) return false;

  if (!Object.values(FIXTURE_UNSENT_KEYS).some((fixtureKey) => fixtureKey === key)) return false;
  const next = new Set(CLEARED_UNSENT.get(state));
  next.add(key);
  CLEARED_UNSENT.set(state, next);
  STAGED_UNSENT.delete(state);
  stageFixture(state);

  return true;
}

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

const MERGED_FOLLOW_UP = {
  number: 131,
  title: "Let an owner resend an invite that expired from the members page, with a fresh link",
  url: "https://github.com/stageinc/vespin/pull/131",
} as const;

const MERGED = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.LINK_STANDINGS],
  AppStateSnapshot[typeof LIVE_READ.LINK_STANDINGS]
>();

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

function withDiagramThread(
  comments: AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS],
  body: string,
): AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS] {
  const laid = THREADED.get(comments);

  if (laid !== undefined) return laid;
  const description = comments[COMMENT_SUBJECT.DESCRIPTION];
  const rows = description[FIXTURE_IDS.TASK]?.rows ?? [];
  const thread = diagramThread(body);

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

const MANAGER_PLAN = fixtureManagerPlan(Date.now());

function stagedKeys(
  held: AppStateSnapshot,
  state: FixtureState,
): AppStateSnapshot[typeof LIVE_READ.PROVIDER_KEYS] {
  const accountId = signedInAccountId(held.account);
  const keys = held[LIVE_READ.PROVIDER_KEYS];

  if (accountId === undefined) return keys;

  const subscriptions = [
    ...(SETUP_OWED.has(state) ? [] : [MANAGER_PLAN]),
    ...(RESET_CREDITS.has(state) ? [fixtureResetPlan(Date.now())] : []),
  ];

  const accounts = PROVIDER_ACCOUNTS.get(state);
  const rows = accounts ?? { keys: [], subscriptions };
  const kept = accounts === undefined ? keys[accountId] : undefined;

  return {
    ...keys,
    [accountId]: {
      ...Object.fromEntries(held.tasks.workspaces.map(({ id }) => [id, { rows }])),
      ...kept,
    },
  };
}

function stagedModels(
  held: AppStateSnapshot,
  state: FixtureState,
): AppStateSnapshot[typeof LIVE_READ.MODELS] {
  const accountId = signedInAccountId(held.account);
  const read = held[LIVE_READ.MODELS];

  if (accountId === undefined || !PROVIDER_ACCOUNTS.has(state)) return read;

  const unconnected = Object.entries(read[accountId] ?? {}).map(([workspaceId, answer]) => {
    if (answer.rows === undefined) return [workspaceId, answer] as const;

    const models = answer.rows.models.map((model) =>
      model.provider === MODEL_PROVIDER.CURSOR ? { ...model, credentialMissing: true } : model,
    );

    return [workspaceId, { ...answer, rows: { ...answer.rows, models } }] as const;
  });

  return { ...read, [accountId]: Object.fromEntries(unconnected) };
}

function accountSettled<Row extends { readonly status: ProviderKeyStatus }>({
  sending,
  ...row
}: AppSending<Row>) {
  return sending === true ? { ...row, status: PROVIDER_KEY_STATUS.VERIFIED } : row;
}

function providerAccountsSaved(
  accounts: AppProviderKeyList,
  save: PortActPayload<typeof ACT_KIND.PROVIDER_KEYS_SAVE>,
): AppProviderKeyList {
  const now = Date.now();

  if ("sourceWorkspaceId" in save) return fixtureConnectionsCopied(accounts, save, now);
  const saved = savedOver(save, { now: () => now, createId: () => `fixture-key-${now}` })(accounts);

  return {
    ...saved,
    keys: saved.keys.map(accountSettled),
    ...(saved.subscriptions === undefined
      ? undefined
      : { subscriptions: saved.subscriptions.map(accountSettled) }),
    ...(saved.workspaceKeys === undefined
      ? undefined
      : { workspaceKeys: saved.workspaceKeys.map(accountSettled) }),
  };
}

function providerAccountsAfter(
  accounts: AppProviderKeyList,
  act: PortActCall,
): AppProviderKeyList | undefined {
  switch (act.kind) {
    case ACT_KIND.PROVIDER_KEYS_SAVE:
      return providerAccountsSaved(accounts, act.payload);
    case ACT_KIND.PROVIDER_KEYS_REMOVE:
      return removedOver(act.payload)(accounts);
    case ACT_KIND.SUBSCRIPTION_RENAME:
      return renamedOver(act.payload)(accounts);
    case ACT_KIND.SUBSCRIPTIONS_REORDER:
      return reorderedOver(act.payload)(accounts);
    case ACT_KIND.SUBSCRIPTION_STOP_AT:
      return fixtureCapSet(accounts, act.payload);
    case ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE:
      return fixtureUsageHeard(accounts, act.payload.subscriptionId, Date.now());
    case ACT_KIND.PROVIDER_KEYS_USE_RESET_CREDIT:
      return fixtureResetSpent(accounts, act.payload.subscriptionId, Date.now());
    default:
      return undefined;
  }
}

function keepProviderAccounts(
  state: FixtureState,
  act: PortActCall,
): (AppProviderKeyList & Pick<ProviderKeysAnswer, "resetCredit">) | undefined {
  const accounts = PROVIDER_ACCOUNTS.get(state);

  if (accounts === undefined) return undefined;
  const changed = providerAccountsAfter(accounts, act);

  if (changed === undefined) return undefined;
  PROVIDER_ACCOUNTS.set(state, changed);
  stageFixture(state);

  return act.kind === ACT_KIND.PROVIDER_KEYS_USE_RESET_CREDIT
    ? { ...changed, resetCredit: RESET_CREDIT_OUTCOME.RESET }
    : changed;
}

const GITHUB_TOKENS = new WeakMap<object, GitHubTokenSummary>();

const FIXTURE_TOKEN_LIFE_MS = 60 * 86_400_000;

function stagedGitHubToken(
  state: FixtureState,
  held: AppStateSnapshot,
): AppStateSnapshot[typeof LIVE_READ.GITHUB_TOKEN] {
  const accountId = signedInAccountId(held.account);

  return accountId === undefined
    ? held[LIVE_READ.GITHUB_TOKEN]
    : { [accountId]: { rows: { token: GITHUB_TOKENS.get(state) ?? null } } };
}

function keepGitHubToken(
  state: FixtureState,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.GITHUB_TOKEN_SAVE> | undefined {
  if (act.kind === ACT_KIND.GITHUB_TOKEN_SAVE) {
    const at = Date.now();
    GITHUB_TOKENS.set(state, {
      login: "dean",
      hint: pastedTokenHint(act.payload.token),
      status: GITHUB_TOKEN_STATUS.VERIFIED,
      statusAt: at,
      addedAt: at,
      expiresAt: at + FIXTURE_TOKEN_LIFE_MS,
    });
  } else if (act.kind === ACT_KIND.GITHUB_TOKEN_REMOVE) {
    GITHUB_TOKENS.delete(state);
  } else {
    return undefined;
  }

  stageFixture(state);

  return { token: GITHUB_TOKENS.get(state) ?? null };
}

type RepositoryListings = Readonly<Record<string, { readonly rows: GitHubRepositoriesAnswer }>>;

const APP_REPOSITORIES = new WeakMap<object, RepositoryListings>();

function keepAppRepositories(
  state: FixtureState,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET> | undefined {
  if (act.kind !== ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET) return undefined;
  const { workspaceId, repositories, checked, alsoUnchecked = [] } = act.payload;
  const held = state.snapshot()[LIVE_READ.REPOSITORY_LISTS][workspaceId]?.rows;

  if (held === undefined) return undefined;
  const removed = new Set(checked ? alsoUnchecked : repositories);

  const added = new Set(
    [...held.repositories.map((one) => one.fullName), ...(checked ? repositories : [])].filter(
      (name) => !removed.has(name),
    ),
  );

  const every = [...held.repositories, ...(held.unchecked ?? [])];

  const rows = {
    ...held,
    repositories: every.filter((one) => added.has(one.fullName)),
    unchecked: every.filter((one) => !added.has(one.fullName)),
  };

  APP_REPOSITORIES.set(state, { ...APP_REPOSITORIES.get(state), [workspaceId]: { rows } });
  stageFixture(state);

  return rows;
}

type TokenListings = Readonly<
  Record<string, { readonly rows: readonly WorkspaceTokenRepository[] }>
>;

const TOKEN_REPOSITORIES = new WeakMap<object, TokenListings>();

function keepTokenRepositories(
  state: FixtureState,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET> | undefined {
  if (act.kind !== ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET) return undefined;
  const { workspaceId, repositories, added, alsoRemoved = [] } = act.payload;
  const held = state.snapshot()[LIVE_READ.TOKEN_REPOSITORIES][workspaceId]?.rows;

  if (held === undefined) return undefined;
  const removed = new Set(added ? alsoRemoved : repositories);

  const arrived = (added ? repositories : []).map((fullName) => ({
    fullName,
    addedBy: "Dean Stratakos",
    addedAt: Date.now(),
    removable: true,
  }));

  const rows = [...arrived, ...held.filter((one) => !removed.has(one.fullName))];

  TOKEN_REPOSITORIES.set(state, { ...TOKEN_REPOSITORIES.get(state), [workspaceId]: { rows } });
  stageFixture(state);

  return rows;
}

const KEPT_SENDS = new WeakMap<object, ReadonlyMap<string, readonly SendingMessage[]>>();

const NO_KEPT_SENDS: ReadonlyMap<string, readonly SendingMessage[]> = new Map();

const KEPT_CHAT = new WeakMap<object, ReadonlyMap<string, readonly ManagerChatLiveMessage[]>>();

const SENT_CHAT_SEQ = 1_000_000;

const CHATS_HELD = new WeakSet<object>();

function withoutChats(state: AppStateSnapshot): AppStateSnapshot[typeof LIVE_READ.POOL_ROWS] {
  const pooled = state[LIVE_READ.POOL_ROWS];

  return {
    ...pooled,
    [POOL_KIND.MESSAGE]: { ...pooled[POOL_KIND.MESSAGE], [POOL_INDEX.CHAT]: {} },
  };
}

const NO_KEPT_CHAT: ReadonlyMap<string, readonly ManagerChatLiveMessage[]> = new Map();

function keepChatSend(state: FixtureState, act: PortActCall): void {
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

function keepChatPress(state: FixtureState, act: PortActCall): void {
  if (act.kind === ACT_KIND.AGENTS_CHAT_REACT || act.kind === ACT_KIND.AGENTS_CHAT_EDIT)
    stageFixture(state);
}

const UNSENT_CHAT = new WeakMap<object, ReadonlyMap<string, readonly ManagerChatSending[]>>();

const NO_UNSENT_CHAT: ReadonlyMap<string, readonly ManagerChatSending[]> = new Map();

function holdChatSend(state: FixtureState, act: PortActCall, refused: boolean): boolean {
  if (act.kind !== ACT_KIND.AGENTS_CHAT_SEND && act.kind !== ACT_KIND.AGENTS_CHAT_UNSEND)
    return false;
  const { agentId, clientKey } = act.payload;
  const held = UNSENT_CHAT.get(state) ?? NO_UNSENT_CHAT;
  const others = (held.get(agentId) ?? []).filter((line) => line.clientKey !== clientKey);

  const lines: readonly ManagerChatSending[] =
    act.kind === ACT_KIND.AGENTS_CHAT_UNSEND
      ? others
      : [
          ...others,
          {
            clientKey,
            text: act.payload.text,
            sentAt: Date.now(),
            ...(act.payload.threadRoot === undefined
              ? undefined
              : { threadRoot: act.payload.threadRoot }),
            ...(refused ? { refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } } : undefined),
          },
        ];

  UNSENT_CHAT.set(state, new Map(held).set(agentId, lines));
  stageFixture(state);

  return true;
}

function chatUnsentAppState(
  state: AppStateSnapshot,
  refused: ReadonlyMap<string, readonly ManagerChatSending[]>,
): AppStateSnapshot {
  return [...refused].reduce(
    (laid, [agentId, sending]) => withChatSending(laid, agentId, sending),
    state,
  );
}

function chatSentAppState(
  state: AppStateSnapshot,
  sent: ReadonlyMap<string, readonly ManagerChatLiveMessage[]>,
): AppStateSnapshot {
  return [...sent].reduce(
    (laid, [agentId, rows]) => withChatMessages(laid, agentId, rows.toReversed()),
    state,
  );
}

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

function keepSend(state: FixtureState, act: PortActCall, refused: boolean): boolean {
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

const STREAMED_CHANGES = new WeakMap<object, number>();

function streamTurn(state: FixtureState, act: PortActCall, every: number | undefined): void {
  if (every === undefined || act.kind !== ACT_KIND.AGENTS_TRANSCRIPT || STREAMED_CHANGES.has(state))
    return;
  const read = act.payload;

  if (!("agentId" in read) || read.agentId !== STREAMED_AGENT_ID) return;
  STREAMED_CHANGES.set(state, 0);
  const held = CHOICES.get(state) ?? NO_CHOICES;
  const change = { ...held.get(STREAMED_AGENT_ID), ...STREAMED_AGENT_CHANGE };
  CHOICES.set(state, new Map(held).set(STREAMED_AGENT_ID, change));

  setInterval(() => {
    STREAMED_CHANGES.set(state, (STREAMED_CHANGES.get(state) ?? 0) + 1);
    stageFixture(state);
  }, every);
}

const QUEUED_ANSWERS = new WeakSet<object>();

const QUEUED_ANSWER_SENDS: AppMessageSends = {
  queued: [
    {
      kind: QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE,
      key: "5d1e7a40-2b6c-4f3e-9a8d-1c0b2e3f4a51",
      itemId: "queued-answer-item-1",
      taskId: null,
      text: "Ship it",
      answers: {
        ask: "6e2f8b51-3c7d-4a4f-8b9e-2d1c3f4a5b62",
        reply: INBOX_REPLY.CHOSE,
        choices: ["Ship it"],
      },
      at: 1,
    },
    {
      kind: QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE,
      key: "7f3a9c62-4d8e-4b5a-9caf-3e2d4a5b6c73",
      itemId: "queued-answer-item-2",
      taskId: null,
      text: "Yes",
      answers: {
        ask: "8a4bad73-5e9f-4c6b-8db0-4f3e5b6c7d84",
        reply: INBOX_REPLY.APPROVED,
        choices: [],
      },
      at: 2,
    },
    {
      kind: QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE,
      key: "9b5cbe84-6fa0-4d7c-9ec1-5a4f6c7d8e95",
      itemId: "queued-answer-item-3",
      taskId: null,
      text: "Wait until Monday",
      answers: {
        ask: "ac6dcf95-7ab1-4e8d-8fd2-6b5a7d8e9fa6",
        reply: INBOX_REPLY.ANSWERED,
        choices: [],
      },
      at: 3,
    },
  ],
};

function withQueuedAnswers(held: AppStateSnapshot, queuedAnswers: boolean): AppStateSnapshot {
  if (!queuedAnswers) return held;
  const sends = held.messageSends ?? NO_MESSAGE_SENDS;
  const kept = new Set(sends.queued.map((send) => send.key));
  const missing = QUEUED_ANSWER_SENDS.queued.filter((send) => !kept.has(send.key));

  if (missing.length === 0) return held;

  return { ...held, messageSends: { ...sends, queued: [...missing, ...sends.queued] } };
}

export function stageFixture(state: FixtureState, scenario: Partial<FixtureScenario> = {}): void {
  if (scenario.pullRequestChips) PULL_REQUEST_CHIPS.add(state);

  if (scenario.machineChips) MACHINE_CHIPS.add(state);

  if (scenario.inboxStored) INBOX_STORED.add(state);

  if (scenario.queuedAnswers) QUEUED_ANSWERS.add(state);

  if (scenario.emptyTasks) EMPTY_TASKS.add(state);

  if (scenario.noChiefOfStaff) NO_CHIEF_OF_STAFF.add(state);

  if (scenario.arrangedSidebar) ARRANGED_SIDEBAR.add(state);

  if (scenario.managerPhoto) MANAGER_PHOTOS.set(state, FIXTURE_MANAGER_PHOTO);

  if (scenario.managerPhotoOriginal) MANAGER_PHOTOS.set(state, FIXTURE_MANAGER_PHOTO_ORIGINAL);

  if (scenario.modelFallback) MODEL_FALLBACKS.add(state);

  if (scenario.unsentSends) UNSENT_SENDS.add(state);

  if (scenario.dueReminder && !THREAD_REMINDERS.has(state)) {
    THREAD_REMINDERS.set(state, dueThreadReminders());
    LATER.set(state, dueLaterKept(LATER.get(state) ?? FIXTURE_LATER));
  }

  if (scenario.machineAsk) MACHINE_ASKED.add(state);

  if (scenario.setupOwed) SETUP_OWED.add(state);

  if (scenario.resetCredits) RESET_CREDITS.add(state);

  if (scenario.providerAccounts && !PROVIDER_ACCOUNTS.has(state)) {
    PROVIDER_ACCOUNTS.set(state, fixtureProviderAccounts(Date.now()));
  }

  if (scenario.longLists) LONG_LISTS.add(state);

  if (scenario.descriptionDiagram) DESCRIPTION_DIAGRAM.add(state);

  const snapshot = state.snapshot();

  if (!snapshot.run.fixtureMode || snapshot.run.profile === RUN_PROFILE.IDLE) return;
  const held: AppStateSnapshot = { ...snapshot, window: { fullScreen: false } };
  const stagedInbox = inboxAppState(held, FIXTURE_WORKSPACE_IDS);

  if (stagedInbox === held) return;

  const inbox = machineChipsAppState(
    pullRequestChipsAppState(stagedInbox, PULL_REQUEST_CHIPS.has(state)),
    MACHINE_CHIPS.has(state),
  );

  const parts = queuedAppState(
    olderPageAppState(
      pullRequestPartsAppState(
        inbox,
        MOVES.get(state) ?? NO_MOVES,
        RESOLVES.get(state) ?? NO_RESOLVES,
        POSTED.get(state) ?? NO_POSTED,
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
    SAVED_MEMORIES.get(state) ?? NO_SAVED_MEMORIES,
  );

  const sendsKept = threadRemindersAppState(
    chatUnsentAppState(
      chatSentAppState(
        sendsAppState(
          streamedTurnAppState(saved, STREAMED_CHANGES.get(state) ?? 0),
          KEPT_SENDS.get(state) ?? NO_KEPT_SENDS,
        ),
        KEPT_CHAT.get(state) ?? NO_KEPT_CHAT,
      ),
      UNSENT_CHAT.get(state) ?? NO_UNSENT_CHAT,
    ),
    THREAD_REMINDERS.get(state) ?? NO_THREAD_REMINDERS,
  );

  const landings = TOP_LANDED.get(state) ?? NO_TOP_LANDINGS;

  const threaded = threadMarksAppState(
    managerThreadGapAppState(
      managerChatThreadsAppState(topChiefOfStaffAppState(sendsKept, landings), landings),
      THREAD_GAPS_READ.get(state) ?? 0,
    ),
    THREAD_MARKS.get(state) ?? NO_THREAD_MARKS,
  );

  const landedRows = LANDED_ROWS.get(state) ?? NO_LANDED_ROWS;

  const switched = landedRunsAppState(
    inboxAutomationsAppState(threaded, SWITCHES.get(state) ?? NO_SWITCHES),
    landedRows,
  );

  const machineChanges = MACHINE_CHANGES.get(state);

  const machined =
    machineChanges === undefined ? switched : changedMachinesAppState(switched, machineChanges);

  const paired = HOST_PAIRED.has(state) ? pairedHostAppState(machined) : machined;

  const reminded = MACHINE_ASKED.has(state)
    ? machineAskAppState(paired, ANSWERED_ASKS.get(state) ?? NO_ANSWERED_ASKS)
    : paired;

  const reading = TASKS_READ_HELD.get(state);

  const listed = stagedTasks(
    state,
    held,
    reading?.lists ?? state.taskList(),
    CHOICES.get(state) ?? NO_CHOICES,
    READ_MARKS.get(state) ?? NO_READ_MARKS,
    STANDINGS.get(state) ?? NO_STANDINGS,
  );

  const chosen = laterAppState(
    viewChoicesAppState(
      agentDefaultAppState(reminded, AGENT_DEFAULTS.get(state)),
      keptViewChoices(state),
    ),
    LATER.get(state) ?? FIXTURE_LATER,
  );

  const laid = {
    ...withQueuedAnswers(
      withDescriptionDiagram(
        withLongLists(withSetupOwed(chosen, SETUP_OWED.has(state)), LONG_LISTS.has(state)),
        DESCRIPTION_DIAGRAM.has(state),
      ),
      QUEUED_ANSWERS.has(state),
    ),
    ...(CHATS_HELD.has(state) ? { [LIVE_READ.POOL_ROWS]: withoutChats(chosen) } : undefined),
    tasks: heldTasksView(listed.tasks, reading),
    network: stagedNetwork(held, scenario.updateNeeded === true),
    [LIVE_READ.PROVIDER_KEYS]: stagedKeys(inbox, state),
    [LIVE_READ.MODELS]: stagedModels(inbox, state),
    [LIVE_READ.GITHUB_TOKEN]: stagedGitHubToken(state, inbox),
    [LIVE_READ.REPOSITORY_LISTS]: {
      ...inbox[LIVE_READ.REPOSITORY_LISTS],
      ...APP_REPOSITORIES.get(state),
    },
    [LIVE_READ.TOKEN_REPOSITORIES]: {
      ...inbox[LIVE_READ.TOKEN_REPOSITORIES],
      ...TOKEN_REPOSITORIES.get(state),
    },
  };

  const withUnsent = withUnsentSends(state, laid);

  const staged = EMPTY_TASKS.has(state) ? withSetupFinished(withUnsent) : withUnsent;

  const landed = heldReadManagers(
    flippedMarksList(landedTasksList(listed.lists, landedRows), FLIPPED_MARKS.get(state) ?? 0),
    reading,
  );

  const emptied = EMPTY_TASKS.has(state) ? withoutTasks(landed) : landed;
  const chiefed = NO_CHIEF_OF_STAFF.has(state) ? withoutChiefOfStaff(emptied) : emptied;
  const photo = MANAGER_PHOTOS.get(state);
  const pictured = photo === undefined ? chiefed : withManagerPhoto(chiefed, photo);

  const lists = MODEL_FALLBACKS.has(state)
    ? withModelFallback(pictured, CHOICES.get(state) ?? NO_CHOICES)
    : pictured;

  stagedLists.add(lists);
  state.update(
    stagedPatch(held, storedInbox(state, held, staged)),
    heldTasksList(state, lists, reading),
  );
}

function storedInbox(
  state: FixtureState,
  held: AppStateSnapshot,
  staged: AppStateSnapshot,
): AppStateSnapshot {
  if (!INBOX_STORED.has(state)) return staged;
  const { rows } = staged[LIVE_READ.INBOX_ITEMS];

  if (rows === undefined) return staged;
  const kept = STORED_ROWS.get(state);
  const next = kept === undefined ? rows : keepIdentity(kept, rows);

  if (next !== kept) {
    STORED_ROWS.set(state, next);
    STORED_MOVED.get(state)?.();
  }

  return {
    ...staged,
    [LIVE_READ.INBOX_ITEMS]: STORED_LAID.has(state)
      ? STORED_INBOX_READ
      : held[LIVE_READ.INBOX_ITEMS],
  };
}

export function storedInboxRows(state: FixtureState): AppInboxItems | undefined {
  return STORED_ROWS.get(state);
}

export function onStoredInboxMoved(state: FixtureState, heard: () => void): () => void {
  STORED_MOVED.set(state, heard);

  return () => {
    STORED_MOVED.delete(state);
  };
}

export function storedInboxLaid(state: FixtureState): void {
  if (STORED_LAID.has(state)) return;
  STORED_LAID.add(state);
  stageFixture(state);
}

const LANDED_ROWS = new WeakMap<object, readonly number[]>();

const NO_LANDED_ROWS: readonly number[] = [];

const LANDED_RUNS = new WeakMap<
  object,
  { readonly landed: readonly number[]; readonly rows: readonly AutomationWorkspaceRun[] }
>();

function landedRowId(kind: number, n: number): string {
  return `1a4d5e6f-7a8b-4c9d-8${String(kind)}00-${n.toString(16).padStart(12, "0")}`;
}

const LANDED_TASK = 1;

const LANDED_RUN = 2;

function landedTasksList(lists: TaskListParts, landedAt: readonly number[]): TaskListParts {
  const count = landedAt.length;

  if (count === 0) return lists;
  const ids = Array.from({ length: count }, (_, n) => landedRowId(LANDED_TASK, count - 1 - n));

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

export function landRows(state: FixtureState): void {
  LANDED_ROWS.set(state, [...(LANDED_ROWS.get(state) ?? NO_LANDED_ROWS), Date.now()]);
  stageFixture(state);
}

const FLIPPED_MARKS = new WeakMap<object, number>();

type ListedTask = TaskListParts["tasks"][number];

function flippedTask(task: ListedTask, blocked: boolean): ListedTask {
  if (blocked) return { ...task, blocked: true };
  const { blocked: _blocked, ...unblocked } = task;

  return unblocked;
}

function flippedMarksList(lists: TaskListParts, flips: number): TaskListParts {
  const blocked = flips % 2 === 1;

  const settled = lists.tasks.every(
    (task) => task.id !== FIXTURE_IDS.TASK || (task.blocked === true) === blocked,
  );

  if (flips === 0 || settled) return lists;

  return {
    ...lists,
    tasks: lists.tasks.map((task) =>
      task.id === FIXTURE_IDS.TASK ? flippedTask(task, blocked) : task,
    ),
  };
}

export function flipMarks(state: FixtureState): void {
  FLIPPED_MARKS.set(state, (FLIPPED_MARKS.get(state) ?? 0) + 1);
  stageFixture(state);
}

interface TasksReadHold {
  readonly reading: boolean;
  readonly lists?: TaskListParts;
}

const TASKS_READ_HELD = new WeakMap<object, TasksReadHold>();

const HELD_READ_MANAGERS = 14;

const HELD_READ_MANAGER = 3;

const MINUTE = 60_000;

function heldTasksView(view: TasksView, hold: TasksReadHold | undefined): TasksView {
  if (hold === undefined) return view;

  if (!hold.reading)
    return { ...view, listStatus: TASKS_READ.READY, listAnswered: true, listed: true };
  const { listAnswered: _answered, listed: _listed, ...reading } = view;

  return { ...reading, listStatus: TASKS_READ.READING };
}

function heldReadManagers(lists: TaskListParts, hold: TasksReadHold | undefined): TaskListParts {
  const agents = lists.taskAgents;

  const model = agents?.find(
    (agent) =>
      agent.kind === AGENT_KIND.MANAGER &&
      agent.taskId === null &&
      agent.workspaceId === FIXTURE_IDS.WORKSPACE &&
      agent.saidAt !== undefined,
  );

  if (hold === undefined || agents === undefined || model === undefined) return lists;

  const ids = Array.from({ length: HELD_READ_MANAGERS }, (_, n) =>
    landedRowId(HELD_READ_MANAGER, n),
  );

  if (ids.every((id) => agents.some((agent) => agent.id === id))) return lists;
  const said = model.saidAt ?? model.createdAt;

  const added = ids.map((id, n) => ({
    ...model,
    id,
    title: `Unread manager ${String(n + 1)}`,
    saidAt: said - (n + 1) * MINUTE,
    readThrough: said - (HELD_READ_MANAGERS + 1) * MINUTE,
  }));

  return { ...lists, taskAgents: [...agents, ...added] };
}

function heldTasksList(
  state: FixtureState,
  lists: TaskListParts,
  hold: TasksReadHold | undefined,
): TaskListParts {
  if (hold === undefined || !hold.reading) {
    if (hold !== undefined) TASKS_READ_HELD.set(state, { reading: false });

    return lists;
  }

  TASKS_READ_HELD.set(state, { reading: true, lists });
  const managers = (lists.taskAgents ?? []).filter((agent) => agent.taskId === null);

  return { tasks: [], taskAgents: managers };
}

export function holdTasksRead(state: FixtureState): void {
  TASKS_READ_HELD.set(state, { reading: true });
}

export function landTasksRead(state: FixtureState): void {
  const hold = TASKS_READ_HELD.get(state);

  if (hold === undefined || !hold.reading) return;
  TASKS_READ_HELD.set(state, { ...hold, reading: false });
  stageFixture(state);
}

export function holdManagerChats(state: FixtureState): void {
  CHATS_HELD.add(state);
}

export function landManagerChats(state: FixtureState): void {
  CHATS_HELD.delete(state);
  stageFixture(state);
}

const LANDED_CHAT_WORDS = [
  "**Checks:** all green on the release branch.",
  "**Notarized:** the DMG passed Apple's check.",
  "**Published:** the update manifest is live.",
] as const;

export function landManagerMessage(state: FixtureState): void {
  const snapshot = state.snapshot();

  const chats = snapshot[LIVE_READ.POOL_ROWS][POOL_KIND.MESSAGE]?.[POOL_INDEX.CHAT] ?? {};
  const held = KEPT_CHAT.get(state) ?? NO_KEPT_CHAT;
  const kept = new Map(held);

  for (const agentId of Object.keys(chats)) {
    const said = selectHeldChat(agentId)(snapshot)?.rows?.messages.find(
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

function keepSentReply(
  state: FixtureState,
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

function keepCommentThread(
  state: FixtureState,
  kind: PortActKind,
  answer: PortActResult<PortActKind>,
): void {
  if (kind !== ACT_KIND.TASKS_COMMENT_START && kind !== ACT_KIND.TASKS_COMMENT_ACT) return;

  if (Predicate.isObject(answer) && "thread" in answer) stageFixture(state);
}

const REMOTE_RECORDING_PATH = "/fixture-recording.mp4";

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

function sentFileRead(
  state: FixtureState,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.AGENTS_INBOX_ATTACHMENT> | undefined {
  if (act.kind !== ACT_KIND.AGENTS_INBOX_ATTACHMENT) return undefined;
  const { attachmentId } = act.payload;

  return inboxSentFile(SENT_REPLIES.get(state) ?? NO_SENT_REPLIES, attachmentId);
}

function keepReminder(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.AGENTS_INBOX_REMIND) return;
  const { itemId, until } = act.payload;
  REMINDERS.set(state, new Map(REMINDERS.get(state) ?? NO_REMINDERS).set(itemId, until));
  stageFixture(state);
}

function keepThreadReminder(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.AGENTS_REMIND_THREAD) return;
  const { thread, until, messageId } = act.payload;
  const held = THREAD_REMINDERS.get(state) ?? NO_THREAD_REMINDERS;
  THREAD_REMINDERS.set(state, new Map(held).set(thread, { until, messageId }));
  stageFixture(state);
}

function keepThreadMark(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.AGENTS_MARK_READ || act.payload.thread === undefined) return;
  const { agentId, thread } = act.payload;
  const held = THREAD_MARKS.get(state) ?? NO_THREAD_MARKS;
  const byRoot = new Map<string, StagedThreadMark>(held.get(agentId));
  byRoot.set(thread, { press: act.payload, at: Date.now() });
  THREAD_MARKS.set(state, new Map(held).set(agentId, byRoot));
  stageFixture(state);
}

function keepReadMark(state: FixtureState, act: PortActCall): boolean {
  if (act.kind !== ACT_KIND.TASKS_MARK_READ) return false;
  const { taskId, readMark } = act.payload;
  const kept: KeptReadMark = { mark: readMark, at: Date.now() };
  READ_MARKS.set(state, new Map(READ_MARKS.get(state) ?? NO_READ_MARKS).set(taskId, kept));
  stageFixture(state);

  return true;
}

function keepStanding(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.TASKS_SET_STANDING) return;
  const { taskId } = act.payload;
  const held = STANDINGS.get(state) ?? NO_STANDINGS;
  const standing = { ...held.get(taskId), ...standingAfter(act.payload, Date.now()) };
  STANDINGS.set(state, new Map(held).set(taskId, standing));
  stageFixture(state);
}

function keepViewChoice(state: FixtureState, act: PortActCall): boolean {
  if (act.kind !== ACT_KIND.VIEW_CHOICE_WRITE) return false;
  VIEW_CHOICES.set(state, viewChoicesKept(keptViewChoices(state), act.payload));
  stageFixture(state);

  return true;
}

function keptLater(
  state: FixtureState,
  kept: KeptLater,
  id: string,
): { readonly item: KeptLater[number] } | { readonly id: string } {
  LATER.set(state, kept);
  stageFixture(state);
  const item = kept.find((row) => row.id === id);

  return item === undefined ? { id } : { item };
}

function laterPutId(state: FixtureState): string {
  const n = (LATER_PUTS.get(state) ?? FIXTURE_LATER.length) + 1;
  LATER_PUTS.set(state, n);

  return `6a1b2c3d-4e5f-4a6b-8c7d-${n.toString(16).padStart(12, "0")}`;
}

function keepThreadReminderOn(
  state: FixtureState,
  held: KeptLater,
  id: string,
  until: number | null,
): void {
  const subject = held.find((row) => row.id === id)?.subject;
  const chatId = subject !== undefined && "chatId" in subject ? subject.chatId : null;
  const reminders = THREAD_REMINDERS.get(state);

  if (chatId === null || reminders === undefined) return;
  THREAD_REMINDERS.set(
    state,
    new Map(
      [...reminders].flatMap(([root, reminder]): [string, ThreadReminder][] => {
        if (reminder.messageId !== chatId) return [[root, reminder]];

        return until === null ? [] : [[root, { ...reminder, until }]];
      }),
    ),
  );
}

function keepLater(
  state: FixtureState,
  act: PortActCall,
): ReturnType<typeof keptLater> | undefined {
  const held = LATER.get(state) ?? FIXTURE_LATER;

  switch (act.kind) {
    case ACT_KIND.LATER_PUT: {
      const kept = laterPutKept(
        held,
        act.payload,
        laterPutId(state),
        Date.now(),
        KEPT_CHAT.get(state) ?? NO_KEPT_CHAT,
      );

      return keptLater(state, kept, laterRowOn(kept, act.payload.subject)?.id ?? "");
    }

    case ACT_KIND.LATER_CHANGE: {
      const until = act.payload.completed === true ? null : act.payload.remindAt;

      if (until !== undefined) keepThreadReminderOn(state, held, act.payload.id, until);

      return keptLater(state, laterChangeKept(held, act.payload, Date.now()), act.payload.id);
    }

    case ACT_KIND.LATER_REMOVE:
      keepThreadReminderOn(state, held, act.payload.id, null);

      return keptLater(state, laterRemoveKept(held, act.payload.id), act.payload.id);

    default:
      return undefined;
  }
}

function keepInboxReadMark(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.AGENTS_INBOX_READ_STATE) return;
  const { itemId, unread } = act.payload;
  INBOX_READ_MARKS.set(
    state,
    new Map(INBOX_READ_MARKS.get(state) ?? NO_INBOX_READ_MARKS).set(itemId, unread),
  );
  stageFixture(state);
}

function keepPairedHost(
  state: FixtureState,
  act: PortActCall,
  answer: PortActResult<PortActKind>,
): void {
  if (act.kind !== ACT_KIND.HOSTS_PAIRING_APPROVE) return;

  if (Predicate.isObject(answer) && "failure" in answer) return;
  HOST_PAIRED.add(state);
  stageFixture(state);
}

function keepMachineChange(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.MACHINES_CHANGE) return;
  MACHINE_CHANGES.set(state, [...(MACHINE_CHANGES.get(state) ?? []), act.payload]);
  stageFixture(state);
}

function keepMachineAnswer(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.MACHINE_ASK_ANSWER) return;
  const { id } = act.payload;
  ANSWERED_ASKS.set(state, new Set(ANSWERED_ASKS.get(state) ?? NO_ANSWERED_ASKS).add(id));
  stageFixture(state);
}

function keepMemory(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.MEMORIES_SAVE) return;
  const { text, replaces, pinned } = act.payload;

  const id = replaces ?? NEW_MEMORY_ID;
  const saved = SAVED_MEMORIES.get(state) ?? NO_SAVED_MEMORIES;
  const write = { text, pinned: pinned ?? saved.get(id)?.pinned };
  SAVED_MEMORIES.set(state, new Map(saved).set(id, write));
  stageFixture(state);
}

function keepAutomationSwitch(state: FixtureState, act: PortActCall): void {
  const turned = automationSwitchOf(act);

  if (turned === undefined) return;
  const switches = new Map(SWITCHES.get(state) ?? NO_SWITCHES);
  SWITCHES.set(state, switches.set(turned.automationId, turned.enabled));
  stageFixture(state);
}

function keepChoice(state: FixtureState, act: PortActCall): void {
  const changed = agentChangeOf(act);

  if (changed === undefined) return;
  const held = CHOICES.get(state) ?? NO_CHOICES;
  const change = { ...held.get(changed.agentId), ...changed.change };
  CHOICES.set(state, new Map(held).set(changed.agentId, change));
  stageFixture(state);
}

function keepFollowers(state: FixtureState, kind: PortActKind): void {
  if (
    kind === ACT_KIND.AGENTS_FOLLOW ||
    kind === ACT_KIND.AGENTS_SET_FOLLOWER_MACHINES ||
    kind === ACT_KIND.AGENTS_HAND_OVER
  )
    stageFixture(state);
}

function keepAgentDefault(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.AGENTS_DEFAULT_WRITE) return;
  AGENT_DEFAULTS.set(state, act.payload);
  stageFixture(state);
}

function keepQueue(state: FixtureState, act: PortActCall): void {
  const held = QUEUES.get(state) ?? NO_QUEUES;
  const after = queueAfter(held, act);

  if (after === undefined) return;
  QUEUES.set(state, new Map(held).set(after.agentId, after.queue));
  stageFixture(state);
}

function keepMove(state: FixtureState, act: PortActCall): void {
  if (act.kind !== ACT_KIND.PULL_REQUESTS_ACTION) return;
  const { number, request } = act.payload;
  const moves = MOVES.get(state) ?? NO_MOVES;
  const moved = pullRequestMovedBy(moves.get(number), request);
  const resolve = threadResolveOf(request);
  const posted = postedCommentOf(request, Date.now());

  if (moved !== undefined) MOVES.set(state, new Map(moves).set(number, moved));

  if (posted !== undefined) {
    const held = POSTED.get(state) ?? NO_POSTED;
    POSTED.set(state, new Map(held).set(number, [...(held.get(number) ?? []), posted]));
  }

  if (resolve !== undefined) {
    RESOLVES.set(
      state,
      new Map(RESOLVES.get(state) ?? NO_RESOLVES).set(resolve.threadId, resolve.resolved),
    );
  }

  if (moved !== undefined || resolve !== undefined || posted !== undefined) stageFixture(state);
}

function olderRead(
  state: FixtureState,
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

const THREAD_GAP_LANDS_AFTER = 20_000;

const TOP_LANDS_AFTER = 25_000;

const TOP_ASKED = new WeakMap<object, ReadonlySet<TopLanding>>();

const TOP_LANDED = new WeakMap<object, ReadonlySet<TopLanding>>();

const NO_TOP_LANDINGS: ReadonlySet<TopLanding> = new Set();

function landTopRead(state: FixtureState, profile: RunProfile, act: PortActCall): void {
  const landing =
    act.kind === ACT_KIND.POOL_THREAD_FOLLOW
      ? topLandingFollowed(profile, act.payload)
      : act.kind === ACT_KIND.POOL_ROWS_FOLLOW &&
          act.payload.kind === POOL_KIND.MESSAGE &&
          act.payload.index === POOL_INDEX.CHAT
        ? topLandingFollowed(profile, { agentId: act.payload.value })
        : undefined;

  const asked = TOP_ASKED.get(state) ?? NO_TOP_LANDINGS;

  if (landing === undefined || asked.has(landing)) return;
  TOP_ASKED.set(state, new Set(asked).add(landing));

  setTimeout(() => {
    TOP_LANDED.set(state, new Set(TOP_LANDED.get(state) ?? NO_TOP_LANDINGS).add(landing));
    stageFixture(state);
  }, TOP_LANDS_AFTER);
}

function threadGapRead(
  state: FixtureState,
  profile: RunProfile,
  act: PortActCall,
): Promise<PortActResult<typeof ACT_KIND.POOL_THREAD_OLDER>> | undefined {
  if (act.kind !== ACT_KIND.POOL_THREAD_OLDER) return undefined;
  const top = topThreadGapLanding(profile, act.payload);

  if (top !== undefined) {
    return new Promise((landed) => {
      setTimeout(() => {
        TOP_LANDED.set(state, new Set(TOP_LANDED.get(state) ?? NO_TOP_LANDINGS).add(top));
        stageFixture(state);
        landed({ more: false });
      }, THREAD_GAP_LANDS_AFTER);
    });
  }

  const read = THREAD_GAPS_READ.get(state) ?? 0;
  const answer = managerThreadGapAnswer(profile, act.payload, read);

  if (answer === undefined) return undefined;

  return new Promise((landed) => {
    setTimeout(() => {
      THREAD_GAPS_READ.set(state, read + 1);
      stageFixture(state);
      landed(answer);
    }, THREAD_GAP_LANDS_AFTER);
  });
}

function keepInboxPastFeed(state: FixtureState, kind: PortActKind): void {
  if (kind === ACT_KIND.AGENTS_INBOX_OLDER_PAGE || kind === ACT_KIND.AGENTS_INBOX_SEARCH)
    stageFixture(state);
}

const PULL_REQUEST_REFUSED_WORDS = "Pull Request is not mergeable";

const EDIT_CONFLICT_AGENT = "Build the invite flow";

function startRefusedOnce(
  state: FixtureState,
  act: PortActCall,
): PortActResult<typeof ACT_KIND.TASKS_START> | undefined {
  if (act.kind !== ACT_KIND.TASKS_START) return undefined;
  const { id } = act.payload;
  const refused = STARTS_REFUSED.get(state) ?? new Set<string>();

  if (id === undefined || refused.has(id)) return undefined;
  STARTS_REFUSED.set(state, new Set(refused).add(id));

  return { failure: TASK_CALL_FAILURE.UNANSWERED };
}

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

const REFUSED_WRITES: ReadonlyMap<
  PortActKind,
  (payload: PortActPayload<PortActKind>) => PortActResult<PortActKind>
> = new Map<PortActKind, (payload: PortActPayload<PortActKind>) => PortActResult<PortActKind>>([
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
  [ACT_KIND.AGENTS_MANAGER_CHANGE, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.TASKS_ADD_FOLLOWER, () => ({ failure: FOLLOWER_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.MEMORIES_FORGET, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.AGENTS_INBOX_REMIND, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.AGENTS_INBOX_MESSAGE, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.FEEDBACK_SEND, () => ({ delivered: false })],
  [ACT_KIND.GITHUB_TOKEN_SAVE, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [ACT_KIND.GITHUB_TOKEN_REMOVE, () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED })],
  [
    ACT_KIND.PULL_REQUESTS_ACTION,
    () => ({ outcome: PULL_REQUEST_WRITE_OUTCOME.REFUSED, words: PULL_REQUEST_REFUSED_WORDS }),
  ],
]);

function memberAt<Member>(
  members: { readonly [key: PropertyKey]: Member },
  key: PropertyKey,
): Member | undefined {
  return members[key];
}

export function fixtureActs(
  acts: ActPortClient,
  profile: RunProfile,
  state: FixtureState,
  scenario: Partial<FixtureScenario>,
): ActPortClient {
  const { refusesWrites = false, offline = false, mediaOrigin, streamTurn: streamEvery } = scenario;

  return new Proxy(acts, {
    get(target, kind) {
      const sent = memberAt<unknown>(target, kind);

      if (!Predicate.isString(kind) || !Predicate.isFunction(sent)) return sent;

      return (payload: PortActPayload<PortActKind>, ...rest: unknown[]) => {
        // SAFETY: the port is keyed by act kind, and each function under a kind takes that kind's payload.
        const act = { kind, payload } as PortActCall;
        const refused = refusesWrites ? REFUSED_WRITES.get(act.kind) : undefined;

        if (refused !== undefined) return Promise.resolve(refused(payload));

        if (refusesWrites && (keepSend(state, act, true) || holdChatSend(state, act, true))) {
          return Promise.resolve(
            kind === ACT_KIND.AGENTS_UNSEND || kind === ACT_KIND.AGENTS_CHAT_UNSEND
              ? undefined
              : { failure: AGENT_CALL_FAILURE.UNANSWERED },
          );
        }

        if (offline && act.kind === ACT_KIND.AGENTS_CHAT_SEND && holdChatSend(state, act, false)) {
          return new Promise(() => undefined);
        }

        const startRefused = refusesWrites ? startRefusedOnce(state, act) : undefined;

        if (startRefused !== undefined) return Promise.resolve(startRefused);
        streamTurn(state, act, streamEvery);
        landTopRead(state, profile, act);
        const older = olderRead(state, profile, act);

        if (older !== undefined) return Promise.resolve(older);
        const threadGap = threadGapRead(state, profile, act);

        if (threadGap !== undefined) return threadGap;

        if (keepReadMark(state, act)) return Promise.resolve(true);

        if (keepViewChoice(state, act)) return Promise.resolve({});

        const token = keepGitHubToken(state, act);

        if (token !== undefined) return Promise.resolve(token);

        const repositories = keepAppRepositories(state, act) ?? keepTokenRepositories(state, act);

        if (repositories !== undefined) return Promise.resolve(repositories);

        const accounts = keepProviderAccounts(state, act);

        if (accounts !== undefined) return Promise.resolve(accounts);

        const later = keepLater(state, act);

        if (later !== undefined) return Promise.resolve(later);

        const remote = remoteRecording(mediaOrigin, act);

        if (remote !== undefined) return Promise.resolve(remote);

        const sentFile = sentFileRead(state, act);

        if (sentFile !== undefined) return Promise.resolve(sentFile);

        if (act.kind === ACT_KIND.AGENTS_INBOX_UNSEND || act.kind === ACT_KIND.AGENTS_CHAT_UNSEND) {
          if (clearFixtureUnsent(state, act.payload.clientKey)) return Promise.resolve(undefined);
        }

        const staged = inboxActAnswer(profile, act.kind, act.payload);

        if (staged === undefined) return sent.call(target, payload, ...rest);

        if (
          (act.kind === ACT_KIND.AGENTS_INBOX_MESSAGE || act.kind === ACT_KIND.AGENTS_CHAT_SEND) &&
          act.payload.clientKey !== undefined &&
          !(Predicate.isObject(staged.answer) && "failure" in staged.answer)
        ) {
          clearFixtureUnsent(state, act.payload.clientKey);
        }

        keepMove(state, act);
        keepStanding(state, act);
        keepReminder(state, act);
        keepThreadReminder(state, act);
        keepThreadMark(state, act);
        keepInboxReadMark(state, act);
        keepChoice(state, act);
        keepFollowers(state, act.kind);
        keepAgentDefault(state, act);
        keepQueue(state, act);
        keepMemory(state, act);
        keepAutomationSwitch(state, act);
        keepMachineChange(state, act);
        keepPairedHost(state, act, staged.answer);
        keepMachineAnswer(state, act);
        keepSentReply(state, act, staged.answer);
        keepCommentThread(state, act.kind, staged.answer);
        keepInboxPastFeed(state, act.kind);
        keepSend(state, act, false);
        keepChatSend(state, act);
        keepChatPress(state, act);

        return Promise.resolve(staged.answer);
      };
    },
  });
}
