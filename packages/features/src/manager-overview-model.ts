import { agentWorking } from "./agent-status.js";
import { type AgentPullRequest, type ListedAgent, PULL_REQUEST_STATE } from "./agent-wire.js";
import type { PersonAgent } from "./person-page-model.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { TASK_ORDER, taskTime } from "./task-list-model.js";
import {
  type ListedPullRequest,
  TASK_STATUS,
  type TaskStatus,
  type TaskSummary,
  taskFinishedAt,
} from "./task-wire.js";

const WEEK_MILLIS = 7 * 24 * 60 * 60 * 1000;

const OPEN_PULL_REQUEST: ReadonlySet<AgentPullRequest["state"]> = new Set([
  PULL_REQUEST_STATE.OPEN,
  PULL_REQUEST_STATE.DRAFT,
]);

const OPEN_TASK: ReadonlySet<TaskStatus> = new Set([
  TASK_STATUS.BACKLOG,
  TASK_STATUS.TODO,
  TASK_STATUS.IN_PROGRESS,
]);

export interface ManagerPullRequest {
  readonly pullRequest: AgentPullRequest;
  readonly agent: ListedAgent;
  readonly task: TaskSummary;
}

export interface ManagerOverview {
  readonly agents: readonly PersonAgent[];
  readonly pullRequests: readonly ManagerPullRequest[];
  readonly openTasks: readonly TaskSummary[];
  readonly doneThisWeek: readonly TaskSummary[];
  readonly working: number;
  readonly openPullRequests: number;
}

export const MANAGER_OVERVIEW_STANDING = {
  ROWS: "rows",
  NOTHING_YET: "nothing-yet",
  READING: "reading",
  FAILED: "failed",
} as const;

export type ManagerOverviewStanding =
  (typeof MANAGER_OVERVIEW_STANDING)[keyof typeof MANAGER_OVERVIEW_STANDING];

export const MANAGER_VIEW = {
  OVERVIEW: "overview",
  MESSAGES: "messages",
  INBOX: "inbox",
  CHAT_PINS: "chat-pins",
  TRANSCRIPT: "transcript",
} as const;

export type ManagerView = (typeof MANAGER_VIEW)[keyof typeof MANAGER_VIEW];

export const MANAGER_VIEW_WORDS = {
  LABEL: "Manager views",
  [MANAGER_VIEW.MESSAGES]: "Messages",
  [MANAGER_VIEW.INBOX]: "Inbox",
  [MANAGER_VIEW.CHAT_PINS]: "Pinned",
  [MANAGER_VIEW.OVERVIEW]: "Overview",
  [MANAGER_VIEW.TRANSCRIPT]: "Transcript",
} as const;

export function managerViewsShown({
  view,
  inbox,
  pinned,
  overview,
  developer = false,
}: {
  view: ManagerView;
  inbox: boolean;
  pinned: boolean;
  overview: boolean;
  developer?: boolean | undefined;
}): readonly ManagerView[] {
  return [
    MANAGER_VIEW.MESSAGES,
    ...(inbox || view === MANAGER_VIEW.INBOX ? [MANAGER_VIEW.INBOX] : []),
    ...(pinned || view === MANAGER_VIEW.CHAT_PINS ? [MANAGER_VIEW.CHAT_PINS] : []),
    ...(overview || view === MANAGER_VIEW.OVERVIEW ? [MANAGER_VIEW.OVERVIEW] : []),
    ...(developer ? [MANAGER_VIEW.TRANSCRIPT] : []),
  ];
}

export function shownManagerView(view: ManagerView, developer: boolean): ManagerView {
  return view === MANAGER_VIEW.TRANSCRIPT && !developer ? MANAGER_VIEW.MESSAGES : view;
}

export function managerViewOnInbox(
  view: ManagerView,
  inbox: { readonly read: boolean; readonly holds: boolean },
): ManagerView {
  return view === MANAGER_VIEW.INBOX && inbox.read && !inbox.holds ? MANAGER_VIEW.MESSAGES : view;
}

export function managerOverviewHolds(overview: ManagerOverview, waiting: number): boolean {
  return (
    waiting > 0 ||
    [overview.agents, overview.pullRequests, overview.openTasks, overview.doneThisWeek].some(
      (rows) => rows.length > 0,
    )
  );
}

export const MANAGER_OVERVIEW_SECTION = {
  WAITING: "waiting",
  AGENTS: "agents",
  PULL_REQUESTS: "pull-requests",
  OPEN_TASKS: "open-tasks",
  DONE: "done",
} as const;

export type ManagerOverviewSection =
  (typeof MANAGER_OVERVIEW_SECTION)[keyof typeof MANAGER_OVERVIEW_SECTION];

export const MANAGER_OVERVIEW_WORDS = {
  [MANAGER_OVERVIEW_SECTION.WAITING]: "Waiting on you",
  [MANAGER_OVERVIEW_SECTION.AGENTS]: "Agents",
  [MANAGER_OVERVIEW_SECTION.PULL_REQUESTS]: "Pull requests",
  [MANAGER_OVERVIEW_SECTION.OPEN_TASKS]: "Open tasks",
  [MANAGER_OVERVIEW_SECTION.DONE]: "Done this week",
} as const satisfies Record<ManagerOverviewSection, string>;

export const MANAGER_OVERVIEW_ROWS = {
  [MANAGER_OVERVIEW_SECTION.WAITING]: 3,
  [MANAGER_OVERVIEW_SECTION.AGENTS]: 6,
  [MANAGER_OVERVIEW_SECTION.PULL_REQUESTS]: 5,
  [MANAGER_OVERVIEW_SECTION.OPEN_TASKS]: 6,
  [MANAGER_OVERVIEW_SECTION.DONE]: 4,
} as const satisfies Record<ManagerOverviewSection, number>;

export const MANAGER_CARD_WORDS = {
  IDLE: "Idle",
  LABEL: "What the Manager is doing",
  WAITING: "Waiting on you",
  AT_WORK: "Agents at work",
  OPEN_PULL_REQUESTS: "Open pull requests",
} as const;

export interface ManagerCardCount {
  readonly label: string;
  readonly count: number;
}

interface CardAgent {
  readonly id: string;
  readonly status: ListedAgent["status"];
  readonly turn?: ListedAgent["turn"] | undefined;
  readonly startedByAgentId?: string | undefined;
  readonly archivedAt?: number | undefined;
}

interface CardPullRequest {
  readonly agentId: string;
  readonly state: AgentPullRequest["state"];
}

export function pullRequestOpen(state: AgentPullRequest["state"]): boolean {
  return OPEN_PULL_REQUEST.has(state);
}

function statusOf(task: TaskSummary): TaskStatus {
  return task.status ?? TASK_STATUS.TODO;
}

export function managerOverview({
  managerId,
  tasks,
  agents,
  pullRequests,
  now,
}: {
  managerId: string;
  tasks: readonly TaskSummary[];
  agents: readonly ListedAgent[] | undefined;
  pullRequests: readonly ListedPullRequest[] | undefined;
  now: number;
}): ManagerOverview {
  const byId = new Map(tasks.map((task) => [task.id, task]));

  const started = (agents ?? []).flatMap((agent): PersonAgent[] => {
    const task = agent.taskId === null ? undefined : byId.get(agent.taskId);

    if (task === undefined || agent.archivedAt !== undefined) return [];

    if (agent.startedByAgentId !== managerId) return [];

    return [{ task, agent, at: agentLastMovedAt(agent) }];
  });

  const newest = (a: PersonAgent, b: PersonAgent) => b.at - a.at;
  const atWork = started.filter(({ agent }) => agentWorking(agent)).toSorted(newest);
  const resting = started.filter(({ agent }) => !agentWorking(agent)).toSorted(newest);
  const ordered = [...atWork, ...resting];

  const byAgent = new Map((pullRequests ?? []).map((each) => [each.agentId, each.pullRequest]));

  const opened = ordered.flatMap(({ agent, task }): ManagerPullRequest[] => {
    const pullRequest = byAgent.get(agent.id);

    return pullRequest === undefined ? [] : [{ pullRequest, agent, task }];
  });

  const open = opened.filter(({ pullRequest }) => pullRequestOpen(pullRequest.state));
  const workedOn = new Set(started.map(({ task }) => task.id));

  const theirs = tasks
    .filter(
      (task) =>
        task.manager?.agentId === managerId ||
        task.origin?.agentId === managerId ||
        workedOn.has(task.id),
    )
    .toSorted((a, b) => taskTime(b, TASK_ORDER.UPDATED) - taskTime(a, TASK_ORDER.UPDATED));

  return {
    agents: ordered,
    pullRequests: [
      ...open,
      ...opened.filter(({ pullRequest }) => !pullRequestOpen(pullRequest.state)),
    ],
    openTasks: theirs.filter((task) => OPEN_TASK.has(statusOf(task))),
    doneThisWeek: theirs.filter(
      (task) => task.status === TASK_STATUS.DONE && now - taskFinishedAt(task) <= WEEK_MILLIS,
    ),
    working: atWork.length,
    openPullRequests: open.length,
  };
}

export function managerOverviewStanding({
  overview,
  named,
  failed,
}: {
  overview: ManagerOverview;
  named: boolean;
  failed: boolean;
}): ManagerOverviewStanding {
  const listed = [
    overview.agents,
    overview.pullRequests,
    overview.openTasks,
    overview.doneThisWeek,
  ].some((rows) => rows.length > 0);

  if (listed) return MANAGER_OVERVIEW_STANDING.ROWS;

  if (named) return MANAGER_OVERVIEW_STANDING.NOTHING_YET;

  return failed ? MANAGER_OVERVIEW_STANDING.FAILED : MANAGER_OVERVIEW_STANDING.READING;
}

export function managerCardCounts({
  managerId,
  agents,
  pullRequests,
  waiting,
}: {
  managerId: string;
  agents: readonly CardAgent[];
  pullRequests: readonly CardPullRequest[];
  waiting: number;
}): readonly ManagerCardCount[] {
  const started = agents.filter(
    (agent) => agent.startedByAgentId === managerId && agent.archivedAt === undefined,
  );

  const theirs = new Set(started.map((agent) => agent.id));

  return [
    { label: MANAGER_CARD_WORDS.WAITING, count: waiting },
    {
      label: MANAGER_CARD_WORDS.AT_WORK,
      count: started.filter((agent) => agentWorking(agent)).length,
    },
    {
      label: MANAGER_CARD_WORDS.OPEN_PULL_REQUESTS,
      count: pullRequests.filter((each) => theirs.has(each.agentId) && pullRequestOpen(each.state))
        .length,
    },
  ].filter(({ count }) => count > 0);
}
