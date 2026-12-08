import { agentAtWork } from "@repo/features/agent-status";
import {
  AGENT_CALL_FAILURE,
  type AgentMessagesAnswerView,
  type AgentTranscriptKey,
  type AgentTranscriptPage,
} from "@repo/features/agent-view";
import {
  type AgentOlderAnswer,
  applyMessagesPage,
  type ListedAgent,
} from "@repo/features/agent-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { HISTORY_READ } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import type { AppHostRead, AppTranscript, AppTranscriptRead } from "@repo/host/app-state";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { ManagerPagesHeld } from "../desktop/manager-page-held.js";
import type { PlaceLeave } from "../places/place-leave.js";
import type { RepositoryChooser } from "../tasks/repository-chip.js";
import { MAIN_TAB, SIDE_PANEL_WIDTH } from "../tasks/task-tab-model.js";
import {
  AGENT_RENAME_TERMS,
  type AgentsControl,
  agentArchiveMutation,
  agentDeleteMutation,
  agentRenameMutation,
  agentsArchiveMutation,
  type TaskAgentsControl,
} from "../tasks/use-agents.js";
import type { NewTask } from "../tasks/use-new-task.js";
import { DRAWN_KINDS } from "../tasks/use-side-panel.js";
import {
  type TasksControl,
  taskMoveMutation,
  type VersionHistoryControl,
} from "../tasks/use-tasks-tab.js";
import { handHostReads, holdTranscripts, type TranscriptsHeld } from "./app-state.js";
import { outboxed, unsendOutbox } from "./outbox.js";

const ignore = () => undefined;

const LISTED_WORKSPACE_ID = "workspace-listed";

export function listedAgent(
  agent: Omit<ListedAgent, "workspaceId" | "repository">,
  place: Partial<Pick<ListedAgent, "workspaceId" | "repository">> = {},
): ListedAgent {
  return {
    ...agent,
    workspaceId: place.workspaceId ?? LISTED_WORKSPACE_ID,
    repository: place.repository ?? null,
  };
}

export type ToldPage = (AgentMessagesAnswerView | AgentTranscriptPage) & {
  readonly read?: AppTranscriptRead;
};

function pushedPage(page: ToldPage): AgentTranscriptPage & { readonly read?: AppTranscriptRead } {
  if ("failure" in page || "caughtUp" in page) return page;

  return { ...page, caughtUp: page.messages.length === 0 };
}

function transcriptTold(pages: readonly ToldPage[]): AppHostRead<AppTranscript> {
  let held: AppTranscript = { messages: [], pages: 0 };

  for (const page of pages.map(pushedPage)) {
    if ("failure" in page) {
      held =
        page.failure === AGENT_CALL_FAILURE.NOT_FOUND
          ? { messages: [], pages: held.pages, failure: page }
          : { ...held, failure: page };
      continue;
    }

    const { messages, cursor, before, newest, read, ...word } = page;
    const ids = new Set(messages.map((message) => message.id));
    const meets = before === undefined || held.messages.some((message) => ids.has(message.id));

    const replaces =
      newest === true &&
      (held.messages.length === 0 || !meets || word.rewound !== held.word?.rewound);

    const { failure: _failure, before: heldBefore, read: _read, ...standing } = held;

    const below =
      replaces || (newest === true && before === undefined) ? before : (heldBefore ?? before);

    held = {
      ...standing,
      messages: replaces ? messages : applyMessagesPage(held.messages, messages),
      ...(below === undefined ? undefined : { before: below }),
      cursor,
      word,
      pages: held.pages + 1,
      ...(read === undefined ? undefined : { read }),
    };
  }

  return { rows: held };
}

export function pushedTranscripts(
  pagesOf: (transcript: AgentTranscriptKey) => readonly ToldPage[],
  held?: { readonly page: number; readonly release: Promise<void> },
): TranscriptsHeld {
  let released = held === undefined;
  void held?.release.then(() => {
    released = true;
  });

  const told: TranscriptsHeld = holdTranscripts(
    handHostReads({}).deliverTranscripts,
    (transcript) => {
      const pages = pagesOf(transcript);

      if (!released) {
        void held?.release.then(() => {
          if (heldNow(told, transcript)) told.lay(transcript, transcriptTold(pages));
        });
      }

      const laid = released ? pages : pages.slice(0, held?.page ?? pages.length);

      return laid.length === 0 ? undefined : transcriptTold(laid);
    },
  );

  return told;
}

function heldNow(held: TranscriptsHeld, transcript: AgentTranscriptKey): boolean {
  const same = (other: AgentTranscriptKey) =>
    other.agentId === transcript.agentId && other.callId === transcript.callId;

  return held.asked.filter(same).length > held.closed.filter(same).length;
}

export interface TranscriptsTelling {
  readonly tell: (transcript: AgentTranscriptKey, page: ToldPage) => void;
  readonly layOlder: (transcript: AgentTranscriptKey, older: AgentOlderAnswer) => void;
  readonly asked: readonly AgentTranscriptKey[];
  readonly closed: readonly AgentTranscriptKey[];
}

interface Told {
  readonly pages: readonly ToldPage[];
  readonly older: readonly AgentOlderAnswer[];
}

function heldOf({ pages, older }: Told): AppHostRead<AppTranscript> {
  const { rows = { messages: [], pages: 0 } } = transcriptTold(pages);

  return {
    rows: older.reduce<AppTranscript>((held, page) => {
      const ids = new Set(held.messages.map((message) => message.id));
      const { before: _laid, ...rest } = held;

      return {
        ...rest,
        messages: [...page.messages.filter((message) => !ids.has(message.id)), ...held.messages],
        ...(page.before === undefined ? undefined : { before: page.before }),
      };
    }, rows),
  };
}

export function tellingTranscripts(): TranscriptsTelling {
  const told = new Map<string, Map<string | undefined, Told>>();

  const toldOf = (transcript: AgentTranscriptKey) =>
    told.get(transcript.agentId)?.get(transcript.callId);

  const held = holdTranscripts(handHostReads({}).deliverTranscripts, (transcript) => {
    const was = toldOf(transcript);

    return was === undefined ? undefined : heldOf(was);
  });

  const tellOn = (transcript: AgentTranscriptKey, more: (was: Told) => Told) => {
    const ofAgent = told.get(transcript.agentId) ?? new Map<string | undefined, Told>();
    const next = more(ofAgent.get(transcript.callId) ?? { pages: [], older: [] });
    told.set(transcript.agentId, ofAgent.set(transcript.callId, next));

    if (heldNow(held, transcript)) held.lay(transcript, heldOf(next));
  };

  return {
    asked: held.asked,
    closed: held.closed,
    tell: (transcript, page) =>
      tellOn(transcript, (was) => ({ ...was, pages: [...was.pages, page] })),
    layOlder: (transcript, older) =>
      tellOn(transcript, (was) => ({ ...was, older: [...was.older, older] })),
  };
}

function versionHistoryControl(
  overrides: Partial<VersionHistoryControl> = {},
): VersionHistoryControl {
  return {
    open: false,
    list: { kind: HISTORY_READ.READING },
    selected: undefined,
    viewing: undefined,
    onSelect: ignore,
    spot: undefined,
    onOpenSections: ignore,
    onChooseSection: ignore,
    onCloseSections: ignore,
    listed: true,
    onList: ignore,
    onRetry: ignore,
    onRetryVersion: ignore,
    onLoadEarlier: () => Promise.resolve(false),
    onRestore: () => Promise.resolve({ status: ACTION_RESULT_STATUS.ACCEPTED }),
    ...overrides,
  };
}

const NO_REPOSITORIES = {
  recent: () => [],
  openGitHub: ignore,
  pictures: true,
  manages: true,
} as const satisfies RepositoryChooser;

export function taskAgentsOf(
  control: AgentsControl = agentsControl(),
  taskId?: string,
): TaskAgentsControl {
  const { agents, archived, pullRequests, ...acts } = control;
  const held = agents === undefined ? undefined : [...agents, ...(archived ?? [])];

  return {
    ...acts,
    rows: { taskId, followed: taskId !== undefined, held },
    rowNow: (agentId) => held?.find((agent) => agent.id === agentId),
    pullRequestNow: (agentId) => pullRequests.get(agentId),
    archivedIds: archived?.map((agent) => agent.id),
    workingIds: agents?.flatMap((agent) => (agentAtWork(agent.status) ? [agent.id] : [])),
  };
}

export function agentsControl(overrides: Partial<AgentsControl> = {}): AgentsControl {
  const onArchive: AgentsControl["onArchive"] =
    overrides.onArchive ??
    (() => Promise.resolve({ status: ACTION_RESULT_STATUS.REJECTED, reason: "Ignored." }));

  return {
    me: undefined,
    agents: [],
    archived: [],
    agentIds: [],
    heldIds: overrides.agentIds ?? [],
    keywords: [],
    readSkills: undefined,
    draft: undefined,
    onNewDraft: () => "draft",
    onForkDraft: () => "draft",
    onContinueDraft: () => "draft",
    onSuggestDraft: () => "draft",
    onDropFork: ignore,
    onDraftChange: ignore,
    onHandDraft: ignore,
    onTaskStarted: ignore,
    onDraftHeld: ignore,
    onDiscardDraft: ignore,
    startPrompt: () => Promise.resolve(undefined),
    startFork: () => Promise.resolve(undefined),
    startBlank: () => Promise.resolve(undefined),
    startSuggestion: () => Promise.resolve(undefined),
    onRetryList: ignore,
    models: undefined,
    modelsFailed: false,
    macs: undefined,
    teammateMacs: undefined,
    readModels: ignore,
    continueAgent: undefined,
    start: {
      available: false,
      busy: false,
      onPress: () => Promise.resolve(undefined),
    },
    onStop: () => Promise.resolve(false),
    onRewind: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    onClear: () => Promise.resolve(true),
    onRetry: () => Promise.resolve(false),
    onChoose: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    onSwitchServers: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    onPermissionMode: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    onFace: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    onInstructions: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    onAnswerApproval: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    onOpenIntegrations: ignore,
    onOpenApiKeys: ignore,
    archiving: false,
    rename: {
      ...AGENT_RENAME_TERMS,
      options: agentRenameMutation(() =>
        Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED, cause: undefined }),
      ),
    },
    onArchive,
    archiveAgent: agentArchiveMutation(({ agentId, archived, asked }) =>
      onArchive(agentId, archived, asked === undefined ? {} : { asked }),
    ),
    archiveAgents: agentsArchiveMutation(({ agentIds, archived, asked }) =>
      Promise.all(
        agentIds.map((agentId) =>
          onArchive(agentId, archived, asked === undefined ? {} : { asked }),
        ),
      ),
    ),
    deleteAgent: agentDeleteMutation(() =>
      Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED, cause: undefined }),
    ),
    readAgent: (agentId) =>
      Promise.resolve(
        [...(overrides.agents ?? []), ...(overrides.archived ?? [])].find(
          (agent) => agent.id === agentId,
        ),
      ),
    readTranscript: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    pullRequests: new Map(),
    answerInbox: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    messageInbox: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    startInboxThread: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    readInboxImage: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    ...overrides,
    onMessage: outboxed(
      overrides.onMessage ?? (() => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED })),
    ),
    onUnsend: overrides.onUnsend ?? unsendOutbox,
  };
}

const NO_LEAVE_ASK: PlaceLeave = {
  stand: () => () => undefined,
  pass: (leave) => leave(),
  arrive: (move, landed) => {
    move(true);
    landed();
  },
  free: () => true,
  stays: ignore,
  stayed: () => false,
  along: ignore,
};

function newTaskControl(overrides: Partial<NewTask> = {}): NewTask {
  return {
    workspaces: [],
    workspaceId: undefined,
    repositoriesIn: () => NO_REPOSITORIES,
    models: undefined,
    devices: undefined,
    teammateMacs: undefined,
    modelsFailed: false,
    readModels: ignore,
    ...overrides,
  };
}

export type TasksControlOverrides = Partial<TasksControl> & {
  readonly tasks?: readonly TaskSummary[];
  readonly listedAgents?: readonly ListedAgent[];
};

export type ListingTasksControl = TasksControl & {
  readonly listedTasks: readonly TaskSummary[];
  readonly listedAgents?: readonly ListedAgent[];
};

function standingOf(read: boolean, failed: boolean): HeldStanding {
  if (read) return HELD_STANDING.LIVE;

  return failed ? HELD_STANDING.NEVER_FAILED : HELD_STANDING.NEVER;
}

export function tasksControl(overrides: TasksControlOverrides = {}): ListingTasksControl {
  const { tasks: listedTasks = [], listedAgents, ...set } = overrides;
  const onMoveTask: TasksControl["onMoveTask"] = set.onMoveTask ?? (() => Promise.resolve(false));

  return {
    page: TASKS_PAGE.HOME,
    shown: true,
    signedIn: true,
    me: undefined,
    typedNames: new Map(),
    workspaces: [],
    workspace: undefined,
    onChooseWorkspace: ignore,
    onStepIn: ignore,
    onLeftWorkspace: ignore,
    onMoveTask,
    moveTask: taskMoveMutation(({ taskId, workspaceId, quiet }) =>
      onMoveTask(taskId, workspaceId, { quiet }),
    ),
    activeTaskId: undefined,
    taskOnScreen: false,
    boundFor: set.activeTaskId,
    onPointTask: () => {},
    listFailed: false,
    listRead: true,
    listStanding: standingOf(set.listRead ?? true, set.listFailed ?? false),
    listKept: false,
    region: { kind: TASK_REGION.NONE },
    copy: { onPress: ignore },
    mainTabs: {
      tabs: [MAIN_TAB.OVERVIEW],
      tab: MAIN_TAB.OVERVIEW,
      returnTab: undefined,
      openAgents: undefined,
      newTabAsked: false,
      onChoose: ignore,
      onShow: ignore,
      onClose: ignore,
      onMove: ignore,
      onNewTab: ignore,
      onNewTabAnswered: ignore,
      viewedAt: [],
      onViewedAt: ignore,
      onDoze: ignore,
      onWake: ignore,
    },
    sidePanel: {
      open: false,
      stop: undefined,
      besideFeed: false,
      fullScreen: false,
      fullScreenOnly: false,
      expands: true,
      newTabAsked: false,
      toggleAsked: false,
      tabs: DRAWN_KINDS,
      order: [],
      closedTabs: [],
      used: DRAWN_KINDS,
      pins: [],
      subagents: [],
      files: [],
      changes: [],
      pages: [],
      terminals: [],
      locals: [],
      lastTerminal: undefined,
      pullRequestViews: new Map(),
      onPullRequestView: () => undefined,
      strip: DRAWN_KINDS,
      tab: undefined,
      width: SIDE_PANEL_WIDTH.DEFAULT,
      opened: 0,
      onToggle: ignore,
      onSetOpen: ignore,
      onToggleFullScreen: ignore,
      onNewTab: ignore,
      onNewTabAnswered: ignore,
      onToggleAskedAnswered: () => undefined,
      onChoose: ignore,
      onShow: ignore,
      onCarry: ignore,
      onClose: ignore,
      onCloseOn: ignore,
      onMove: ignore,
      onReopen: ignore,
      onPin: ignore,
      onUnpin: ignore,
      onRenamePins: ignore,
      onPlacePins: ignore,
      onOpen: ignore,
      agent: undefined,
      ownerOf: () => undefined,
      onOpenFile: ignore,
      onBrowseFile: ignore,
      onFileHistory: ignore,
      onResize: ignore,
      viewedAt: [],
      onViewedAt: ignore,
    },
    unreadTabs: [],
    pages: undefined,
    agents: taskAgentsOf(),
    history: versionHistoryControl(),
    onSelect: ignore,
    onRestoreTask: ignore,
    onStandTask: ignore,
    taskView: { taskId: undefined },
    onArriveTask: ignore,
    onShowAgent: ignore,
    onOpenHistory: ignore,
    onShowColumnTab: ignore,
    onShowPanelTab: ignore,
    tabKeys: { now: () => undefined, listen: () => ignore },
    onTabKeys: ignore,
    takeTabKeys: () => false,
    onShowSource: ignore,
    onShowTask: ignore,
    onShowMention: ignore,
    onOpenLink: ignore,
    messageReveal: undefined,
    onMessageRevealed: ignore,
    onRevealMessage: ignore,
    threadReveal: undefined,
    onThreadRevealed: ignore,
    onRevealThread: ignore,
    sectionReveal: undefined,
    commentReveal: undefined,
    onCommentRevealed: ignore,
    onSectionRevealed: ignore,
    onShowInbox: ignore,
    inboxShown: null,
    inboxView: {
      onClear: ignore,
      pages: undefined,
      onTaskAgents: () => undefined,
    },
    agentView: { agentId: undefined, onOpen: ignore },
    onThreadsShown: ignore,
    onThreadsLeft: ignore,
    agentThreads: { shown: () => undefined, onOpen: ignore, onClose: ignore },
    managerPages: new ManagerPagesHeld(),
    onOpenPerson: ignore,
    atHome: false,
    taskPlaceStands: true,
    onAutomationRuns: ignore,
    onShowFile: ignore,
    onOpenPinnedTab: ignore,
    onReopenClosedTab: undefined,
    chosenPin: undefined,
    repositoryMenu: undefined,
    onChangeRepository: ignore,
    relationMenu: undefined,
    onAddRelation: ignore,
    onRetryList: ignore,
    newTask: newTaskControl(),
    onLeaveTask: ignore,
    onGoHome: ignore,
    onLeaveRouted: ignore,
    onUnbindTask: ignore,
    typedNamesNow: () => set.typedNames ?? new Map(),
    onDraftName: ignore,
    agentsCarried: true,
    placeLeave: NO_LEAVE_ASK,
    ...set,
    listedTasks,
    ...(listedAgents === undefined ? undefined : { listedAgents }),
  };
}
