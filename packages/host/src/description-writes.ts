import type { TaskCallResult } from "@repo/features";
import {
  applyDocumentEdit,
  type DescriptionEditAnswer,
  type DescriptionEditRequest,
  descriptionEditRequestSchema,
} from "@repo/features/description-edit";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { descriptionRevisionSeqSchema, type Task } from "@repo/features/task-wire";
import {
  TASK_CALL_FAILURE,
  type TasksEditAnswer,
  type TasksRestoreAnswer,
  tasksEditParamsSchema,
} from "@repo/features/tasks-view";
import type { FieldChange, Refused, WriteDeclaration, Written } from "@repo/sync";
import { Effect, Schema } from "effect";
import { callKey, TASK_QUEUED_WRITE } from "./queued-writes.js";
import { TASK_RECORD } from "./task-record-kept.js";

const editQueuedSchema = Schema.Struct({
  ...tasksEditParamsSchema.fields,
  since: Schema.optionalKey(descriptionEditRequestSchema),
});

type EditQueued = typeof editQueuedSchema.Type;

type EditFailure =
  | typeof TASK_CALL_FAILURE.UNANSWERED
  | typeof TASK_CALL_FAILURE.NOT_FOUND
  | typeof WRITE_UNTAKEN.ALREADY_WRITTEN;

type EditWritten = Written<FieldChange<Task>, TasksEditAnswer> | Refused<TasksEditAnswer>;

type EditHeard =
  | { readonly took: Task | undefined; readonly txid: string | undefined }
  | { readonly refused: Refused<TasksEditAnswer> };

type RestoreWritten = Written<FieldChange<Task>, TasksRestoreAnswer> | Refused<TasksRestoreAnswer>;

const restoreInputSchema = Schema.Struct({
  taskId: Schema.NonEmptyString,
  seq: descriptionRevisionSeqSchema,
  body: Schema.optionalKey(Schema.String),
});

type RestoreInput = typeof restoreInputSchema.Type;

export interface DescriptionWritesDependencies {
  readonly edit: (
    taskId: string,
    edit: DescriptionEditRequest,
    key: string | undefined,
  ) => Effect.Effect<TaskCallResult<DescriptionEditAnswer, EditFailure>>;
  readonly saved: (task: Task, txid: string | undefined) => Effect.Effect<void>;
  readonly reread: (taskId: string) => Effect.Effect<Task | undefined>;
  readonly restore: (
    taskId: string,
    seq: number,
    key: string | undefined,
  ) => Effect.Effect<
    TaskCallResult<{ readonly task: Task; readonly txid: string | undefined }, EditFailure>
  >;
  readonly restored: (
    task: Task,
    txid: string | undefined,
    seq: number,
  ) => Effect.Effect<TasksRestoreAnswer>;
}

const SAVED = { saved: true } as const;
const UNANSWERED = { failure: TASK_CALL_FAILURE.UNANSWERED } as const;
const NOT_RESTORED = { restored: false } as const;
const RESTORED = { restored: true } as const;

function editedBody(edit: DescriptionEditRequest): FieldChange<Task> {
  return (task) => {
    if (task.description.body === edit.description.value) return {};
    const outcome = applyDocumentEdit(task.description.body, edit);

    return "applied" in outcome
      ? { description: { ...task.description, body: outcome.applied } }
      : {};
  };
}

function editsCoalesced(queued: EditQueued, next: EditQueued): EditQueued {
  const sent = queued.edit.description.value;
  const latest = queued.since?.description.value ?? sent;
  const outcome = applyDocumentEdit(latest, next.edit);
  const value = "applied" in outcome ? outcome.applied : next.edit.description.value;
  const { since: _since, ...first } = queued;

  if (value === sent) return first;
  const { comments } = next.edit;
  const description = { base: sent, value };

  return { ...first, since: comments === undefined ? { description } : { description, comments } };
}

function untakenEdit(
  failed: Exclude<TaskCallResult<DescriptionEditAnswer, EditFailure>, { readonly ok: true }>,
): Refused<TasksEditAnswer> {
  if (failed.failure === TASK_CALL_FAILURE.NOT_FOUND)
    return { refused: { failure: failed.failure } };

  return writeUntakenOf(failed.cause) === WRITE_UNTAKEN.UNANSWERED
    ? { refused: UNANSWERED, unanswered: true }
    : { refused: UNANSWERED };
}

export function descriptionWrites(dependencies: DescriptionWritesDependencies) {
  function alreadyWritten<Answer>(
    taskId: string,
    answer: Answer,
  ): Effect.Effect<Written<FieldChange<Task>, Answer>> {
    return Effect.flatMap(
      dependencies.reread(taskId),
      (task): Effect.Effect<Written<FieldChange<Task>, Answer>> =>
        task === undefined
          ? Effect.succeed({ answer, txid: undefined, settled: true })
          : Effect.as(dependencies.saved(task, undefined), {
              answer,
              txid: undefined,
              taken: () => task,
            }),
    );
  }

  function editSent(
    taskId: string,
    edit: DescriptionEditRequest,
    key: string | undefined,
  ): Effect.Effect<EditHeard> {
    return Effect.flatMap(
      dependencies.edit(taskId, edit, key),
      (written): Effect.Effect<EditHeard> => {
        if (!written.ok && written.failure === WRITE_UNTAKEN.ALREADY_WRITTEN) {
          return Effect.map(dependencies.reread(taskId), (took) => ({ took, txid: undefined }));
        }

        if (!written.ok) return Effect.succeed({ refused: untakenEdit(written) });
        const { answer } = written;

        if ("conflict" in answer) {
          return Effect.succeed({ refused: { refused: { conflict: answer.conflict } } });
        }

        if ("refused" in answer) {
          return Effect.succeed({ refused: { refused: { failure: answer.refused } } });
        }

        return Effect.succeed({ took: answer.task, txid: answer.txid });
      },
    );
  }

  function editKept(heard: EditHeard): Effect.Effect<EditWritten> {
    if ("refused" in heard) return Effect.succeed(heard.refused);
    const { took, txid } = heard;

    if (took === undefined) return Effect.succeed({ answer: SAVED, txid, settled: true });

    return Effect.as(dependencies.saved(took, txid), { answer: SAVED, txid, taken: () => took });
  }

  function remainderSent(
    taskId: string,
    since: DescriptionEditRequest,
    key: string | undefined,
    heard: EditHeard,
  ): Effect.Effect<EditWritten> {
    if ("refused" in heard) return Effect.succeed(heard.refused);
    const body = heard.took?.description.body;

    if (body === undefined) return Effect.succeed({ refused: UNANSWERED, unanswered: true });

    if (body === since.description.value) return editKept(heard);

    if (body !== since.description.base) {
      return Effect.succeed({ refused: { conflict: { current: body } } });
    }

    return Effect.flatMap(editSent(taskId, since, callKey(key, 1)), editKept);
  }

  const edited: WriteDeclaration<Task, FieldChange<Task>, EditQueued, TasksEditAnswer> = {
    kind: TASK_RECORD,
    keys: ({ taskId }) => [taskId],
    change: ({ edit, since }) =>
      editedBody(
        since === undefined
          ? edit
          : {
              ...since,
              description: { base: edit.description.base, value: since.description.value },
            },
      ),
    send: ({ taskId, edit, since }, { key }) =>
      Effect.flatMap(editSent(taskId, edit, key), (heard) =>
        since === undefined ? editKept(heard) : remainderSent(taskId, since, key, heard),
      ),
    queue: {
      name: TASK_QUEUED_WRITE.EDIT_DESCRIPTION,
      input: editQueuedSchema,
      queued: () => UNANSWERED,
      holds: () => true,
      coalesced: editsCoalesced,
    },
  };

  const restored: WriteDeclaration<Task, FieldChange<Task>, RestoreInput, TasksRestoreAnswer> = {
    kind: TASK_RECORD,
    keys: ({ taskId }) => [taskId],
    change:
      ({ body }) =>
      (task) =>
        body === undefined || task.description.body === body
          ? {}
          : { description: { ...task.description, body } },
    send: ({ taskId, seq }, { key }) =>
      Effect.flatMap(
        dependencies.restore(taskId, seq, key),
        (written): Effect.Effect<RestoreWritten> => {
          if (written.ok) {
            const { task, txid } = written.answer;

            return Effect.map(dependencies.restored(task, txid, seq), (answer) => ({
              answer,
              txid,
              taken: () => task,
            }));
          }

          if (written.failure !== WRITE_UNTAKEN.ALREADY_WRITTEN) {
            return Effect.succeed(
              written.failure !== TASK_CALL_FAILURE.NOT_FOUND &&
                writeUntakenOf(written.cause) === WRITE_UNTAKEN.UNANSWERED
                ? { refused: NOT_RESTORED, unanswered: true }
                : { refused: NOT_RESTORED },
            );
          }

          return alreadyWritten(taskId, RESTORED);
        },
      ),
    queue: {
      name: TASK_QUEUED_WRITE.RESTORE_DESCRIPTION,
      input: restoreInputSchema,
      queued: () => NOT_RESTORED,
      holds: () => true,
    },
  };

  return { edited, restored };
}
