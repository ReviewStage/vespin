import type { tasksFindAnswerSchema } from "@repo/features/tasks-view";
import { keyWordsIn, taskKey, writtenTaskKeyOf } from "@repo/features/workspace-key";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { tellAct } from "../act.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { appStateQuery, useAppStateSlice } from "../use-app-state.js";
import { taskByNumberQueryOptions } from "./agent-reads.js";
import { useWordTargets } from "./use-known-names.js";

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

function keyedTasks(
  words: string,
  targets: ReadonlyMap<string, string>,
  workspaces: readonly Workspace[],
): readonly { readonly workspace: string; readonly number: number }[] {
  const keys = new Set(
    keyWordsIn(words)
      .map((span) => span.key)
      .filter((key) => !targets.has(key)),
  );

  return [...keys].flatMap((key) => {
    const workspace = keyedWorkspace(workspaces, key);
    const number = writtenTaskKeyOf(key)?.number;

    return workspace === undefined || number === undefined ? [] : [{ workspace, number }];
  });
}

const selectWorkspaces = (state: AppStateSnapshot): readonly Workspace[] => state.tasks.workspaces;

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
  const target = useWordTargets().get(key);

  const select = useCallback(
    (state: AppStateSnapshot) =>
      target === undefined ? keyedWorkspace(state.tasks.workspaces, key) : undefined,
    [target, key],
  );

  const workspace = useQuery({ ...appStateQuery, select }).data;
  const number = writtenTaskKeyOf(key)?.number;

  const found = useTaskFound(
    workspace === undefined || number === undefined ? undefined : { workspace, number },
  );

  useTaskReadIn(found);

  return target;
}

export function useKeysFound(words: string, asked: boolean): void {
  const targets = useWordTargets();
  const workspaces = useAppStateSlice(selectWorkspaces);

  const sought = useMemo(
    () => (!asked || workspaces === undefined ? [] : keyedTasks(words, targets, workspaces)),
    [asked, words, targets, workspaces],
  );

  useQueries({
    queries: sought.map(({ workspace, number }) => ({
      ...taskByNumberQueryOptions(workspace, number),
      staleTime: foundStaysFresh,
    })),
  });
}
