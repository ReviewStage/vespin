import { heldValue } from "@repo/host/held-read";
import { and, eq, isUndefined, useLiveQuery } from "@tanstack/react-db";
import { heldTaskQuery, useHeld } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";

export function useTaskManagerId(taskId: string | undefined): string | undefined {
  const listed = useTaskListRow(useTaskListCollections().tasks, taskId);
  const held = heldValue(useHeld(heldTaskQuery(listed === undefined ? taskId : undefined)));

  if (listed !== undefined) return listed.manager?.agentId;

  return held !== undefined && "task" in held ? held.task.manager?.agentId : undefined;
}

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
  const newestId = useNewestAgentId(toTaskId);

  return { to: managerId ?? shownBy ?? newestId, toTaskId };
}
