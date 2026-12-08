import type { TaskCallResult } from "@repo/features";
import {
  applyDocumentEdit,
  type DescriptionEditAnswer,
  type DescriptionEditConflict,
  type DescriptionEditRequest,
} from "@repo/features/description-edit";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { descriptionRevisionSeqSchema, type Task } from "@repo/features/task-wire";
import {
  TASK_CALL_FAILURE,
  type TasksEditAnswer,
  type TasksRestoreAnswer,
  tasksEditParamsSchema,
} from "@repo/features/tasks-view";
import {
  type FieldChange,
  type Refused,
  type WriteDeclaration,
  type Written,
  wholeChange,
} from "@repo/sync";
import { Effect, Schema } from "effect";
import type { DescriptionDraft } from "./description-drafts.js";
import { TASK_QUEUED_WRITE } from "./queued-writes.js";
import { TASK_RECORD } from "./task-record-kept.js";

type EditParams = typeof tasksEditParamsSchema.Type;

type EditFailure =
  | typeof TASK_CALL_FAILURE.UNANSWERED
  | typeof TASK_CALL_FAILURE.NOT_FOUND
  | typeof WRITE_UNTAKEN.ALREADY_WRITTEN;

type EditWritten = Written<FieldChange<Task>, TasksEditAnswer> | Refused<TasksEditAnswer>;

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
  readonly conflicted: (draft: DescriptionDraft) => Effect.Effect<boolean>;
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

function editsCoalesced(
  queued: EditParams,
  next: EditParams,
  { sent }: { readonly sent: boolean },
): EditParams | undefined {
  if (sent || queued.edit.comments !== undefined || next.edit.comments !== undefined) {
    return undefined;
  }

  const outcome = applyDocumentEdit(queued.edit.description.value, next.edit);

  if ("conflict" in outcome) return undefined;
  const { base } = queued.edit.description;

  return { ...queued, edit: { description: { base, value: outcome.applied }, exactBase: true } };
}

export function draftOf(
  taskId: string,
  edit: DescriptionEditRequest,
  conflict: DescriptionEditConflict,
): DescriptionDraft {
  const { base, value } = edit.description;
  const { current, by } = conflict;
  const draft = { id: taskId, draft: value, base, current };
  const anchored = edit.comments === undefined ? draft : { ...draft, anchors: edit.comments };

  return by === undefined ? anchored : { ...anchored, by };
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
              taken: wholeChange(task),
            }),
    );
  }

  const edited: WriteDeclaration<Task, FieldChange<Task>, EditParams, TasksEditAnswer> = {
    kind: TASK_RECORD,
    keys: ({ taskId }) => [taskId],
    change: ({ edit }) => editedBody(edit),
    send: ({ taskId, edit }, { key, waited }) =>
      Effect.flatMap(
        dependencies.edit(taskId, edit, key),
        (written): Effect.Effect<EditWritten> => {
          if (!written.ok && written.failure === WRITE_UNTAKEN.ALREADY_WRITTEN) {
            return alreadyWritten(taskId, SAVED);
          }

          if (!written.ok) return Effect.succeed(untakenEdit(written));
          const { answer } = written;

          if ("conflict" in answer) {
            const refused = { refused: { conflict: answer.conflict } };

            if (!waited) return Effect.succeed(refused);

            return Effect.map(
              dependencies.conflicted(draftOf(taskId, edit, answer.conflict)),
              (kept): EditWritten => (kept ? refused : { refused: UNANSWERED, unanswered: true }),
            );
          }

          if ("refused" in answer) return Effect.succeed({ refused: { failure: answer.refused } });

          return Effect.as(dependencies.saved(answer.task, answer.txid), {
            answer: SAVED,
            txid: answer.txid,
            taken: wholeChange(answer.task),
          });
        },
      ),
    queue: {
      name: TASK_QUEUED_WRITE.EDIT_DESCRIPTION,
      input: tasksEditParamsSchema,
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
              taken: wholeChange(task),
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
