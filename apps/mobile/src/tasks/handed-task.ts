/**
 * handed-task.ts -- the task row a page hands the sheet it opens over that task, so the sheet draws it on its first frame while its own read of the kept rows is still on its way.
 *
 * A sheet reads its task by id (`useTaskRow`), a live query over the
 * phone's kept rows that answers a few frames after the sheet mounts, so a
 * sheet that drew only what that read held said Task not found, or drew
 * nothing, until it did. The page that opens a sheet already draws the task,
 * so it hands its row over as it opens it (`handTask`), and the sheet draws
 * that row until its own read holds one, as Slack draws a channel from the
 * row the reader tapped. Note that the read's row always wins once it
 * stands, so a handed row is never drawn over newer rows. One row is held at
 * a time, the last handed, since one sheet opens at a time.
 */

import type { TaskSummary } from "@repo/features/task-wire";
import { useState } from "react";

/** The row the last door handed over, as it drew it then; none before any door handed one. */
let handed: TaskSummary | undefined;

/** Hands `task` as the page drew it to the sheet a door opens over it next. */
export function handTask(task: TaskSummary): void {
  handed = task;
}

/**
 * The row handed for the task `taskId` names, as it stood when the sheet
 * opened; none where the door that opened the sheet handed none, or handed
 * another task's. Note that it is read once, as the sheet mounts, so a later
 * door's hand never moves a sheet already open.
 */
export function useHandedTask(taskId: string | undefined): TaskSummary | undefined {
  const [held] = useState(() =>
    taskId !== undefined && handed?.id === taskId ? handed : undefined,
  );

  return held;
}
