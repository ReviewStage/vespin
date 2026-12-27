import { TASK_PRIORITY_WORDS, TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import { TASK_PRIORITY_ORDER, TASK_STATUS_ORDER } from "@repo/features/task-wire";
import type { MenuRow } from "@repo/ui";
import { TaskStatusGlyph } from "../entities/entity-glyph.js";
import { TaskPriorityMark } from "../entities/task-marks.js";

export const STATUS_ROWS: readonly MenuRow[] = TASK_STATUS_ORDER.map((status) => ({
  id: status,
  label: TASK_STATUS_WORDS[status],
  icon: <TaskStatusGlyph status={status} />,
}));

export const PRIORITY_ROWS: readonly MenuRow[] = TASK_PRIORITY_ORDER.map((priority) => ({
  id: priority,
  label: TASK_PRIORITY_WORDS[priority],
  icon: <TaskPriorityMark priority={priority} />,
}));
