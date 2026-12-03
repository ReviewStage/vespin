import {
  TASK_MARK_ELEMENT,
  TASK_MARK_LAYER,
  TASK_MARK_ROLE,
  TASK_PRIORITY_MARK,
  TASK_STATUS_MARK,
} from "@repo/brand/task-status-marks";
import { TASK_STATUS_TONE } from "@repo/features/task-standing-words";
import {
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskPriority,
  type TaskStatus,
} from "@repo/features/task-wire";
import React from "react";
import type { StatusTone } from "../status-tone.js";

void React;

const STATUS_MARK = {
  [TASK_STATUS.BACKLOG]: TASK_STATUS_MARK.BACKLOG,
  [TASK_STATUS.TODO]: TASK_STATUS_MARK.TODO,
  [TASK_STATUS.IN_PROGRESS]: TASK_STATUS_MARK.IN_PROGRESS,
  [TASK_STATUS.DONE]: TASK_STATUS_MARK.DONE,
  [TASK_STATUS.CANCELED]: TASK_STATUS_MARK.CANCELED,
} as const satisfies Record<TaskStatus, (typeof TASK_STATUS_MARK)[keyof typeof TASK_STATUS_MARK]>;

type StatusPart = (typeof STATUS_MARK)[TaskStatus][number];

const PART_CLASS = {
  [TASK_MARK_ROLE.LINE]: "ui-task-mark-line",
  [TASK_MARK_ROLE.FILL]: "ui-task-mark-fill",
  [TASK_MARK_ROLE.CUT]: "ui-task-mark-cut",
} as const;

function statusPart(part: StatusPart, index: number): React.JSX.Element {
  const className = PART_CLASS[part.role];

  if (part.element === TASK_MARK_ELEMENT.PATH)
    return <path key={index} className={className} d={part.d} />;

  return (
    <circle
      key={index}
      className={className}
      cx={part.cx}
      cy={part.cy}
      r={part.r}
      strokeDasharray={"dash" in part ? part.dash.join(" ") : undefined}
    />
  );
}

export function TaskStatusMark({ status }: { status: TaskStatus }): React.JSX.Element {
  const tone: StatusTone = TASK_STATUS_TONE[status];

  return (
    <svg
      className="ui-task-mark ui-task-status-mark"
      data-status={status}
      data-tone={tone}
      viewBox="0 0 14 14"
      aria-hidden="true"
    >
      {STATUS_MARK[status].map(statusPart)}
    </svg>
  );
}

const PRIORITY_MARK = {
  [TASK_PRIORITY.NONE]: TASK_PRIORITY_MARK.NONE,
  [TASK_PRIORITY.URGENT]: TASK_PRIORITY_MARK.URGENT,
  [TASK_PRIORITY.HIGH]: TASK_PRIORITY_MARK.HIGH,
  [TASK_PRIORITY.MEDIUM]: TASK_PRIORITY_MARK.MEDIUM,
  [TASK_PRIORITY.LOW]: TASK_PRIORITY_MARK.LOW,
} as const satisfies Record<
  TaskPriority,
  (typeof TASK_PRIORITY_MARK)[keyof typeof TASK_PRIORITY_MARK]
>;

type PriorityPart = (typeof PRIORITY_MARK)[TaskPriority][number];

function priorityPart(part: PriorityPart, index: number): React.JSX.Element {
  const className = PART_CLASS[part.role];

  if (part.element === TASK_MARK_ELEMENT.PATH)
    return <path key={index} className={className} d={part.d} />;

  return (
    <rect
      key={index}
      className={className}
      data-lit={"layer" in part ? part.layer === TASK_MARK_LAYER.LIT : undefined}
      x={part.x}
      y={part.y}
      width={part.width}
      height={part.height}
      rx={part.rx}
    />
  );
}

export function TaskPriorityMark({ priority }: { priority: TaskPriority }): React.JSX.Element {
  return (
    <svg
      className="ui-task-mark ui-task-priority-mark"
      data-priority={priority}
      viewBox="0 0 14 14"
      aria-hidden="true"
    >
      {PRIORITY_MARK[priority].map(priorityPart)}
    </svg>
  );
}
