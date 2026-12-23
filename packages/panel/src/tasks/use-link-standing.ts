import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  LINK_DESTINATION,
  type LinkDestination,
  taskLinkStep,
  withTaskId,
} from "@repo/features/link-grammar";
import {
  githubPageAsked,
  type LinkStanding,
  linkStandingOf,
} from "@repo/features/link-standing-model";
import { MENTION_KIND, type Mention, type NumberedTaskIdOf } from "@repo/features/mention-link";
import type { PlainLinkNames } from "@repo/features/place-chip-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { and, eq, useLiveQuery } from "@tanstack/react-db";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { linkStandingQuery } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { appStateIn, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { useKnownNames } from "./use-known-names.js";
import { useTaskFound } from "./use-task-outside.js";

export interface ChipWhere {
  readonly taskId: string | undefined;
  readonly workspace: string;
}

export function chipWhere(doors: {
  readonly holder: { readonly taskId: string } | undefined;
  readonly place: { readonly workspace: string };
}): ChipWhere {
  return { taskId: doors.holder?.taskId, workspace: doors.place.workspace };
}

function githubAddressOf(mention: Mention): string | undefined {
  if (mention.kind !== MENTION_KIND.LINK || !("provider" in mention)) return undefined;

  return mention.provider === INTEGRATION_PROVIDER.GITHUB ? mention.url : undefined;
}

function connectedFor(workspace: Workspace | undefined): workspace is Workspace {
  return workspace?.github?.active === true;
}

function useWorkspaces(): readonly Workspace[] | undefined {
  return useAppStateSlice(selectWorkspaces);
}

function workspaceOf(
  workspaces: readonly Workspace[] | undefined,
  task: TaskSummary | undefined,
  namedId: string | undefined,
): Workspace | undefined {
  const listed = workspaces ?? [];

  return (
    listed.find((each) => each.id === task?.workspaceId) ??
    listed.find((each) => each.id === namedId)
  );
}

function wordsWorkspace(
  workspaces: readonly Workspace[] | undefined,
  task: TaskSummary | undefined,
  where: ChipWhere,
): Workspace | undefined {
  return (
    workspaceOf(workspaces, task, undefined) ?? workspaceOfSlug(workspaces ?? [], where.workspace)
  );
}

export function useWordsWorkspace(where: ChipWhere): Workspace | undefined {
  const task = useTaskListRow(useTaskListCollections().tasks, where.taskId);

  return wordsWorkspace(useWorkspaces(), task, where);
}

export function useNumberedTaskId(
  workspace: string,
  number: number | undefined,
): string | undefined {
  const workspaces = useWorkspaces();
  const { tasks } = useTaskListCollections();
  const named = workspaces === undefined ? undefined : workspaceOfSlug(workspaces, workspace);
  const namedId = named?.id;

  const { data: numbered, isReady } = useLiveQuery((q) =>
    namedId === undefined || number === undefined
      ? undefined
      : q
          .from({ task: tasks })
          .where(({ task }) => and(eq(task.workspaceId, namedId), eq(task.number, number)))
          .findOne(),
  );

  const listed = numbered?.id;

  const asked =
    workspaces !== undefined &&
    number !== undefined &&
    (namedId === undefined || (isReady && listed === undefined));

  const found = useTaskFound(asked ? { workspace, number } : undefined);

  return listed ?? found;
}

function numberedTaskIdIn(
  workspaces: readonly Workspace[] | undefined,
  tasks: TaskListCollections["tasks"],
  { workspace, number }: { readonly workspace: string; readonly number: number },
): string | undefined {
  if (workspaces === undefined) return undefined;
  const named = workspaceOfSlug(workspaces, workspace);

  if (named === undefined) return undefined;

  for (const task of tasks.values()) {
    if (task.workspaceId === named.id && task.number === number) return task.id;
  }

  return undefined;
}

export function numberedTaskIdNow(
  client: QueryClient,
  collections: TaskListCollections,
): NumberedTaskIdOf {
  return (task) => numberedTaskIdIn(appStateIn(client)?.tasks.workspaces, collections.tasks, task);
}

export function useNumberedTaskIdOf(): NumberedTaskIdOf {
  const workspaces = useWorkspaces();
  const { tasks } = useTaskListCollections();

  return (task) => numberedTaskIdIn(workspaces, tasks, task);
}

export function usePlainLinkNames(): PlainLinkNames {
  const known = useKnownNames();
  const workspaces = useWorkspaces();
  const { tasks } = useTaskListCollections();

  return useMemo(
    () => ({ known, taskIdOf: (task) => numberedTaskIdIn(workspaces, tasks, task) }),
    [known, workspaces, tasks],
  );
}

const NUMBERED_PLACES: ReadonlySet<LinkDestination["kind"]> = new Set([
  LINK_DESTINATION.TASK,
  LINK_DESTINATION.SECTION,
  LINK_DESTINATION.COMMENT,
  LINK_DESTINATION.VERSION,
  LINK_DESTINATION.PAGE,
]);

function numberedPlaceIn(
  workspaces: readonly Workspace[] | undefined,
  tasks: TaskListCollections["tasks"],
  place: LinkDestination,
  workspace: string,
): LinkDestination {
  if (!NUMBERED_PLACES.has(place.kind) || !("taskId" in place)) return place;
  const task = tasks.get(place.taskId);

  if (workspaces === undefined || task?.number === undefined) return place;
  const home = workspaceOfSlug(workspaces, workspace);

  return home?.id === task.workspaceId ? withTaskId(place, taskLinkStep(task)) : place;
}

export function useNumberedPlace(): (place: LinkDestination, workspace: string) => LinkDestination {
  const workspaces = useWorkspaces();
  const { tasks } = useTaskListCollections();

  return (place, workspace) => numberedPlaceIn(workspaces, tasks, place, workspace);
}

export function useWordsWorkspaceId(where: ChipWhere): string | undefined {
  return useWordsWorkspace(where)?.id;
}

function useStandingAt(
  workspace: Workspace | undefined,
  address: string | undefined,
): LinkStanding | undefined {
  const asked = address === undefined ? undefined : githubPageAsked(address);

  const link =
    asked !== undefined && address !== undefined && connectedFor(workspace)
      ? { workspaceId: workspace.id, address }
      : undefined;

  const { data: rows } = useQuery(linkStandingQuery(link));
  const page = asked?.page;
  const repository = asked?.repository;
  const number = asked?.number;

  return useMemo(
    () =>
      page === undefined || repository === undefined || number === undefined || rows === undefined
        ? undefined
        : linkStandingOf({ page, repository, number }, rows),
    [page, repository, number, rows],
  );
}

export function useLinkStanding(mention: Mention, where: ChipWhere): LinkStanding | undefined {
  const workspace = useWordsWorkspace(where);

  return useStandingAt(workspace, githubAddressOf(mention));
}

export function usePlaceStanding(
  place: { readonly taskId: string | null; readonly workspaceId?: string | undefined },
  address: string | undefined,
): LinkStanding | undefined {
  const task = useTaskListRow(useTaskListCollections().tasks, place.taskId ?? undefined);
  const workspace = workspaceOf(useWorkspaces(), task, place.workspaceId);

  return useStandingAt(workspace, address);
}
