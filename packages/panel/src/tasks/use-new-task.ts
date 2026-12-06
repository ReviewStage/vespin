import { FAILURE_REASON, type Failure } from "@repo/features/failure-remedy";
import {
  type CatalogModel,
  type MacOffer,
  pickableMacs,
  type TeammateMac,
} from "@repo/features/models-wire";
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

const selectListedWorkspaces = (state: AppStateSnapshot): readonly Workspace[] =>
  selectListedTasks(state).workspaces;

const NO_WORKSPACES: readonly Workspace[] = [];

export interface QuickAddInto {
  readonly standing?: TaskStanding;
  readonly repository?: string;
  readonly parentTaskId?: string;
}

function startingStanding(standing: TaskStanding | undefined) {
  if (standing === undefined) return undefined;
  const { assigneeId, ...rest } = standing;

  return assigneeId === undefined || assigneeId === null ? rest : { ...rest, assigneeId };
}

export type QuickAddStart = (name: string, into: QuickAddInto) => Promise<Failure | undefined>;

function useTaskStartMutation() {
  return useMutation(
    sendMutation(ACT_KIND.TASKS_START, (start) =>
      start.agent === undefined ? undefined : SENTRY_SEND_SPAN.TASK_START,
    ),
  ).mutateAsync;
}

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

export interface NewTaskShown {
  readonly modelsRead: ModelsRead;
}

const NEW_TASK_UNSHOWN: NewTaskShown = {
  modelsRead: { state: MODELS_READ.UNREAD, generation: 0 },
};

export const NewTaskShownContext = createContext<NewTaskShown>(NEW_TASK_UNSHOWN);

export function useNewTaskShown(): NewTaskShown {
  return useContext(NewTaskShownContext);
}

export interface NewTask {
  workspaces: readonly Workspace[];
  workspaceId: string | undefined;
  repositoriesIn: (workspaceId: string | undefined) => RepositoryChooser;
  models: readonly CatalogModel[] | undefined;
  devices: readonly MacOffer[] | undefined;
  teammateMacs: readonly TeammateMac[] | undefined;
  modelsFailed: boolean;
  readModels: () => void;
}

export interface NewTaskDoors {
  readonly workspaceId: string | undefined;
  readonly agents: Pick<
    AgentsControl,
    "models" | "macs" | "teammateMacs" | "modelsFailed" | "readModels"
  >;
  readonly modelsRead: ModelsRead;
}

export interface NewTaskTab {
  readonly newTask: NewTask;
  readonly shown: NewTaskShown;
}

export function useNewTask(doors: NewTaskDoors): NewTaskTab {
  const { agents, modelsRead } = doors;

  const workspaces =
    useQuery({ ...appStateQuery, select: selectListedWorkspaces }).data ?? NO_WORKSPACES;

  const repositoriesIn = useRepositoriesIn();
  const macs = agents.macs;
  const devices = useMemo(() => (macs === undefined ? undefined : pickableMacs(macs)), [macs]);

  const newTask: NewTask = {
    workspaces,
    workspaceId: doors.workspaceId,
    repositoriesIn,
    models: agents.models,
    devices,
    teammateMacs: agents.teammateMacs,
    modelsFailed: agents.modelsFailed,
    readModels: agents.readModels,
  };

  const shown = useMemo((): NewTaskShown => ({ modelsRead }), [modelsRead]);

  return { newTask, shown };
}
