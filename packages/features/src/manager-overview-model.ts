import {
  AGENT_STATUS,
  type AgentPullRequest,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "./agent-wire.js";
import type { PersonAgent } from "./person-page-model.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { TASK_ORDER, taskTime } from "./task-list-model.js";
import {
  type ListedPullRequest,
  TASK_STATUS,
  type TaskStatus,
  type TaskSummary,
} from "./task-wire.js";

const WEEK_MILLIS = 7 * 24 * 60 * 60 * 1000;

const AT_WORK: ReadonlySet<ListedAgent["status"]> = new Set([
  AGENT_STATUS.STARTING,
  AGENT_STATUS.RUNNING,
]);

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
  readonly startedByAgentId?: string | undefined;
  readonly archivedAt?: number | undefined;
}

interface CardPullRequest {
  readonly agentId: string;
  readonly state: AgentPullRequest["state"];
}

function agentAtWork(status: ListedAgent["status"]): boolean {
  return AT_WORK.has(status);
}

/** Whether a Manager whose own turn finished is still at work through the agents it started. */
export function managerWorkingByDelegation(
  status: ListedAgent["status"] | undefined,
  counts: readonly ManagerCardCount[],
): boolean {
  return (
    status === AGENT_STATUS.COMPLETED &&
    counts.some(({ label, count }) => label === MANAGER_CARD_WORDS.AT_WORK && count > 0)
  );
}

function pullRequestOpen(state: AgentPullRequest["state"]): boolean {
  return OPEN_PULL_REQUEST.has(state);
}

function statusOf(task: TaskSummary): TaskStatus {
  return task.status ?? TASK_STATUS.TODO;
}

function finishedAt(task: TaskSummary): number {
  return task.completedAt ?? task.updatedAt;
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
  const atWork = started.filter(({ agent }) => agentAtWork(agent.status)).toSorted(newest);
  const resting = started.filter(({ agent }) => !agentAtWork(agent.status)).toSorted(newest);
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
      (task) => task.status === TASK_STATUS.DONE && now - finishedAt(task) <= WEEK_MILLIS,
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
  if (overview.agents.length > 0 || overview.pullRequests.length > 0) {
    return MANAGER_OVERVIEW_STANDING.ROWS;
  }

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
      count: started.filter((agent) => agentAtWork(agent.status)).length,
    },
    {
      label: MANAGER_CARD_WORDS.OPEN_PULL_REQUESTS,
      count: pullRequests.filter((each) => theirs.has(each.agentId) && pullRequestOpen(each.state))
        .length,
    },
  ].filter(({ count }) => count > 0);
}
