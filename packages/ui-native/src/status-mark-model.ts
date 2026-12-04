import {
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskPriority,
  type TaskStatus,
} from "@repo/features/task-wire";
import { GLYPH, type Glyph, type MarkLayer } from "./glyph.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import { TASK_PRIORITY_UNLIT_OPACITY } from "./tokens/task-status-symbols.js";

export const STATUS_MARK_SYMBOL = {
  [TASK_STATUS.BACKLOG]: GLYPH.STATUS_BACKLOG,
  [TASK_STATUS.TODO]: GLYPH.STATUS_TODO,
  [TASK_STATUS.IN_PROGRESS]: GLYPH.STATUS_IN_PROGRESS,
  [TASK_STATUS.DONE]: GLYPH.STATUS_DONE,
  [TASK_STATUS.CANCELED]: GLYPH.STATUS_CANCELED,
} as const satisfies Record<TaskStatus, Glyph>;

export const PRIORITY_MARK_SYMBOL = {
  [TASK_PRIORITY.NONE]: GLYPH.PRIORITY_NONE,
  [TASK_PRIORITY.URGENT]: GLYPH.PRIORITY_URGENT,
  [TASK_PRIORITY.HIGH]: GLYPH.PRIORITY_HIGH,
  [TASK_PRIORITY.MEDIUM]: GLYPH.PRIORITY_MEDIUM,
  [TASK_PRIORITY.LOW]: GLYPH.PRIORITY_LOW,
} as const satisfies Record<TaskPriority, Glyph>;

const PRIORITY_MARK_BARRED: ReadonlySet<TaskPriority> = new Set([
  TASK_PRIORITY.HIGH,
  TASK_PRIORITY.MEDIUM,
  TASK_PRIORITY.LOW,
]);

export function priorityMarkUnder(priority: TaskPriority): MarkLayer | undefined {
  return PRIORITY_MARK_BARRED.has(priority)
    ? { glyph: GLYPH.PRIORITY_BARS, opacity: TASK_PRIORITY_UNLIT_OPACITY }
    : undefined;
}

export const PRIORITY_MARK_TONE = {
  [TASK_PRIORITY.NONE]: STATUS_TONE.NEUTRAL,
  [TASK_PRIORITY.URGENT]: STATUS_TONE.ATTENTION,
  [TASK_PRIORITY.HIGH]: STATUS_TONE.NEUTRAL,
  [TASK_PRIORITY.MEDIUM]: STATUS_TONE.NEUTRAL,
  [TASK_PRIORITY.LOW]: STATUS_TONE.NEUTRAL,
} as const satisfies Record<TaskPriority, StatusTone>;
