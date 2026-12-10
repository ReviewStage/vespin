import { AGENT_KIND, type ListedAgent } from "./agent-wire.js";
import {
  holderName,
  holderTask,
  holderWorkspaceId,
  type InboxAnyHolder,
  type InboxGroup,
} from "./inbox-list-model.js";
import { INBOX_STATUS } from "./inbox-wire.js";
import {
  SHARE_DESTINATION_BOUNDS,
  SHARE_DESTINATION_KIND,
  type ShareDestination,
  type ShareDestinations,
  type ShareManagerDestination,
} from "./ios-share-wire.js";
import { agentName, providerOf } from "./model-label.js";
import { storedTitle } from "./plain-words.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { TASK_SETTLED, TASK_STATUS, type TaskStatus, type TaskSummary } from "./task-wire.js";
import { isManager } from "./workspace-managers-model.js";

type SourceTask = Pick<TaskSummary, "id" | "workspaceId" | "name" | "updatedAt"> & {
  readonly status?: TaskStatus | undefined;
};

export interface ShareDestinationSource {
  readonly workspaceId: string;
  readonly chief: ListedAgent | undefined;
  readonly agents: readonly ListedAgent[];
  readonly tasks: readonly SourceTask[];
  readonly inbox: readonly InboxGroup<InboxAnyHolder>[];
}

const HIGH_SURROGATE = { FIRST: 0xd800, LAST: 0xdbff } as const;

function clipped(words: string): string {
  const cut = words.slice(0, SHARE_DESTINATION_BOUNDS.MAX_NAME_CHARS);
  const last = cut.charCodeAt(cut.length - 1);
  const split = last >= HIGH_SURROGATE.FIRST && last <= HIGH_SURROGATE.LAST;

  return split ? cut.slice(0, -1) : cut;
}

function newestFirst(a: ShareDestination, b: ShareDestination): number {
  return b.at - a.at;
}

function statusOf(task: SourceTask): TaskStatus {
  return task.status ?? TASK_STATUS.TODO;
}

function managerDestination(agent: ListedAgent): ShareManagerDestination {
  return {
    kind: SHARE_DESTINATION_KIND.MANAGER,
    id: agent.id,
    name: clipped(agentName(agent)),
    ...(agent.face === undefined ? undefined : { face: agent.face }),
    at: agentLastMovedAt(agent),
  };
}

function chiefOf(source: ShareDestinationSource): ListedAgent | undefined {
  const { chief } = source;

  return chief?.workspaceId === source.workspaceId && chief.archivedAt === undefined
    ? chief
    : undefined;
}

function managers(
  source: ShareDestinationSource,
  chief: ListedAgent | undefined,
): readonly ShareDestination[] {
  return source.agents.flatMap((agent) =>
    isManager(agent) &&
    agent.id !== chief?.id &&
    agent.workspaceId === source.workspaceId &&
    agent.archivedAt === undefined
      ? [managerDestination(agent)]
      : [],
  );
}

function agents(
  source: ShareDestinationSource,
  tasks: ReadonlyMap<string, SourceTask>,
): readonly ShareDestination[] {
  return source.agents.flatMap((agent) => {
    const task = agent.taskId === null ? undefined : tasks.get(agent.taskId);

    if (
      task === undefined ||
      agent.kind === AGENT_KIND.MANAGER ||
      agent.workspaceId !== source.workspaceId ||
      agent.archivedAt !== undefined
    ) {
      return [];
    }

    const harness = providerOf(agent.model);

    return [
      {
        kind: SHARE_DESTINATION_KIND.AGENT,
        id: agent.id,
        name: clipped(agentName(agent)),
        task: clipped(task.name),
        ...(harness === undefined ? undefined : { harness }),
        at: agentLastMovedAt(agent),
      },
    ];
  });
}

function threads(source: ShareDestinationSource, bound: number): readonly ShareDestination[] {
  const open = source.inbox.flatMap(({ holder, items }) =>
    holderWorkspaceId(holder) === source.workspaceId
      ? items.flatMap((item) => (item.status === INBOX_STATUS.OPEN ? [{ holder, item }] : []))
      : [],
  );

  return open
    .toSorted((a, b) => b.item.updatedAt - a.item.updatedAt)
    .slice(0, bound)
    .map(({ holder, item }) => {
      const task = holderTask(holder);
      const face = "agent" in holder ? holder.agent.face : undefined;

      return {
        kind: SHARE_DESTINATION_KIND.THREAD,
        id: item.id,
        title: clipped(storedTitle(item.title)),
        agentId: item.agentId,
        holder: clipped(holderName(holder)),
        ...(task === undefined ? undefined : { holderStatus: statusOf(task) }),
        ...(face === undefined ? undefined : { holderFace: face }),
        at: item.updatedAt,
      };
    });
}

function openTasks(tasks: readonly SourceTask[]): readonly ShareDestination[] {
  const settled: readonly TaskStatus[] = TASK_SETTLED;

  return tasks.flatMap((task) => {
    const status = statusOf(task);

    return settled.includes(status)
      ? []
      : [
          {
            kind: SHARE_DESTINATION_KIND.TASK,
            id: task.id,
            name: clipped(task.name),
            status,
            at: task.updatedAt,
          },
        ];
  });
}

function newest(rows: readonly ShareDestination[], bound: number): readonly ShareDestination[] {
  return rows.toSorted(newestFirst).slice(0, bound);
}

export function shareDestinationsOf(source: ShareDestinationSource): ShareDestinations {
  const own = source.tasks.filter((task) => task.workspaceId === source.workspaceId);
  const tasks = new Map(own.map((task) => [task.id, task]));
  const { MANAGERS, THREADS, TASKS, AGENTS } = SHARE_DESTINATION_BOUNDS;
  const chief = chiefOf(source);

  return {
    workspaceId: source.workspaceId,
    ...(chief === undefined ? undefined : { chief: managerDestination(chief) }),
    rows: [
      ...newest(managers(source, chief), MANAGERS),
      ...threads(source, THREADS),
      ...newest(openTasks(own), TASKS),
      ...newest(agents(source, tasks), AGENTS),
    ],
  };
}
