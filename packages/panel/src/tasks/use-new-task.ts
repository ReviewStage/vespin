/**
 * use-new-task.ts -- what a start reads beside the task it starts, a group's quick add, and the models' newest read.
 *
 * A member makes no task through a composer of their own: work starts by
 * asking the Chief of Staff or a Manager. What stands of New task is what
 * other starts read: the workspaces, a workspace's repositories, and the
 * models and devices the New Manager card offers, read from app state and
 * the Tasks tab's agents (`NewTaskDoors`), and a group's quick add, which a
 * surface calls through `useQuickAddStart` itself.
 */

import { FAILURE_REASON, type Failure } from "@repo/features/failure-remedy";
import type { CatalogModel, MacOffer } from "@repo/features/models-wire";
import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import type { TaskStanding } from "@repo/features/task-wire";
import { startFailureNote } from "@repo/features/tasks-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo } from "react";
import { sendMutation } from "../act-mutations.js";
import { appStateQuery, selectListedTasks } from "../use-app-state.js";
import type { RepositoryChooser } from "./repository-chip.js";
import { useRepositoriesIn } from "./task-repository-menus.js";
import { type AgentsControl, MODELS_READ, type ModelsRead } from "./use-agents.js";

/** The workspaces the window lists, a fixture's standing in for the account's. */
const selectListedWorkspaces = (state: AppStateSnapshot): readonly Workspace[] =>
  selectListedTasks(state).workspaces;

/** No workspaces, the same array every render, before the first document arrives. */
const NO_WORKSPACES: readonly Workspace[] = [];

/** Where a group's quick add puts the task it adds: the group's status, priority, or assignee, its repository, or the task it adds a sub-task of. */
export interface QuickAddInto {
  readonly standing?: TaskStanding;
  readonly repository?: string;
  readonly parentTaskId?: string;
}

/** What a quick add asks of where its task stands: a status, a priority, or an assignee, as given; no one assigned is where a task starts, so it is asked nothing. */
function startingStanding(standing: TaskStanding | undefined) {
  if (standing === undefined) return undefined;
  const { assigneeId, ...rest } = standing;

  return assigneeId === undefined || assigneeId === null ? rest : { ...rest, assigneeId };
}

/** Adds a task named `name` to a Tasks page group with no agent, opening nothing; answers why it was not added, or nothing once the list carries it. */
export type QuickAddStart = (name: string, into: QuickAddInto) => Promise<Failure | undefined>;

/** The start act, traced as a send where it carries an agent; one with none is not. */
function useTaskStartMutation() {
  return useMutation(
    sendMutation(ACT_KIND.TASKS_START, (start) =>
      start.agent === undefined ? undefined : SENTRY_SEND_SPAN.TASK_START,
    ),
  ).mutateAsync;
}

/**
 * A group's quick add, in the workspace given: it starts a task with no
 * agent and no call, quietly, so the window stays on the Tasks page and the
 * task lands in its group.
 */
export function useQuickAddStart(workspaceId: string | undefined): QuickAddStart {
  const sendTaskStart = useTaskStartMutation();

  return useCallback(
    (name, into) =>
      sendTaskStart({
        name,
        ...(into.repository === undefined ? undefined : { repository: into.repository }),
        ...(into.parentTaskId === undefined ? undefined : { parentTaskId: into.parentTaskId }),
        ...(workspaceId === undefined ? undefined : { workspaceId }),
        ...startingStanding(into.standing),
        planning: false,
        quiet: true,
      }).then(
        (answer): Failure | undefined =>
          "failure" in answer
            ? { reason: FAILURE_REASON.OTHER, text: startFailureNote(answer.failure) }
            : undefined,
        (refused: Error): Failure => ({ reason: FAILURE_REASON.OTHER, text: refused.message }),
      ),
    [sendTaskStart, workspaceId],
  );
}

/**
 * What of New task moves: the models' newest read. Note that it reaches its
 * readers through a context of its own (`useNewTaskShown`), never the Tasks
 * tab, because the tab is handed to most of the window and a read landing
 * drew all of it again.
 */
export interface NewTaskShown {
  /** Where the newest read of the models stands, at the generation it took, so a card can wait on a read made since it opened. */
  readonly modelsRead: ModelsRead;
}

/** New task shown nowhere: no read of the models, as a window drawing no Tasks tab stands. */
export const NEW_TASK_UNSHOWN: NewTaskShown = {
  modelsRead: { state: MODELS_READ.UNREAD, generation: 0 },
};

/** What of New task moves, as the window stands (`AppWindow` provides it). */
export const NewTaskShownContext = createContext<NewTaskShown>(NEW_TASK_UNSHOWN);

/** What of New task moves, read only where it is drawn, so a read landing draws its readers alone. */
export function useNewTaskShown(): NewTaskShown {
  return useContext(NewTaskShownContext);
}

/** What a start reads beside its task, as the window holds it; what moves is `NewTaskShown`'s. */
export interface NewTask {
  /** The workspaces a task may start in, the account's every one. */
  workspaces: readonly Workspace[];
  /** The workspace the window lists; none before the workspaces are read. */
  workspaceId: string | undefined;
  /** The repository chip's list for a workspace. */
  repositoriesIn: (workspaceId: string | undefined) => RepositoryChooser;
  /** The models a card's chip offers, as last read; nothing before the first read lands. */
  models: readonly CatalogModel[] | undefined;
  /** The member's devices Runs on offers, as the same read last listed them: none listed where it offered none, and nothing before a read lands. */
  devices: readonly MacOffer[] | undefined;
  /** Whether the last read of the models did not land. */
  modelsFailed: boolean;
  /** Asks the host for the models again, as a card opening and the chip's Retry ask. */
  readModels: () => void;
}

/** What New task takes from the Tasks tab: the workspace it lists, its agents' reads of the models, and where the newest of them stands. */
export interface NewTaskDoors {
  /** The workspace the window lists. */
  readonly workspaceId: string | undefined;
  readonly agents: Pick<AgentsControl, "models" | "macs" | "modelsFailed" | "readModels">;
  /** Where the newest read of the models stands (`NewTaskShown.modelsRead`). */
  readonly modelsRead: ModelsRead;
}

/** New task as the Tasks tab holds it: its reads, handed with the tab, and what moves, handed in a context of its own. */
export interface NewTaskTab {
  readonly newTask: NewTask;
  readonly shown: NewTaskShown;
}

/** New task's reads, over the doors the Tasks tab hands it. */
export function useNewTask(doors: NewTaskDoors): NewTaskTab {
  const { agents, modelsRead } = doors;

  const workspaces =
    useQuery({ ...appStateQuery, select: selectListedWorkspaces }).data ?? NO_WORKSPACES;

  const repositoriesIn = useRepositoriesIn();

  const newTask: NewTask = {
    workspaces,
    workspaceId: doors.workspaceId,
    repositoriesIn,
    models: agents.models,
    devices: agents.macs,
    modelsFailed: agents.modelsFailed,
    readModels: agents.readModels,
  };

  // Note that what moves is held while it says the same, so a draw of the window that moved none of it draws none of its readers.
  const shown = useMemo((): NewTaskShown => ({ modelsRead }), [modelsRead]);

  return { newTask, shown };
}
