import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { FAILURE_SURFACE, type FailureSurface } from "@repo/features/shown-failure";
import { relationRefusedNote } from "@repo/features/task-relation-model";
import {
  TASK_BLOCK_CHANGE,
  TASK_BLOCK_RELATION,
  type TaskBlockRelation,
  type TaskBlockRequest,
  type TaskRelationChangeRequest,
} from "@repo/features/task-wire";
import { repositoryChangeFailureNote } from "@repo/features/tasks-model";
import {
  TASK_CALL_FAILURE,
  type TasksBlockAnswer,
  type TasksChangeRelationAnswer,
  type TasksSetParentAnswer,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { STATUS_TONE, UnlinkIcon } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { type Unreached, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { useToast } from "../toast.js";
import { drawnTask, heldTask, pressWrite, type TaskRows, type UndoWrite } from "../undo-stack.js";
import {
  appStateIn,
  appStateQuery,
  selectFixtureStaged,
  selectListedTasks,
} from "../use-app-state.js";
import { useTaskRowDoors } from "./task-row-doors.js";

const PARENT_REMOVED_NOTE = "Parent removed";

const BLOCK_REMOVED_NOTE = "Relation removed";

const taskUnreached = unreachedAs(TASK_CALL_FAILURE.UNANSWERED);

type RelationAnswer =
  | TasksBlockAnswer
  | TasksSetParentAnswer
  | TasksChangeRelationAnswer
  | Unreached<typeof TASK_CALL_FAILURE.UNANSWERED>;

function relationAsked<Answer extends RelationAnswer>(
  asked: Promise<Answer>,
): Promise<Answer | Unreached<typeof TASK_CALL_FAILURE.UNANSWERED>> {
  return asked.catch(taskUnreached);
}

function relationRefused(answer: RelationAnswer): string | undefined {
  return "failure" in answer ? relationRefusedNote(answer.failure) : undefined;
}

interface BlockRemoved {
  readonly taskId: string;
  readonly relation: TaskBlockRelation;
  readonly otherId: string;
}

interface ParentRemoved {
  readonly taskId: string;
  readonly parentTaskId: string;
}

function blockStands(rows: TaskRows, { taskId, relation, otherId }: BlockRemoved) {
  const task = heldTask(rows, taskId);

  if (task === undefined) return undefined;
  const side = relation === TASK_BLOCK_RELATION.BLOCKED_BY ? task.blockedBy : task.blocks;

  return side?.includes(otherId) ?? false;
}

const RELATION_WRITE = {
  BLOCK_REMOVAL: {
    words: BLOCK_REMOVED_NOTE,
    glyph: UnlinkIcon,
    unmasked: () => true,
    kind: ACT_KIND.TASKS_BLOCK,
    read: (_rows, removed) => removed,
    act: (send, { taskId, relation, otherId }) =>
      relationAsked(
        send({ taskId, block: { change: TASK_BLOCK_CHANGE.REMOVE, relation, taskId: otherId } }),
      ),
    undo: (send, { taskId, relation, otherId }) =>
      relationAsked(
        send({ taskId, block: { change: TASK_BLOCK_CHANGE.ADD, relation, taskId: otherId } }),
      ),
    holds: (rows, removed) => blockStands(rows, removed) === false,
    undone: (rows, removed) => blockStands(rows, removed) === true,
    refused: relationRefused,
    surface: FAILURE_SURFACE.TASK_BLOCK,
    about: ({ taskId }) => ({ taskId }),
  } satisfies UndoWrite<
    TaskRows,
    BlockRemoved,
    BlockRemoved,
    typeof ACT_KIND.TASKS_BLOCK,
    RelationAnswer
  >,
  PARENT_REMOVAL: {
    words: PARENT_REMOVED_NOTE,
    glyph: UnlinkIcon,
    unmasked: () => true,
    kind: ACT_KIND.TASKS_SET_PARENT,
    read: (rows, { taskId }) => {
      const parentTaskId =
        drawnTask(rows, taskId)?.parentTaskId ?? heldTask(rows, taskId)?.parentTaskId;

      return parentTaskId === undefined ? undefined : { taskId, parentTaskId };
    },
    act: (send, { taskId }) => relationAsked(send({ taskId, parentTaskId: null })),
    undo: (send, { taskId, parentTaskId }) => relationAsked(send({ taskId, parentTaskId })),
    holds: (rows, { taskId }) => {
      const task = drawnTask(rows, taskId);

      return task !== undefined && task.parentTaskId === undefined;
    },
    undone: (rows, { taskId, parentTaskId }) =>
      drawnTask(rows, taskId)?.parentTaskId === parentTaskId,
    refused: relationRefused,
    surface: FAILURE_SURFACE.TASK_PARENT,
    about: ({ taskId }) => ({ taskId }),
  } satisfies UndoWrite<
    TaskRows,
    { readonly taskId: string },
    ParentRemoved,
    typeof ACT_KIND.TASKS_SET_PARENT,
    RelationAnswer
  >,
} as const;

export interface TaskRelationWrites {
  readonly onSetRepository: (
    taskId: string,
    repository: string | null,
  ) => Promise<string | undefined>;
  readonly onSetTaskBlock: (taskId: string, block: TaskBlockRequest) => void;
  readonly onSetTaskParent: (taskId: string, parentTaskId: string | null) => void;
  readonly onRemoveTaskParent: (taskId: string) => void;
  readonly onRemoveTaskBlock: (
    taskId: string,
    relation: TaskBlockRelation,
    otherId: string,
  ) => void;
  readonly onChangeTaskRelation: (taskId: string, relation: TaskRelationChangeRequest) => void;
}

export function useTaskRelationWrites(): TaskRelationWrites {
  const staged = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;

  const { mutateAsync: sendTaskRepository } = useMutation(
    actMutation(ACT_KIND.TASKS_SET_REPOSITORY),
  );

  const blockDoors = useTaskRowDoors(ACT_KIND.TASKS_BLOCK);
  const parentDoors = useTaskRowDoors(ACT_KIND.TASKS_SET_PARENT);
  const { mutateAsync: sendRelation } = useMutation(actMutation(ACT_KIND.TASKS_CHANGE_RELATION));
  const toast = useToast();
  const { send: sendBlock } = blockDoors;
  const { send: sendParent } = parentDoors;

  const askRelation = (
    surface: FailureSurface,
    taskId: string,
    asked: () => Promise<RelationAnswer>,
  ) => {
    if (staged) return;
    void relationAsked(asked()).then((answer) => {
      const words = relationRefused(answer);

      if (words === undefined) return;
      toast({
        replayUnmasked: true,
        words,
        tone: STATUS_TONE.DANGER,
        failure: { surface, cause: answer, about: { taskId } },
      });
    });
  };

  return {
    onSetRepository: (taskId, repository) => {
      if (staged) return Promise.resolve(undefined);

      return sendTaskRepository({ taskId, repository }).then(
        (answer) => ("failure" in answer ? repositoryChangeFailureNote(answer.failure) : undefined),
        (refused: Error) => refused.message,
      );
    },
    onSetTaskBlock: (taskId, block) =>
      askRelation(FAILURE_SURFACE.TASK_BLOCK, taskId, () => sendBlock({ taskId, block })),
    onSetTaskParent: (taskId, parentTaskId) =>
      askRelation(FAILURE_SURFACE.TASK_PARENT, taskId, () => sendParent({ taskId, parentTaskId })),
    onChangeTaskRelation: (taskId, relation) =>
      askRelation(FAILURE_SURFACE.TASK_RELATION, taskId, () => sendRelation({ taskId, relation })),
    onRemoveTaskBlock: (taskId, relation, otherId) => {
      if (staged) return;
      void pressWrite(RELATION_WRITE.BLOCK_REMOVAL, blockDoors, { taskId, relation, otherId });
    },
    onRemoveTaskParent: (taskId) => {
      if (staged) return;
      void pressWrite(RELATION_WRITE.PARENT_REMOVAL, parentDoors, { taskId });
    },
  };
}

export function useTaskWorkspaceOf(): (taskId: string) => string | undefined {
  const queryClient = useQueryClient();
  const collections = useTaskListCollections();

  return useCallback(
    (taskId: string) => {
      const state = appStateIn(queryClient);
      const held = state?.[LIVE_READ.HELD_TASK];
      const open = state === undefined ? undefined : selectListedTasks(state).activeTaskId;

      return (
        collections.tasks.get(taskId)?.workspaceId ??
        (open === taskId ? heldTask({ held }, taskId)?.workspaceId : undefined)
      );
    },
    [queryClient, collections],
  );
}

export function useOpenWorkspaceGitHub(
  onOpenSettings: (link: SettingsLink) => void,
): (taskId: string) => void {
  const workspaceOf = useTaskWorkspaceOf();

  return useCallback(
    (taskId: string) => {
      const workspaceId = workspaceOf(taskId);

      onOpenSettings({
        page: SETTINGS_VIEW.WORKSPACE,
        sub: INTEGRATION_PROVIDER.GITHUB,
        ...(workspaceId === undefined ? undefined : { workspaceId }),
      });
    },
    [workspaceOf, onOpenSettings],
  );
}
