import type { TaskAgentStart } from "@repo/features/task-wire";
import type { TasksStartRequest } from "@repo/features/tasks-view";

export interface ManagerAgentAsk {
  readonly workspaceId: string;
  readonly managerAgentId: string;
  readonly repository: string | null;
  readonly agent: Omit<TaskAgentStart, "idempotencyKey">;
}

export interface HeldStart {
  readonly sentRequest: string;
  readonly key: string;
}

export interface ManagerAgentStart {
  readonly held: HeldStart;
  readonly request: TasksStartRequest;
}

export function managerAgentStart(
  held: HeldStart | undefined,
  ask: ManagerAgentAsk,
  newKey: () => string,
): ManagerAgentStart {
  const sentRequest = JSON.stringify(ask);
  const kept = held?.sentRequest === sentRequest ? held : { sentRequest, key: newKey() };

  return {
    held: kept,
    request: {
      workspaceId: ask.workspaceId,
      ...(ask.repository === null ? undefined : { repository: ask.repository }),
      managerAgentId: ask.managerAgentId,
      asManager: true,
      planning: false,
      agent: { idempotencyKey: kept.key, ...ask.agent },
    },
  };
}
