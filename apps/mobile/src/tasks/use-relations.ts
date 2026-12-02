import { relationRefusedNote } from "@repo/features/task-relation-model";
import {
  TASK_BLOCK_CHANGE,
  TASK_RELATION_KIND,
  type TaskBlockRequest,
  type TaskRelationKind,
} from "@repo/features/task-wire";
import {
  TASK_CALL_FAILURE,
  type TasksBlockAnswer,
  type TasksChangeRelationAnswer,
  type TasksSetParentAnswer,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ } from "@repo/ui-native";
import { useMemo } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

type RelationAnswer = TasksBlockAnswer | TasksSetParentAnswer | TasksChangeRelationAnswer;

function refusedNote(answer: RelationAnswer): string | undefined {
  return "failure" in answer ? relationRefusedNote(answer.failure) : undefined;
}

function parentChild(kind: TaskRelationKind, taskId: string, otherId: string): readonly string[] {
  if (kind === TASK_RELATION_KIND.PARENT) return [taskId];

  return kind === TASK_RELATION_KIND.SUB_TASK ? [otherId] : [];
}

export interface TaskRelationWrites {
  readonly relate: (taskId: string, kind: TaskRelationKind, otherId: string) => void;
  readonly change: (
    taskId: string,
    otherId: string,
    from: TaskRelationKind,
    to: TaskRelationKind,
  ) => void;
  readonly remove: (taskId: string, kind: TaskRelationKind, otherId: string) => void;
  readonly removeParent: (taskId: string) => void;
}

export function useTaskRelationWrites(): TaskRelationWrites {
  const acts = useHostActs();
  const write = useWrite();

  return useMemo(() => {
    const saying = {
      refused: refusedNote,
      retry: (answer: RelationAnswer) =>
        "failure" in answer && answer.failure === TASK_CALL_FAILURE.UNANSWERED,
      went: BUZZ.SUCCESS,
    };

    const block = (taskId: string, request: TaskBlockRequest) => {
      void write(() => acts[ACT_KIND.TASKS_BLOCK]({ taskId, block: request }), saying);
    };

    const parent = (taskId: string, parentTaskId: string | null) => {
      void write(() => acts[ACT_KIND.TASKS_SET_PARENT]({ taskId, parentTaskId }), {
        ...saying,
        subject: { kind: WRITE_SUBJECT.TASK_PARENT, id: taskId },
      });
    };

    const sendRelation = (
      change: TaskBlockRequest["change"],
      taskId: string,
      kind: TaskRelationKind,
      otherId: string,
    ) => {
      const adding = change === TASK_BLOCK_CHANGE.ADD;

      switch (kind) {
        case TASK_RELATION_KIND.BLOCKED_BY:
        case TASK_RELATION_KIND.BLOCKS:
          block(taskId, { change, relation: kind, taskId: otherId });

          return;
        case TASK_RELATION_KIND.SUB_TASK:
          parent(otherId, adding ? taskId : null);

          return;
        case TASK_RELATION_KIND.PARENT:
          parent(taskId, adding ? otherId : null);

          return;
      }
    };

    return {
      relate: (taskId, kind, otherId) => sendRelation(TASK_BLOCK_CHANGE.ADD, taskId, kind, otherId),
      change: (taskId, otherId, from, to) => {
        if (from === to) return;
        const children = [from, to].flatMap((kind) => parentChild(kind, taskId, otherId));
        void write(
          () =>
            acts[ACT_KIND.TASKS_CHANGE_RELATION]({
              taskId,
              relation: { taskId: otherId, from, to },
            }),
          {
            ...saying,
            subject: [...new Set(children)].map((id) => ({ kind: WRITE_SUBJECT.TASK_PARENT, id })),
          },
        );
      },
      remove: (taskId, kind, otherId) =>
        sendRelation(TASK_BLOCK_CHANGE.REMOVE, taskId, kind, otherId),
      removeParent: (taskId) => parent(taskId, null),
    };
  }, [acts, write]);
}
