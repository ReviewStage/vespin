import type { TaskCallResult } from "@repo/features";
import {
  applyDocumentEdit,
  type DescriptionEditAnswer,
  type DescriptionEditRequest,
} from "@repo/features/description-edit";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import type { Task } from "@repo/features/task-wire";
import {
  TASK_CALL_FAILURE,
  type TasksEditAnswer,
  tasksEditParamsSchema,
} from "@repo/features/tasks-view";
import type { FieldChange, Refused, WriteDeclaration, Written } from "@repo/sync";
import { Effect } from "effect";
import { TASK_QUEUED_WRITE } from "./queued-writes.js";
import { TASK_RECORD } from "./task-record-kept.js";

type EditParams = typeof tasksEditParamsSchema.Type;

type EditFailure =
  | typeof TASK_CALL_FAILURE.UNANSWERED
  | typeof TASK_CALL_FAILURE.NOT_FOUND
  | typeof WRITE_UNTAKEN.ALREADY_WRITTEN;

type EditWritten = Written<FieldChange<Task>, TasksEditAnswer> | Refused<TasksEditAnswer>;

export interface DescriptionWritesDependencies {
  readonly edit: (
    taskId: string,
    edit: DescriptionEditRequest,
    key: string | undefined,
  ) => Effect.Effect<TaskCallResult<DescriptionEditAnswer, EditFailure>>;
  readonly saved: (task: Task, txid: string | undefined) => Effect.Effect<void>;
  readonly reread: (taskId: string) => Effect.Effect<Task | undefined>;
}

const SAVED = { saved: true } as const;
const UNANSWERED = { failure: TASK_CALL_FAILURE.UNANSWERED } as const;

function editedBody(edit: DescriptionEditRequest): FieldChange<Task> {
  return (task) => {
    if (task.description.body === edit.description.value) return {};
    const outcome = applyDocumentEdit(task.description.body, edit);

    return "applied" in outcome
      ? { description: { ...task.description, body: outcome.applied } }
      : {};
  };
}

function untakenEdit(
  failed: Exclude<TaskCallResult<DescriptionEditAnswer, EditFailure>, { readonly ok: true }>,
): EditWritten {
  if (failed.failure === TASK_CALL_FAILURE.NOT_FOUND)
    return { refused: { failure: failed.failure } };

  return writeUntakenOf(failed.cause) === WRITE_UNTAKEN.UNANSWERED
    ? { refused: UNANSWERED, unanswered: true }
    : { refused: UNANSWERED };
}

export function descriptionWrites(dependencies: DescriptionWritesDependencies) {
  const edited: WriteDeclaration<Task, FieldChange<Task>, EditParams, TasksEditAnswer> = {
    kind: TASK_RECORD,
    keys: ({ taskId }) => [taskId],
    change: ({ edit }) => editedBody(edit),
    send: ({ taskId, edit }, { key }) =>
      Effect.flatMap(
        dependencies.edit(taskId, edit, key),
        (written): Effect.Effect<EditWritten> => {
          if (!written.ok && written.failure === WRITE_UNTAKEN.ALREADY_WRITTEN) {
            return Effect.flatMap(
              dependencies.reread(taskId),
              (task): Effect.Effect<EditWritten> =>
                task === undefined
                  ? Effect.succeed({ answer: SAVED, txid: undefined, settled: true })
                  : Effect.as(dependencies.saved(task, undefined), {
                      answer: SAVED,
                      txid: undefined,
                      taken: () => task,
                    }),
            );
          }

          if (!written.ok) return Effect.succeed(untakenEdit(written));
          const { answer } = written;

          if ("conflict" in answer)
            return Effect.succeed({ refused: { conflict: answer.conflict } });

          if ("refused" in answer) return Effect.succeed({ refused: { failure: answer.refused } });

          return Effect.as(dependencies.saved(answer.task, answer.txid), {
            answer: SAVED,
            txid: answer.txid,
            taken: () => answer.task,
          });
        },
      ),
    queue: {
      name: TASK_QUEUED_WRITE.EDIT_DESCRIPTION,
      input: tasksEditParamsSchema,
      queued: () => UNANSWERED,
      holds: () => true,
    },
  };

  return { edited };
}
