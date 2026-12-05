import { STATUS_TONE, type StatusTone } from "./status-tone.js";
import {
  TASK_CREATE_RELATION_KIND,
  TASK_PRIORITY,
  TASK_RELATION_KIND,
  TASK_STATUS,
  type TaskCreateRelationKind,
  type TaskPriority,
  type TaskRelationKind,
  type TaskStatus,
} from "./task-wire.js";

export const TASK_STATUS_WORDS = {
  [TASK_STATUS.BACKLOG]: "Backlog",
  [TASK_STATUS.TODO]: "Todo",
  [TASK_STATUS.IN_PROGRESS]: "In progress",
  [TASK_STATUS.DONE]: "Done",
  [TASK_STATUS.CANCELED]: "Canceled",
} as const satisfies Record<TaskStatus, string>;

export const TASK_STATUS_TONE = {
  [TASK_STATUS.BACKLOG]: STATUS_TONE.NEUTRAL,
  [TASK_STATUS.TODO]: STATUS_TONE.NEUTRAL,
  [TASK_STATUS.IN_PROGRESS]: STATUS_TONE.WORKING,
  [TASK_STATUS.DONE]: STATUS_TONE.COMPLETE,
  [TASK_STATUS.CANCELED]: STATUS_TONE.NEUTRAL,
} as const satisfies Record<TaskStatus, StatusTone>;

export const TASK_PRIORITY_WORDS = {
  [TASK_PRIORITY.NONE]: "No priority",
  [TASK_PRIORITY.URGENT]: "Urgent",
  [TASK_PRIORITY.HIGH]: "High",
  [TASK_PRIORITY.MEDIUM]: "Medium",
  [TASK_PRIORITY.LOW]: "Low",
} as const satisfies Record<TaskPriority, string>;

export const NO_ASSIGNEE_WORDS = "No assignee";

export const MANAGER_WORDS = "Manager";

export const NO_MANAGER_WORDS = "No Manager";

export const TASK_RELATION_WORDS = {
  [TASK_RELATION_KIND.SUB_TASK]: "Sub-task",
  [TASK_RELATION_KIND.PARENT]: "Parent",
  [TASK_RELATION_KIND.BLOCKED_BY]: "Blocked by",
  [TASK_RELATION_KIND.BLOCKS]: "Blocks",
} as const satisfies Record<TaskRelationKind, string>;

export const TASK_CREATE_RELATION_WORDS = {
  [TASK_CREATE_RELATION_KIND.SUB_TASK_OF]: "Sub-task of",
  [TASK_CREATE_RELATION_KIND.PARENT_OF]: "Parent of",
  [TASK_CREATE_RELATION_KIND.BLOCKED_BY]: "Blocked by",
  [TASK_CREATE_RELATION_KIND.BLOCKS]: "Blocks",
} as const satisfies Record<TaskCreateRelationKind, string>;
