const FORK_SUBJECT = {
  THREAD: "thread",
  AGENT: "agent",
  TASK: "task",
  AUTOMATION: "automation",
  PULL_REQUEST: "pull-request",
  BRANCH: "branch",
  COMMENT: "comment",
  INBOX_ITEM: "inbox-item",
  DUTY: "duty",
} as const;

type ForkSubject = (typeof FORK_SUBJECT)[keyof typeof FORK_SUBJECT];

const OWN_THREAD = "own-thread";

export type ForkKey = `${ForkSubject}:${string}` | typeof OWN_THREAD;

export const MANAGER_DUTY = {
  INTRODUCTION: "introduction",
  ROUND: "round",
  RED_PULL_REQUESTS: "red-pull-requests",
} as const;

type ManagerDuty = (typeof MANAGER_DUTY)[keyof typeof MANAGER_DUTY];

export const FORK_KEY = {
  OWN_THREAD,
  thread: (chat: { readonly id: string; readonly threadRoot: string | null }): ForkKey =>
    `${FORK_SUBJECT.THREAD}:${chat.threadRoot ?? chat.id}`,
  agent: (agentId: string): ForkKey => `${FORK_SUBJECT.AGENT}:${agentId}`,
  task: (taskId: string): ForkKey => `${FORK_SUBJECT.TASK}:${taskId}`,
  automation: (automationId: string): ForkKey => `${FORK_SUBJECT.AUTOMATION}:${automationId}`,
  pullRequest: (repository: string, number: number): ForkKey =>
    `${FORK_SUBJECT.PULL_REQUEST}:${repository.toLowerCase()}#${number}`,
  branch: (repository: string, branch: string | null): ForkKey =>
    `${FORK_SUBJECT.BRANCH}:${repository.toLowerCase()}@${branch ?? ""}`,
  comment: (threadId: string): ForkKey => `${FORK_SUBJECT.COMMENT}:${threadId}`,
  inboxItem: (itemId: string): ForkKey => `${FORK_SUBJECT.INBOX_ITEM}:${itemId}`,
  duty: (duty: ManagerDuty): ForkKey => `${FORK_SUBJECT.DUTY}:${duty}`,
} as const;
