export const WRITE_SUBJECT = {
  THREAD_READ: "thread-read",
  THREAD_REMINDER: "thread-reminder",
  TASK_STATUS: "task-status",
  TASK_DESCRIPTION: "task-description",
  TASK_PRIORITY: "task-priority",
  TASK_ASSIGNEE: "task-assignee",
  TASK_PIN: "task-pin",
  AGENT_PIN: "agent-pin",
  AGENT_NAME: "agent-name",
  AGENT_DEFAULT_MACHINE: "agent-default-machine",
  DEFAULT_MACHINE: "default-machine",
  AGENT_READ: "agent-read",
  TASK_READ: "task-read",
  TASK_NAME: "task-name",
  TASK_PARENT: "task-parent",
  TASK_SECTION: "task-section",
  TASK_FOLLOWING: "task-following",
  TASK_COMMENT: "task-comment",
  TASK_WORKSPACE: "task-workspace",
  SANDBOX_SIZE: "sandbox-size",
  AUTOMATION_SWITCH: "automation-switch",
  LATER: "later",
  SETTING: "setting",
} as const;

export type WriteSubjectKind = (typeof WRITE_SUBJECT)[keyof typeof WRITE_SUBJECT];

export interface WriteSubject {
  readonly kind: WriteSubjectKind;
  readonly id: string;
}
