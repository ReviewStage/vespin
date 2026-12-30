import { and, eq, isUndefined, useLiveQuery } from "@tanstack/react-db";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useAgentAbsence, useTaskManagerId } from "./chip-reach.js";

function useNewestAgentId(taskId: string | undefined): string | undefined {
  const { agents } = useTaskListCollections();

  const { data } = useLiveQuery((q) =>
    taskId === undefined
      ? undefined
      : q
          .from({ agent: agents })
          .where(({ agent }) => and(eq(agent.taskId, taskId), isUndefined(agent.archivedAt)))
          .orderBy(({ agent }) => agent.createdAt, "desc")
          .orderBy(({ agent }) => agent.id, { direction: "desc", stringSort: "lexical" })
          .limit(1)
          .select(({ agent }) => ({ id: agent.id })),
  );

  return data?.[0]?.id;
}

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
  const newestId = useNewestAgentId(toTaskId);

  return { to: (managerAway ? undefined : managerId) ?? shownBy ?? newestId, toTaskId };
}
