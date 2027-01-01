import { usageHoldOf } from "@repo/features/agent-status";
import type { AgentPullRequest, ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import type { InboxRow } from "@repo/features/inbox-digest";
import { inboxThreadMessages } from "@repo/features/inbox-list-model";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ManagerCardCount } from "@repo/features/manager-overview-model";
import { agentName, modelLabel, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { agentLastMovedAt, agentRunsOnWords } from "@repo/features/task-agents-model";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import { taskKey } from "@repo/features/workspace-key";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  agentPreview,
  managerPreview,
  previewMessages,
  type RowPreview,
  taskPreview,
  threadPreview,
} from "@repo/ui-native/row-preview-model";

type AgentPreviewFacts = Parameters<typeof agentPreview>[0];

interface PreviewTask {
  readonly name: string;
  readonly status?: TaskSummary["status"] | undefined;
}

interface ChipCardIds {
  readonly taskId?: string | undefined;
  readonly agentId?: string | undefined;
  readonly itemId?: string | undefined;
}

const NO_CARD: ChipCardIds = {};

export function chipCardIds(entity: Entity | undefined): ChipCardIds {
  switch (entity?.kind) {
    case ENTITY_KIND.PLAN:
      return { taskId: entity.taskId };
    case ENTITY_KIND.AGENT:
      return { agentId: entity.agentId };
    case ENTITY_KIND.INBOX_ITEM:
      return { itemId: entity.itemId };
    default:
      return NO_CARD;
  }
}

function heldWords(agent: Pick<ListedAgent, "turn">): string | undefined {
  const hold = usageHoldOf(agent.turn);

  return hold === undefined ? undefined : usageHoldWords(undefined, hold, Date.now());
}

export function keyOf(task: TaskSummary, workspace: Workspace | undefined): string | undefined {
  if (workspace === undefined || task.number === undefined) return undefined;

  return taskKey(workspace.name, task.number);
}

export function taskRowPreview(
  task: TaskSummary,
  workspace: Workspace | undefined,
  glance: { readonly waiting: number; readonly agents: readonly ListedAgent[] },
): RowPreview {
  return taskPreview({
    name: task.name,
    status: task.status ?? TASK_STATUS.TODO,
    taskKey: keyOf(task, workspace),
    repository: task.repository?.split("/").at(-1),
    needsYou: glance.waiting,
    agents: glance.agents.map((agent) => ({
      id: agent.id,
      name: agentName(agent),
      harness: providerOf(agent.model),
      status: agent.status,
      held: heldWords(agent),
    })),
  });
}

export function agentRowPreview(
  agent: ListedAgent,
  facts: Pick<AgentPreviewFacts, "name" | "runsOnGlyph" | "step" | "waiting"> & {
    readonly task: PreviewTask | undefined;
    readonly pullRequest: AgentPullRequest | undefined;
  },
): RowPreview {
  const { task } = facts;

  return agentPreview({
    ...facts,
    harness: providerOf(agent.model),
    face: agent.face,
    status: agent.status,
    held: heldWords(agent),
    task: task === undefined ? undefined : { name: task.name, status: task.status },
    model: modelLabel(agent.model),
    runsOn: agentRunsOnWords(agent),
  });
}

export function managerRowPreview(
  agent: ListedAgent,
  face: ManagerFace,
  facts: {
    readonly name: string;
    readonly readerId: string | undefined;
    readonly shared: boolean;
    readonly counts: readonly ManagerCardCount[];
  },
): RowPreview {
  const { startedBy: by } = agent;
  const you = by !== undefined && by.userId === facts.readerId;

  return managerPreview({
    name: facts.name,
    face,
    status: agent.status,
    held: heldWords(agent),
    archived: agent.archivedAt !== undefined,
    runStartedAt: agent.runStartedAt,
    movedAt: agentLastMovedAt(agent),
    model: modelLabel(agent.model),
    startedBy:
      by === undefined || (you && !facts.shared)
        ? undefined
        : { name: by.name, you, at: agent.createdAt },
    counts: facts.counts,
  });
}

export function inboxRowPreview(
  item: InboxRow,
  facts: {
    readonly title: string;
    readonly task: PreviewTask | undefined;
    readonly agentName: string;
    readonly harness: ModelProvider | undefined;
    readonly readerId: string | undefined;
    readonly pictureOf: (userId: string | undefined) => string | undefined;
  },
): RowPreview {
  const { title, task, harness, readerId, pictureOf } = facts;

  return threadPreview({
    title,
    task,
    messages: previewMessages(
      inboxThreadMessages({ ...item, thread: item.digest.tail }, facts.agentName, readerId),
      pictureOf,
      harness,
    ),
  });
}
