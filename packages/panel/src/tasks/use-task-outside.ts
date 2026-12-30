import type { tasksFindAnswerSchema } from "@repo/features/tasks-view";
import { taskKey, writtenTaskKeyOf } from "@repo/features/workspace-key";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { tellAct } from "../act.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useAppStateSlice } from "../use-app-state.js";
import { taskByNumberQueryOptions } from "./agent-reads.js";
import { useWordTarget } from "./use-known-names.js";

function foundStaysFresh(query: {
  readonly state: { readonly data: (typeof tasksFindAnswerSchema)["Type"] | undefined };
}): number {
  const { data } = query.state;

  return data !== undefined && "taskId" in data ? Number.POSITIVE_INFINITY : 0;
}

function keyedWorkspace(workspaces: readonly Workspace[], key: string): string | undefined {
  const number = writtenTaskKeyOf(key)?.number;

  if (number === undefined) return undefined;

  const named = workspaces.filter(
    (each) => each.slug !== undefined && taskKey(each.name, number) === key,
  );

  return named.length === 1 ? named[0]?.slug : undefined;
}

export function useTaskReadIn(taskId: string | undefined): void {
  const row = useTaskListRow(useTaskListCollections().tasks, taskId);
  const outside = row === undefined ? taskId : undefined;

  useEffect(() => {
    if (outside !== undefined) tellAct(ACT_KIND.TASKS_LOAD, { taskId: outside });
  }, [outside]);
}

export function useTaskFound(
  asked: { readonly workspace: string; readonly number: number } | undefined,
): string | undefined {
  const { data } = useQuery({
    ...taskByNumberQueryOptions(asked?.workspace ?? "", asked?.number ?? 0),
    enabled: asked !== undefined && asked.workspace !== "",
    staleTime: foundStaysFresh,
  });

  return asked !== undefined && data !== undefined && "taskId" in data ? data.taskId : undefined;
}

export function useKeyTarget(key: string): string | undefined {
  const target = useWordTarget(key);

  const select = useCallback(
    (state: AppStateSnapshot) =>
      target === undefined ? keyedWorkspace(state.tasks.workspaces, key) : undefined,
    [target, key],
  );

  const workspace = useAppStateSlice(select);
  const number = writtenTaskKeyOf(key)?.number;

  const found = useTaskFound(
    workspace === undefined || number === undefined ? undefined : { workspace, number },
  );

  useTaskReadIn(found);

  return target;
}
