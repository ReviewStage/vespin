import { usageHoldOf } from "@repo/features/agent-status";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import { inboxThreadMessages } from "@repo/features/inbox-list-model";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ManagerCardCount } from "@repo/features/manager-overview-model";
import { agentName, modelLabel, providerOf } from "@repo/features/model-label";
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
import type { AgentLabel } from "../agents/agent-label.js";
import type { PictureOf } from "../member-pictures.js";

type AgentPreviewFacts = Parameters<typeof agentPreview>[0];

type AgentStanding = Pick<AgentPreviewFacts, "harness" | "face" | "status" | "held">;

function standingOf(agent: ListedAgent): AgentStanding {
  const hold = usageHoldOf(agent.turn);

  return {
    harness: providerOf(agent.model),
    face: agent.face,
    status: agent.status,
    held: hold === undefined ? undefined : usageHoldWords(undefined, hold, Date.now()),
  };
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
      ...standingOf(agent),
    })),
  });
}

export function agentRowPreview(
  agent: ListedAgent,
  facts: Omit<AgentPreviewFacts, keyof AgentStanding | "model" | "runsOn">,
): RowPreview {
  return agentPreview({
    ...facts,
    ...standingOf(agent),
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
    readonly pictureOf: PictureOf;
    readonly shared: boolean;
    readonly counts: readonly ManagerCardCount[];
  },
): RowPreview {
  const { startedBy: by } = agent;
  const you = by !== undefined && by.userId === facts.readerId;

  return managerPreview({
    name: facts.name,
    ...standingOf(agent),
    face,
    archived: agent.archivedAt !== undefined,
    runStartedAt: agent.runStartedAt,
    movedAt: agentLastMovedAt(agent),
    model: modelLabel(agent.model),
    startedBy:
      by === undefined || (you && !facts.shared)
        ? undefined
        : {
            id: by.userId,
            name: by.name,
            picture: facts.pictureOf(by.userId),
            you,
            at: agent.createdAt,
          },
    counts: facts.counts,
  });
}

export function inboxRowPreview(
  item: InboxRow,
  {
    agent,
    readerId,
    pictureOf,
    ...facts
  }: Omit<Parameters<typeof threadPreview>[0], "messages"> & {
    readonly agent: AgentLabel;
    readonly readerId: string | undefined;
    readonly pictureOf: PictureOf;
  },
): RowPreview {
  return threadPreview({
    ...facts,
    messages: previewMessages(
      inboxThreadMessages({ ...item, thread: item.digest.tail }, agent.name, readerId),
      pictureOf,
      agent,
    ),
  });
}
