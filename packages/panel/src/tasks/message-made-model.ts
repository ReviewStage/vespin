import type { FromMessage } from "@repo/features/agent-wire";

export const MADE_KIND = {
  TASK: "task",
  AGENT: "agent",
  PULL_REQUEST: "pullRequest",
} as const;

export type MadeThing =
  | { readonly kind: typeof MADE_KIND.TASK; readonly taskId: string; readonly workspaceId: string }
  | {
      readonly kind: typeof MADE_KIND.AGENT;
      readonly agentId: string;
      readonly workspaceId: string;
    }
  | { readonly kind: typeof MADE_KIND.PULL_REQUEST; readonly url: string };

export type MessagesMade = ReadonlyMap<string, readonly MadeThing[]>;

export interface MadeRow {
  readonly id: string;
  readonly workspaceId: string;
  readonly createdAt: number;
  readonly fromMessage?: FromMessage | undefined;
}

interface MadeAgentRow extends MadeRow {
  readonly taskId: string | null;
}

export interface MadePullRequest {
  readonly url: string;
  readonly agentId: string | undefined;
  readonly taskId: string | null;
}

interface MessageMadeRows {
  readonly managerId: string;
  readonly tasks: readonly MadeRow[];
  readonly agents: readonly MadeAgentRow[];
  readonly pullRequests: readonly MadePullRequest[];
}

export const NOTHING_MADE: MessagesMade = new Map();

function oldestFirst(a: MadeRow, b: MadeRow): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function chatOf(row: MadeRow, managerId: string): string | undefined {
  return row.fromMessage?.agentId === managerId ? row.fromMessage.chatId : undefined;
}

function adding(made: Map<string, MadeThing[]>, chatId: string, thing: MadeThing): void {
  const held = made.get(chatId);

  if (held === undefined) made.set(chatId, [thing]);
  else held.push(thing);
}

function chatsOfPullRequest(
  pullRequest: MadePullRequest,
  agentChats: ReadonlyMap<string, string>,
  taskChats: ReadonlyMap<string, string>,
): ReadonlySet<string> {
  const chats = [
    pullRequest.agentId === undefined ? undefined : agentChats.get(pullRequest.agentId),
    pullRequest.taskId === null ? undefined : taskChats.get(pullRequest.taskId),
  ];

  return new Set(chats.filter((chatId) => chatId !== undefined));
}

export function messagesMade(rows: MessageMadeRows): MessagesMade {
  const { managerId } = rows;
  const made = new Map<string, MadeThing[]>();
  const taskChats = new Map<string, string>();
  const agentChats = new Map<string, string>();

  for (const task of rows.tasks.toSorted(oldestFirst)) {
    const chatId = chatOf(task, managerId);

    if (chatId === undefined) continue;
    taskChats.set(task.id, chatId);
    adding(made, chatId, { kind: MADE_KIND.TASK, taskId: task.id, workspaceId: task.workspaceId });
  }

  for (const agent of rows.agents.toSorted(oldestFirst)) {
    const chatId = chatOf(agent, managerId);

    if (chatId === undefined) continue;
    agentChats.set(agent.id, chatId);

    if (agent.taskId !== null && taskChats.get(agent.taskId) === chatId) continue;
    adding(made, chatId, {
      kind: MADE_KIND.AGENT,
      agentId: agent.id,
      workspaceId: agent.workspaceId,
    });
  }

  const drawn = new Map<string, Set<string>>();

  for (const pullRequest of rows.pullRequests) {
    for (const chatId of chatsOfPullRequest(pullRequest, agentChats, taskChats)) {
      const urls = drawn.get(chatId) ?? new Set<string>();

      if (urls.has(pullRequest.url)) continue;
      urls.add(pullRequest.url);
      drawn.set(chatId, urls);
      adding(made, chatId, { kind: MADE_KIND.PULL_REQUEST, url: pullRequest.url });
    }
  }

  return made.size === 0 ? NOTHING_MADE : made;
}
