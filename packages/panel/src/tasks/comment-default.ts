import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useAgentAbsence, useTaskManagerId } from "./chip-reach.js";

interface CommentDefault {
  readonly to: string | undefined;
  readonly toTaskId: string | undefined;
}

export function useCommentDefault(
  onTask: string | undefined,
  shownBy: string | undefined,
): CommentDefault {
  const shower = useTaskListRow(useTaskListCollections().agents, shownBy);
  const toTaskId = onTask ?? shower?.taskId ?? undefined;
  const managerId = useTaskManagerId(toTaskId);
  const managerAway = useAgentAbsence(managerId, toTaskId) !== undefined;

  return { to: managerAway ? undefined : managerId, toTaskId };
}
