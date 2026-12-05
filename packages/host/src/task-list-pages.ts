import type { ListedAgent } from "@repo/features/agent-wire";
import { type ListedPullRequest, TASK_SETTLED, type TaskSummary } from "@repo/features/task-wire";
import { TASKS_READ, type TaskListParts, type TasksRead } from "@repo/features/tasks-view";
import type { TaskListPaged, TaskListRowsWanted } from "./app-state.js";

const TASK_LIST_PAGE_AGENTS = 500;

export interface TaskListPages {
  readonly askPage: (ask: number) => void;
  readonly want: (ask: number, wanted: TaskListRowsWanted) => void;
  readonly shown: (full: TaskListParts, read: TasksRead) => TaskListPaged;
}

interface Kept {
  readonly tasks: readonly TaskSummary[];
  readonly agents: readonly ListedAgent[];
  readonly pullRequests: readonly ListedPullRequest[];
  readonly admittedAt: number;
  readonly keptAgents: readonly ListedAgent[];
  readonly keptPullRequests: readonly ListedPullRequest[];
}

const SETTLED: ReadonlySet<string | undefined> = new Set(TASK_SETTLED);

const UNREAD: ReadonlySet<TasksRead> = new Set([TASKS_READ.IDLE, TASKS_READ.READING]);

const NO_AGENTS: readonly ListedAgent[] = [];

const NO_PULL_REQUESTS: readonly ListedPullRequest[] = [];

function settledTaskIds(tasks: readonly TaskSummary[]): ReadonlySet<string> {
  return new Set(tasks.flatMap((task) => (SETTLED.has(task.status) ? [task.id] : [])));
}

function heldBack(agent: ListedAgent, settled: ReadonlySet<string>): boolean {
  return agent.archivedAt !== undefined && (agent.taskId === null || settled.has(agent.taskId));
}

function keptAll<Row>(rows: readonly Row[], kept: readonly Row[]): readonly Row[] {
  return kept.length === rows.length ? rows : kept;
}

function newestArchivedFirst(left: ListedAgent, right: ListedAgent): number {
  return (right.archivedAt ?? 0) - (left.archivedAt ?? 0);
}

export function taskListPages(): TaskListPages {
  const admitted = new Set<string>();
  const wantedAgents = new Set<string>();
  const wantedTasks = new Set<string>();
  let admittedAt = 0;
  let pageAsk = 0;
  let pageAnswered = 0;
  let wantAsk = 0;
  let answered = 0;
  let paged = false;
  let complete = false;
  let last: Kept | undefined;

  const admit = (id: string): void => {
    if (admitted.has(id)) return;
    admitted.add(id);
    admittedAt += 1;
  };

  const forget = (): void => {
    admitted.clear();
    admittedAt += 1;
    paged = false;
    complete = false;
    last = undefined;
  };

  const admitWanted = (agents: readonly ListedAgent[]): void => {
    if (wantedAgents.size > 0 || wantedTasks.size > 0) {
      paged = true;

      for (const agent of agents) {
        const ofTask = agent.taskId !== null && wantedTasks.has(agent.taskId);

        if (wantedAgents.has(agent.id) || ofTask) admit(agent.id);
      }
    }

    wantedAgents.clear();
    wantedTasks.clear();
    answered = Math.max(answered, wantAsk);
  };

  const admitPage = (agents: readonly ListedAgent[], settled: ReadonlySet<string>): void => {
    const waiting = agents
      .filter((agent) => heldBack(agent, settled) && !admitted.has(agent.id))
      .toSorted(newestArchivedFirst);

    paged = true;

    for (const agent of waiting.slice(0, TASK_LIST_PAGE_AGENTS)) admit(agent.id);
    pageAnswered = pageAsk;
    answered = Math.max(answered, pageAsk);
  };

  const keptOf = (full: TaskListParts): Kept => {
    const agents = full.taskAgents ?? NO_AGENTS;
    const pullRequests = full.agentPullRequests ?? NO_PULL_REQUESTS;

    if (
      last?.tasks === full.tasks &&
      last.agents === agents &&
      last.pullRequests === pullRequests &&
      last.admittedAt === admittedAt
    ) {
      return last;
    }

    const settled = settledTaskIds(full.tasks);

    const keptAgents = agents.filter(
      (agent) => !heldBack(agent, settled) || admitted.has(agent.id),
    );

    for (const agent of keptAgents) admit(agent.id);
    const keptIds = new Set(keptAgents.map((agent) => agent.id));

    last = {
      tasks: full.tasks,
      agents,
      pullRequests,
      admittedAt,
      keptAgents: keptAll(agents, keptAgents),
      keptPullRequests: keptAll(
        pullRequests,
        pullRequests.filter((listed) => keptIds.has(listed.agentId)),
      ),
    };

    return last;
  };

  const whole = (full: TaskListParts): TaskListPaged => {
    answered = Math.max(answered, pageAsk, wantAsk);

    return { parts: full, more: false, answered };
  };

  const shown = (full: TaskListParts, read: TasksRead): TaskListPaged => {
    if (UNREAD.has(read) && (paged || complete)) forget();

    if (complete) return whole(full);
    const loaded = read === TASKS_READ.READY;
    const agents = full.taskAgents ?? NO_AGENTS;

    if (loaded) admitWanted(agents);

    if (loaded && pageAsk > pageAnswered) admitPage(agents, settledTaskIds(full.tasks));
    const kept = keptOf(full);
    complete = loaded && kept.keptAgents === agents;

    if (complete) return whole(full);

    return {
      parts: { ...full, taskAgents: kept.keptAgents, agentPullRequests: kept.keptPullRequests },
      more: true,
      answered,
    };
  };

  return {
    askPage: (ask) => {
      pageAsk = Math.max(pageAsk, ask);
    },
    want: (ask, wanted) => {
      wantAsk = Math.max(wantAsk, ask);

      if (complete) return;

      for (const id of wanted.agentIds) wantedAgents.add(id);

      for (const id of wanted.agentsOfTasks) wantedTasks.add(id);
    },
    shown,
  };
}
