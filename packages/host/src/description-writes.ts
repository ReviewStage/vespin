import type { TaskCallResult } from "@repo/features";
import {
  applyDocumentEdit,
  type DescriptionEditAnswer,
  type DescriptionEditConflict,
  type DescriptionEditRequest,
} from "@repo/features/description-edit";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import type { Task } from "@repo/features/task-wire";
import {
  TASK_CALL_FAILURE,
  type TasksEditAnswer,
  type TasksRestoreAnswer,
  type tasksEditParamsSchema,
} from "@repo/features/tasks-view";
import {
  type FieldChange,
  type Refused,
  type WriteDeclaration,
  type Written,
  wholeChange,
} from "@repo/sync";
import { Effect } from "effect";
import {
  type DescriptionDraft,
  type DescriptionDrafts,
  DRAFT_SENT,
  type WaitingDraft,
} from "./description-drafts.js";
import { TASK_RECORD } from "./task-record-kept.js";

type EditParams = typeof tasksEditParamsSchema.Type;

type EditFailure =
  | typeof TASK_CALL_FAILURE.UNANSWERED
  | typeof TASK_CALL_FAILURE.NOT_FOUND
  | typeof WRITE_UNTAKEN.ALREADY_WRITTEN;

type EditWritten = Written<FieldChange<Task>, TasksEditAnswer> | Refused<TasksEditAnswer>;

type RestoreWritten = Written<FieldChange<Task>, TasksRestoreAnswer> | Refused<TasksRestoreAnswer>;

interface RestoreInput {
  readonly taskId: string;
  readonly seq: number;
  readonly body?: string;
}

export interface DescriptionWritesDependencies {
  readonly edit: (
    taskId: string,
    edit: DescriptionEditRequest,
    key: string | undefined,
  ) => Effect.Effect<TaskCallResult<DescriptionEditAnswer, EditFailure>>;
  readonly saved: (task: Task, txid: string | undefined) => Effect.Effect<void>;
  readonly drafts: Pick<DescriptionDrafts, "whileSending">;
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

export function waitingDraftOf({ taskId, edit }: EditParams): WaitingDraft {
  const { base, value } = edit.description;
  const draft = { id: taskId, draft: value, base };

  return edit.comments === undefined ? draft : { ...draft, anchors: edit.comments };
}

export function draftOf(
  taskId: string,
  edit: DescriptionEditRequest,
  conflict: DescriptionEditConflict,
): DescriptionDraft {
  const { current, by } = conflict;
  const draft = { ...waitingDraftOf({ taskId, edit }), current };

  return by === undefined ? draft : { ...draft, by };
}

function sentAs(written: TaskCallResult<DescriptionEditAnswer, EditFailure>) {
  if (written.ok) return "task" in written.answer ? DRAFT_SENT.SAVED : DRAFT_SENT.REFUSED;

  if (written.failure === WRITE_UNTAKEN.ALREADY_WRITTEN) return DRAFT_SENT.SAVED;

  return written.failure !== TASK_CALL_FAILURE.NOT_FOUND &&
    writeUntakenOf(written.cause) === WRITE_UNTAKEN.UNANSWERED
    ? DRAFT_SENT.UNANSWERED
    : DRAFT_SENT.REFUSED;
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
    send: ({ taskId, edit }, { key }) =>
      Effect.flatMap(
        dependencies.drafts.whileSending(
          waitingDraftOf({ taskId, edit }),
          dependencies.edit(taskId, edit, key),
          sentAs,
        ),
        (written): Effect.Effect<EditWritten> => {
          if (!written.ok && written.failure === WRITE_UNTAKEN.ALREADY_WRITTEN) {
            return alreadyWritten(taskId, SAVED);
          }

          if (!written.ok) {
            const { failure } = written;

            return Effect.succeed({
              refused: failure === TASK_CALL_FAILURE.NOT_FOUND ? { failure } : UNANSWERED,
            });
          }

          const { answer } = written;

          if ("conflict" in answer) {
            return Effect.succeed({ refused: { conflict: answer.conflict } });
          }

          if ("refused" in answer) return Effect.succeed({ refused: { failure: answer.refused } });

          return Effect.as(dependencies.saved(answer.task, answer.txid), {
            answer: SAVED,
            txid: answer.txid,
            taken: wholeChange(answer.task),
          });
        },
      ),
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
            return Effect.succeed({ refused: NOT_RESTORED });
          }

          return alreadyWritten(taskId, RESTORED);
        },
      ),
  };

  return { edited, restored };
}
