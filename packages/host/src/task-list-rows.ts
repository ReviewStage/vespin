import type { TaskListLiveRows } from "@repo/features/task-list-live";

export type PlanRow = TaskListLiveRows["tasks"][number];

export type AgentRow = TaskListLiveRows["agents"][number];

export interface PastGrace {
  readonly agentId: string;
  readonly taskId: string | null;
}
