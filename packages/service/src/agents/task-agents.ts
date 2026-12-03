import { agentBootsOf } from "@repo/database/models/agent-boot-store";
import {
  type AgentStoreEffect,
  agentTaskId,
  lastSettledTurnsOfReached,
  latestTurnsOfReached,
  listPublishedAgents,
  type PublishedAgentLine,
} from "@repo/database/models/agent-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import {
  AGENT_STATUS,
  type AgentFailure,
  type AgentStatus,
  PULL_REQUEST_STATE,
  pullRequestAuthorOf,
} from "@repo/features/agent-wire";
import { newestStarted, standingFailures } from "@repo/features/task-agents-model";
import {
  type HeldTaskSummary,
  RELEASED_CLIENT_TASK_LINES,
  type TaskAgentLine,
  type TaskPullRequestLine,
  type TaskSummary,
} from "@repo/features/task-wire";
import { Clock, Effect } from "effect";
import {
  type AgentTurnStanding,
  agentActivityAt,
  agentFailureOf,
  agentRunStartedAt,
  statusOfStanding,
} from "./coder-host/status.js";

const WORKING_STATUSES: ReadonlySet<AgentStatus> = new Set([
  AGENT_STATUS.STARTING,
  AGENT_STATUS.RUNNING,
]);

interface ReadAgent {
  readonly id: string;
  readonly line: TaskAgentLine;
  readonly failure: AgentFailure | undefined;
  readonly createdAt: number;
  readonly activityAt: number;
  readonly archived: boolean;
  readonly pullRequests: PublishedAgentLine["pullRequests"];
}

function agentLine(
  held: PublishedAgentLine,
  standing: Pick<AgentTurnStanding, "turn" | "boot">,
  lastSettledAt: Date | undefined,
  now: number,
  names: ReadonlyMap<string, string>,
): ReadAgent {
  const { agent } = held;
  const { turn } = standing;
  const starter = names.get(agent.userId);
  const status = statusOfStanding(agent, standing, now);

  const at = WORKING_STATUSES.has(status)
    ? agentRunStartedAt(turn, agent)
    : turn?.settledAt?.getTime();

  return {
    id: agent.id,
    line: {
      id: agent.id,
      title: agent.title,
      model: agent.model,
      effort: agent.effort,
      status,
      ...(at === undefined ? undefined : { at }),
      ...(starter === undefined
        ? undefined
        : { startedBy: { userId: agent.userId, name: starter } }),
      ...(agent.automationId === null ? undefined : { automationId: agent.automationId }),
    },
    failure: turn === undefined ? undefined : agentFailureOf(turn),
    createdAt: agent.createdAt.getTime(),
    activityAt: agentActivityAt(lastSettledAt, agent),
    archived: agent.archivedAt !== null,
    pullRequests: held.pullRequests,
  };
}

const PULL_REQUEST_RANK = {
  [PULL_REQUEST_STATE.OPEN]: 0,
  [PULL_REQUEST_STATE.DRAFT]: 0,
  [PULL_REQUEST_STATE.MERGED]: 1,
  [PULL_REQUEST_STATE.CLOSED]: 2,
} as const satisfies Record<TaskPullRequestLine["state"], number>;

function summaryOf(read: readonly ReadAgent[]): NonNullable<HeldTaskSummary["agents"]> {
  const agents = read.filter((agent) => !agent.archived);
  const newest = agents.toSorted(newestStarted);
  const working = newest.filter((agent) => WORKING_STATUSES.has(agent.line.status));
  const resting = newest.filter((agent) => !WORKING_STATUSES.has(agent.line.status));
  const pullRequests = new Map<string, TaskPullRequestLine>();

  for (const { pullRequests: opened, line } of newest) {
    for (const published of opened) {
      if (pullRequests.has(published.url)) continue;
      const { number, title, state, checks, additions, deletions, url } = published;
      pullRequests.set(url, {
        number,
        title,
        state,
        checks,
        additions,
        deletions,
        url,
        agentId: line.id,
        ...(published.queued === true ? { queued: true } : undefined),
        ...pullRequestAuthorOf(published),
      });
    }
  }

  return {
    total: agents.length,
    working: working.length,
    failed: standingFailures(
      agents.map(({ createdAt, line, failure }) => ({
        createdAt,
        status: line.status,
        at: line.at,
        failure,
      })),
      Math.max(...read.map((agent) => agent.createdAt)),
    ),
    ...(read.length === 0
      ? undefined
      : { activityAt: Math.max(...read.map((agent) => agent.activityAt)) }),
    agents: [...working, ...resting]
      .slice(0, RELEASED_CLIENT_TASK_LINES)
      .map((agent) => agent.line),
    pullRequestTotal: pullRequests.size,
    pullRequests: [...pullRequests.values()]
      .sort((a, b) => PULL_REQUEST_RANK[a.state] - PULL_REQUEST_RANK[b.state])
      .slice(0, RELEASED_CLIENT_TASK_LINES),
  };
}

export function withTaskAgents(
  userId: string,
  tasks: readonly Omit<TaskSummary, "agents">[],
): AgentStoreEffect<readonly HeldTaskSummary[]> {
  return Effect.gen(function* () {
    const held = yield* listPublishedAgents(
      userId,
      tasks.map((task) => task.id),
      { includeArchived: true },
    );

    const conversationIds = held.map(({ agent }) => agent.conversationId);
    const turns = yield* latestTurnsOfReached(conversationIds);
    const boots = yield* agentBootsOf(held.map(({ agent }) => agent.id));
    const settled = yield* lastSettledTurnsOfReached(conversationIds);
    const names = yield* readAccountNames(held.map(({ agent }) => agent.userId));
    const now = yield* Clock.currentTimeMillis;
    const byTask = new Map<string, ReadAgent[]>();

    for (const agent of held) {
      const { conversationId } = agent.agent;
      const taskId = agentTaskId(agent.agent);

      const line = agentLine(
        agent,
        { turn: turns.get(conversationId), boot: boots.get(agent.agent.id)?.phase },
        settled.get(conversationId),
        now,
        names,
      );

      byTask.set(taskId, [...(byTask.get(taskId) ?? []), line]);
    }

    return tasks.map((task) => {
      const agents = byTask.get(task.id);

      return agents === undefined ? task : { ...task, agents: summaryOf(agents) };
    });
  });
}
