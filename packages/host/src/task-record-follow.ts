import {
  TASK_RECORD_READ,
  type TaskRecordLiveAnswer,
  type TaskRecordLiveRows,
} from "@repo/features/task-record-live";
import type { DescriptionEdits } from "@repo/features/task-wire";
import { Effect } from "effect";
import {
  type FirstRead,
  followTakingRows,
  type LiveBroken,
  type LiveFailure,
  type TxWait,
} from "./live-follow.js";

export interface RecordedDescription {
  readonly savedAt: number;
  readonly body: string;
  readonly edits: DescriptionEdits;
}

export interface TaskRecordMove {
  readonly descriptionSavedAt: number | undefined;
  readonly described: RecordedDescription | undefined;
}

export interface TaskRecordFollowDependencies {
  readonly poll: (after: string | undefined) => Effect.Effect<TaskRecordLiveAnswer | LiveFailure>;
  readonly onTxWait?: (wait: TxWait | undefined) => void;
}

function describedOf(rows: TaskRecordLiveRows): RecordedDescription | undefined {
  const [row] = rows.description;

  if (row?.body === undefined || row.edits === undefined || row.edits === null) return undefined;

  return { savedAt: row.savedAt, body: row.body, edits: row.edits };
}

function descriptionMarkOf(rows: TaskRecordLiveRows): string {
  return JSON.stringify(
    rows.description.toSorted((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)),
  );
}

export function followTaskRecord(
  dependencies: TaskRecordFollowDependencies,
  first: FirstRead<TaskRecordLiveAnswer>,
  moved: (move: TaskRecordMove) => Effect.Effect<void>,
): Effect.Effect<void, LiveBroken> {
  let before: string | undefined;

  return followTakingRows(dependencies, first, TASK_RECORD_READ.rows, (rows) =>
    Effect.suspend(() => {
      const mark = descriptionMarkOf(rows);

      if (mark === before) return Effect.void;
      before = mark;

      return moved({
        descriptionSavedAt: rows.description[0]?.savedAt,
        described: describedOf(rows),
      });
    }),
  );
}
