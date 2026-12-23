import { AGENT_ARCHIVER } from "@repo/features/agent-wire";
import { TASK_STATUS } from "@repo/features/task-wire";

const BY_APP = { by: AGENT_ARCHIVER.APP, userId: "settled-in-a-test" } as const;

export function archivedOn(at: Date) {
  return { archivedAt: at, archivedBy: BY_APP };
}

export function doneOn(at: Date) {
  return { status: TASK_STATUS.DONE, completedAt: at, doneBy: BY_APP };
}
